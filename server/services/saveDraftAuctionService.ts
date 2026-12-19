import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { assertActiveUserAccountFromSnap } from '../auth/resolveActorContext.ts';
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
  isUtf16StringInRange,
  isValidId,
} from '../validators/utf16Validators.ts';
import {
  computeRequestHash,
  generateServerSafeId,
  getIdempotencyDocRef,
  resolveIdempotencyReplay,
  writeIdempotencyRecord,
  type ServiceMutationResult,
} from './idempotency.ts';

export interface SaveDraftResultBody extends Record<string, unknown> {
  auctionId: string;
  slug: string;
}

export function normalizePrivateOptionalStringsStrict(payload: ValidatedVehiclePayload): {
  vin: string;
  registrationPlate: string;
  sellerPhone: string;
} {
  const vin = payload.vin.trim().toUpperCase();
  if (!isUtf16StringInRange(vin, 0, SERVER_LIMITS.PRIVATE_VIN_MAX)) {
    throw new HttpError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: `El bastidor (VIN) normalizado supera ${SERVER_LIMITS.PRIVATE_VIN_MAX} unidades UTF-16.`,
      retryable: false,
      details: { field: 'vin' },
    });
  }

  const registrationPlate = payload.registrationPlate.trim().toUpperCase();
  if (!isUtf16StringInRange(registrationPlate, 0, SERVER_LIMITS.PRIVATE_PLATE_MAX)) {
    throw new HttpError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: `La matrícula normalizada supera ${SERVER_LIMITS.PRIVATE_PLATE_MAX} unidades UTF-16.`,
      retryable: false,
      details: { field: 'registrationPlate' },
    });
  }

  const sellerPhone = payload.sellerPhone.trim();
  if (!isUtf16StringInRange(sellerPhone, 0, SERVER_LIMITS.PRIVATE_PHONE_MAX)) {
    throw new HttpError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: `El teléfono del vendedor supera ${SERVER_LIMITS.PRIVATE_PHONE_MAX} unidades UTF-16.`,
      retryable: false,
      details: { field: 'sellerPhone' },
    });
  }

  return { vin, registrationPlate, sellerPhone };
}

export async function createDraftAuction(params: {
  db: Firestore;
  actor: VerifiedAuthIdentity;
  payload: ValidatedVehiclePayload;
  idempotencyKey: string | null;
}): Promise<ServiceMutationResult<SaveDraftResultBody>> {
  const { db, actor, payload, idempotencyKey } = params;

  if (!idempotencyKey && !payload.auctionId) {
    throw new HttpError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message:
        'Para crear un borrador de forma idempotente debes enviar la cabecera Idempotency-Key o un auctionId estable.',
      retryable: false,
    });
  }

  const privateStrings = normalizePrivateOptionalStringsStrict(payload);
  const auctionId = payload.auctionId || generateServerSafeId('lot');
  const requestHash = computeRequestHash('create_draft', payload);
  const idemTarget = idempotencyKey ? getIdempotencyDocRef(db, actor.uid, idempotencyKey) : null;

  const userRef = db.collection('users').doc(actor.uid);
  const auctionRef = db.collection('auctions').doc(auctionId);
  const privateRef = auctionRef.collection('private').doc('details');
  const prevRef =
    payload.version >= 2 && isValidId(payload.previousVersionId)
      ? db.collection('auctions').doc(payload.previousVersionId)
      : null;

  return db.runTransaction(async (tx) => {
    // 1. Fase exclusiva de lecturas
    const [idemSnap, userSnap, auctionSnap, privateSnap, prevSnap] = await Promise.all([
      idemTarget ? tx.get(idemTarget.ref) : Promise.resolve(null),
      tx.get(userRef),
      tx.get(auctionRef),
      tx.get(privateRef),
      prevRef ? tx.get(prevRef) : Promise.resolve(null),
    ]);

    const serverNow = Timestamp.now();
    const idemResolution = resolveIdempotencyReplay<SaveDraftResultBody>(idemSnap, {
      actorUid: actor.uid,
      operation: 'create_draft',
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

    // 2. Validación de cuenta activa y precondiciones
    const activeUser = assertActiveUserAccountFromSnap(userSnap, actor);

    if (auctionSnap.exists) {
      throw new HttpError({
        statusCode: 409,
        code: 'AUCTION_ALREADY_EXISTS',
        message: 'Ya existe un anuncio con este identificador.',
        retryable: false,
      });
    }
    if (privateSnap.exists) {
      throw new HttpError({
        statusCode: 409,
        code: 'PRIVATE_DETAILS_ALREADY_EXISTS',
        message: 'Ya existen datos privados registrados para este identificador.',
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
        message: versionCheck.reason || 'La versión previa del borrador no es válida.',
        retryable: false,
      });
    }

    // 3. Construcción de documentos autoritativos del servidor
    const endsAt = Timestamp.fromMillis(
      serverNow.toMillis() + payload.durationDays * 24 * 3600 * 1000
    );
    const slug = generateServerSlug(
      payload.make,
      payload.model,
      payload.year,
      auctionId.slice(-5)
    );
    const sellerName = formatPublicSellerNameSafe(activeUser.displayName);

    const draftDoc = {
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
      coverImage: payload.galleryImages[0],
      galleryImages: payload.galleryImages,
      youtubeVideoId: payload.youtubeVideoId,
      itvStatus: payload.itvStatus,
      mechanicalStatus: payload.mechanicalStatus,
      engineStartStatus: payload.engineStartStatus,
      drivableStatus: payload.drivableStatus,
      pickupCondition: payload.pickupCondition,
      conditionNotes: payload.conditionNotes,
      sellerDeclarationAccepted: false,
      sellerDeclarationUserId: '',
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
      status: 'draft',
      featured: false,
      promoted: false,
      startsAt: serverNow,
      endsAt,
      createdAt: serverNow,
      updatedAt: serverNow,
    };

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

    const responseBody: SaveDraftResultBody = { auctionId, slug };

    // 4. Fase atómica de escrituras
    tx.create(auctionRef, draftDoc);
    tx.create(privateRef, privateDoc);
    if (idemTarget) {
      writeIdempotencyRecord(tx, idemTarget.ref, {
        keyHash: idemTarget.keyHash,
        actorUid: actor.uid,
        operation: 'create_draft',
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

export async function updateDraftAuction(params: {
  db: Firestore;
  actor: VerifiedAuthIdentity;
  auctionId: string;
  payload: ValidatedVehiclePayload;
  idempotencyKey: string | null;
}): Promise<ServiceMutationResult<SaveDraftResultBody>> {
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
  const requestHash = computeRequestHash('update_draft', { auctionId, payload });
  const idemTarget = idempotencyKey ? getIdempotencyDocRef(db, actor.uid, idempotencyKey) : null;

  const userRef = db.collection('users').doc(actor.uid);
  const auctionRef = db.collection('auctions').doc(auctionId);
  const privateRef = auctionRef.collection('private').doc('details');

  return db.runTransaction(async (tx) => {
    // 1. Fase exclusiva de lecturas
    const [idemSnap, userSnap, auctionSnap, privateSnap] = await Promise.all([
      idemTarget ? tx.get(idemTarget.ref) : Promise.resolve(null),
      tx.get(userRef),
      tx.get(auctionRef),
      tx.get(privateRef),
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
    const idemResolution = resolveIdempotencyReplay<SaveDraftResultBody>(idemSnap, {
      actorUid: actor.uid,
      operation: 'update_draft',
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

    // 2. Validación de cuenta, propiedad e integridad ADV-05
    assertActiveUserAccountFromSnap(userSnap, actor);

    if (!auctionSnap.exists || !isRecord(existingData)) {
      throw new HttpError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'El borrador solicitado no existe.',
        retryable: false,
      });
    }

    if (existingData.sellerId !== actor.uid) {
      throw new HttpError({
        statusCode: 403,
        code: 'FORBIDDEN',
        message: 'Solo el vendedor propietario puede editar este borrador.',
        retryable: false,
      });
    }

    if (existingData.status !== 'draft') {
      throw new HttpError({
        statusCode: 409,
        code: 'INVALID_STATE_TRANSITION',
        message: 'Este anuncio ya fue enviado a revisión y se encuentra congelado.',
        retryable: false,
      });
    }

    const draftCheck = validateStoredDraftIntegrity(existingData, auctionId, actor.uid, prevSnap);
    if (!draftCheck.ok) {
      throw new HttpError({
        statusCode: 409,
        code: 'INVALID_STATE_TRANSITION',
        message: draftCheck.reason || 'El borrador almacenado presenta incoherencias de integridad.',
        retryable: false,
      });
    }

    if (!privateSnap.exists) {
      throw new HttpError({
        statusCode: 409,
        code: 'INVALID_STATE_TRANSITION',
        message: 'El borrador carece de su documento /private/details obligatorio.',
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
          privateCheck.reason ||
          'El documento /private/details almacenado del borrador no es íntegro.',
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
        message: 'Los campos version y previousVersionId son inmutables en un borrador existente.',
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
        message: 'El borrador fue modificado por otra operación reciente. Recarga antes de guardar.',
        retryable: false,
      });
    }

    // 3. Escritura atómica (Acción 4a)
    const endsAt = Timestamp.fromMillis(
      serverNow.toMillis() + payload.durationDays * 24 * 3600 * 1000
    );
    const slug = existingData.slug as string;
    const responseBody: SaveDraftResultBody = { auctionId, slug };

    tx.update(auctionRef, {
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
      coverImage: payload.galleryImages[0],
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
      startsAt: serverNow,
      endsAt,
      updatedAt: serverNow,
    });

    tx.update(privateRef, {
      reservePrice: payload.reservePrice,
      vin: privateStrings.vin,
      registrationPlate: privateStrings.registrationPlate,
      sellerPhone: privateStrings.sellerPhone,
      updatedAt: serverNow,
    });

    if (idemTarget) {
      writeIdempotencyRecord(tx, idemTarget.ref, {
        keyHash: idemTarget.keyHash,
        actorUid: actor.uid,
        operation: 'update_draft',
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
