import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import {
  assertActiveUserAccountFromSnap,
  resolveAdminContextFromSnaps,
} from '../auth/resolveActorContext.ts';
import type { VerifiedAuthIdentity } from '../auth/verifyRequestAuth.ts';
import { HttpError } from '../errors.ts';
import type { ValidatedVehiclePayload } from '../validators/auctionPayloadValidator.ts';
import {
  validateStoredDraftIntegrity,
  validateStoredPrivateDetails,
  validateVersionLink,
} from '../validators/storedDocumentValidators.ts';
import {
  SERVER_LIMITS,
  formatPublicSellerNameSafe,
  generateServerSlug,
  isFirestoreTimestamp,
  isRecord,
  isValidId,
  sliceUtf16Safe,
} from '../validators/utf16Validators.ts';
import {
  computeRequestHash,
  generateServerSafeId,
  getIdempotencyDocRef,
  resolveIdempotencyReplay,
  writeIdempotencyRecord,
  type ServiceMutationResult,
} from './idempotency.ts';
import { normalizePrivateOptionalStringsStrict } from './saveDraftAuctionService.ts';

export interface SubmitAuctionResultBody extends Record<string, unknown> {
  auctionId: string;
  slug: string;
  status: 'pending_review' | 'active';
}

export function buildApprovedSnapshotDocument(params: {
  auctionId: string;
  version: number;
  previousVersionId: string;
  title: string;
  make: string;
  model: string;
  year: number;
  mileageKm: number;
  category: string;
  fuel: string;
  transmission: string;
  powerHp: number;
  exteriorColor: string;
  location: string;
  province: string;
  description: string;
  highlights: string[];
  coverImage: string;
  galleryImages: string[];
  youtubeVideoId: string;
  itvStatus: string;
  mechanicalStatus: string;
  engineStartStatus: string;
  drivableStatus: string;
  pickupCondition: string;
  conditionNotes: string;
  startingPrice: number;
  minIncrement: number;
  hasReserve: boolean;
  sellerId: string;
  sellerDeclarationAccepted: boolean;
  sellerDeclarationUserId: string;
  approvedBy: string;
  approvedByName: string;
  approvedAt: Timestamp;
}): Record<string, unknown> {
  const safeApprovedByName =
    sliceUtf16Safe(params.approvedByName.trim(), SERVER_LIMITS.APPROVED_BY_NAME_MAX) ||
    'Administración';

  return {
    auctionId: params.auctionId,
    version: params.version,
    previousVersionId: params.previousVersionId,
    title: params.title,
    make: params.make,
    model: params.model,
    year: params.year,
    mileageKm: params.mileageKm,
    category: params.category,
    fuel: params.fuel,
    transmission: params.transmission,
    powerHp: params.powerHp,
    exteriorColor: params.exteriorColor,
    location: params.location,
    province: params.province,
    description: params.description,
    highlights: params.highlights,
    coverImage: params.coverImage,
    galleryImages: params.galleryImages,
    youtubeVideoId: params.youtubeVideoId,
    itvStatus: params.itvStatus,
    mechanicalStatus: params.mechanicalStatus,
    engineStartStatus: params.engineStartStatus,
    drivableStatus: params.drivableStatus,
    pickupCondition: params.pickupCondition,
    conditionNotes: params.conditionNotes,
    startingPrice: params.startingPrice,
    minIncrement: params.minIncrement,
    hasReserve: params.hasReserve,
    sellerId: params.sellerId,
    sellerDeclarationAccepted: params.sellerDeclarationAccepted,
    sellerDeclarationUserId: params.sellerDeclarationUserId,
    approvedBy: params.approvedBy,
    approvedByName: safeApprovedByName,
    approvedAt: params.approvedAt,
  };
}

function resolveRequireAdminApproval(settingsData: unknown): boolean {
  if (isRecord(settingsData) && typeof settingsData.requireAdminApproval === 'boolean') {
    return settingsData.requireAdminApproval;
  }
  return true;
}

function computeTargetSubmissionStatus(params: {
  isAdmin: boolean;
  publishImmediatelyAsAdmin: boolean;
  requireAdminApproval: boolean;
}): 'pending_review' | 'active' {
  const { isAdmin, publishImmediatelyAsAdmin, requireAdminApproval } = params;
  if ((isAdmin && publishImmediatelyAsAdmin) || (!isAdmin && !requireAdminApproval)) {
    return 'active';
  }
  return 'pending_review';
}

export async function createAndSubmitAuction(params: {
  db: Firestore;
  actor: VerifiedAuthIdentity;
  payload: ValidatedVehiclePayload;
  idempotencyKey: string | null;
}): Promise<ServiceMutationResult<SubmitAuctionResultBody>> {
  const { db, actor, payload, idempotencyKey } = params;

  if (!idempotencyKey && !payload.auctionId) {
    throw new HttpError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message:
        'Para enviar una publicación nueva de forma idempotente debes enviar la cabecera Idempotency-Key o un auctionId estable.',
      retryable: false,
    });
  }

  const privateStrings = normalizePrivateOptionalStringsStrict(payload);
  const auctionId = payload.auctionId || generateServerSafeId('lot');
  const requestHash = computeRequestHash('create_submit', payload);
  const idemTarget = idempotencyKey ? getIdempotencyDocRef(db, actor.uid, idempotencyKey) : null;

  const userRef = db.collection('users').doc(actor.uid);
  const adminRef = db.collection('admins').doc(actor.uid);
  const settingsRef = db.collection('platformSettings').doc('config');
  const auctionRef = db.collection('auctions').doc(auctionId);
  const privateRef = auctionRef.collection('private').doc('details');
  const snapshotRef = auctionRef.collection('snapshots').doc('approved');
  const auditLogId = `log_sub_${auctionId}`;
  const auditLogRef = db.collection('auditLogs').doc(auditLogId);
  const prevRef =
    payload.version >= 2 && isValidId(payload.previousVersionId)
      ? db.collection('auctions').doc(payload.previousVersionId)
      : null;

  return db.runTransaction(async (tx) => {
    // 1. Fase exclusiva de lecturas
    const [
      idemSnap,
      userSnap,
      adminSnap,
      settingsSnap,
      auctionSnap,
      privateSnap,
      snapshotSnap,
      auditLogSnap,
      prevSnap,
    ] = await Promise.all([
      idemTarget ? tx.get(idemTarget.ref) : Promise.resolve(null),
      tx.get(userRef),
      tx.get(adminRef),
      tx.get(settingsRef),
      tx.get(auctionRef),
      tx.get(privateRef),
      tx.get(snapshotRef),
      tx.get(auditLogRef),
      prevRef ? tx.get(prevRef) : Promise.resolve(null),
    ]);

    const serverNow = Timestamp.now();
    const idemResolution = resolveIdempotencyReplay<SubmitAuctionResultBody>(idemSnap, {
      actorUid: actor.uid,
      operation: 'create_submit',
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

    // 2. Validación de identidad, cuenta activa, admin real y precondiciones
    const activeUser = assertActiveUserAccountFromSnap(userSnap, actor);
    const adminCtx = resolveAdminContextFromSnaps(actor, userSnap, adminSnap);
    const requireAdminApproval = resolveRequireAdminApproval(
      settingsSnap.exists ? settingsSnap.data() : null
    );
    const targetStatus = computeTargetSubmissionStatus({
      isAdmin: adminCtx.isAdmin,
      publishImmediatelyAsAdmin: payload.publishImmediatelyAsAdmin,
      requireAdminApproval,
    });

    if (auctionSnap.exists) {
      throw new HttpError({
        statusCode: 409,
        code: 'AUCTION_ALREADY_EXISTS',
        message: 'Ya existe una subasta con este identificador.',
        retryable: false,
      });
    }
    if (privateSnap.exists) {
      throw new HttpError({
        statusCode: 409,
        code: 'PRIVATE_DETAILS_ALREADY_EXISTS',
        message: 'Ya existen datos privados registrados para esta subasta.',
        retryable: false,
      });
    }
    if (auditLogSnap.exists) {
      throw new HttpError({
        statusCode: 409,
        code: 'AUDIT_LOG_ALREADY_EXISTS',
        message: 'Ya existe un registro de auditoría de envío para esta subasta.',
        retryable: false,
      });
    }
    if (targetStatus === 'active' && snapshotSnap.exists) {
      throw new HttpError({
        statusCode: 409,
        code: 'SNAPSHOT_ALREADY_EXISTS',
        message: 'Ya existe una instantánea aprobada para esta subasta.',
        retryable: false,
      });
    }

    const versionCheck = validateVersionLink(
      payload.version,
      payload.previousVersionId,
      actor.uid,
      prevSnap
    );
    if (!versionCheck.ok) {
      throw new HttpError({
        statusCode: 409,
        code: 'INVALID_STATE_TRANSITION',
        message: versionCheck.reason || 'La cadena de versiones del anuncio no es válida.',
        retryable: false,
      });
    }

    // 3. Construcción autoritativa del servidor (Rutas B y C)
    const endsAt = Timestamp.fromMillis(
      serverNow.toMillis() + payload.durationDays * 24 * 3600 * 1000
    );
    const maxEndsAt = Timestamp.fromMillis(
      endsAt.toMillis() + SERVER_LIMITS.ANTI_SNIPING_MAX_EXTENSION_SECONDS * 1000
    );
    const slug = generateServerSlug(
      payload.make,
      payload.model,
      payload.year,
      auctionId.slice(-5)
    );
    const sellerName = formatPublicSellerNameSafe(activeUser.displayName);
    const coverImage = payload.galleryImages[0];

    const auctionDoc: Record<string, unknown> = {
      id: auctionId,
      slug,
      title: payload.title,
      make: payload.make,
      model: payload.model,
      year: payload.year,
      mileageKm: payload.mileageKm,
      category: payload.category,
      fuel: payload.fuel,
      transmission: payload.transmission,
      powerHp: payload.powerHp,
      exteriorColor: payload.exteriorColor,
      location: payload.location,
      province: payload.province,
      description: payload.description,
      highlights: payload.highlights,
      coverImage,
      galleryImages: payload.galleryImages,
      youtubeVideoId: payload.youtubeVideoId,
      itvStatus: payload.itvStatus,
      mechanicalStatus: payload.mechanicalStatus,
      engineStartStatus: payload.engineStartStatus,
      drivableStatus: payload.drivableStatus,
      pickupCondition: payload.pickupCondition,
      conditionNotes: payload.conditionNotes,
      sellerDeclarationAccepted: true,
      sellerDeclarationUserId: actor.uid,
      sellerDeclarationAt: serverNow,
      version: payload.version,
      previousVersionId: payload.previousVersionId,
      sellerId: actor.uid,
      sellerName,
      startingPrice: payload.startingPrice,
      minIncrement: payload.minIncrement,
      currentBid: 0,
      bidCount: 0,
      highestBidderId: '',
      highestBidderName: '',
      lastBidId: '',
      hasReserve: payload.hasReserve,
      reserveMet: false,
      status: targetStatus,
      featured: false,
      promoted: false,
      startsAt: serverNow,
      endsAt,
      createdAt: serverNow,
      updatedAt: serverNow,
    };

    if (targetStatus === 'active') {
      auctionDoc.maxEndsAt = maxEndsAt;
    }

    const privateDoc = {
      auctionId,
      sellerId: actor.uid,
      reservePrice: payload.reservePrice,
      vin: privateStrings.vin,
      registrationPlate: privateStrings.registrationPlate,
      sellerPhone: privateStrings.sellerPhone,
      sellerEmail: activeUser.email,
      moderationNotes: '',
      createdAt: serverNow,
      updatedAt: serverNow,
    };

    const auditSummary = sliceUtf16Safe(
      `Vehículo enviado (v${payload.version}): "${payload.title}" (${
        targetStatus === 'active' ? 'publicación directa' : 'en revisión y congelado'
      }).`,
      SERVER_LIMITS.AUDIT_SUMMARY_MAX
    );

    const auditLogDoc = {
      id: auditLogId,
      actorId: actor.uid,
      actorName: activeUser.displayName,
      actorRole: adminCtx.isAdmin ? 'admin' : 'user',
      action: 'auction_submitted',
      targetType: 'auction',
      targetId: auctionId,
      summary: auditSummary,
      createdAt: serverNow,
    };

    const responseBody: SubmitAuctionResultBody = {
      auctionId,
      slug,
      status: targetStatus,
    };

    // 4. Fase atómica de escrituras
    tx.create(auctionRef, auctionDoc);
    tx.create(privateRef, privateDoc);
    if (targetStatus === 'active') {
      tx.create(
        snapshotRef,
        buildApprovedSnapshotDocument({
          auctionId,
          version: payload.version,
          previousVersionId: payload.previousVersionId,
          title: payload.title,
          make: payload.make,
          model: payload.model,
          year: payload.year,
          mileageKm: payload.mileageKm,
          category: payload.category,
          fuel: payload.fuel,
          transmission: payload.transmission,
          powerHp: payload.powerHp,
          exteriorColor: payload.exteriorColor,
          location: payload.location,
          province: payload.province,
          description: payload.description,
          highlights: payload.highlights,
          coverImage,
          galleryImages: payload.galleryImages,
          youtubeVideoId: payload.youtubeVideoId,
          itvStatus: payload.itvStatus,
          mechanicalStatus: payload.mechanicalStatus,
          engineStartStatus: payload.engineStartStatus,
          drivableStatus: payload.drivableStatus,
          pickupCondition: payload.pickupCondition,
          conditionNotes: payload.conditionNotes,
          startingPrice: payload.startingPrice,
          minIncrement: payload.minIncrement,
          hasReserve: payload.hasReserve,
          sellerId: actor.uid,
          sellerDeclarationAccepted: true,
          sellerDeclarationUserId: actor.uid,
          approvedBy: actor.uid,
          approvedByName: activeUser.displayName,
          approvedAt: serverNow,
        })
      );
    }
    tx.create(auditLogRef, auditLogDoc);
    if (idemTarget) {
      writeIdempotencyRecord(tx, idemTarget.ref, {
        keyHash: idemTarget.keyHash,
        actorUid: actor.uid,
        operation: 'create_submit',
        requestHash,
        statusCode: 201,
        responseBody,
        auctionId,
        serverNow,
        writeMode: idemResolution.kind,
      });
    }

    return {
      replayed: false,
      statusCode: 201,
      body: responseBody,
    };
  });
}

export async function submitExistingDraftAuction(params: {
  db: Firestore;
  actor: VerifiedAuthIdentity;
  auctionId: string;
  payload: ValidatedVehiclePayload;
  idempotencyKey: string | null;
}): Promise<ServiceMutationResult<SubmitAuctionResultBody>> {
  const { db, actor, auctionId, payload, idempotencyKey } = params;

  if (!isValidId(auctionId)) {
    throw new HttpError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'El identificador auctionId de la ruta no es válido.',
      retryable: false,
    });
  }
  if (payload.auctionId && payload.auctionId !== auctionId) {
    throw new HttpError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'El campo auctionId del cuerpo no coincide con el identificador de la ruta.',
      retryable: false,
    });
  }

  const privateStrings = normalizePrivateOptionalStringsStrict(payload);
  const requestHash = computeRequestHash('update_submit', { auctionId, payload });
  const idemTarget = idempotencyKey ? getIdempotencyDocRef(db, actor.uid, idempotencyKey) : null;

  const userRef = db.collection('users').doc(actor.uid);
  const adminRef = db.collection('admins').doc(actor.uid);
  const settingsRef = db.collection('platformSettings').doc('config');
  const auctionRef = db.collection('auctions').doc(auctionId);
  const privateRef = auctionRef.collection('private').doc('details');
  const snapshotRef = auctionRef.collection('snapshots').doc('approved');
  const auditLogId = `log_sub_${auctionId}`;
  const auditLogRef = db.collection('auditLogs').doc(auditLogId);

  return db.runTransaction(async (tx) => {
    // 1. Fase exclusiva de lecturas
    const [
      idemSnap,
      userSnap,
      adminSnap,
      settingsSnap,
      auctionSnap,
      privateSnap,
      snapshotSnap,
      auditLogSnap,
    ] = await Promise.all([
      idemTarget ? tx.get(idemTarget.ref) : Promise.resolve(null),
      tx.get(userRef),
      tx.get(adminRef),
      tx.get(settingsRef),
      tx.get(auctionRef),
      tx.get(privateRef),
      tx.get(snapshotRef),
      tx.get(auditLogRef),
    ]);

    const existingData = auctionSnap.exists ? auctionSnap.data() : null;
    const prevRef =
      isRecord(existingData) &&
      typeof existingData.version === 'number' &&
      existingData.version >= 2 &&
      isValidId(existingData.previousVersionId)
        ? db.collection('auctions').doc(existingData.previousVersionId)
        : null;
    const prevSnap = prevRef ? await tx.get(prevRef) : null;

    const serverNow = Timestamp.now();
    const idemResolution = resolveIdempotencyReplay<SubmitAuctionResultBody>(idemSnap, {
      actorUid: actor.uid,
      operation: 'update_submit',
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

    // 2. Validación de cuenta activa, admin real, propiedad e integridad del borrador
    const activeUser = assertActiveUserAccountFromSnap(userSnap, actor);
    const adminCtx = resolveAdminContextFromSnaps(actor, userSnap, adminSnap);
    const requireAdminApproval = resolveRequireAdminApproval(
      settingsSnap.exists ? settingsSnap.data() : null
    );
    const targetStatus = computeTargetSubmissionStatus({
      isAdmin: adminCtx.isAdmin,
      publishImmediatelyAsAdmin: payload.publishImmediatelyAsAdmin,
      requireAdminApproval,
    });

    if (!auctionSnap.exists || !isRecord(existingData)) {
      throw new HttpError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'El borrador que intentas enviar no existe.',
        retryable: false,
      });
    }

    if (existingData.sellerId !== actor.uid) {
      throw new HttpError({
        statusCode: 403,
        code: 'FORBIDDEN',
        message: 'Solo el vendedor propietario puede enviar este borrador.',
        retryable: false,
      });
    }

    if (existingData.status !== 'draft') {
      throw new HttpError({
        statusCode: 409,
        code: 'INVALID_STATE_TRANSITION',
        message: 'Este anuncio ya fue enviado anteriormente y permanece bloqueado.',
        retryable: false,
      });
    }

    const draftCheck = validateStoredDraftIntegrity(existingData, auctionId, actor.uid, prevSnap);
    if (!draftCheck.ok) {
      throw new HttpError({
        statusCode: 409,
        code: 'INVALID_STATE_TRANSITION',
        message: draftCheck.reason || 'El borrador almacenado no supera la validación de integridad.',
        retryable: false,
      });
    }

    if (!privateSnap.exists) {
      throw new HttpError({
        statusCode: 409,
        code: 'INVALID_STATE_TRANSITION',
        message: 'Falta el documento /private/details del borrador.',
        retryable: false,
      });
    }

    const privateCheck = validateStoredPrivateDetails(
      privateSnap.data(),
      auctionId,
      actor.uid,
      Boolean(existingData.hasReserve)
    );
    if (!privateCheck.ok) {
      throw new HttpError({
        statusCode: 409,
        code: 'INVALID_STATE_TRANSITION',
        message:
          privateCheck.reason || 'El documento /private/details del borrador no es íntegro.',
        retryable: false,
      });
    }

    if (
      payload.version !== existingData.version ||
      payload.previousVersionId !== existingData.previousVersionId
    ) {
      throw new HttpError({
        statusCode: 409,
        code: 'INVALID_STATE_TRANSITION',
        message: 'Los campos version y previousVersionId son inmutables al enviar un borrador.',
        retryable: false,
      });
    }

    if (
      payload.expectedUpdatedAtMs !== undefined &&
      isFirestoreTimestamp(existingData.updatedAt) &&
      existingData.updatedAt.toMillis() !== payload.expectedUpdatedAtMs
    ) {
      throw new HttpError({
        statusCode: 409,
        code: 'CONCURRENT_MODIFICATION',
        message: 'El borrador cambió en otra operación concurrente. Recarga antes de enviar.',
        retryable: false,
      });
    }

    if (auditLogSnap.exists) {
      throw new HttpError({
        statusCode: 409,
        code: 'AUDIT_LOG_ALREADY_EXISTS',
        message: 'Ya existe un registro de auditoría de envío para esta subasta.',
        retryable: false,
      });
    }
    if (targetStatus === 'active' && snapshotSnap.exists) {
      throw new HttpError({
        statusCode: 409,
        code: 'SNAPSHOT_ALREADY_EXISTS',
        message: 'Ya existe una instantánea aprobada para esta subasta.',
        retryable: false,
      });
    }

    // 3. Escritura atómica (Acción 4b)
    const endsAt = Timestamp.fromMillis(
      serverNow.toMillis() + payload.durationDays * 24 * 3600 * 1000
    );
    const maxEndsAt = Timestamp.fromMillis(
      endsAt.toMillis() + SERVER_LIMITS.ANTI_SNIPING_MAX_EXTENSION_SECONDS * 1000
    );
    const slug = existingData.slug as string;
    const version = existingData.version as number;
    const previousVersionId = existingData.previousVersionId as string;
    const coverImage = payload.galleryImages[0];

    const auctionUpdates: Record<string, unknown> = {
      title: payload.title,
      make: payload.make,
      model: payload.model,
      year: payload.year,
      mileageKm: payload.mileageKm,
      category: payload.category,
      fuel: payload.fuel,
      transmission: payload.transmission,
      powerHp: payload.powerHp,
      exteriorColor: payload.exteriorColor,
      location: payload.location,
      province: payload.province,
      description: payload.description,
      highlights: payload.highlights,
      coverImage,
      galleryImages: payload.galleryImages,
      youtubeVideoId: payload.youtubeVideoId,
      itvStatus: payload.itvStatus,
      mechanicalStatus: payload.mechanicalStatus,
      engineStartStatus: payload.engineStartStatus,
      drivableStatus: payload.drivableStatus,
      pickupCondition: payload.pickupCondition,
      conditionNotes: payload.conditionNotes,
      sellerDeclarationAccepted: true,
      sellerDeclarationUserId: actor.uid,
      sellerDeclarationAt: serverNow,
      startingPrice: payload.startingPrice,
      minIncrement: payload.minIncrement,
      hasReserve: payload.hasReserve,
      status: targetStatus,
      startsAt: serverNow,
      endsAt,
      updatedAt: serverNow,
    };

    if (targetStatus === 'active') {
      auctionUpdates.maxEndsAt = maxEndsAt;
    }

    const auditSummary = sliceUtf16Safe(
      `Vehículo enviado (v${version}): "${payload.title}" (${
        targetStatus === 'active' ? 'publicación directa' : 'en revisión y congelado'
      }).`,
      SERVER_LIMITS.AUDIT_SUMMARY_MAX
    );

    const auditLogDoc = {
      id: auditLogId,
      actorId: actor.uid,
      actorName: activeUser.displayName,
      actorRole: adminCtx.isAdmin ? 'admin' : 'user',
      action: 'auction_submitted',
      targetType: 'auction',
      targetId: auctionId,
      summary: auditSummary,
      createdAt: serverNow,
    };

    const responseBody: SubmitAuctionResultBody = {
      auctionId,
      slug,
      status: targetStatus,
    };

    tx.update(auctionRef, auctionUpdates);
    tx.update(privateRef, {
      reservePrice: payload.reservePrice,
      vin: privateStrings.vin,
      registrationPlate: privateStrings.registrationPlate,
      sellerPhone: privateStrings.sellerPhone,
      updatedAt: serverNow,
    });
    if (targetStatus === 'active') {
      tx.create(
        snapshotRef,
        buildApprovedSnapshotDocument({
          auctionId,
          version,
          previousVersionId,
          title: payload.title,
          make: payload.make,
          model: payload.model,
          year: payload.year,
          mileageKm: payload.mileageKm,
          category: payload.category,
          fuel: payload.fuel,
          transmission: payload.transmission,
          powerHp: payload.powerHp,
          exteriorColor: payload.exteriorColor,
          location: payload.location,
          province: payload.province,
          description: payload.description,
          highlights: payload.highlights,
          coverImage,
          galleryImages: payload.galleryImages,
          youtubeVideoId: payload.youtubeVideoId,
          itvStatus: payload.itvStatus,
          mechanicalStatus: payload.mechanicalStatus,
          engineStartStatus: payload.engineStartStatus,
          drivableStatus: payload.drivableStatus,
          pickupCondition: payload.pickupCondition,
          conditionNotes: payload.conditionNotes,
          startingPrice: payload.startingPrice,
          minIncrement: payload.minIncrement,
          hasReserve: payload.hasReserve,
          sellerId: actor.uid,
          sellerDeclarationAccepted: true,
          sellerDeclarationUserId: actor.uid,
          approvedBy: actor.uid,
          approvedByName: activeUser.displayName,
          approvedAt: serverNow,
        })
      );
    }
    tx.create(auditLogRef, auditLogDoc);
    if (idemTarget) {
      writeIdempotencyRecord(tx, idemTarget.ref, {
        keyHash: idemTarget.keyHash,
        actorUid: actor.uid,
        operation: 'update_submit',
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
