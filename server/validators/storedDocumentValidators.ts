import type { DocumentSnapshot, Timestamp } from 'firebase-admin/firestore';
import {
  ADMIN_GRANT_AUDIT_LOG_REGEX,
  ALLOWED_ADMIN_KEYS,
  ALLOWED_AUCTION_KEYS,
  ALLOWED_PRIVATE_DETAILS_KEYS,
  ALLOWED_USER_KEYS,
  REQUIRED_ADMIN_KEYS,
  REQUIRED_PRIVATE_DETAILS_KEYS,
  REQUIRED_USER_KEYS,
  SERVER_LIMITS,
  SYNTHETIC_SELLER_IDS,
  VALID_ACCOUNT_TYPES,
  VALID_CATEGORIES,
  VALID_DRIVABLE_STATUSES,
  VALID_ENGINE_START_STATUSES,
  VALID_ITV_STATUSES,
  VALID_MECHANICAL_STATUSES,
  VALID_PICKUP_CONDITIONS,
  hasAllRequiredKeys,
  hasOnlyAllowedKeys,
  isFiniteNumberInRange,
  isFirestoreTimestamp,
  isRecord,
  isSafeIntegerInRange,
  isUtf16StringInRange,
  isValidId,
  isValidOptionalUtf16String,
  isValidSlug,
  isValidYouTubeVideoId,
  validateGalleryImagesList,
  validateHighlightsList,
} from './utf16Validators.ts';

export interface ValidatedActiveUserDoc {
  uid: string;
  email: string;
  displayName: string;
  role: 'user';
  accountType: 'standard' | 'pro';
  status: 'active';
  createdAt: Timestamp;
  updatedAt: Timestamp;
  photoURL?: string;
  phone?: string;
  city?: string;
  province?: string;
  suspendedReason?: string;
  lastAdminAuditLogId?: string;
}

export interface ValidatedAdminDoc {
  uid: string;
  email: string;
  grantedBy: string;
  auditLogId: string;
  createdAt: Timestamp;
}

export interface ValidationOutcome<T = void> {
  ok: boolean;
  reason?: string;
  value?: T;
}

/**
 * Validación completa del documento `/users/{uid}` en servidor (ADV-06):
 * - 8 claves obligatorias + `keys().hasOnly(14)` exactas
 * - Identidad, estado `active`, rol `user`, `accountType in ['standard', 'pro']`, timestamps
 * - Validación de los 6 campos opcionales cuando estén presentes (incluido `province <= 80` según firestore.rules L321)
 */
export function isValidActiveUserDocServer(
  data: unknown,
  expectedUid: string
): ValidationOutcome<ValidatedActiveUserDoc> {
  if (!isRecord(data)) {
    return { ok: false, reason: 'El perfil de usuario no es un documento válido.' };
  }
  if (!hasAllRequiredKeys(data, REQUIRED_USER_KEYS)) {
    return { ok: false, reason: 'El perfil de usuario omite campos obligatorios.' };
  }
  if (!hasOnlyAllowedKeys(data, ALLOWED_USER_KEYS)) {
    return { ok: false, reason: 'El perfil de usuario contiene campos no permitidos.' };
  }
  if (!isValidId(data.uid) || data.uid !== expectedUid) {
    return { ok: false, reason: 'El UID del perfil de usuario no coincide con la sesión.' };
  }
  if (data.status !== 'active') {
    return { ok: false, reason: 'La cuenta de usuario no está activa.' };
  }
  if (data.role !== 'user') {
    return { ok: false, reason: 'El rol almacenado en el perfil de usuario no es válido.' };
  }
  if (typeof data.accountType !== 'string' || !VALID_ACCOUNT_TYPES.has(data.accountType)) {
    return { ok: false, reason: 'El tipo de cuenta del perfil de usuario no es válido.' };
  }
  if (
    !isUtf16StringInRange(data.email, SERVER_LIMITS.USER_EMAIL_MIN, SERVER_LIMITS.USER_EMAIL_MAX)
  ) {
    return { ok: false, reason: 'El correo del perfil de usuario no cumple el formato permitido.' };
  }
  if (
    !isUtf16StringInRange(
      data.displayName,
      SERVER_LIMITS.USER_DISPLAY_NAME_MIN,
      SERVER_LIMITS.USER_DISPLAY_NAME_MAX
    )
  ) {
    return { ok: false, reason: 'El nombre visible del perfil de usuario no es válido.' };
  }
  if (!isFirestoreTimestamp(data.createdAt) || !isFirestoreTimestamp(data.updatedAt)) {
    return { ok: false, reason: 'Las marcas temporales del perfil de usuario no son válidas.' };
  }

  // Validación estricta de los 6 campos opcionales cuando estén presentes
  if (!isValidOptionalUtf16String(data, 'photoURL', SERVER_LIMITS.USER_PHOTO_URL_MAX)) {
    return { ok: false, reason: 'El campo opcional photoURL del perfil de usuario no es válido.' };
  }
  if (!isValidOptionalUtf16String(data, 'phone', SERVER_LIMITS.USER_PHONE_MAX)) {
    return { ok: false, reason: 'El campo opcional phone del perfil de usuario no es válido.' };
  }
  if (!isValidOptionalUtf16String(data, 'city', SERVER_LIMITS.USER_CITY_MAX)) {
    return { ok: false, reason: 'El campo opcional city del perfil de usuario no es válido.' };
  }
  if (!isValidOptionalUtf16String(data, 'province', SERVER_LIMITS.USER_PROVINCE_MAX)) {
    return { ok: false, reason: 'El campo opcional province del perfil de usuario no es válido.' };
  }
  if (
    !isValidOptionalUtf16String(data, 'suspendedReason', SERVER_LIMITS.USER_SUSPENDED_REASON_MAX)
  ) {
    return {
      ok: false,
      reason: 'El campo opcional suspendedReason del perfil de usuario no es válido.',
    };
  }
  if (
    !isValidOptionalUtf16String(
      data,
      'lastAdminAuditLogId',
      SERVER_LIMITS.USER_LAST_ADMIN_AUDIT_LOG_MAX
    )
  ) {
    return {
      ok: false,
      reason: 'El campo opcional lastAdminAuditLogId del perfil de usuario no es válido.',
    };
  }

  return { ok: true, value: data as unknown as ValidatedActiveUserDoc };
}

/**
 * Validación real del documento `/admins/{uid}` para administradores delegados:
 * Reproduce exactamente `isValidAdminRecord` (`firestore.rules` L344–354) y las invariantes de
 * `match /admins/{userId}` (L1052–1062):
 * - Exactamente 5 claves (`uid`, `email`, `grantedBy`, `auditLogId`, `createdAt`) sin claves extra
 * - `uid === expectedUid` con formato ID válido
 * - `email` válido (3..160 UTF-16) coherente con `/users/{uid}` y con el token autenticado
 * - `grantedBy` válido y `grantedBy !== expectedUid` (impide auto-concesión)
 * - `auditLogId` válido con patrón `^log_adm_grant_[a-zA-Z0-9_-]+$`
 * - `createdAt` Timestamp válido
 */
export function isValidAdminDocServer(
  data: unknown,
  expectedUid: string,
  activeUserDoc: ValidatedActiveUserDoc,
  actorEmail: string
): ValidationOutcome<ValidatedAdminDoc> {
  if (!isRecord(data)) {
    return { ok: false, reason: 'El registro de administrador delegado no es válido.' };
  }
  if (!hasAllRequiredKeys(data, REQUIRED_ADMIN_KEYS)) {
    return { ok: false, reason: 'El registro de administrador delegado está incompleto.' };
  }
  if (!hasOnlyAllowedKeys(data, ALLOWED_ADMIN_KEYS)) {
    return {
      ok: false,
      reason: 'El registro de administrador delegado contiene campos adicionales no permitidos.',
    };
  }
  if (!isValidId(data.uid) || data.uid !== expectedUid) {
    return { ok: false, reason: 'El UID del registro de administrador no coincide con el usuario.' };
  }
  if (
    !isUtf16StringInRange(data.email, SERVER_LIMITS.USER_EMAIL_MIN, SERVER_LIMITS.USER_EMAIL_MAX)
  ) {
    return { ok: false, reason: 'El correo del registro de administrador no es válido.' };
  }
  const normalizedAdminEmail = data.email.toLowerCase();
  if (
    normalizedAdminEmail !== activeUserDoc.email.toLowerCase() ||
    normalizedAdminEmail !== actorEmail.toLowerCase()
  ) {
    return {
      ok: false,
      reason: 'El correo del registro de administrador no coincide con la cuenta autenticada.',
    };
  }
  if (!isValidId(data.grantedBy) || data.grantedBy === expectedUid) {
    return {
      ok: false,
      reason: 'El otorgante del registro de administrador no es válido o es auto-asignado.',
    };
  }
  if (!isValidId(data.auditLogId) || !ADMIN_GRANT_AUDIT_LOG_REGEX.test(data.auditLogId)) {
    return {
      ok: false,
      reason: 'El identificador auditLogId del registro de administrador no cumple el formato exigido.',
    };
  }
  if (!isFirestoreTimestamp(data.createdAt)) {
    return {
      ok: false,
      reason: 'La fecha createdAt del registro de administrador no es un Timestamp válido.',
    };
  }

  return { ok: true, value: data as unknown as ValidatedAdminDoc };
}

/**
 * Reproduce exactamente `isValidAuctionPrivateDetails` (`firestore.rules` L749–766)
 * más la coherencia `hasReserve` <-> `reservePrice` (ADV-02 y ADV-07).
 */
export function validateStoredPrivateDetails(
  data: unknown,
  expectedAuctionId: string,
  expectedSellerId: string,
  expectedHasReserve: boolean
): ValidationOutcome {
  if (!isRecord(data)) {
    return { ok: false, reason: 'El documento /private/details no es válido.' };
  }
  if (!hasAllRequiredKeys(data, REQUIRED_PRIVATE_DETAILS_KEYS)) {
    return { ok: false, reason: 'El documento /private/details omite campos obligatorios.' };
  }
  if (!hasOnlyAllowedKeys(data, ALLOWED_PRIVATE_DETAILS_KEYS)) {
    return { ok: false, reason: 'El documento /private/details contiene claves no permitidas.' };
  }
  if (!isValidId(data.auctionId) || data.auctionId !== expectedAuctionId) {
    return { ok: false, reason: 'El campo auctionId de /private/details no coincide.' };
  }
  if (!isValidId(data.sellerId) || data.sellerId !== expectedSellerId) {
    return { ok: false, reason: 'El campo sellerId de /private/details no coincide.' };
  }
  if (!isFiniteNumberInRange(data.reservePrice, 0, SERVER_LIMITS.PRIVATE_RESERVE_MAX)) {
    return { ok: false, reason: 'El precio de reserva de /private/details está fuera de rango.' };
  }
  if (expectedHasReserve && data.reservePrice <= 0) {
    return {
      ok: false,
      reason: 'Incoherencia en /private/details: hasReserve es true pero reservePrice <= 0.',
    };
  }
  if (!expectedHasReserve && data.reservePrice !== 0) {
    return {
      ok: false,
      reason: 'Incoherencia en /private/details: hasReserve es false pero reservePrice != 0.',
    };
  }
  if (
    !isUtf16StringInRange(
      data.sellerEmail,
      SERVER_LIMITS.USER_EMAIL_MIN,
      SERVER_LIMITS.USER_EMAIL_MAX
    )
  ) {
    return { ok: false, reason: 'El campo sellerEmail de /private/details no es válido.' };
  }
  if (!isValidOptionalUtf16String(data, 'vin', SERVER_LIMITS.PRIVATE_VIN_MAX)) {
    return { ok: false, reason: 'El campo opcional vin de /private/details supera el límite.' };
  }
  if (!isValidOptionalUtf16String(data, 'registrationPlate', SERVER_LIMITS.PRIVATE_PLATE_MAX)) {
    return {
      ok: false,
      reason: 'El campo opcional registrationPlate de /private/details supera el límite.',
    };
  }
  if (!isValidOptionalUtf16String(data, 'sellerPhone', SERVER_LIMITS.PRIVATE_PHONE_MAX)) {
    return {
      ok: false,
      reason: 'El campo opcional sellerPhone de /private/details supera el límite.',
    };
  }
  if (
    !isValidOptionalUtf16String(
      data,
      'moderationNotes',
      SERVER_LIMITS.PRIVATE_MODERATION_NOTES_MAX
    )
  ) {
    return {
      ok: false,
      reason: 'El campo opcional moderationNotes de /private/details supera el límite.',
    };
  }
  if (!isFirestoreTimestamp(data.createdAt) || !isFirestoreTimestamp(data.updatedAt)) {
    return {
      ok: false,
      reason: 'Las marcas temporales de /private/details no son Timestamp válidos.',
    };
  }

  return { ok: true };
}

export function validateInitialAuctionBidState(data: Record<string, unknown>): ValidationOutcome {
  if (
    !isSafeIntegerInRange(data.bidCount, 0, 0) ||
    data.currentBid !== 0 ||
    data.highestBidderId !== '' ||
    data.highestBidderName !== '' ||
    data.lastBidId !== '' ||
    data.reserveMet !== false ||
    data.featured !== false ||
    data.promoted !== false
  ) {
    return {
      ok: false,
      reason: 'El estado inicial de pujas y banderas de la subasta no se encuentra íntegro en cero.',
    };
  }
  return { ok: true };
}

export function validateStoredAuctionEditableFields(
  data: Record<string, unknown>
): ValidationOutcome {
  if (!isValidSlug(data.slug)) {
    return { ok: false, reason: 'El slug de la subasta no es válido.' };
  }
  if (!isValidId(data.sellerId) || SYNTHETIC_SELLER_IDS.has(data.sellerId)) {
    return { ok: false, reason: 'El sellerId de la subasta no es válido o es sintético.' };
  }
  if (
    !isUtf16StringInRange(
      data.sellerName,
      SERVER_LIMITS.AUCTION_SELLER_NAME_MIN,
      SERVER_LIMITS.AUCTION_SELLER_NAME_MAX
    )
  ) {
    return { ok: false, reason: 'El sellerName de la subasta no es válido.' };
  }
  if (!isValidYouTubeVideoId(data.youtubeVideoId)) {
    return { ok: false, reason: 'El youtubeVideoId de la subasta no es válido.' };
  }
  if (
    !isUtf16StringInRange(
      data.title,
      SERVER_LIMITS.AUCTION_TITLE_MIN,
      SERVER_LIMITS.AUCTION_TITLE_MAX
    )
  ) {
    return { ok: false, reason: 'El título de la subasta no cumple la longitud UTF-16 exigida.' };
  }
  if (
    !isUtf16StringInRange(data.make, SERVER_LIMITS.AUCTION_MAKE_MIN, SERVER_LIMITS.AUCTION_MAKE_MAX)
  ) {
    return { ok: false, reason: 'La marca del vehículo no cumple la longitud UTF-16 exigida.' };
  }
  if (
    !isUtf16StringInRange(
      data.model,
      SERVER_LIMITS.AUCTION_MODEL_MIN,
      SERVER_LIMITS.AUCTION_MODEL_MAX
    )
  ) {
    return { ok: false, reason: 'El modelo del vehículo no cumple la longitud UTF-16 exigida.' };
  }
  if (
    !isUtf16StringInRange(data.fuel, SERVER_LIMITS.AUCTION_FUEL_MIN, SERVER_LIMITS.AUCTION_FUEL_MAX)
  ) {
    return { ok: false, reason: 'El combustible no cumple la longitud UTF-16 exigida.' };
  }
  if (
    !isUtf16StringInRange(
      data.transmission,
      SERVER_LIMITS.AUCTION_TRANSMISSION_MIN,
      SERVER_LIMITS.AUCTION_TRANSMISSION_MAX
    )
  ) {
    return { ok: false, reason: 'La transmisión no cumple la longitud UTF-16 exigida.' };
  }
  if (
    !isUtf16StringInRange(
      data.exteriorColor,
      SERVER_LIMITS.AUCTION_EXTERIOR_COLOR_MIN,
      SERVER_LIMITS.AUCTION_EXTERIOR_COLOR_MAX
    )
  ) {
    return { ok: false, reason: 'El color exterior no cumple la longitud UTF-16 exigida.' };
  }
  if (
    !isUtf16StringInRange(
      data.location,
      SERVER_LIMITS.AUCTION_LOCATION_MIN,
      SERVER_LIMITS.AUCTION_LOCATION_MAX
    )
  ) {
    return { ok: false, reason: 'La localidad no cumple la longitud UTF-16 exigida.' };
  }
  if (
    !isUtf16StringInRange(
      data.province,
      SERVER_LIMITS.AUCTION_PROVINCE_MIN,
      SERVER_LIMITS.AUCTION_PROVINCE_MAX
    )
  ) {
    return { ok: false, reason: 'La provincia no cumple la longitud UTF-16 exigida.' };
  }
  if (
    !isSafeIntegerInRange(data.year, SERVER_LIMITS.AUCTION_YEAR_MIN, SERVER_LIMITS.AUCTION_YEAR_MAX)
  ) {
    return { ok: false, reason: 'El año del vehículo está fuera de rango.' };
  }
  if (
    !isSafeIntegerInRange(
      data.mileageKm,
      SERVER_LIMITS.AUCTION_MILEAGE_MIN,
      SERVER_LIMITS.AUCTION_MILEAGE_MAX
    )
  ) {
    return { ok: false, reason: 'El kilometraje del vehículo está fuera de rango.' };
  }
  if (
    !isSafeIntegerInRange(
      data.powerHp,
      SERVER_LIMITS.AUCTION_POWER_HP_MIN,
      SERVER_LIMITS.AUCTION_POWER_HP_MAX
    )
  ) {
    return { ok: false, reason: 'La potencia (CV) del vehículo está fuera de rango.' };
  }
  if (
    !isUtf16StringInRange(
      data.description,
      SERVER_LIMITS.AUCTION_DESCRIPTION_MIN,
      SERVER_LIMITS.AUCTION_DESCRIPTION_MAX
    )
  ) {
    return { ok: false, reason: 'La descripción no cumple los límites UTF-16 (20..4000).' };
  }

  const hlErr = validateHighlightsList(data.highlights);
  if (hlErr) return { ok: false, reason: hlErr };

  const galErr = validateGalleryImagesList(data.galleryImages);
  if (galErr) return { ok: false, reason: galErr };

  if (data.coverImage !== (data.galleryImages as string[])[0]) {
    return { ok: false, reason: 'coverImage debe coincidir exactamente con galleryImages[0].' };
  }
  if (typeof data.category !== 'string' || !VALID_CATEGORIES.has(data.category)) {
    return { ok: false, reason: 'La categoría del vehículo no es válida.' };
  }
  if (typeof data.itvStatus !== 'string' || !VALID_ITV_STATUSES.has(data.itvStatus)) {
    return { ok: false, reason: 'El estado de ITV no es válido.' };
  }
  if (
    typeof data.mechanicalStatus !== 'string' ||
    !VALID_MECHANICAL_STATUSES.has(data.mechanicalStatus)
  ) {
    return { ok: false, reason: 'El estado mecánico no es válido.' };
  }
  if (
    typeof data.engineStartStatus !== 'string' ||
    !VALID_ENGINE_START_STATUSES.has(data.engineStartStatus)
  ) {
    return { ok: false, reason: 'El estado de arranque del motor no es válido.' };
  }
  if (
    typeof data.drivableStatus !== 'string' ||
    !VALID_DRIVABLE_STATUSES.has(data.drivableStatus)
  ) {
    return { ok: false, reason: 'El estado de desplazamiento no es válido.' };
  }
  if (
    typeof data.pickupCondition !== 'string' ||
    !VALID_PICKUP_CONDITIONS.has(data.pickupCondition)
  ) {
    return { ok: false, reason: 'Las condiciones de recogida no son válidas.' };
  }
  if (!isUtf16StringInRange(data.conditionNotes, 0, SERVER_LIMITS.AUCTION_CONDITION_NOTES_MAX)) {
    return { ok: false, reason: 'Las notas de estado superan el límite UTF-16 (2000).' };
  }
  if (
    !isFiniteNumberInRange(
      data.startingPrice,
      SERVER_LIMITS.AUCTION_STARTING_PRICE_MIN,
      SERVER_LIMITS.AUCTION_STARTING_PRICE_MAX
    )
  ) {
    return { ok: false, reason: 'El precio de salida está fuera del rango permitido.' };
  }
  if (
    !isFiniteNumberInRange(
      data.minIncrement,
      SERVER_LIMITS.AUCTION_MIN_INCREMENT_MIN,
      SERVER_LIMITS.AUCTION_MIN_INCREMENT_MAX
    )
  ) {
    return { ok: false, reason: 'El incremento mínimo está fuera del rango permitido.' };
  }
  if (typeof data.hasReserve !== 'boolean') {
    return { ok: false, reason: 'El campo hasReserve debe ser booleano.' };
  }

  return { ok: true };
}

/**
 * Reproduce `isValidVersionLink(data, expectedSellerId)` (`firestore.rules` L190–211).
 */
export function validateVersionLink(
  version: unknown,
  previousVersionId: unknown,
  expectedSellerId: string,
  prevSnap: DocumentSnapshot | null
): ValidationOutcome {
  if (
    !isSafeIntegerInRange(
      version,
      SERVER_LIMITS.AUCTION_VERSION_MIN,
      SERVER_LIMITS.AUCTION_VERSION_MAX
    )
  ) {
    return { ok: false, reason: 'La versión de la subasta debe ser un entero entre 1 y 50.' };
  }
  if (version === 1) {
    if (previousVersionId !== '') {
      return { ok: false, reason: 'Una subasta versión 1 debe tener previousVersionId vacío.' };
    }
    return { ok: true };
  }
  if (!isValidId(previousVersionId)) {
    return {
      ok: false,
      reason: 'Una subasta v2+ debe referenciar un previousVersionId válido.',
    };
  }
  if (!prevSnap || !prevSnap.exists) {
    return {
      ok: false,
      reason: 'La versión previa referenciada por previousVersionId no existe.',
    };
  }
  const prev = prevSnap.data();
  if (!isRecord(prev)) {
    return { ok: false, reason: 'La versión previa almacenada no es válida.' };
  }
  if (
    prev.sellerId !== expectedSellerId ||
    prev.status !== 'rejected' ||
    !isSafeIntegerInRange(prev.version, 1, SERVER_LIMITS.AUCTION_VERSION_MAX - 1) ||
    version !== prev.version + 1
  ) {
    return {
      ok: false,
      reason:
        'La cadena de versiones no es válida: la versión previa debe pertenecer al mismo vendedor, estar rechazada y ser exactamente version - 1.',
    };
  }
  return { ok: true };
}

/**
 * Validación integral de una subasta `pending_review` antes de su aprobación (Acción 1a / ADV-02).
 */
export function validateStoredAuctionForApproval(
  data: unknown,
  auctionId: string,
  prevSnap: DocumentSnapshot | null
): ValidationOutcome {
  if (!isRecord(data)) {
    return { ok: false, reason: 'El documento de subasta no es válido.' };
  }
  if (!hasOnlyAllowedKeys(data, ALLOWED_AUCTION_KEYS)) {
    return { ok: false, reason: 'La subasta contiene claves no permitidas.' };
  }
  if (data.id !== auctionId) {
    return { ok: false, reason: 'El identificador interno de la subasta no coincide con la ruta.' };
  }
  if ('cancelReason' in data) {
    return { ok: false, reason: 'Una subasta pendiente de aprobación no puede tener cancelReason.' };
  }
  if ('maxEndsAt' in data) {
    return { ok: false, reason: 'Una subasta pendiente de aprobación no debe tener maxEndsAt previo.' };
  }
  if (!isFirestoreTimestamp(data.createdAt)) {
    return { ok: false, reason: 'El campo createdAt de la subasta no es un Timestamp válido.' };
  }
  if (
    data.sellerDeclarationAccepted !== true ||
    data.sellerDeclarationUserId !== data.sellerId ||
    !isFirestoreTimestamp(data.sellerDeclarationAt)
  ) {
    return {
      ok: false,
      reason: 'La declaración de veracidad del vendedor en la subasta está incompleta o corrupta.',
    };
  }

  const bidState = validateInitialAuctionBidState(data);
  if (!bidState.ok) return bidState;

  const editable = validateStoredAuctionEditableFields(data);
  if (!editable.ok) return editable;

  const versionCheck = validateVersionLink(
    data.version,
    data.previousVersionId,
    data.sellerId as string,
    prevSnap
  );
  if (!versionCheck.ok) return versionCheck;

  return { ok: true };
}

/**
 * Validación integral de un borrador existente antes de editarlo (`4a`) o enviarlo (`4b`) (ADV-05).
 * Valida y preserva `sellerName` sin regenerarlo a partir del perfil actual del usuario.
 */
export function validateStoredDraftIntegrity(
  data: unknown,
  auctionId: string,
  expectedSellerId: string,
  prevSnap: DocumentSnapshot | null
): ValidationOutcome {
  if (!isRecord(data)) {
    return { ok: false, reason: 'El borrador almacenado no es un documento válido.' };
  }
  if (!hasOnlyAllowedKeys(data, ALLOWED_AUCTION_KEYS)) {
    return { ok: false, reason: 'El borrador contiene claves no permitidas.' };
  }
  if (data.id !== auctionId || !isValidSlug(data.slug)) {
    return { ok: false, reason: 'La identidad del borrador (id/slug) no es válida.' };
  }
  if (
    !isValidId(data.sellerId) ||
    SYNTHETIC_SELLER_IDS.has(data.sellerId) ||
    data.sellerId !== expectedSellerId
  ) {
    return { ok: false, reason: 'Solo el vendedor propietario real puede modificar este borrador.' };
  }
  if (
    !isUtf16StringInRange(
      data.sellerName,
      SERVER_LIMITS.AUCTION_SELLER_NAME_MIN,
      SERVER_LIMITS.AUCTION_SELLER_NAME_MAX
    )
  ) {
    return {
      ok: false,
      reason: 'El campo sellerName del borrador almacenado está ausente o corrupto.',
    };
  }
  if (data.status !== 'draft') {
    return { ok: false, reason: 'Este anuncio ya no está en estado borrador.' };
  }
  if (typeof data.hasReserve !== 'boolean') {
    return { ok: false, reason: 'El indicador hasReserve del borrador no es booleano.' };
  }
  if ('cancelReason' in data || 'maxEndsAt' in data || 'sellerDeclarationAt' in data) {
    return { ok: false, reason: 'El borrador contiene campos incompatibles con el estado draft.' };
  }
  if (data.sellerDeclarationAccepted !== false || data.sellerDeclarationUserId !== '') {
    return { ok: false, reason: 'El borrador tiene estado de declaración corrupto.' };
  }
  if (
    !isFirestoreTimestamp(data.createdAt) ||
    !isFirestoreTimestamp(data.updatedAt) ||
    !isFirestoreTimestamp(data.startsAt) ||
    !isFirestoreTimestamp(data.endsAt)
  ) {
    return {
      ok: false,
      reason: 'Las marcas temporales obligatorias del borrador (createdAt/updatedAt/startsAt/endsAt) no son válidas.',
    };
  }
  if (data.endsAt.toMillis() <= data.startsAt.toMillis()) {
    return {
      ok: false,
      reason: 'La ventana temporal del borrador almacenado es incoherente (endsAt <= startsAt).',
    };
  }

  const bidState = validateInitialAuctionBidState(data);
  if (!bidState.ok) return bidState;

  const versionCheck = validateVersionLink(
    data.version,
    data.previousVersionId,
    expectedSellerId,
    prevSnap
  );
  if (!versionCheck.ok) return versionCheck;

  return { ok: true };
}
