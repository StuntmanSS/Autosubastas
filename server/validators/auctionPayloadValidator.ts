import { HttpError } from '../errors.ts';
import {
  SERVER_LIMITS,
  VALID_CATEGORIES,
  VALID_DRIVABLE_STATUSES,
  VALID_ENGINE_START_STATUSES,
  VALID_ITV_STATUSES,
  VALID_MECHANICAL_STATUSES,
  VALID_PICKUP_CONDITIONS,
  hasOnlyAllowedKeys,
  isFiniteNumberInRange,
  isRecord,
  isSafeIntegerInRange,
  isUtf16StringInRange,
  isValidId,
  isValidYouTubeVideoId,
  validateGalleryImagesList,
  validateHighlightsList,
} from './utf16Validators.ts';

export interface ValidatedVehiclePayload {
  auctionId?: string;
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
  galleryImages: string[];
  youtubeVideoId: string;
  itvStatus: string;
  mechanicalStatus: string;
  engineStartStatus: string;
  drivableStatus: string;
  pickupCondition: string;
  conditionNotes: string;
  sellerDeclarationAccepted: boolean;
  version: number;
  previousVersionId: string;
  startingPrice: number;
  minIncrement: number;
  durationDays: number;
  hasReserve: boolean;
  reservePrice: number;
  vin: string;
  registrationPlate: string;
  sellerPhone: string;
  publishImmediatelyAsAdmin: boolean;
  expectedUpdatedAtMs?: number;
}

export interface ValidatedModeratePayload {
  action: 'approve' | 'reject' | 'cancel';
  reason: string;
  durationDays: number;
}

const ALLOWED_VEHICLE_INPUT_KEYS = new Set<string>([
  'auctionId',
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
  'galleryImages',
  'youtubeVideoId',
  'itvStatus',
  'mechanicalStatus',
  'engineStartStatus',
  'drivableStatus',
  'pickupCondition',
  'conditionNotes',
  'sellerDeclarationAccepted',
  'version',
  'previousVersionId',
  'startingPrice',
  'minIncrement',
  'durationDays',
  'hasReserve',
  'reservePrice',
  'vin',
  'registrationPlate',
  'sellerPhone',
  'publishImmediatelyAsAdmin',
  'expectedUpdatedAtMs',
]);

const ALLOWED_MODERATE_INPUT_KEYS = new Set<string>(['action', 'reason', 'durationDays']);

function failValidation(message: string, field?: string): never {
  throw new HttpError({
    statusCode: 400,
    code: 'VALIDATION_ERROR',
    message,
    retryable: false,
    details: field ? { field } : undefined,
  });
}

/**
 * Valida estrictamente el payload de borrador o envío de vehículo sin truncado silencioso ni coerción.
 */
export function validateVehicleInputPayload(
  raw: unknown,
  mode: 'create_draft' | 'update_draft' | 'create_submit' | 'update_submit'
): ValidatedVehiclePayload {
  if (!isRecord(raw)) {
    failValidation('El cuerpo de la petición debe ser un objeto JSON.');
  }
  if (!hasOnlyAllowedKeys(raw, ALLOWED_VEHICLE_INPUT_KEYS)) {
    const unknownKeys = Object.keys(raw).filter((k) => !ALLOWED_VEHICLE_INPUT_KEYS.has(k));
    failValidation(`El payload contiene campos no permitidos: ${unknownKeys.join(', ')}.`);
  }

  let auctionId: string | undefined;
  if ('auctionId' in raw && raw.auctionId !== undefined) {
    if (!isValidId(raw.auctionId)) {
      failValidation('El identificador auctionId no cumple el formato permitido.', 'auctionId');
    }
    auctionId = raw.auctionId;
  }

  if (
    !isUtf16StringInRange(raw.title, SERVER_LIMITS.AUCTION_TITLE_MIN, SERVER_LIMITS.AUCTION_TITLE_MAX)
  ) {
    failValidation(
      `El título debe tener entre ${SERVER_LIMITS.AUCTION_TITLE_MIN} y ${SERVER_LIMITS.AUCTION_TITLE_MAX} unidades UTF-16.`,
      'title'
    );
  }
  if (
    !isUtf16StringInRange(raw.make, SERVER_LIMITS.AUCTION_MAKE_MIN, SERVER_LIMITS.AUCTION_MAKE_MAX)
  ) {
    failValidation(
      `La marca debe tener entre ${SERVER_LIMITS.AUCTION_MAKE_MIN} y ${SERVER_LIMITS.AUCTION_MAKE_MAX} unidades UTF-16.`,
      'make'
    );
  }
  if (
    !isUtf16StringInRange(raw.model, SERVER_LIMITS.AUCTION_MODEL_MIN, SERVER_LIMITS.AUCTION_MODEL_MAX)
  ) {
    failValidation(
      `El modelo debe tener entre ${SERVER_LIMITS.AUCTION_MODEL_MIN} y ${SERVER_LIMITS.AUCTION_MODEL_MAX} unidades UTF-16.`,
      'model'
    );
  }
  if (
    !isSafeIntegerInRange(raw.year, SERVER_LIMITS.AUCTION_YEAR_MIN, SERVER_LIMITS.AUCTION_YEAR_MAX)
  ) {
    failValidation(
      `El año debe ser un entero entre ${SERVER_LIMITS.AUCTION_YEAR_MIN} y ${SERVER_LIMITS.AUCTION_YEAR_MAX}.`,
      'year'
    );
  }
  if (
    !isSafeIntegerInRange(
      raw.mileageKm,
      SERVER_LIMITS.AUCTION_MILEAGE_MIN,
      SERVER_LIMITS.AUCTION_MILEAGE_MAX
    )
  ) {
    failValidation(
      `El kilometraje debe ser un entero entre ${SERVER_LIMITS.AUCTION_MILEAGE_MIN} y ${SERVER_LIMITS.AUCTION_MILEAGE_MAX}.`,
      'mileageKm'
    );
  }
  if (typeof raw.category !== 'string' || !VALID_CATEGORIES.has(raw.category)) {
    failValidation('La categoría del vehículo no es válida.', 'category');
  }
  if (
    !isUtf16StringInRange(raw.fuel, SERVER_LIMITS.AUCTION_FUEL_MIN, SERVER_LIMITS.AUCTION_FUEL_MAX)
  ) {
    failValidation(
      `El combustible debe tener entre ${SERVER_LIMITS.AUCTION_FUEL_MIN} y ${SERVER_LIMITS.AUCTION_FUEL_MAX} unidades UTF-16.`,
      'fuel'
    );
  }
  if (
    !isUtf16StringInRange(
      raw.transmission,
      SERVER_LIMITS.AUCTION_TRANSMISSION_MIN,
      SERVER_LIMITS.AUCTION_TRANSMISSION_MAX
    )
  ) {
    failValidation(
      `La transmisión debe tener entre ${SERVER_LIMITS.AUCTION_TRANSMISSION_MIN} y ${SERVER_LIMITS.AUCTION_TRANSMISSION_MAX} unidades UTF-16.`,
      'transmission'
    );
  }
  if (
    !isSafeIntegerInRange(
      raw.powerHp,
      SERVER_LIMITS.AUCTION_POWER_HP_MIN,
      SERVER_LIMITS.AUCTION_POWER_HP_MAX
    )
  ) {
    failValidation(
      `La potencia debe ser un entero entre ${SERVER_LIMITS.AUCTION_POWER_HP_MIN} y ${SERVER_LIMITS.AUCTION_POWER_HP_MAX} CV.`,
      'powerHp'
    );
  }
  if (
    !isUtf16StringInRange(
      raw.exteriorColor,
      SERVER_LIMITS.AUCTION_EXTERIOR_COLOR_MIN,
      SERVER_LIMITS.AUCTION_EXTERIOR_COLOR_MAX
    )
  ) {
    failValidation(
      `El color exterior debe tener entre ${SERVER_LIMITS.AUCTION_EXTERIOR_COLOR_MIN} y ${SERVER_LIMITS.AUCTION_EXTERIOR_COLOR_MAX} unidades UTF-16.`,
      'exteriorColor'
    );
  }
  if (
    !isUtf16StringInRange(
      raw.location,
      SERVER_LIMITS.AUCTION_LOCATION_MIN,
      SERVER_LIMITS.AUCTION_LOCATION_MAX
    )
  ) {
    failValidation(
      `La localidad debe tener entre ${SERVER_LIMITS.AUCTION_LOCATION_MIN} y ${SERVER_LIMITS.AUCTION_LOCATION_MAX} unidades UTF-16.`,
      'location'
    );
  }
  if (
    !isUtf16StringInRange(
      raw.province,
      SERVER_LIMITS.AUCTION_PROVINCE_MIN,
      SERVER_LIMITS.AUCTION_PROVINCE_MAX
    )
  ) {
    failValidation(
      `La provincia debe tener entre ${SERVER_LIMITS.AUCTION_PROVINCE_MIN} y ${SERVER_LIMITS.AUCTION_PROVINCE_MAX} unidades UTF-16.`,
      'province'
    );
  }
  if (
    !isUtf16StringInRange(
      raw.description,
      SERVER_LIMITS.AUCTION_DESCRIPTION_MIN,
      SERVER_LIMITS.AUCTION_DESCRIPTION_MAX
    )
  ) {
    failValidation(
      `La descripción debe tener entre ${SERVER_LIMITS.AUCTION_DESCRIPTION_MIN} y ${SERVER_LIMITS.AUCTION_DESCRIPTION_MAX} unidades UTF-16.`,
      'description'
    );
  }

  const hlErr = validateHighlightsList(raw.highlights);
  if (hlErr) failValidation(hlErr, 'highlights');

  const galErr = validateGalleryImagesList(raw.galleryImages);
  if (galErr) failValidation(galErr, 'galleryImages');

  const youtubeVideoId = raw.youtubeVideoId === undefined ? '' : raw.youtubeVideoId;
  if (!isValidYouTubeVideoId(youtubeVideoId)) {
    failValidation('El identificador de vídeo de YouTube no es válido.', 'youtubeVideoId');
  }

  if (typeof raw.itvStatus !== 'string' || !VALID_ITV_STATUSES.has(raw.itvStatus)) {
    failValidation('El estado de ITV no es válido.', 'itvStatus');
  }
  if (
    typeof raw.mechanicalStatus !== 'string' ||
    !VALID_MECHANICAL_STATUSES.has(raw.mechanicalStatus)
  ) {
    failValidation('El estado mecánico no es válido.', 'mechanicalStatus');
  }
  if (
    typeof raw.engineStartStatus !== 'string' ||
    !VALID_ENGINE_START_STATUSES.has(raw.engineStartStatus)
  ) {
    failValidation('El estado de arranque del motor no es válido.', 'engineStartStatus');
  }
  if (
    typeof raw.drivableStatus !== 'string' ||
    !VALID_DRIVABLE_STATUSES.has(raw.drivableStatus)
  ) {
    failValidation('El estado de desplazamiento no es válido.', 'drivableStatus');
  }
  if (
    typeof raw.pickupCondition !== 'string' ||
    !VALID_PICKUP_CONDITIONS.has(raw.pickupCondition)
  ) {
    failValidation('Las condiciones de recogida y transporte no son válidas.', 'pickupCondition');
  }

  const conditionNotes = raw.conditionNotes === undefined ? '' : raw.conditionNotes;
  if (!isUtf16StringInRange(conditionNotes, 0, SERVER_LIMITS.AUCTION_CONDITION_NOTES_MAX)) {
    failValidation(
      `Las notas de estado no pueden superar ${SERVER_LIMITS.AUCTION_CONDITION_NOTES_MAX} unidades UTF-16.`,
      'conditionNotes'
    );
  }

  if (typeof raw.sellerDeclarationAccepted !== 'boolean') {
    failValidation('sellerDeclarationAccepted debe ser booleano.', 'sellerDeclarationAccepted');
  }
  if (
    (mode === 'create_submit' || mode === 'update_submit') &&
    raw.sellerDeclarationAccepted !== true
  ) {
    failValidation(
      'Debes aceptar obligatoriamente la declaración de veracidad del vendedor antes de enviar el anuncio.',
      'sellerDeclarationAccepted'
    );
  }

  const version = raw.version === undefined ? 1 : raw.version;
  if (
    !isSafeIntegerInRange(
      version,
      SERVER_LIMITS.AUCTION_VERSION_MIN,
      SERVER_LIMITS.AUCTION_VERSION_MAX
    )
  ) {
    failValidation(
      `La versión debe ser un entero entre ${SERVER_LIMITS.AUCTION_VERSION_MIN} y ${SERVER_LIMITS.AUCTION_VERSION_MAX}.`,
      'version'
    );
  }
  const previousVersionId = raw.previousVersionId === undefined ? '' : raw.previousVersionId;
  if (typeof previousVersionId !== 'string' || !previousVersionId.isWellFormed()) {
    failValidation('previousVersionId debe ser una cadena válida.', 'previousVersionId');
  }
  if (version === 1 && previousVersionId !== '') {
    failValidation(
      'Una subasta versión 1 debe enviar previousVersionId vacío.',
      'previousVersionId'
    );
  }
  if (version >= 2 && !isValidId(previousVersionId)) {
    failValidation(
      'Una subasta v2+ debe enviar un previousVersionId válido.',
      'previousVersionId'
    );
  }

  if (
    !isFiniteNumberInRange(
      raw.startingPrice,
      SERVER_LIMITS.AUCTION_STARTING_PRICE_MIN,
      SERVER_LIMITS.AUCTION_STARTING_PRICE_MAX
    )
  ) {
    failValidation(
      `El precio de salida debe estar entre ${SERVER_LIMITS.AUCTION_STARTING_PRICE_MIN} y ${SERVER_LIMITS.AUCTION_STARTING_PRICE_MAX} EUR.`,
      'startingPrice'
    );
  }
  if (
    !isFiniteNumberInRange(
      raw.minIncrement,
      SERVER_LIMITS.AUCTION_MIN_INCREMENT_MIN,
      SERVER_LIMITS.AUCTION_MIN_INCREMENT_MAX
    )
  ) {
    failValidation(
      `El incremento mínimo debe estar entre ${SERVER_LIMITS.AUCTION_MIN_INCREMENT_MIN} y ${SERVER_LIMITS.AUCTION_MIN_INCREMENT_MAX} EUR.`,
      'minIncrement'
    );
  }
  if (
    !isSafeIntegerInRange(
      raw.durationDays,
      SERVER_LIMITS.AUCTION_DURATION_DAYS_MIN,
      SERVER_LIMITS.AUCTION_DURATION_DAYS_MAX
    )
  ) {
    failValidation(
      `La duración debe ser un entero entre ${SERVER_LIMITS.AUCTION_DURATION_DAYS_MIN} y ${SERVER_LIMITS.AUCTION_DURATION_DAYS_MAX} días.`,
      'durationDays'
    );
  }

  if (typeof raw.hasReserve !== 'boolean') {
    failValidation('hasReserve debe ser booleano.', 'hasReserve');
  }
  if (!isFiniteNumberInRange(raw.reservePrice, 0, SERVER_LIMITS.PRIVATE_RESERVE_MAX)) {
    failValidation(
      `El precio de reserva debe ser un número entre 0 y ${SERVER_LIMITS.PRIVATE_RESERVE_MAX} EUR.`,
      'reservePrice'
    );
  }
  if (raw.hasReserve && raw.reservePrice <= 0) {
    failValidation(
      'Si hasReserve es true, reservePrice debe ser estrictamente mayor que 0.',
      'reservePrice'
    );
  }
  if (!raw.hasReserve && raw.reservePrice !== 0) {
    failValidation('Si hasReserve es false, reservePrice debe ser exactamente 0.', 'reservePrice');
  }

  const vin = raw.vin === undefined ? '' : raw.vin;
  if (!isUtf16StringInRange(vin, 0, SERVER_LIMITS.PRIVATE_VIN_MAX)) {
    failValidation(
      `El bastidor (VIN) no puede superar ${SERVER_LIMITS.PRIVATE_VIN_MAX} unidades UTF-16.`,
      'vin'
    );
  }
  const registrationPlate = raw.registrationPlate === undefined ? '' : raw.registrationPlate;
  if (!isUtf16StringInRange(registrationPlate, 0, SERVER_LIMITS.PRIVATE_PLATE_MAX)) {
    failValidation(
      `La matrícula no puede superar ${SERVER_LIMITS.PRIVATE_PLATE_MAX} unidades UTF-16.`,
      'registrationPlate'
    );
  }
  const sellerPhone = raw.sellerPhone === undefined ? '' : raw.sellerPhone;
  if (!isUtf16StringInRange(sellerPhone, 0, SERVER_LIMITS.PRIVATE_PHONE_MAX)) {
    failValidation(
      `El teléfono del vendedor no puede superar ${SERVER_LIMITS.PRIVATE_PHONE_MAX} unidades UTF-16.`,
      'sellerPhone'
    );
  }

  const publishImmediatelyAsAdmin =
    raw.publishImmediatelyAsAdmin === undefined ? false : raw.publishImmediatelyAsAdmin;
  if (typeof publishImmediatelyAsAdmin !== 'boolean') {
    failValidation('publishImmediatelyAsAdmin debe ser booleano.', 'publishImmediatelyAsAdmin');
  }

  let expectedUpdatedAtMs: number | undefined;
  if ('expectedUpdatedAtMs' in raw && raw.expectedUpdatedAtMs !== undefined) {
    if (!isSafeIntegerInRange(raw.expectedUpdatedAtMs, 0, Number.MAX_SAFE_INTEGER)) {
      failValidation('expectedUpdatedAtMs debe ser un entero positivo válido.', 'expectedUpdatedAtMs');
    }
    expectedUpdatedAtMs = raw.expectedUpdatedAtMs;
  }

  return {
    auctionId,
    title: raw.title,
    make: raw.make,
    model: raw.model,
    year: raw.year,
    mileageKm: raw.mileageKm,
    category: raw.category,
    fuel: raw.fuel,
    transmission: raw.transmission,
    powerHp: raw.powerHp,
    exteriorColor: raw.exteriorColor,
    location: raw.location,
    province: raw.province,
    description: raw.description,
    highlights: raw.highlights as string[],
    galleryImages: raw.galleryImages as string[],
    youtubeVideoId,
    itvStatus: raw.itvStatus,
    mechanicalStatus: raw.mechanicalStatus,
    engineStartStatus: raw.engineStartStatus,
    drivableStatus: raw.drivableStatus,
    pickupCondition: raw.pickupCondition,
    conditionNotes,
    sellerDeclarationAccepted: raw.sellerDeclarationAccepted,
    version,
    previousVersionId,
    startingPrice: raw.startingPrice,
    minIncrement: raw.minIncrement,
    durationDays: raw.durationDays,
    hasReserve: raw.hasReserve,
    reservePrice: raw.reservePrice,
    vin,
    registrationPlate,
    sellerPhone,
    publishImmediatelyAsAdmin,
    expectedUpdatedAtMs,
  };
}

/**
 * Valida estrictamente el payload de moderación (`approve`, `reject`, `cancel`) sin truncado silencioso.
 */
export function validateModerateInputPayload(raw: unknown): ValidatedModeratePayload {
  if (!isRecord(raw)) {
    failValidation('El cuerpo de moderación debe ser un objeto JSON.');
  }
  if (!hasOnlyAllowedKeys(raw, ALLOWED_MODERATE_INPUT_KEYS)) {
    const unknownKeys = Object.keys(raw).filter((k) => !ALLOWED_MODERATE_INPUT_KEYS.has(k));
    failValidation(`El payload de moderación contiene campos no permitidos: ${unknownKeys.join(', ')}.`);
  }
  if (raw.action !== 'approve' && raw.action !== 'reject' && raw.action !== 'cancel') {
    failValidation('La acción de moderación debe ser approve, reject o cancel.', 'action');
  }

  const durationDays = raw.durationDays === undefined ? 7 : raw.durationDays;
  if (
    !isSafeIntegerInRange(
      durationDays,
      SERVER_LIMITS.AUCTION_DURATION_DAYS_MIN,
      SERVER_LIMITS.AUCTION_DURATION_DAYS_MAX
    )
  ) {
    failValidation(
      `durationDays debe ser un entero entre ${SERVER_LIMITS.AUCTION_DURATION_DAYS_MIN} y ${SERVER_LIMITS.AUCTION_DURATION_DAYS_MAX}.`,
      'durationDays'
    );
  }

  const reasonRaw = raw.reason === undefined ? '' : raw.reason;
  if (typeof reasonRaw !== 'string' || !reasonRaw.isWellFormed()) {
    failValidation('El motivo (reason) debe ser una cadena válida.', 'reason');
  }

  if (raw.action === 'reject' || raw.action === 'cancel') {
    const trimmed = reasonRaw.trim();
    if (
      trimmed.length < SERVER_LIMITS.CANCEL_REASON_MIN ||
      trimmed.length > SERVER_LIMITS.CANCEL_REASON_MAX
    ) {
      failValidation(
        `El motivo de ${raw.action === 'reject' ? 'rechazo' : 'cancelación'} debe tener entre ${SERVER_LIMITS.CANCEL_REASON_MIN} y ${SERVER_LIMITS.CANCEL_REASON_MAX} unidades UTF-16.`,
        'reason'
      );
    }
    return {
      action: raw.action,
      reason: trimmed,
      durationDays,
    };
  }

  // En approve, reason es opcional pero si se aporta debe respetar UTF-16 máximo
  if (reasonRaw.length > SERVER_LIMITS.CANCEL_REASON_MAX) {
    failValidation(
      `El comentario opcional no puede superar ${SERVER_LIMITS.CANCEL_REASON_MAX} unidades UTF-16.`,
      'reason'
    );
  }

  return {
    action: 'approve',
    reason: reasonRaw.trim(),
    durationDays,
  };
}
