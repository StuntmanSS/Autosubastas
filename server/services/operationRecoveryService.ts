import type { Firestore } from 'firebase-admin/firestore';
import {
  assertActiveUserAccountFromSnap,
  assertAdminContextFromSnaps,
} from '../auth/resolveActorContext.ts';
import type { VerifiedAuthIdentity } from '../auth/verifyRequestAuth.ts';
import { HttpError } from '../errors.ts';
import { validateStoredPrivateDetails } from '../validators/storedDocumentValidators.ts';
import { isRecord, isValidId, isValidSlug } from '../validators/utf16Validators.ts';

export type RecoverableOperation = 'draft' | 'submit' | 'approve' | 'reject' | 'cancel';

export interface OperationRecoveryResult {
  recovered: boolean;
  operation: RecoverableOperation;
  auctionId: string;
  slug?: string;
  status?: string;
}

const VALID_RECOVERY_OPS = new Set<string>(['draft', 'submit', 'approve', 'reject', 'cancel']);

export function parseRecoverableOperation(raw: unknown): RecoverableOperation {
  if (typeof raw !== 'string' || !VALID_RECOVERY_OPS.has(raw)) {
    throw new HttpError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'El parámetro op debe ser uno de: draft, submit, approve, reject o cancel.',
      retryable: false,
    });
  }
  return raw as RecoverableOperation;
}

/**
 * Permite al frontend recuperar el resultado de una operación ya confirmada en Firestore
 * por `auctionId` estable cuando se perdió la cabecera `Idempotency-Key` (p. ej. recarga o cierre de pestaña).
 * Verifica siempre identidad, permisos, propiedad e integridad completa de los documentos.
 */
export async function recoverCommittedOperation(params: {
  db: Firestore;
  actor: VerifiedAuthIdentity;
  auctionId: string;
  op: RecoverableOperation;
}): Promise<OperationRecoveryResult> {
  const { db, actor, auctionId, op } = params;

  if (!isValidId(auctionId)) {
    throw new HttpError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'El identificador auctionId no es válido.',
      retryable: false,
    });
  }

  const userRef = db.collection('users').doc(actor.uid);
  const adminRef = db.collection('admins').doc(actor.uid);
  const auctionRef = db.collection('auctions').doc(auctionId);
  const privateRef = auctionRef.collection('private').doc('details');
  const snapshotRef = auctionRef.collection('snapshots').doc('approved');

  if (op === 'draft' || op === 'submit') {
    const auditLogRef = db.collection('auditLogs').doc(`log_sub_${auctionId}`);
    const [userSnap, auctionSnap, privateSnap, snapshotSnap, auditLogSnap] = await Promise.all([
      userRef.get(),
      auctionRef.get(),
      privateRef.get(),
      op === 'submit' ? snapshotRef.get() : Promise.resolve(null),
      op === 'submit' ? auditLogRef.get() : Promise.resolve(null),
    ]);

    assertActiveUserAccountFromSnap(userSnap, actor);

    if (!auctionSnap.exists) {
      return { recovered: false, operation: op, auctionId };
    }
    const auction = auctionSnap.data();
    if (!isRecord(auction)) {
      return { recovered: false, operation: op, auctionId };
    }
    if (auction.sellerId !== actor.uid) {
      throw new HttpError({
        statusCode: 403,
        code: 'FORBIDDEN',
        message: 'No tienes permiso para consultar el estado de esta operación.',
        retryable: false,
      });
    }

    if (!privateSnap.exists) {
      return { recovered: false, operation: op, auctionId };
    }
    const privCheck = validateStoredPrivateDetails(
      privateSnap.data(),
      auctionId,
      actor.uid,
      Boolean(auction.hasReserve)
    );
    if (!privCheck.ok || !isValidSlug(auction.slug)) {
      return { recovered: false, operation: op, auctionId };
    }

    if (op === 'draft') {
      if (auction.status === 'draft') {
        return {
          recovered: true,
          operation: 'draft',
          auctionId,
          slug: auction.slug,
          status: 'draft',
        };
      }
      return { recovered: false, operation: 'draft', auctionId };
    }

    // op === 'submit'
    const validSubmittedStatus =
      auction.status === 'pending_review' || auction.status === 'active';
    const auditData = auditLogSnap?.exists ? auditLogSnap.data() : null;
    const auditValid =
      isRecord(auditData) &&
      auditData.actorId === actor.uid &&
      auditData.action === 'auction_submitted' &&
      auditData.targetId === auctionId;
    const snapshotValid =
      auction.status === 'pending_review' || Boolean(snapshotSnap && snapshotSnap.exists);

    if (validSubmittedStatus && auditValid && snapshotValid) {
      return {
        recovered: true,
        operation: 'submit',
        auctionId,
        slug: auction.slug,
        status: auction.status as string,
      };
    }

    return { recovered: false, operation: 'submit', auctionId };
  }

  // Operaciones administrativas: approve | reject | cancel
  const expectedStatus =
    op === 'approve' ? 'active' : op === 'reject' ? 'rejected' : 'cancelled';
  const auditLogRef = db.collection('auditLogs').doc(`log_${op}_${auctionId}`);

  const [userSnap, adminSnap, auctionSnap, snapshotSnap, auditLogSnap] = await Promise.all([
    userRef.get(),
    adminRef.get(),
    auctionRef.get(),
    op === 'approve' ? snapshotRef.get() : Promise.resolve(null),
    auditLogRef.get(),
  ]);

  assertAdminContextFromSnaps(actor, userSnap, adminSnap);

  if (!auctionSnap.exists || !auditLogSnap.exists) {
    return { recovered: false, operation: op, auctionId };
  }
  const auction = auctionSnap.data();
  const auditData = auditLogSnap.data();
  if (!isRecord(auction) || !isRecord(auditData)) {
    return { recovered: false, operation: op, auctionId };
  }

  const statusMatches = auction.status === expectedStatus;
  const auditMatches =
    auditData.action === `auction_${op}` && auditData.targetId === auctionId;
  const snapshotMatches = op !== 'approve' || Boolean(snapshotSnap && snapshotSnap.exists);

  if (statusMatches && auditMatches && snapshotMatches) {
    return {
      recovered: true,
      operation: op,
      auctionId,
      status: expectedStatus,
    };
  }

  return { recovered: false, operation: op, auctionId };
}
