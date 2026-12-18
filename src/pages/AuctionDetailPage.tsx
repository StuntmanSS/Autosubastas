import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Bookmark, BookmarkCheck, Lock, ShieldCheck } from 'lucide-react';
import { ShareAuctionBar } from '../components/ShareAuctionBar';
import { VehicleImage } from '../components/VehicleImage';
import { useAuth } from '../context/AuthContext';
import { SHOWCASE_AUCTIONS } from '../data/showcaseCatalog';
import {
  CATEGORY_LABELS,
  STATUS_LABELS,
  formatCurrencyEur,
  formatDateTimeEs,
  formatKilometers,
  formatRelativeTimeEs,
  getCountdown,
  getEffectiveStatusLabel,
} from '../lib/format';
import {
  finalizeExpiredAuction,
  findAuctionBySlugOrId,
  getAuctionPrivateDetails,
  isFollowingAuction,
  placeAtomicBid,
  subscribeToAuction,
  subscribeToAuctionBids,
  toggleWatchlist,
} from '../services/auctionService';
import type { Auction, AuctionPrivateDetails, Bid } from '../types/models';

export const AuctionDetailPage: React.FC = () => {
  const { slugOrId = '' } = useParams();
  const { firebaseUser, userAccount, isAdmin, settings, openAuthModal } = useAuth();

  const [auction, setAuction] = useState<Auction | null>(null);
  const [bids, setBids] = useState<Bid[]>([]);
  const [privateDetails, setPrivateDetails] = useState<AuctionPrivateDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedPhotoIdx, setSelectedPhotoIdx] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [bidAmountInput, setBidAmountInput] = useState('');
  const [submittingBid, setSubmittingBid] = useState(false);
  const [bidError, setBidError] = useState<string | null>(null);
  const [bidSuccess, setBidSuccess] = useState<string | null>(null);

  const [following, setFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);

  // Cargar lote por slug o ID y suscribirse en tiempo real si existe en Firestore
  useEffect(() => {
    let active = true;
    let unsubAuction: (() => void) | null = null;
    let unsubBids: (() => void) | null = null;

    setLoading(true);
    setSelectedPhotoIdx(0);
    setBidError(null);
    setBidSuccess(null);

    void findAuctionBySlugOrId(slugOrId).then((found) => {
      if (!active) return;
      if (!found) {
        setAuction(null);
        setBids([]);
        setLoading(false);
        return;
      }

      setAuction(found);
      setLoading(false);

      if (found.isShowcasePreview) {
        const seed = SHOWCASE_AUCTIONS.find((s) => s.auction.id === found.id);
        setBids(seed ? seed.sampleBids : []);
        return;
      }

      unsubAuction = subscribeToAuction(
        found.id,
        (live) => {
          if (active && live) setAuction(live);
        },
        () => {
          // Mantener última instantánea conocida
        }
      );

      unsubBids = subscribeToAuctionBids(
        found.id,
        (liveBids) => {
          if (active) setBids(liveBids);
        },
        () => {
          // Silenciar si aún no hay pujas o no es público
        }
      );
    });

    return () => {
      active = false;
      if (unsubAuction) unsubAuction();
      if (unsubBids) unsubBids();
    };
  }, [slugOrId]);

  // Actualizar título de pestaña para compartir y SEO básico
  useEffect(() => {
    if (auction) {
      document.title = `${auction.title} — AutoSubastas`;
    }
    return () => {
      document.title = 'AutoSubastas — Subastas de vehículos clásicos, deportivos y de ocasión';
    };
  }, [auction]);

  // Reloj en directo cada segundo
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Comprobar seguimiento y cargar datos privados SOLO si es vendedor o admin
  useEffect(() => {
    if (!auction || auction.isShowcasePreview || !firebaseUser) {
      setPrivateDetails(null);
      setFollowing(false);
      return;
    }

    void isFollowingAuction(firebaseUser.uid, auction.id).then(setFollowing);

    if (isAdmin || auction.sellerId === firebaseUser.uid) {
      void getAuctionPrivateDetails(auction.id)
        .then(setPrivateDetails)
        .catch(() => setPrivateDetails(null));
    } else {
      setPrivateDetails(null);
    }
  }, [auction?.id, auction?.sellerId, auction?.isShowcasePreview, firebaseUser?.uid, isAdmin]);

  // Cierre automático validado por servidor si el tiempo llegó a cero
  const countdown = useMemo(
    () => (auction ? getCountdown(auction.endsAt, nowMs) : null),
    [auction, nowMs]
  );

  useEffect(() => {
    if (
      auction &&
      !auction.isShowcasePreview &&
      auction.status === 'active' &&
      countdown?.expired &&
      firebaseUser
    ) {
      void finalizeExpiredAuction(auction.id);
    }
  }, [auction?.id, auction?.status, auction?.isShowcasePreview, countdown?.expired, firebaseUser]);

  const minNextBid = useMemo(() => {
    if (!auction) return 0;
    return auction.currentBid === 0
      ? auction.startingPrice
      : auction.currentBid + auction.minIncrement;
  }, [auction]);

  useEffect(() => {
    if (minNextBid > 0) {
      setBidAmountInput(String(minNextBid));
    }
  }, [minNextBid]);

  const handlePlaceBid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auction) return;
    setBidError(null);
    setBidSuccess(null);

    if (!firebaseUser || !userAccount) {
      openAuthModal('Inicia sesión con tu cuenta verificada para participar en esta subasta.');
      return;
    }

    if (auction.isShowcasePreview) {
      setBidError(
        isAdmin
          ? 'Este lote está en modo vista previa. Activa el catálogo inicial en Firestore desde la portada o Administración para habilitar pujas reales.'
          : 'Este lote es una vista previa inicial. Las pujas en vivo estarán disponibles en cuanto el administrador active el catálogo.'
      );
      return;
    }

    const numericAmount = Number(bidAmountInput.replace(/[^\d]/g, ''));
    if (!Number.isFinite(numericAmount) || numericAmount < minNextBid) {
      setBidError(`Introduce un importe mínimo de ${formatCurrencyEur(minNextBid)}.`);
      return;
    }

    setSubmittingBid(true);
    try {
      const res = await placeAtomicBid({
        auctionId: auction.id,
        amount: numericAmount,
        user: firebaseUser,
        userAccount,
        settings,
      });
      const messages: string[] = [
        `Puja registrada correctamente por ${formatCurrencyEur(numericAmount)}.`,
      ];
      if (res.reserveMet && auction.hasReserve && !auction.reserveMet) {
        messages.push('Se ha alcanzado el precio de reserva.');
      }
      if (res.extended) {
        messages.push(
          `Se ha aplicado una extensión anti-sniping de ${res.extensionSeconds} segundos.`
        );
      }
      setBidSuccess(messages.join(' '));
    } catch (err) {
      setBidError(
        err instanceof Error ? err.message : 'No se pudo procesar tu puja. Inténtalo de nuevo.'
      );
    } finally {
      setSubmittingBid(false);
    }
  };

  const handleToggleFollow = async () => {
    if (!auction) return;
    if (!firebaseUser) {
      openAuthModal('Accede a tu cuenta para seguir esta subasta.');
      return;
    }
    setFollowBusy(true);
    setBidError(null);
    try {
      const next = await toggleWatchlist(firebaseUser.uid, auction, following);
      setFollowing(next);
    } catch (err) {
      setBidError(err instanceof Error ? err.message : 'No se pudo actualizar el seguimiento.');
    } finally {
      setFollowBusy(false);
    }
  };

  if (loading) {
    return (
      <main className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-12">
        <div className="animate-pulse space-y-6">
          <div className="h-5 w-40 bg-[#ECEEEB] rounded" />
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-7 aspect-[4/3] bg-[#ECEEEB] rounded-2xl" />
            <div className="lg:col-span-5 h-96 bg-[#ECEEEB] rounded-2xl" />
          </div>
        </div>
      </main>
    );
  }

  if (!auction) {
    return (
      <main className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-16 text-center">
        <h1 className="font-display text-3xl font-semibold text-[#111315]">
          Subasta no encontrada
        </h1>
        <p className="mt-3 text-sm text-[#555D66]">
          El anuncio puede haber sido retirado o aún encontrarse pendiente de moderación.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[#111315] px-5 py-2.5 text-sm font-medium text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Volver al catálogo</span>
        </Link>
      </main>
    );
  }

  const gallery =
    auction.galleryImages && auction.galleryImages.length > 0
      ? auction.galleryImages
      : [auction.coverImage];
  const isSeller = Boolean(firebaseUser && auction.sellerId === firebaseUser.uid);
  const isHighestBidder = Boolean(firebaseUser && auction.highestBidderId === firebaseUser.uid);
  const canBid = auction.status === 'active' && !countdown?.expired && !isSeller;

  return (
    <main className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      <div className="mb-5 flex items-center justify-between gap-4">
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-sm font-medium text-[#555D66] hover:text-[#111315] transition-colors"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Volver a subastas</span>
        </Link>

        <button
          type="button"
          disabled={followBusy}
          onClick={() => void handleToggleFollow()}
          className="inline-flex items-center gap-2 rounded-lg border border-[#E4E6E8] bg-white px-3.5 py-2 text-xs font-medium text-[#111315] hover:bg-[#F8F8F6] transition-colors min-h-[40px]"
        >
          {following ? (
            <>
              <BookmarkCheck className="h-4 w-4 text-[#B91C1C]" aria-hidden="true" />
              <span>Siguiendo lote</span>
            </>
          ) : (
            <>
              <Bookmark className="h-4 w-4 text-[#555D66]" aria-hidden="true" />
              <span>Seguir subasta</span>
            </>
          )}
        </button>
      </div>

      {/* Estructura PDP contigua: galería izquierda + módulo de puja estable derecha */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Columna izquierda: Galería + Descripción + Ficha técnica */}
        <div className="lg:col-span-7 space-y-8">
          <div>
            <div className="overflow-hidden rounded-2xl bg-[#ECEEEB] border border-[#E4E6E8] aspect-[4/3]">
              <VehicleImage
                src={gallery[selectedPhotoIdx] || auction.coverImage}
                alt={auction.title}
                loading="eager"
                className="h-full w-full object-cover"
              />
            </div>

            {gallery.length > 1 && (
              <div className="mt-3 grid grid-cols-4 sm:grid-cols-6 gap-2.5">
                {gallery.map((photo, idx) => (
                  <button
                    key={`${photo}-${idx}`}
                    type="button"
                    onClick={() => setSelectedPhotoIdx(idx)}
                    className={`overflow-hidden rounded-lg aspect-[4/3] border transition-colors ${
                      idx === selectedPhotoIdx
                        ? 'border-[#B91C1C] ring-1 ring-[#B91C1C]'
                        : 'border-[#E4E6E8] opacity-80 hover:opacity-100'
                    }`}
                  >
                    <VehicleImage
                      src={photo}
                      alt={`${auction.title} vista ${idx + 1}`}
                      className="h-full w-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Ficha técnica estructurada */}
          <section className="rounded-xl bg-white border border-[#E4E6E8] p-6">
            <h2 className="font-display text-xl font-semibold text-[#111315]">
              Ficha técnica del vehículo
            </h2>
            <dl className="mt-5 grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-4 text-sm">
              <div>
                <dt className="text-xs text-[#6B7280]">Marca y modelo</dt>
                <dd className="mt-0.5 font-medium text-[#111315]">
                  {auction.make} {auction.model}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#6B7280]">Año</dt>
                <dd className="mt-0.5 font-mono tabular-nums font-medium text-[#111315]">
                  {auction.year}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#6B7280]">Kilometraje</dt>
                <dd className="mt-0.5 font-mono tabular-nums font-medium text-[#111315]">
                  {formatKilometers(auction.mileageKm)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#6B7280]">Combustible</dt>
                <dd className="mt-0.5 font-medium text-[#111315]">{auction.fuel}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#6B7280]">Transmisión</dt>
                <dd className="mt-0.5 font-medium text-[#111315]">{auction.transmission}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#6B7280]">Potencia</dt>
                <dd className="mt-0.5 font-mono tabular-nums font-medium text-[#111315]">
                  {auction.powerHp} CV
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#6B7280]">Color exterior</dt>
                <dd className="mt-0.5 font-medium text-[#111315]">{auction.exteriorColor}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#6B7280]">Ubicación</dt>
                <dd className="mt-0.5 font-medium text-[#111315]">
                  {auction.location}, {auction.province}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#6B7280]">Categoría</dt>
                <dd className="mt-0.5 font-medium text-[#111315]">
                  {CATEGORY_LABELS[auction.category]}
                </dd>
              </div>
            </dl>
          </section>

          {/* Descripción y puntos clave */}
          <section className="rounded-xl bg-white border border-[#E4E6E8] p-6 space-y-6">
            <div>
              <h2 className="font-display text-xl font-semibold text-[#111315]">
                Descripción e historial
              </h2>
              <p className="mt-3 text-sm sm:text-[15px] leading-relaxed text-[#374151] whitespace-pre-line">
                {auction.description}
              </p>
            </div>

            {auction.highlights && auction.highlights.length > 0 && (
              <div className="pt-5 border-t border-[#ECEEEB]">
                <h3 className="text-sm font-semibold text-[#111315]">Aspectos destacados</h3>
                <ul className="mt-3 space-y-2 text-sm text-[#374151] list-disc pl-5">
                  {auction.highlights.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* Información privada: SOLO visible para vendedor propietario o administrador */}
          {privateDetails && (isAdmin || isSeller) && (
            <section className="rounded-xl bg-[#111315] text-white p-6">
              <div className="flex items-center gap-2 text-xs font-medium text-[#FCA5A5]">
                <Lock className="h-4 w-4" aria-hidden="true" />
                <span>Información privada (solo visible para vendedor y administración)</span>
              </div>
              <dl className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-xs text-white/60">Precio de reserva confidencial</dt>
                  <dd className="mt-0.5 font-mono tabular-nums font-semibold">
                    {privateDetails.reservePrice > 0
                      ? `${formatCurrencyEur(privateDetails.reservePrice)} (${
                          auction.currentBid >= privateDetails.reservePrice
                            ? 'Alcanzada'
                            : 'No alcanzada aún'
                        })`
                      : 'Sin reserva'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-white/60">Bastidor (VIN)</dt>
                  <dd className="mt-0.5 font-mono">{privateDetails.vin || 'No indicado'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-white/60">Matrícula</dt>
                  <dd className="mt-0.5 font-mono">
                    {privateDetails.registrationPlate || 'No indicada'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-white/60">Contacto del vendedor</dt>
                  <dd className="mt-0.5">
                    {privateDetails.sellerEmail}
                    {privateDetails.sellerPhone ? ` · ${privateDetails.sellerPhone}` : ''}
                  </dd>
                </div>
              </dl>
            </section>
          )}
        </div>

        {/* Columna derecha: Módulo de puja en vivo + Historial + Compartir */}
        <aside className="lg:col-span-5 lg:sticky lg:top-20 space-y-6">
          <div className="rounded-xl bg-white border border-[#E4E6E8] p-6 space-y-5">
            <div>
              <div className="flex items-center flex-wrap gap-2 text-xs text-[#555D66]">
                <span
                  className={
                    auction.isShowcasePreview
                      ? 'font-semibold text-[#92400E]'
                      : 'font-semibold text-[#166534]'
                  }
                >
                  {auction.isShowcasePreview ? 'Ejemplo ficticio' : 'Anuncio real'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{getEffectiveStatusLabel(auction, nowMs)}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {auction.hasReserve
                    ? auction.reserveMet
                      ? 'Reserva alcanzada'
                      : 'Con precio de reserva'
                    : 'Sin reserva'}
                </span>
                <span aria-hidden="true">·</span>
                <span>Vendedor: {auction.sellerName}</span>
              </div>

              <h1 className="mt-2 font-display text-2xl sm:text-3xl font-semibold text-[#111315] leading-tight">
                {auction.title}
              </h1>
            </div>

            {/* Bloque de precio y cuenta atrás */}
            <div className="grid grid-cols-2 gap-4 py-4 border-y border-[#ECEEEB]">
              <div>
                <span className="block text-xs text-[#6B7280]">
                  {auction.currentBid > 0 ? 'Puja más alta' : 'Precio de salida'}
                </span>
                <span className="mt-1 block font-mono text-2xl sm:text-3xl font-semibold tabular-nums text-[#111315]">
                  {formatCurrencyEur(
                    auction.currentBid > 0 ? auction.currentBid : auction.startingPrice
                  )}
                </span>
                <span className="mt-0.5 block text-xs text-[#555D66]">
                  {auction.bidCount} {auction.bidCount === 1 ? 'puja' : 'pujas'}
                  {auction.highestBidderName ? ` · ${auction.highestBidderName}` : ''}
                </span>
              </div>

              <div>
                <span className="block text-xs text-[#6B7280]">Cierre de subasta</span>
                <span
                  className={`mt-1 block font-mono text-2xl sm:text-3xl font-semibold tabular-nums ${
                    countdown?.urgent ? 'text-[#B91C1C]' : 'text-[#111315]'
                  }`}
                >
                  {auction.status === 'active' && !countdown?.expired
                    ? countdown?.compact
                    : getEffectiveStatusLabel(auction, nowMs)}
                </span>
                <span className="mt-0.5 block text-xs text-[#555D66]">
                  {formatDateTimeEs(auction.endsAt)}
                </span>
              </div>
            </div>

            {auction.cancelReason && (
              <div className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] p-3.5 text-xs text-[#991B1B]">
                <strong>Motivo:</strong> {auction.cancelReason}
              </div>
            )}

            {/* Formulario de puja (bloqueado en ejemplos ficticios para no simular operaciones) */}
            {auction.isShowcasePreview ? (
              <div className="rounded-lg bg-[#FFFBEB] border border-[#FDE68A] p-4 space-y-2.5 text-xs text-[#92400E]">
                <p className="font-semibold">
                  Vehículo de ejemplo ficticio — Solo referencia visual
                </p>
                <p className="leading-relaxed">
                  Este anuncio forma parte del catálogo de muestra para mantener el diseño durante la
                  transición a datos reales. Las pujas reales en Firestore funcionan exclusivamente
                  sobre vehículos publicados por usuarios o activados en la base de datos.
                </p>
                <Link
                  to="/publicar"
                  className="inline-flex items-center justify-center rounded-lg bg-[#111315] px-4 py-2 text-xs font-semibold text-white hover:bg-[#272B30] transition-colors"
                >
                  Publicar un vehículo real
                </Link>
              </div>
            ) : canBid ? (
              <form onSubmit={(e) => void handlePlaceBid(e)} className="space-y-3.5">
                {isHighestBidder && (
                  <p className="rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] px-3.5 py-2.5 text-xs font-medium text-[#166534]">
                    Actualmente lideras esta subasta con la puja más alta.
                  </p>
                )}

                <div>
                  <label
                    htmlFor="bid-amount"
                    className="block text-xs font-medium text-[#111315] mb-1.5"
                  >
                    Tu puja en euros (mínimo {formatCurrencyEur(minNextBid)})
                  </label>
                  <div className="flex items-stretch gap-2">
                    <input
                      id="bid-amount"
                      type="number"
                      min={minNextBid}
                      step={auction.minIncrement}
                      value={bidAmountInput}
                      onChange={(e) => setBidAmountInput(e.target.value)}
                      className="flex-1 rounded-lg border border-[#D4D7DC] bg-white px-3.5 py-2.5 font-mono text-base font-semibold tabular-nums text-[#111315] min-h-[46px]"
                      required
                    />
                    <button
                      type="submit"
                      disabled={submittingBid}
                      className="rounded-lg bg-[#B91C1C] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#991B1B] disabled:opacity-60 transition-colors whitespace-nowrap min-h-[46px]"
                    >
                      {submittingBid ? 'Enviando...' : 'Pujar ahora'}
                    </button>
                  </div>
                </div>

                {/* Accesos rápidos de incremento */}
                <div className="flex flex-wrap gap-2">
                  {[0, 1, 2].map((mult) => {
                    const quick = minNextBid + mult * auction.minIncrement;
                    return (
                      <button
                        key={quick}
                        type="button"
                        onClick={() => setBidAmountInput(String(quick))}
                        className="rounded-md border border-[#E4E6E8] bg-[#F8F8F6] px-3 py-1.5 font-mono text-xs tabular-nums text-[#111315] hover:border-[#111315] transition-colors"
                      >
                        {formatCurrencyEur(quick)}
                      </button>
                    );
                  })}
                </div>

                {bidError && (
                  <p className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] px-3.5 py-2.5 text-xs text-[#991B1B]">
                    {bidError}
                  </p>
                )}

                {bidSuccess && (
                  <p className="rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] px-3.5 py-2.5 text-xs text-[#166534]">
                    {bidSuccess}
                  </p>
                )}

                <div className="flex items-start gap-2 text-xs text-[#6B7280] pt-1">
                  <ShieldCheck className="h-4 w-4 text-[#111315] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Incremento mínimo {formatCurrencyEur(auction.minIncrement)}. Comisión comprador:{' '}
                    {settings.commissionsEnabled
                      ? formatCurrencyEur(settings.buyerCommissionEur)
                      : '0 € (fase gratuita)'}
                    .
                  </span>
                </div>
              </form>
            ) : (
              <div className="rounded-lg bg-[#F8F8F6] border border-[#E4E6E8] p-4 text-sm text-[#555D66]">
                {isSeller
                  ? 'Eres el vendedor de este vehículo. Por seguridad y transparencia no está permitido pujar en tus propios anuncios.'
                  : auction.status === 'active' && countdown?.expired
                    ? 'El plazo de esta subasta ha concluido y ya no admite nuevas pujas. Cierre pendiente de confirmación en servidor.'
                    : `Esta subasta se encuentra en estado: ${STATUS_LABELS[auction.status]}.`}
              </div>
            )}

            {/* Barra para compartir enlace individual */}
            <ShareAuctionBar auction={auction} />
          </div>

          {/* Historial de pujas en directo */}
          <div className="rounded-xl bg-white border border-[#E4E6E8] p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-[#111315]">
                Historial de pujas
              </h2>
              <span className="font-mono text-xs tabular-nums text-[#6B7280]">
                {bids.length} recientes
              </span>
            </div>

            {bids.length === 0 ? (
              <p className="mt-4 text-sm text-[#555D66]">
                Aún no hay pujas registradas. Sé el primero en abrir la puja desde{' '}
                <span className="font-mono tabular-nums font-medium text-[#111315]">
                  {formatCurrencyEur(auction.startingPrice)}
                </span>
                .
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-[#ECEEEB]">
                {bids.map((bid, idx) => (
                  <li
                    key={bid.id}
                    className="py-3 flex items-center justify-between gap-3 text-sm"
                  >
                    <div>
                      <span className="font-medium text-[#111315]">
                        {bid.bidderName}
                        {idx === 0 ? ' (líder)' : ''}
                      </span>
                      <span className="block text-xs text-[#6B7280]">
                        {formatRelativeTimeEs(bid.createdAt)}
                      </span>
                    </div>
                    <span className="font-mono font-semibold tabular-nums text-[#111315]">
                      {formatCurrencyEur(bid.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
};
