import React from 'react';
import { Link } from 'react-router-dom';
import { Clock, MapPin, Play } from 'lucide-react';
import {
  CATEGORY_LABELS,
  formatCurrencyEur,
  formatKilometers,
  getCountdown,
  getEffectiveStatusLabel,
  toDate,
} from '../lib/format';
import { isLocalPreviewEnabled } from '../lib/previewMode';
import { isDemoAuction, type Auction } from '../types/models';
import { VehicleConditionCompactLabels } from './VehicleConditionBadges';
import { VehicleImage } from './VehicleImage';

interface AuctionCardProps {
  auction: Auction;
  nowMs: number;
}

export const AuctionCard: React.FC<AuctionCardProps> = ({ auction, nowMs }) => {
  const startsAtMs = toDate(auction.startsAt).getTime();
  const isUpcoming = auction.status === 'active' && startsAtMs > nowMs;
  const countdown = getCountdown(isUpcoming ? auction.startsAt : auction.endsAt, nowMs);
  const displayPrice = auction.currentBid > 0 ? auction.currentBid : auction.startingPrice;
  const statusLabel = getEffectiveStatusLabel(auction, nowMs);
  const isLive = auction.status === 'active' && !isUpcoming && !countdown.expired;
  const demoLot = isDemoAuction(auction) && !isLocalPreviewEnabled();

  return (
    <Link
      to={`/subasta/${auction.slug || auction.id}`}
      className="group flex flex-col rounded-xl bg-white border border-[#DCE3EC] overflow-hidden transition-all duration-200 hover:-translate-y-0.5 hover:border-[#0F1E36]/35 hover:shadow-md"
    >
      {/* Fotografía principal 4:3 */}
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#E5EAF2]">
        <VehicleImage
          src={auction.coverImage}
          alt={auction.title}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />

        {/* Barra superior sobria sobre la imagen: cuenta atrás + vídeo */}
        <div className="absolute inset-x-3 top-3 flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-xs font-semibold tabular-nums backdrop-blur-sm ${
              isUpcoming
                ? 'bg-[#1D4ED8]/90 text-white'
                : isLive
                  ? countdown.urgent
                    ? 'bg-[#C2410C] text-white'
                    : 'bg-[#0F1E36]/85 text-white'
                  : 'bg-[#1E293B]/85 text-[#E2E8F0]'
            }`}
          >
            <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {demoLot
                ? 'Demo (solo pruebas)'
                : isUpcoming
                  ? `Abre en ${countdown.compact}`
                  : isLive
                    ? countdown.compact
                    : statusLabel}
            </span>
          </span>

          {auction.youtubeVideoId && (
            <span className="inline-flex items-center gap-1 rounded-md bg-[#0F1E36]/85 px-2 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
              <Play className="h-3 w-3 fill-current" aria-hidden="true" />
              <span>Vídeo</span>
            </span>
          )}
        </div>
      </div>

      {/* Cuerpo de ficha: orden idéntico y alineado en todas las tarjetas */}
      <div className="flex flex-1 flex-col p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
          <span>{CATEGORY_LABELS[auction.category]}</span>
          <span>
            {demoLot
              ? 'Catálogo demo'
              : isUpcoming
                ? 'Próxima subasta'
                : auction.hasReserve
                  ? auction.reserveMet
                    ? 'Reserva alcanzada'
                    : 'Con reserva'
                  : 'Sin reserva'}
          </span>
        </div>

        <h3 className="mt-1.5 font-display text-lg font-semibold leading-snug text-[#0F1E36] group-hover:text-[#C2410C] transition-colors line-clamp-2">
          {auction.title}
        </h3>

        <p className="mt-1.5 flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs text-[#475569]">
          <span className="font-mono tabular-nums font-medium text-[#1E293B]">{auction.year}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{formatKilometers(auction.mileageKm)}</span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1">
            <MapPin className="h-3 w-3 text-[#64748B]" aria-hidden="true" />
            <span>{auction.location}</span>
          </span>
        </p>

        {/* Etiquetas visibles e independientes de ITV, Estado mecánico, Desplazamiento y Recogida */}
        <div className="mt-3">
          <VehicleConditionCompactLabels
            itvStatus={auction.itvStatus}
            mechanicalStatus={auction.mechanicalStatus}
            drivableStatus={auction.drivableStatus}
            pickupCondition={auction.pickupCondition}
            compact
          />
        </div>

        {/* Pie de precio y pujas alineado al fondo */}
        <div className="mt-auto pt-4">
          <div className="flex items-end justify-between gap-3 pt-3.5 border-t border-[#EDF1F7]">
            <div>
              <span className="block text-[11px] font-medium text-[#64748B]">
                {auction.currentBid > 0 ? 'Puja actual' : 'Precio de salida'}
              </span>
              <span className="font-mono text-xl font-semibold tabular-nums text-[#0F1E36]">
                {formatCurrencyEur(displayPrice)}
              </span>
            </div>

            <div className="text-right">
              <span className="block text-[11px] font-medium text-[#64748B]">Actividad</span>
              <span className="font-mono text-xs font-semibold tabular-nums text-[#1E293B]">
                {auction.bidCount} {auction.bidCount === 1 ? 'puja' : 'pujas'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </Link>
  );
};
