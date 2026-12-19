import type { DocumentSnapshot } from 'firebase-admin/firestore';
import { HttpError } from '../errors.ts';
import {
  isValidActiveUserDocServer,
  isValidAdminDocServer,
  type ValidatedActiveUserDoc,
} from '../validators/storedDocumentValidators.ts';
import {
  BOOTSTRAPPED_OWNER_ADMIN_EMAIL,
  SERVER_LIMITS,
  sliceUtf16Safe,
} from '../validators/utf16Validators.ts';
import type { VerifiedAuthIdentity } from './verifyRequestAuth.ts';

export interface ResolvedAdminContext {
  isOwnerAdmin: boolean;
  isAdmin: boolean;
  actorDisplayName: string;
  userDoc: ValidatedActiveUserDoc | null;
}

/**
 * Excepción exclusiva del propietario (`firestore.rules` L50–53):
 * `isVerifiedUser() && email == 'stuntmanparts@gmail.com'`
 */
export function isOwnerAdminIdentity(actor: VerifiedAuthIdentity): boolean {
  return actor.emailVerified === true && actor.email === BOOTSTRAPPED_OWNER_ADMIN_EMAIL;
}

/**
 * Exige una cuenta activa válida e íntegra en `/users/{uid}` (ADV-06 + 6 campos opcionales presentes).
 * Se aplica siempre en operaciones de vendedor (`saveDraftAuction`, `submitVehicleAuction`).
 */
export function assertActiveUserAccountFromSnap(
  userSnap: DocumentSnapshot,
  actor: VerifiedAuthIdentity
): ValidatedActiveUserDoc {
  if (!userSnap.exists) {
    throw new HttpError({
      statusCode: 403,
      code: 'ACCOUNT_SUSPENDED_OR_INVALID',
      message: 'No existe un perfil de usuario activo para esta cuenta.',
      retryable: false,
    });
  }
  const check = isValidActiveUserDocServer(userSnap.data(), actor.uid);
  if (!check.ok || !check.value) {
    throw new HttpError({
      statusCode: 403,
      code: 'ACCOUNT_SUSPENDED_OR_INVALID',
      message: check.reason || 'Tu cuenta está suspendida o su perfil no es válido.',
      retryable: false,
    });
  }
  return check.value;
}

/**
 * Resuelve si el actor es administrador real (propietario o delegado con `/admins/{uid}` + `/users/{uid}` válidos).
 * Jamás basta `adminSnap.exists`: exige `isValidAdminDocServer()` y `isValidActiveUserDocServer()`.
 */
export function resolveAdminContextFromSnaps(
  actor: VerifiedAuthIdentity,
  userSnap: DocumentSnapshot | null,
  adminSnap: DocumentSnapshot | null
): ResolvedAdminContext {
  const userCheck =
    userSnap && userSnap.exists ? isValidActiveUserDocServer(userSnap.data(), actor.uid) : null;
  const validUserDoc = userCheck?.ok && userCheck.value ? userCheck.value : null;

  if (isOwnerAdminIdentity(actor)) {
    const rawName = validUserDoc?.displayName || actor.tokenName || actor.email || 'Administración';
    const actorDisplayName =
      sliceUtf16Safe(rawName.trim(), SERVER_LIMITS.APPROVED_BY_NAME_MAX) || 'Administración';
    return {
      isOwnerAdmin: true,
      isAdmin: true,
      actorDisplayName,
      userDoc: validUserDoc,
    };
  }

  if (!validUserDoc || !adminSnap || !adminSnap.exists) {
    return {
      isOwnerAdmin: false,
      isAdmin: false,
      actorDisplayName: validUserDoc?.displayName || '',
      userDoc: validUserDoc,
    };
  }

  const adminCheck = isValidAdminDocServer(adminSnap.data(), actor.uid, validUserDoc, actor.email);
  if (!adminCheck.ok) {
    return {
      isOwnerAdmin: false,
      isAdmin: false,
      actorDisplayName: validUserDoc.displayName,
      userDoc: validUserDoc,
    };
  }

  return {
    isOwnerAdmin: false,
    isAdmin: true,
    actorDisplayName: validUserDoc.displayName,
    userDoc: validUserDoc,
  };
}

export function assertAdminContextFromSnaps(
  actor: VerifiedAuthIdentity,
  userSnap: DocumentSnapshot | null,
  adminSnap: DocumentSnapshot | null
): ResolvedAdminContext {
  const ctx = resolveAdminContextFromSnaps(actor, userSnap, adminSnap);
  if (!ctx.isAdmin) {
    throw new HttpError({
      statusCode: 403,
      code: 'ADMIN_REQUIRED',
      message: 'Se requieren permisos de administrador activo y validado para esta operación.',
      retryable: false,
    });
  }
  return ctx;
}
