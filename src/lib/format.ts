import type { Timestamp } from 'firebase/firestore';
import {
  VALIDATION_LIMITS,
  type Auction,
  type AuctionStatus,
  type DrivableStatus,
  type EngineStartStatus,
  type ItvStatus,
  type MechanicalStatus,
  type PickupCondition,
  type VehicleCategory,
} from '../types/models';

export const CATEGORY_LABELS: Record<VehicleCategory, string> = {
  clasico: 'Clásicos',
  deportivo: 'Deportivos',
  coleccion: 'Colección',
  segunda_mano: 'Segunda mano',
  todoterreno: 'Todoterreno 4x4',
  moto: 'Motocicletas',
};

export const STATUS_LABELS: Record<AuctionStatus, string> = {
  draft: 'Borrador',
  pending_review: 'Pendiente de revisión',
  active: 'En directo',
  ended_sold: 'Adjudicada',
  ended_no_sale: 'Finalizada sin venta',
  rejected: 'Rechazada',
  cancelled: 'Cancelada',
};

export const ITV_STATUS_LABELS: Record<ItvStatus, string> = {
  en_vigor: 'ITV en vigor',
  caducada: 'ITV caducada',
  sin_itv: 'Sin ITV',
  desconocido: 'ITV desconocida',
};

export const ITV_STATUS_FORM_LABELS: Record<ItvStatus, string> = {
  en_vigor: 'ITV en vigor',
  caducada: 'ITV caducada',
  sin_itv: 'Sin ITV',
  desconocido: 'Estado desconocido',
};

export const MECHANICAL_STATUS_LABELS: Record<MechanicalStatus, string> = {
  funciona_correctamente: 'Funciona correctamente',
  averiado: 'Averiado',
  funciona_con_averias: 'Funciona, pero presenta averías',
  desconocido: 'Estado mecánico desconocido',
};

export const MECHANICAL_STATUS_SHORT_LABELS: Record<MechanicalStatus, string> = {
  funciona_correctamente: 'Mecánica OK',
  averiado: 'Averiado',
  funciona_con_averias: 'Con averías',
  desconocido: 'Mecánica desc.',
};

export const ENGINE_START_LABELS: Record<EngineStartStatus, string> = {
  arranca: 'Arranca',
  no_arranca: 'No arranca',
  no_comprobado: 'No comprobado',
};

export const DRIVABLE_STATUS_LABELS: Record<DrivableStatus, string> = {
  se_desplaza: 'Se desplaza por sus propios medios',
  no_se_desplaza: 'No se desplaza',
  no_comprobado: 'No comprobado',
};

export const DRIVABLE_STATUS_SHORT_LABELS: Record<DrivableStatus, string> = {
  se_desplaza: 'Se desplaza',
  no_se_desplaza: 'REQUIERE TRANSPORTE',
  no_comprobado: 'Desplazamiento no comprobado',
};

export type ResolvedPickupCondition = PickupCondition | 'no_especificado';

export const PICKUP_CONDITION_LABELS: Record<PickupCondition, string> = {
  comprador: 'Recogida y transporte a cargo del comprador',
  entrega_vendedor: 'Posibilidad de entrega por parte del vendedor',
  acordar: 'Transporte a acordar con el vendedor',
};

export const PICKUP_CONDITION_DISPLAY_LABELS: Record<ResolvedPickupCondition, string> = {
  ...PICKUP_CONDITION_LABELS,
  no_especificado: 'Condiciones de transporte no especificadas',
};

export const PICKUP_CONDITION_SHORT_LABELS: Record<ResolvedPickupCondition, string> = {
  comprador: 'Recogida: comprador',
  entrega_vendedor: 'Entrega por vendedor',
  acordar: 'Transporte a acordar',
  no_especificado: 'Transporte no especificado',
};

export function isValidPickupCondition(value: unknown): value is PickupCondition {
  return typeof value === 'string' && value in PICKUP_CONDITION_LABELS;
}

export function resolveItvStatus(value?: ItvStatus | null): ItvStatus {
  if (value && value in ITV_STATUS_LABELS) return value;
  return 'desconocido';
}

export function resolveMechanicalStatus(value?: MechanicalStatus | null): MechanicalStatus {
  if (value && value in MECHANICAL_STATUS_LABELS) return value;
  return 'desconocido';
}

export function resolveEngineStartStatus(value?: EngineStartStatus | null): EngineStartStatus {
  if (value && value in ENGINE_START_LABELS) return value;
  return 'no_comprobado';
}

export function resolveDrivableStatus(value?: DrivableStatus | null): DrivableStatus {
  if (value && value in DRIVABLE_STATUS_LABELS) return value;
  return 'no_comprobado';
}

export function resolvePickupCondition(
  value?: PickupCondition | string | null
): ResolvedPickupCondition {
  if (isValidPickupCondition(value)) return value;
  return 'no_especificado';
}

export function getPickupConditionLabel(value?: PickupCondition | string | null): string {
  return PICKUP_CONDITION_DISPLAY_LABELS[resolvePickupCondition(value)];
}

export interface VehicleTransportSummary {
  drivableStatus: DrivableStatus;
  pickupCondition: ResolvedPickupCondition;
  /** True solo cuando existe una modalidad de recogida confirmada en el documento. */
  pickupSpecified: boolean;
  /** True EXCLUSIVAMENTE cuando drivableStatus === 'no_se_desplaza'. Jamás se deduce por ITV ni por no_comprobado. */
  requiresTransport: boolean;
  drivableCompactLabel: string;
  drivableFullLabel: string;
  pickupCompactLabel: string;
  pickupFullLabel: string;
}

export function getVehicleTransportSummary(input: {
  drivableStatus?: DrivableStatus | null;
  pickupCondition?: PickupCondition | string | null;
}): VehicleTransportSummary {
  const drivableStatus = resolveDrivableStatus(input.drivableStatus);
  const pickupCondition = resolvePickupCondition(input.pickupCondition);
  return {
    drivableStatus,
    pickupCondition,
    pickupSpecified: pickupCondition !== 'no_especificado',
    requiresTransport: drivableStatus === 'no_se_desplaza',
    drivableCompactLabel: DRIVABLE_STATUS_SHORT_LABELS[drivableStatus],
    drivableFullLabel: DRIVABLE_STATUS_LABELS[drivableStatus],
    pickupCompactLabel: PICKUP_CONDITION_SHORT_LABELS[pickupCondition],
    pickupFullLabel: PICKUP_CONDITION_DISPLAY_LABELS[pickupCondition],
  };
}

export function isAuctionEffectivelyEnded(
  auction: Pick<Auction, 'status' | 'endsAt'>,
  nowMs: number = Date.now()
): boolean {
  if (auction.status !== 'active') return true;
  return toDate(auction.endsAt).getTime() <= nowMs;
}

export function getEffectiveStatusLabel(
  auction: Pick<Auction, 'status' | 'endsAt' | 'bidCount' | 'hasReserve' | 'reserveMet'>,
  nowMs: number = Date.now()
): string {
  if (auction.status !== 'active') {
    return STATUS_LABELS[auction.status];
  }
  if (toDate(auction.endsAt).getTime() <= nowMs) {
    if (auction.bidCount === 0) return 'Plazo finalizado · Sin pujas';
    if (auction.hasReserve && !auction.reserveMet) {
      return 'Plazo finalizado · Reserva no alcanzada';
    }
    return 'Plazo finalizado · Pendiente de cierre';
  }
  return STATUS_LABELS.active;
}

export function toDate(value: Timestamp | Date | null | undefined): Date {
  if (!value) return new Date(0);
  if (value instanceof Date) return value;
  if (typeof value === 'object' && 'toDate' in value && typeof value.toDate === 'function') {
    return value.toDate();
  }
  return new Date(0);
}

export function formatCurrencyEur(amount: number): string {
  return new Intl.NumberFormat('es-ES', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatKilometers(km: number): string {
  return `${new Intl.NumberFormat('es-ES').format(km)} km`;
}

export function formatDateTimeEs(value: Timestamp | Date | null | undefined): string {
  const date = toDate(value);
  if (date.getTime() === 0) return '—';
  return new Intl.DateTimeFormat('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatRelativeTimeEs(value: Timestamp | Date | null | undefined): string {
  const date = toDate(value);
  if (date.getTime() === 0) return 'Ahora';
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return 'Hace unos segundos';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Hace ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `Hace ${diffHours} h`;
  const diffDays = Math.floor(diffHours / 24);
  return `Hace ${diffDays} d`;
}

export interface CountdownParts {
  expired: boolean;
  urgent: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  compact: string;
}

export function getCountdown(endsAt: Timestamp | Date, nowMs: number = Date.now()): CountdownParts {
  const diffMs = toDate(endsAt).getTime() - nowMs;
  if (diffMs <= 0) {
    return {
      expired: true,
      urgent: false,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      compact: 'Finalizada',
    };
  }
  const totalSec = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const urgent = totalSec < 3600 * 6;
  const pad = (n: number) => String(n).padStart(2, '0');
  const compact =
    days > 0
      ? `${days}d ${pad(hours)}h ${pad(minutes)}m`
      : `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;

  return { expired: false, urgent, days, hours, minutes, seconds, compact };
}

export function generateSlug(make: string, model: string, year: number, suffix: string): string {
  const base = `${year}-${make}-${model}-${suffix}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base.slice(0, 130);
}

export function generateSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function formatPublicBidderName(displayName: string): string {
  const clean = displayName.trim();
  if (!clean) return 'Pujador verificado';
  const parts = clean.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 24);
  return `${parts[0].slice(0, 20)} ${parts[1][0].toUpperCase()}.`;
}

export function buildAuctionShareUrl(slugOrId: string): string {
  if (typeof window === 'undefined') return `/subasta/${slugOrId}`;
  return `${window.location.origin}/subasta/${slugOrId}`;
}

/**
 * Calcula el vencimiento inicial de una subasta en milisegundos (precisión de segundo).
 * Aplica un margen defensivo de 120s cuando durationDays === 30 para que leves desfases
 * del reloj local del dispositivo no violen la regla estricta de 30 días en servidor.
 */
export function computeInitialAuctionEndsMs(nowMs: number, durationDays: number): number {
  const safeDays = Math.min(
    VALIDATION_LIMITS.MAX_AUCTION_DURATION_DAYS,
    Math.max(1, Math.round(durationDays || 7))
  );
  const rawDurationMs = safeDays * 24 * 3600 * 1000;
  const marginMs =
    safeDays === VALIDATION_LIMITS.MAX_AUCTION_DURATION_DAYS
      ? VALIDATION_LIMITS.MAX_DURATION_CLIENT_MARGIN_SECONDS * 1000
      : 0;
  return Math.floor((nowMs + rawDurationMs - marginMs) / 1000) * 1000;
}

/**
 * Calcula el techo máximo inmutable de anti-sniping (+60 min sobre el vencimiento inicial).
 */
export function computeMaxEndsAtMs(initialEndsMs: number): number {
  return initialEndsMs + VALIDATION_LIMITS.ANTI_SNIPING_MAX_EXTENSION_SECONDS * 1000;
}

/**
 * Resuelve el techo efectivo de anti-sniping para una subasta:
 * - Si tiene maxEndsAt (subastas nuevas): usa maxEndsAt.
 * - Si carece de maxEndsAt (documentos históricos): aplica el fallback startsAt + 31 días.
 */
export function resolveAntiSnipingCapMs(
  auction: Pick<Auction, 'startsAt' | 'maxEndsAt'>
): number {
  if (auction.maxEndsAt) {
    const explicitCapMs = toDate(auction.maxEndsAt).getTime();
    if (explicitCapMs > 0) return explicitCapMs;
  }
  return (
    toDate(auction.startsAt).getTime() +
    VALIDATION_LIMITS.LEGACY_ANTI_SNIPING_CAP_DAYS * 24 * 3600 * 1000
  );
}

export interface BoundedBidEndsAtResult {
  nextEndsAtMs: number;
  extended: boolean;
  extensionSeconds: number;
  capMs: number;
  reachedCap: boolean;
}

/**
 * Calcula el nuevo endsAt en una puja respetando la ventana anti-sniping y el techo
 * máximo (maxEndsAt o fallback legado startsAt + 31d), replicando exactamente firestore.rules.
 */
export function computeBoundedBidEndsAtMs(params: {
  startsAtMs: number;
  endsAtMs: number;
  maxEndsAtMs?: number | null;
  nowMs: number;
  windowSec: number;
  extSec: number;
  forceSnipingOverride?: boolean;
}): BoundedBidEndsAtResult {
  const { startsAtMs, endsAtMs, maxEndsAtMs, nowMs, windowSec, extSec, forceSnipingOverride } =
    params;
  const capMs =
    typeof maxEndsAtMs === 'number' && maxEndsAtMs > 0
      ? maxEndsAtMs
      : startsAtMs + VALIDATION_LIMITS.LEGACY_ANTI_SNIPING_CAP_DAYS * 24 * 3600 * 1000;

  const remainingMs = endsAtMs - nowMs;
  const inSnipingWindow =
    typeof forceSnipingOverride === 'boolean'
      ? forceSnipingOverride && windowSec > 0 && extSec > 0
      : windowSec > 0 && extSec > 0 && remainingMs <= windowSec * 1000;

  if (!inSnipingWindow) {
    return {
      nextEndsAtMs: endsAtMs,
      extended: false,
      extensionSeconds: 0,
      capMs,
      reachedCap: endsAtMs >= capMs,
    };
  }

  if (endsAtMs >= capMs) {
    return {
      nextEndsAtMs: endsAtMs,
      extended: false,
      extensionSeconds: 0,
      capMs,
      reachedCap: true,
    };
  }

  const candidateEndsAtMs = endsAtMs + extSec * 1000;
  const nextEndsAtMs = candidateEndsAtMs > capMs ? capMs : candidateEndsAtMs;
  const extensionSeconds = Math.max(0, Math.round((nextEndsAtMs - endsAtMs) / 1000));

  return {
    nextEndsAtMs,
    extended: nextEndsAtMs > endsAtMs,
    extensionSeconds,
    capMs,
    reachedCap: nextEndsAtMs >= capMs,
  };
}

export interface TimestampParts {
  seconds: number;
  nanoseconds: number;
}

export function toTimestampParts(
  value: Timestamp | Date | TimestampParts | null | undefined
): TimestampParts {
  if (!value) return { seconds: 0, nanoseconds: 0 };
  if (
    typeof value === 'object' &&
    'seconds' in value &&
    'nanoseconds' in value &&
    typeof value.seconds === 'number' &&
    typeof value.nanoseconds === 'number'
  ) {
    return { seconds: value.seconds, nanoseconds: value.nanoseconds };
  }
  const ms = toDate(value as Timestamp | Date).getTime();
  const seconds = Math.floor(ms / 1000);
  const nanoseconds = Math.round((ms - seconds * 1000) * 1_000_000);
  return { seconds, nanoseconds };
}

export function compareTimestampParts(a: TimestampParts, b: TimestampParts): number {
  if (a.seconds !== b.seconds) {
    return a.seconds < b.seconds ? -1 : 1;
  }
  if (a.nanoseconds !== b.nanoseconds) {
    return a.nanoseconds < b.nanoseconds ? -1 : 1;
  }
  return 0;
}

export function addSecondsToTimestampParts(
  base: TimestampParts,
  deltaSeconds: number
): TimestampParts {
  return {
    seconds: base.seconds + Math.trunc(deltaSeconds),
    nanoseconds: base.nanoseconds,
  };
}

export function resolveAntiSnipingCapParts(
  auction: Pick<Auction, 'startsAt' | 'maxEndsAt'>
): { capParts: TimestampParts; hasExplicitMaxEndsAt: boolean } {
  if (auction.maxEndsAt) {
    const explicit = toTimestampParts(auction.maxEndsAt);
    if (explicit.seconds > 0 || explicit.nanoseconds > 0) {
      return { capParts: explicit, hasExplicitMaxEndsAt: true };
    }
  }
  const startsParts = toTimestampParts(auction.startsAt);
  return {
    capParts: addSecondsToTimestampParts(
      startsParts,
      VALIDATION_LIMITS.LEGACY_ANTI_SNIPING_CAP_DAYS * 86400
    ),
    hasExplicitMaxEndsAt: false,
  };
}

export interface BoundedBidEndsAtTimestampResult {
  nextEndsAtParts: TimestampParts;
  capParts: TimestampParts;
  inSnipingWindow: boolean;
  extended: boolean;
  clampedToCap: boolean;
  extensionSeconds: number;
  reachedCap: boolean;
}

/**
 * Calcula el nuevo endsAt preservando la precisión exacta de nanosegundos de Firestore
 * Timestamp, replicando exactamente isValidBidEndsAt en firestore.rules tanto para
 * subastas con maxEndsAt como para subastas históricas (fallback startsAt + 31 días).
 */
export function computeBoundedBidEndsAtTimestamp(params: {
  startsAt: Timestamp | Date | TimestampParts;
  endsAt: Timestamp | Date | TimestampParts;
  maxEndsAt?: Timestamp | Date | TimestampParts | null;
  nowMs: number;
  windowSec: number;
  extSec: number;
  forceSnipingOverride?: boolean;
}): BoundedBidEndsAtTimestampResult {
  const { startsAt, endsAt, maxEndsAt, nowMs, windowSec, extSec, forceSnipingOverride } = params;
  const endsParts = toTimestampParts(endsAt);
  const { capParts } = resolveAntiSnipingCapParts({
    startsAt: startsAt as Timestamp | Date,
    maxEndsAt: (maxEndsAt ?? undefined) as Timestamp | Date | undefined,
  });

  const nowParts = toTimestampParts(new Date(nowMs));
  const windowLimitParts = addSecondsToTimestampParts(nowParts, windowSec);
  const inSnipingWindow =
    typeof forceSnipingOverride === 'boolean'
      ? forceSnipingOverride && windowSec > 0 && extSec > 0
      : windowSec > 0 && extSec > 0 && compareTimestampParts(endsParts, windowLimitParts) <= 0;

  const alreadyAtOrPastCap = compareTimestampParts(endsParts, capParts) >= 0;

  if (!inSnipingWindow) {
    return {
      nextEndsAtParts: endsParts,
      capParts,
      inSnipingWindow: false,
      extended: false,
      clampedToCap: false,
      extensionSeconds: 0,
      reachedCap: alreadyAtOrPastCap,
    };
  }

  if (alreadyAtOrPastCap) {
    return {
      nextEndsAtParts: endsParts,
      capParts,
      inSnipingWindow: true,
      extended: false,
      clampedToCap: false,
      extensionSeconds: 0,
      reachedCap: true,
    };
  }

  const candidateParts = addSecondsToTimestampParts(endsParts, extSec);
  const clampedToCap = compareTimestampParts(candidateParts, capParts) > 0;
  const nextEndsAtParts = clampedToCap ? capParts : candidateParts;
  const diffSec =
    nextEndsAtParts.seconds -
    endsParts.seconds +
    (nextEndsAtParts.nanoseconds - endsParts.nanoseconds) / 1_000_000_000;
  const extensionSeconds = Math.max(0, Math.round(diffSec));

  return {
    nextEndsAtParts,
    capParts,
    inSnipingWindow: true,
    extended: true,
    clampedToCap,
    extensionSeconds,
    reachedCap: compareTimestampParts(nextEndsAtParts, capParts) >= 0,
  };
}

export interface BidRetryCandidate {
  forceReserveMet: boolean;
  forceSnipingOverride?: boolean;
}

/**
 * Construye candidatos de reintento deterministas tras un PERMISSION_DENIED en puja,
 * basándose en la decisión de ventana anti-sniping realmente enviada en el primer intento
 * para evitar repetir el mismo intento fallido cuando el reloj local cruza la frontera.
 */
export function buildBidRetryCandidates(params: {
  hasReserve: boolean;
  reserveMet: boolean;
  firstAttemptInSnipingWindow: boolean | null;
  firstAttemptNearBoundary: boolean;
  canStillExtend: boolean;
}): BidRetryCandidate[] {
  const {
    hasReserve,
    reserveMet,
    firstAttemptInSnipingWindow,
    firstAttemptNearBoundary,
    canStillExtend,
  } = params;

  const needsReserveProbe = hasReserve && !reserveMet;
  const canRetryOppositeSniping =
    firstAttemptInSnipingWindow !== null && firstAttemptNearBoundary && canStillExtend;

  const candidates: BidRetryCandidate[] = [];

  if (needsReserveProbe) {
    candidates.push({
      forceReserveMet: true,
      ...(canRetryOppositeSniping
        ? { forceSnipingOverride: firstAttemptInSnipingWindow }
        : {}),
    });
  }

  if (canRetryOppositeSniping) {
    const oppositeWindow = !firstAttemptInSnipingWindow;
    candidates.push({
      forceReserveMet: hasReserve ? reserveMet : false,
      forceSnipingOverride: oppositeWindow,
    });
    if (needsReserveProbe) {
      candidates.push({
        forceReserveMet: true,
        forceSnipingOverride: oppositeWindow,
      });
    }
  }

  return candidates;
}

export function hasReachedAntiSnipingCap(
  auction: Pick<Auction, 'startsAt' | 'endsAt' | 'maxEndsAt'>
): boolean {
  const endsParts = toTimestampParts(auction.endsAt);
  const { capParts } = resolveAntiSnipingCapParts(auction);
  return compareTimestampParts(endsParts, capParts) >= 0;
}

