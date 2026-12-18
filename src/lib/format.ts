import type { Timestamp } from 'firebase/firestore';
import type { Auction, AuctionStatus, VehicleCategory } from '../types/models';

export const CATEGORY_LABELS: Record<VehicleCategory, string> = {
  clasico: 'Clásicos',
  deportivo: 'Deportivos',
  coleccion: 'Colección',
  segunda_mano: 'Segunda mano',
  todoterreno: 'Todoterreno 4x4',
  moto: 'Motocicletas',
};

export const STATUS_LABELS: Record<AuctionStatus, string> = {
  pending_review: 'Pendiente de revisión',
  active: 'En directo',
  ended_sold: 'Adjudicada',
  ended_no_sale: 'Finalizada sin venta',
  rejected: 'Rechazada',
  cancelled: 'Cancelada',
};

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
