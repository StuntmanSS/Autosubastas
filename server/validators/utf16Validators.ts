import { Timestamp } from 'firebase-admin/firestore';

export const BOOTSTRAPPED_OWNER_ADMIN_EMAIL = 'stuntmanparts@gmail.com';

export const SYNTHETIC_SELLER_IDS = new Set<string>(['house_autosubastas', 'demo_catalog_dev']);

export const VALID_CATEGORIES = new Set<string>([
  'clasico',
  'deportivo',
  'coleccion',
  'segunda_mano',
  'todoterreno',
  'moto',
]);

export const VALID_ITV_STATUSES = new Set<string>([
  'en_vigor',
  'caducada',
  'sin_itv',
  'desconocido',
]);

export const VALID_MECHANICAL_STATUSES = new Set<string>([
  'funciona_correctamente',
  'averiado',
  'funciona_con_averias',
  'desconocido',
]);

export const VALID_ENGINE_START_STATUSES = new Set<string>([
  'arranca',
  'no_arranca',
  'no_comprobado',
]);

export const VALID_DRIVABLE_STATUSES = new Set<string>([
  'se_desplaza',
  'no_se_desplaza',
  'no_comprobado',
]);

export const VALID_PICKUP_CONDITIONS = new Set<string>([
  'comprador',
  'entrega_vendedor',
  'acordar',
]);

export const VALID_ACCOUNT_TYPES = new Set<string>(['standard', 'pro']);

export const ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
export const SLUG_REGEX = /^[a-z0-9-]{3,140}$/;
export const YOUTUBE_ID_REGEX = /^$|^[a-zA-Z0-9_-]{11}$/;
export const IMAGE_URL_REGEX =
  /^(https:\/\/[a-zA-Z0-9._\-/:%?=&+~#@!,]{1,992}|media:\/\/[a-zA-Z0-9_\-]{1,992})$/;
export const ADMIN_GRANT_AUDIT_LOG_REGEX = /^log_adm_grant_[a-zA-Z0-9_-]+$/;
export const IDEMPOTENCY_KEY_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export const REQUIRED_USER_KEYS = [
  'uid',
  'email',
  'displayName',
  'role',
  'accountType',
  'status',
  'createdAt',
  'updatedAt',
] as const;

export const ALLOWED_USER_KEYS = new Set<string>([
  'uid',
  'email',
  'displayName',
  'photoURL',
  'phone',
  'city',
  'province',
  'role',
  'accountType',
  'status',
  'suspendedReason',
  'lastAdminAuditLogId',
  'createdAt',
  'updatedAt',
]);

export const REQUIRED_ADMIN_KEYS = [
  'uid',
  'email',
  'grantedBy',
  'auditLogId',
  'createdAt',
] as const;

export const ALLOWED_ADMIN_KEYS = new Set<string>(REQUIRED_ADMIN_KEYS);

export const REQUIRED_PRIVATE_DETAILS_KEYS = [
  'auctionId',
  'sellerId',
  'reservePrice',
  'sellerEmail',
  'createdAt',
  'updatedAt',
] as const;

export const ALLOWED_PRIVATE_DETAILS_KEYS = new Set<string>([
  'auctionId',
  'sellerId',
  'reservePrice',
  'vin',
  'registrationPlate',
  'sellerPhone',
  'sellerEmail',
  'moderationNotes',
  'createdAt',
  'updatedAt',
]);

export const ALLOWED_AUCTION_KEYS = new Set<string>([
  'id',
  'slug',
  'title',
  'make',
  'model',
  'year',
  'mileageKm',
  'category',
  'fuel',
  'transmission',
  'powerHp',
  'exteriorColor',
  'location',
  'province',
  'description',
  'highlights',
  'coverImage',
  'galleryImages',
  'youtubeVideoId',
  'itvStatus',
  'mechanicalStatus',
  'engineStartStatus',
  'drivableStatus',
  'pickupCondition',
  'conditionNotes',
  'sellerDeclarationAccepted',
  'sellerDeclarationUserId',
  'sellerDeclarationAt',
  'version',
  'previousVersionId',
  'sellerId',
  'sellerName',
  'startingPrice',
  'minIncrement',
  'currentBid',
  'bidCount',
  'highestBidderId',
  'highestBidderName',
  'lastBidId',
  'hasReserve',
  'reserveMet',
  'status',
  'featured',
  'promoted',
  'cancelReason',
  'startsAt',
  'endsAt',
  'maxEndsAt',
  'createdAt',
  'updatedAt',
]);

/** Límites UTF-16 exactos sincronizados 1:1 con firestore.rules (sin reducir ni endurecer). */
export const SERVER_LIMITS = {
  USER_EMAIL_MIN: 3,
  USER_EMAIL_MAX: 160,
  USER_DISPLAY_NAME_MIN: 2,
  USER_DISPLAY_NAME_MAX: 80,
  USER_PHOTO_URL_MAX: 500,
  USER_PHONE_MAX: 30,
  USER_CITY_MAX: 80,
  // En firestore.rules L321 /users/{uid}.province admite hasta 80 UTF-16 (distinto de /auctions.province que es 2..60).
  USER_PROVINCE_MAX: 80,
  USER_SUSPENDED_REASON_MAX: 300,
  USER_LAST_ADMIN_AUDIT_LOG_MAX: 128,

  AUCTION_SELLER_NAME_MIN: 2,
  AUCTION_SELLER_NAME_MAX: 80,
  AUCTION_TITLE_MIN: 5,
  AUCTION_TITLE_MAX: 120,
  AUCTION_MAKE_MIN: 2,
  AUCTION_MAKE_MAX: 50,
  AUCTION_MODEL_MIN: 1,
  AUCTION_MODEL_MAX: 60,
  AUCTION_FUEL_MIN: 2,
  AUCTION_FUEL_MAX: 40,
  AUCTION_TRANSMISSION_MIN: 2,
  AUCTION_TRANSMISSION_MAX: 40,
  AUCTION_EXTERIOR_COLOR_MIN: 2,
  AUCTION_EXTERIOR_COLOR_MAX: 40,
  AUCTION_LOCATION_MIN: 2,
  AUCTION_LOCATION_MAX: 80,
  AUCTION_PROVINCE_MIN: 2,
  AUCTION_PROVINCE_MAX: 60,
  AUCTION_DESCRIPTION_MIN: 20,
  AUCTION_DESCRIPTION_MAX: 4000,
  AUCTION_CONDITION_NOTES_MAX: 2000,
  AUCTION_HIGHLIGHTS_MAX_COUNT: 12,
  AUCTION_HIGHLIGHT_MIN: 1,
  AUCTION_HIGHLIGHT_MAX: 160,
  AUCTION_GALLERY_MIN_COUNT: 1,
  AUCTION_GALLERY_MAX_COUNT: 12,
  AUCTION_YEAR_MIN: 1900,
  AUCTION_YEAR_MAX: 2030,
  AUCTION_MILEAGE_MIN: 0,
  AUCTION_MILEAGE_MAX: 2_500_000,
  AUCTION_POWER_HP_MIN: 1,
  AUCTION_POWER_HP_MAX: 3000,
  AUCTION_STARTING_PRICE_MIN: 100,
  AUCTION_STARTING_PRICE_MAX: 20_000_000,
  AUCTION_MIN_INCREMENT_MIN: 50,
  AUCTION_MIN_INCREMENT_MAX: 50_000,
  AUCTION_VERSION_MIN: 1,
  AUCTION_VERSION_MAX: 50,
  AUCTION_DURATION_DAYS_MIN: 1,
  AUCTION_DURATION_DAYS_MAX: 30,
  ANTI_SNIPING_MAX_EXTENSION_SECONDS: 3600,

  PRIVATE_RESERVE_MAX: 50_000_000,
  PRIVATE_VIN_MAX: 32,
  PRIVATE_PLATE_MAX: 20,
  PRIVATE_PHONE_MAX: 30,
  PRIVATE_MODERATION_NOTES_MAX: 1000,

  CANCEL_REASON_MIN: 5,
  CANCEL_REASON_MAX: 500,
  AUDIT_SUMMARY_MAX: 400,
  NOTIFICATION_MESSAGE_MAX: 500,
  APPROVED_BY_NAME_MAX: 80,
} as const;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof Date) &&
    !(value instanceof Timestamp)
  );
}

/**
 * Comprueba que es una cadena Unicode bien formada (sin sustitutos UTF-16 huérfanos).
 * Su propiedad `.length` coincide exactamente con `java.lang.String.length()` usado por
 * `rules.String.size()` en Firestore Rules (unidades de código UTF-16).
 */
export function isWellFormedString(value: unknown): value is string {
  return typeof value === 'string' && value.isWellFormed();
}

export function isUtf16StringInRange(value: unknown, min: number, max: number): value is string {
  return isWellFormedString(value) && value.length >= min && value.length <= max;
}

export function isValidOptionalUtf16String(
  data: Record<string, unknown>,
  key: string,
  maxLen: number
): boolean {
  if (!(key in data)) return true;
  const value = data[key];
  return isWellFormedString(value) && value.length <= maxLen;
}

export function isValidId(value: unknown): value is string {
  return isWellFormedString(value) && ID_REGEX.test(value);
}

export function isValidSlug(value: unknown): value is string {
  return isWellFormedString(value) && SLUG_REGEX.test(value);
}

export function isValidYouTubeVideoId(value: unknown): value is string {
  return isWellFormedString(value) && YOUTUBE_ID_REGEX.test(value);
}

export function isValidImageUrl(value: unknown): value is string {
  return isWellFormedString(value) && IMAGE_URL_REGEX.test(value);
}

export function isValidIdempotencyKey(value: unknown): value is string {
  return isWellFormedString(value) && IDEMPOTENCY_KEY_REGEX.test(value);
}

export function isSafeIntegerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

export function isFiniteNumberInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

export function isFirestoreTimestamp(value: unknown): value is Timestamp {
  return (
    value instanceof Timestamp &&
    Number.isFinite(value.seconds) &&
    Number.isFinite(value.nanoseconds)
  );
}

export function hasOnlyAllowedKeys(
  data: Record<string, unknown>,
  allowedKeys: ReadonlySet<string>
): boolean {
  return Object.keys(data).every((key) => allowedKeys.has(key));
}

export function hasAllRequiredKeys(
  data: Record<string, unknown>,
  requiredKeys: readonly string[]
): boolean {
  return requiredKeys.every((key) => Object.prototype.hasOwnProperty.call(data, key));
}

export function validateHighlightsList(value: unknown): string | null {
  if (!Array.isArray(value)) {
    return 'El campo highlights debe ser una lista de cadenas.';
  }
  if (value.length > SERVER_LIMITS.AUCTION_HIGHLIGHTS_MAX_COUNT) {
    return `El campo highlights admite como máximo ${SERVER_LIMITS.AUCTION_HIGHLIGHTS_MAX_COUNT} elementos.`;
  }
  for (let i = 0; i < value.length; i += 1) {
    const item = value[i];
    if (
      !isUtf16StringInRange(
        item,
        SERVER_LIMITS.AUCTION_HIGHLIGHT_MIN,
        SERVER_LIMITS.AUCTION_HIGHLIGHT_MAX
      )
    ) {
      return `El elemento highlights[${i}] debe ser una cadena válida de 1 a ${SERVER_LIMITS.AUCTION_HIGHLIGHT_MAX} unidades UTF-16.`;
    }
  }
  return null;
}

export function validateGalleryImagesList(value: unknown): string | null {
  if (!Array.isArray(value)) {
    return 'El campo galleryImages debe ser una lista de URLs válidas.';
  }
  if (
    value.length < SERVER_LIMITS.AUCTION_GALLERY_MIN_COUNT ||
    value.length > SERVER_LIMITS.AUCTION_GALLERY_MAX_COUNT
  ) {
    return `El campo galleryImages debe contener entre ${SERVER_LIMITS.AUCTION_GALLERY_MIN_COUNT} y ${SERVER_LIMITS.AUCTION_GALLERY_MAX_COUNT} fotografías.`;
  }
  for (let i = 0; i < value.length; i += 1) {
    if (!isValidImageUrl(value[i])) {
      return `La fotografía galleryImages[${i}] debe usar una URL https:// o media:// válida (máx. 1000 caracteres).`;
    }
  }
  return null;
}

/**
 * Recorta de forma segura cadenas derivadas internamente por el servidor (p. ej. summary de auditoría
 * o mensaje de notificación) respetando exactamente el límite UTF-16 sin partir jamás un par sustituto.
 */
export function sliceUtf16Safe(input: string, maxUtf16Units: number): string {
  if (maxUtf16Units <= 0) return '';
  const wellFormed = input.isWellFormed() ? input : input.toWellFormed();
  if (wellFormed.length <= maxUtf16Units) return wellFormed;

  let acc = '';
  for (const cp of wellFormed) {
    if (acc.length + cp.length > maxUtf16Units) break;
    acc += cp;
  }
  return acc;
}

/**
 * Equivalente seguro a formatPublicBidderName (src/lib/format.ts) que jamás parte pares sustitutos UTF-16.
 */
export function formatPublicSellerNameSafe(displayName: string): string {
  const clean = (displayName.isWellFormed() ? displayName : displayName.toWellFormed()).trim();
  if (!clean) return 'Vendedor verificado';
  const parts = clean.split(/\s+/);
  if (parts.length === 1) {
    const first = sliceUtf16Safe(parts[0], 24);
    return first.length >= 2 ? first : 'Vendedor verificado';
  }
  const first = sliceUtf16Safe(parts[0], 20);
  const secondInitial = Array.from(parts[1])[0] || '';
  const formatted = secondInitial ? `${first} ${secondInitial.toUpperCase()}.` : first;
  const bounded = sliceUtf16Safe(formatted, SERVER_LIMITS.AUCTION_SELLER_NAME_MAX);
  return bounded.length >= SERVER_LIMITS.AUCTION_SELLER_NAME_MIN ? bounded : 'Vendedor verificado';
}

export function generateServerSlug(
  make: string,
  model: string,
  year: number,
  suffix: string
): string {
  const raw = `${year}-${make}-${model}-${suffix}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const bounded = raw.slice(0, 130).replace(/-+$/g, '');
  if (isValidSlug(bounded)) return bounded;
  const fallbackSuffix = suffix.toLowerCase().replace(/[^a-z0-9]/g, '') || 'lote';
  return `lot-${year}-${fallbackSuffix}`.slice(0, 130);
}
