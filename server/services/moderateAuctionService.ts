import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { assertAdminContextFromSnaps } from '../auth/resolveActorContext.ts';
import type { VerifiedAuthIdentity } from '../auth/verifyRequestAuth.ts';
import { HttpError } from '../errors.ts';
import type { ValidatedModeratePayload } from '../validators/auctionPayloadValidator.ts';
import {
  validateStoredAuctionForApproval,
  validateStoredPrivateDetails,
} from '../validators/storedDocumentValidators.ts';
import {
  SERVER_LIMITS,
  SYNTHETIC_SELLER_IDS,
  isRecord,
  isValidId,
  sliceUtf16Safe,
} from '../validators/utf16Validators.ts';
import {
  computeRequestHash,
  getIdempotencyDocRef,
  resolveIdempotencyReplay,
  writeIdempotencyRecord,
  type IdempotencyOperation,
  type ServiceMutationResult,
} from './idempotency.ts';
import { buildApprovedSnapshotDocument } from './submitVehicleAuctionService.ts';

export interface ModerateAuctionResultBody extends Record<string, unknown> {
  ok: true;
  auctionId: string;
  status: 'active' | 'rejected' | 'cancelled';
}

const ACTION_TO_OPERATION: Record<ValidatedModeratePayload['action'], IdempotencyOperation> = {
  approve: 'moderate_approve',
  reject: 'moderate_reject',
  cancel: 'moderate_cancel',
};

const ACTION_TO_STATUS: Record<
  ValidatedModeratePayload['action'],
  'active' | 'rejected' | 'cancelled'
> = {
  approve: 'active',
  reject: 'rejected',
  cancel: 'cancelled',
};

const ACTION_TO_NOTIF_TYPE = {
  approve: 'auction_approved',
  reject: 'auction_rejected',
  cancel: 'auction_cancelled',
} as const;

const ACTION_TO_NOTIF_TITLE = {
  approve: 'Tu vehículo ya está en subasta',
  reject: 'Publicación rechazada en revisión',
  cancel: 'Subasta cancelada por administración',
} as const;

export async function moderateAuctionOnServer(params: {
  db: Firestore;
  actor: VerifiedAuthIdentity;
  auctionId: string;
  payload: ValidatedModeratePayload;
  idempotencyKey: string | null;
}): Promise<ServiceMutationResult<ModerateAuctionResultBody>> {
  const { db, actor, auctionId, payload, idempotencyKey } = params;

  if (!isValidId(auctionId)) {
    throw new HttpError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'El identificador auctionId de la ruta no es válido.',
      retryable: false,
    });
  }

  const operation = ACTION_TO_OPERATION[payload.action];
  const targetStatus = ACTION_TO_STATUS[payload.action];
  const requestHash = computeRequestHash(operation, { auctionId, payload });
  const idemTarget = idempotencyKey ? getIdempotencyDocRef(db, actor.uid, idempotencyKey) : null;

  const userRef = db.collection('users').doc(actor.uid);
  const adminRef = db.collection('admins').doc(actor.uid);
  const auctionRef = db.collection('auctions').doc(auctionId);
  const privateRef = auctionRef.collection('private').doc('details');
  const snapshotRef = auctionRef.collection('snapshots').doc('approved');
  const auditLogId = `log_${payload.action}_${auctionId}`;
  const auditLogRef = db.collection('auditLogs').doc(auditLogId);

  return db.runTransaction(async (tx) => {
    // 1. Fase exclusiva de lecturas (primera oleada)
    const [idemSnap, userSnap, adminSnap, auctionSnap, privateSnap, snapshotSnap, auditLogSnap] =
      await Promise.all([
        idemTarget ? tx.get(idemTarget.ref) : Promise.resolve(null),
        tx.get(userRef),
        tx.get(adminRef),
        tx.get(auctionRef),
        tx.get(privateRef),
        payload.action === 'approve' ? tx.get(snapshotRef) : Promise.resolve(null),
        tx.get(auditLogRef),
      ]);

    const existing = auctionSnap.exists ? auctionSnap.data() : null;

    // Segunda oleada de lecturas condicionales (antes de cualquier escritura)
    const prevRef =
      payload.action === 'approve' &&
      isRecord(existing) &&
      typeof existing.version === 'number' &&
      existing.version >= 2 &&
      isValidId(existing.previousVersionId)
        ? db.collection('auctions').doc(existing.previousVersionId)
        : null;

    const sellerId =
      isRecord(existing) &&
      isValidId(existing.sellerId) &&
      !SYNTHETIC_SELLER_IDS.has(existing.sellerId)
        ? existing.sellerId
        : null;

    const notifId = `ntf_${payload.action}_${auctionId}`;
    const notifRef = sellerId
      ? db.collection('users').doc(sellerId).collection('notifications').doc(notifId)
      : null;

    const [prevSnap, notifSnap] = await Promise.all([
      prevRef ? tx.get(prevRef) : Promise.resolve(null),
      notifRef ? tx.get(notifRef) : Promise.resolve(null),
    ]);

    // 2. Reproducción idempotente con caducidad lógica
    const serverNow = Timestamp.now();
    const idemResolution = resolveIdempotencyReplay<ModerateAuctionResultBody>(idemSnap, {
      actorUid: actor.uid,
      operation,
      requestHash,
      now: serverNow,
    });
    if (idemResolution.kind === 'replay') {
      return {
        replayed: true,
        statusCode: idemResolution.statusCode,
        body: idemResolution.body,
      };
    }

    // 3. Validación de administrador real (propietario o delegado con /admins y /users íntegros)
    const adminCtx = assertAdminContextFromSnaps(actor, userSnap, adminSnap);

    if (!auctionSnap.exists || !isRecord(existing)) {
      throw new HttpError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'La subasta solicitada no existe.',
        retryable: false,
      });
    }

    if (auditLogSnap.exists) {
      throw new HttpError({
        statusCode: 409,
        code: 'AUDIT_LOG_ALREADY_EXISTS',
        message: `Ya existe un registro de auditoría (${auditLogId}) para esta acción de moderación.`,
        retryable: false,
      });
    }

    if (notifSnap && notifSnap.exists) {
      throw new HttpError({
        statusCode: 409,
        code: 'NOTIFICATION_ALREADY_EXISTS',
        message: `La notificación determinista (${notifId}) ya existe y no puede sobrescribirse.`,
        retryable: false,
      });
    }

    // 4. Reglas específicas por acción (1a approve, 1b reject, 1c cancel)
    const safeTitle =
      typeof existing.title === 'string' && existing.title.isWellFormed()
        ? existing.title
        : auctionId;

    if (payload.action === 'approve') {
      if (existing.status !== 'pending_review') {
        throw new HttpError({
          statusCode: 409,
          code: 'INVALID_STATE_TRANSITION',
          message: 'Solo se pueden aprobar subastas en estado pending_review.',
          retryable: false,
        });
      }
      if (snapshotSnap && snapshotSnap.exists) {
        throw new HttpError({
          statusCode: 409,
          code: 'SNAPSHOT_ALREADY_EXISTS',
          message: 'Esta subasta ya dispone de una instantánea aprobada inmutable.',
          retryable: false,
        });
      }

      const approvalCheck = validateStoredAuctionForApproval(existing, auctionId, prevSnap);
      if (!approvalCheck.ok) {
        throw new HttpError({
          statusCode: 409,
          code: 'INVALID_STATE_TRANSITION',
          message:
            approvalCheck.reason ||
            'La subasta pendiente no cumple el esquema íntegro requerido para su aprobación.',
          retryable: false,
        });
      }

      if (!privateSnap.exists) {
        throw new HttpError({
          statusCode: 409,
          code: 'INVALID_STATE_TRANSITION',
          message: 'No se puede aprobar una subasta sin documento /private/details.',
          retryable: false,
        });
      }

      const privateCheck = validateStoredPrivateDetails(
        privateSnap.data(),
        auctionId,
        existing.sellerId as string,
        existing.hasReserve as boolean
      );
      if (!privateCheck.ok) {
        throw new HttpError({
          statusCode: 409,
          code: 'INVALID_STATE_TRANSITION',
          message:
            privateCheck.reason ||
            'El documento /private/details no cumple el esquema ni la coherencia de reserva.',
          retryable: false,
        });
      }

      const endsAt = Timestamp.fromMillis(
        serverNow.toMillis() + payload.durationDays * 24 * 3600 * 1000
      );
      const maxEndsAt = Timestamp.fromMillis(
        endsAt.toMillis() + SERVER_LIMITS.ANTI_SNIPING_MAX_EXTENSION_SECONDS * 1000
      );

      tx.update(auctionRef, {
        status: 'active',
        startsAt: serverNow,
        endsAt,
        maxEndsAt,
        updatedAt: serverNow,
      });

      // Instantánea construida EXCLUSIVAMENTE desde el documento almacenado en Firestore
      tx.create(
        snapshotRef,
        buildApprovedSnapshotDocument({
          auctionId,
          version: existing.version as number,
          previousVersionId: existing.previousVersionId as string,
          title: existing.title as string,
          make: existing.make as string,
          model: existing.model as string,
          year: existing.year as number,
          mileageKm: existing.mileageKm as number,
          category: existing.category as string,
          fuel: existing.fuel as string,
          transmission: existing.transmission as string,
          powerHp: existing.powerHp as number,
          exteriorColor: existing.exteriorColor as string,
          location: existing.location as string,
          province: existing.province as string,
          description: existing.description as string,
          highlights: existing.highlights as string[],
          coverImage: existing.coverImage as string,
          galleryImages: existing.galleryImages as string[],
          youtubeVideoId: existing.youtubeVideoId as string,
          itvStatus: existing.itvStatus as string,
          mechanicalStatus: existing.mechanicalStatus as string,
          engineStartStatus: existing.engineStartStatus as string,
          drivableStatus: existing.drivableStatus as string,
          pickupCondition: existing.pickupCondition as string,
          conditionNotes: existing.conditionNotes as string,
          startingPrice: existing.startingPrice as number,
          minIncrement: existing.minIncrement as number,
          hasReserve: existing.hasReserve as boolean,
          sellerId: existing.sellerId as string,
          sellerDeclarationAccepted: true,
          sellerDeclarationUserId: existing.sellerDeclarationUserId as string,
          approvedBy: actor.uid,
          approvedByName: adminCtx.actorDisplayName,
          approvedAt: serverNow,
        })
      );
    } else if (payload.action === 'reject') {
      if (existing.status !== 'pending_review') {
        throw new HttpError({
          statusCode: 409,
          code: 'INVALID_STATE_TRANSITION',
          message: 'Solo se pueden rechazar publicaciones en estado pending_review.',
          retryable: false,
        });
      }
      if (existing.bidCount !== 0) {
        throw new HttpError({
          statusCode: 409,
          code: 'INVALID_STATE_TRANSITION',
          message: 'No se puede rechazar una subasta que ya tiene pujas registradas.',
          retryable: false,
        });
      }

      tx.update(auctionRef, {
        status: 'rejected',
        cancelReason: payload.reason,
        updatedAt: serverNow,
      });
    } else {
      // Acción 1c: cancel (permitida desde pending_review o active, incluso con bidCount > 0,
      // sin alterar pujas, precios ni ventanas temporales)
      if (existing.status !== 'pending_review' && existing.status !== 'active') {
        throw new HttpError({
          statusCode: 409,
          code: 'INVALID_STATE_TRANSITION',
          message: 'Solo se pueden cancelar subastas en estado pending_review o active.',
          retryable: false,
        });
      }

      tx.update(auctionRef, {
        status: 'cancelled',
        cancelReason: payload.reason,
        updatedAt: serverNow,
      });
    }

    // 5. Notificación determinista atómica al vendedor real (si aplica)
    if (notifRef && sellerId) {
      const rawMessage =
        payload.action === 'approve'
          ? `"${safeTitle}" ha sido aprobado y ya admite pujas en directo.`
          : payload.action === 'reject'
            ? `"${safeTitle}" ha sido rechazado. Motivo: ${payload.reason}`
            : `"${safeTitle}" ha sido cancelada. Motivo: ${payload.reason}`;

      tx.create(notifRef, {
        id: notifId,
        userId: sellerId,
        type: ACTION_TO_NOTIF_TYPE[payload.action],
        title: ACTION_TO_NOTIF_TITLE[payload.action],
        message: sliceUtf16Safe(rawMessage, SERVER_LIMITS.NOTIFICATION_MESSAGE_MAX),
        auctionId,
        read: false,
        createdAt: serverNow,
      });
    }

    // 6. AuditLog determinista atómico
    const rawSummary = `Moderación (${payload.action}) sobre "${safeTitle}"${
      payload.reason ? ` — ${payload.reason}` : ''
    }.`;

    tx.create(auditLogRef, {
      id: auditLogId,
      actorId: actor.uid,
      actorName: adminCtx.actorDisplayName,
      actorRole: 'admin',
      action: `auction_${payload.action}`,
      targetType: 'auction',
      targetId: auctionId,
      summary: sliceUtf16Safe(rawSummary, SERVER_LIMITS.AUDIT_SUMMARY_MAX),
      createdAt: serverNow,
    });

    const responseBody: ModerateAuctionResultBody = {
      ok: true,
      auctionId,
      status: targetStatus,
    };

    if (idemTarget) {
      writeIdempotencyRecord(tx, idemTarget.ref, {
        keyHash: idemTarget.keyHash,
        actorUid: actor.uid,
        operation,
        requestHash,
        statusCode: 200,
        responseBody,
        auctionId,
        serverNow,
        writeMode: idemResolution.kind,
      });
    }

    return {
      replayed: false,
      statusCode: 200,
      body: responseBody,
    };
  });
}
