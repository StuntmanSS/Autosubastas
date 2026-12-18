import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CATEGORY_LABELS,
  STATUS_LABELS,
  formatCurrencyEur,
  formatKilometers,
  getCountdown,
} from '../lib/format';
import type { Auction } from '../types/models';
import { VehicleImage } from './VehicleImage';

interface AuctionCardProps {
  auction: Auction;
}

export const AuctionCard: React.FC<AuctionCardProps> = ({ auction }) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (auction.status !== 'active') return;
    const interval = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [auction.status]);

  const countdown = getCountdown(auction.endsAt, nowMs);
  const priceToDisplay = auction.currentBid > 0 ? auction.currentBid : auction.startingPrice;
  const priceLabel = auction.currentBid > 0 ? 'Puja actual' : 'Precio de salida';
  const reserveLabel = auction.hasReserve
    ? auction.reserveMet
      ? 'Reserva alcanzada'
      : 'Con reserva'
    : 'Sin reserva';

  return (
    <Link
      to={`/subasta/${auction.slug || auction.id}`}
      className="group flex flex-col overflow-hidden rounded-xl bg-white border border-[#E4E6E8] transition-transform duration-200 hover:-translate-y-0.5 hover:border-[#C8CCD2]"
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#ECEEEB]">
        <VehicleImage
          src={auction.coverImage}
          alt={`${auction.title} en ${auction.location}`}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/70 via-black/25 to-transparent" />
        <div className="absolute bottom-3 left-3.5 right-3.5 flex items-end justify-between gap-2 text-white">
          <span className="text-xs font-medium tracking-wide">
            {auction.isShowcasePreview ? `Ejemplo ficticio · ${reserveLabel}` : reserveLabel}
          </span>
          <span className="font-mono text-xs tabular-nums font-medium">
            {auction.status === 'active'
              ? countdown.expired
                ? 'Plazo finalizado'
                : countdown.compact
              : STATUS_LABELS[auction.status]}
          </span>
        </div>
      </div>

      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-center flex-wrap gap-1.5 text-xs text-[#555D66]">
          <span className={auction.isShowcasePreview ? 'text-[#92400E] font-medium' : 'text-[#166534] font-medium'}>
            {auction.isShowcasePreview ? 'Ejemplo ficticio' : 'Anuncio real'}
          </span>
          <span aria-hidden="true">·</span>
          <span>{CATEGORY_LABELS[auction.category]}</span>
          <span aria-hidden="true">·</span>
          <span>{auction.location}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{formatKilometers(auction.mileageKm)}</span>
        </div>

        <h3 className="mt-2 font-display text-lg font-semibold leading-snug text-[#111315] group-hover:text-[#B91C1C] transition-colors line-clamp-2">
          {auction.title}
        </h3>

        <p className="mt-1.5 text-xs text-[#6B7280] line-clamp-1">
          {auction.transmission} · {auction.fuel} · {auction.powerHp} CV
        </p>

        <div className="mt-auto pt-4 mt-4 border-t border-[#ECEEEB] flex items-baseline justify-between gap-3">
          <div>
            <span className="block text-[11px] text-[#6B7280]">{priceLabel}</span>
            <span className="font-mono text-base font-semibold tabular-nums text-[#111315]">
              {formatCurrencyEur(priceToDisplay)}
            </span>
          </div>
          <div className="text-right">
            <span className="block text-[11px] text-[#6B7280]">Actividad</span>
            <span className="font-mono text-xs tabular-nums text-[#111315]">
              {auction.bidCount} {auction.bidCount === 1 ? 'puja' : 'pujas'}
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
};
