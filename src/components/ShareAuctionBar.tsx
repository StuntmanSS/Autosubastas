import React, { useState } from 'react';
import { Check, Copy, Share2 } from 'lucide-react';
import { buildAuctionShareUrl, formatCurrencyEur } from '../lib/format';
import type { Auction } from '../types/models';

export const ShareAuctionBar: React.FC<{ auction: Auction }> = ({ auction }) => {
  const [copiedMode, setCopiedMode] = useState<'link' | 'instagram' | null>(null);
  const url = buildAuctionShareUrl(auction.slug || auction.id);
  const currentAmount = auction.currentBid > 0 ? auction.currentBid : auction.startingPrice;
  const shareText = `${auction.title} en subasta en AutoSubastas (${formatCurrencyEur(currentAmount)}) — ${url}`;

  const copyToClipboard = async (text: string, mode: 'link' | 'instagram') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMode(mode);
      window.setTimeout(() => setCopiedMode(null), 2600);
    } catch {
      setCopiedMode(null);
    }
  };

  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${auction.title} · AutoSubastas`,
          text: `${auction.title} — Puja actual: ${formatCurrencyEur(currentAmount)}`,
          url,
        });
        return;
      } catch {
        // Usuario canceló o falló, cae a copiar enlace
      }
    }
    await copyToClipboard(url, 'link');
  };

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
  const facebookHref = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
  const instagramCopyText = `${auction.title} (${auction.year}) ya está en subasta en AutoSubastas.\nUbicación: ${auction.location} · Puja actual: ${formatCurrencyEur(currentAmount)}\nEnlace directo: ${url}`;

  return (
    <div className="pt-5 border-t border-[#E4E6E8]">
      <div className="flex items-center justify-between gap-2 mb-3">
        <span className="text-xs font-semibold text-[#111315]">
          Compartir este anuncio
        </span>
        <span className="text-xs text-[#6B7280] truncate max-w-[200px] font-mono">
          /subasta/{auction.slug}
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <a
          href={whatsappHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center rounded-lg border border-[#E4E6E8] bg-white px-3 py-2 text-xs font-medium text-[#111315] hover:bg-[#F8F8F6] transition-colors min-h-[40px] whitespace-nowrap"
        >
          WhatsApp
        </a>
        <a
          href={facebookHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center rounded-lg border border-[#E4E6E8] bg-white px-3 py-2 text-xs font-medium text-[#111315] hover:bg-[#F8F8F6] transition-colors min-h-[40px] whitespace-nowrap"
        >
          Facebook
        </a>
        <button
          type="button"
          onClick={() => void copyToClipboard(instagramCopyText, 'instagram')}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E4E6E8] bg-white px-3 py-2 text-xs font-medium text-[#111315] hover:bg-[#F8F8F6] transition-colors min-h-[40px] whitespace-nowrap"
        >
          {copiedMode === 'instagram' ? (
            <>
              <Check className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
              <span>Copiado IG</span>
            </>
          ) : (
            <span>Instagram</span>
          )}
        </button>
        <button
          type="button"
          onClick={() => void copyToClipboard(url, 'link')}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E4E6E8] bg-white px-3 py-2 text-xs font-medium text-[#111315] hover:bg-[#F8F8F6] transition-colors min-h-[40px] whitespace-nowrap"
        >
          {copiedMode === 'link' ? (
            <>
              <Check className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
              <span>Enlace copiado</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5 text-[#555D66]" aria-hidden="true" />
              <span>Copiar URL</span>
            </>
          )}
        </button>
      </div>

      {typeof navigator !== 'undefined' && 'share' in navigator && (
        <button
          type="button"
          onClick={() => void handleNativeShare()}
          className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#F3F4F6] px-3 py-2 text-xs font-medium text-[#111315] hover:bg-[#E5E7EB] transition-colors min-h-[40px]"
        >
          <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Compartir desde este dispositivo</span>
        </button>
      )}
    </div>
  );
};
