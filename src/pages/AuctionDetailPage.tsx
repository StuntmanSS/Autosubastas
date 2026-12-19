import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Clock,
  Edit3,
  FileCheck2,
  Lock,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { ShareAuctionBar } from '../components/ShareAuctionBar';
import {
  VehicleConditionCompactLabels,
  VehicleConditionPanel,
} from '../components/VehicleConditionBadges';
import { VehicleImage } from '../components/VehicleImage';
import { YouTubeEmbed } from '../components/YouTubeEmbed';
import { useAuth } from '../context/AuthContext';
import {
  CATEGORY_LABELS,
  STATUS_LABELS,
  formatCurrencyEur,
  formatDateTimeEs,
  formatKilometers,
  formatRelativeTimeEs,
  getCountdown,
  getEffectiveStatusLabel,
  hasReachedAntiSnipingCap,
  toDate,
} from '../lib/format';
import {
  LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE,
  isLocalPreviewWriteBlockedError,
} from '../lib/previewMode';
import {
  finalizeExpiredAuction,
  findAuctionBySlugOrId,
  getAuctionApprovedSnapshot,
  getAuctionPrivateDetails,
  isFollowingAuction,
  placeAtomicBid,
  subscribeToAuction,
  subscribeToAuctionBids,
  toggleWatchlist,
} from '../services/auctionService';
import {
  isDemoAuction,
  type Auction,
  type AuctionApprovedSnapshot,
  type AuctionPrivateDetails,
  type Bid,
} from '../types/models';

export const AuctionDetailPage: React.FC = () => {
  const { slugOrId = '' } = useParams();
  const { firebaseUser, userAccount, isAdmin, isLocalPreview, settings, openAuthModal } = useAuth();

  const [auction, setAuction] = useState<Auction | null>(null);
  const [bids, setBids] = useState<Bid[]>([]);
  const [privateDetails, setPrivateDetails] = useState<AuctionPrivateDetails | null>(null);
  const [approvedSnapshot, setApprovedSnapshot] = useState<AuctionApprovedSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedPhotoIdx, setSelectedPhotoIdx] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [bidAmountInput, setBidAmountInput] = useState('');
  const [confirmingBidAmount, setConfirmingBidAmount] = useState<number | null>(null);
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
    setConfirmingBidAmount(null);
    setApprovedSnapshot(null);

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

      if (isDemoAuction(found) && !isLocalPreview) {
        setBids([]);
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

      void getAuctionApprovedSnapshot(found.id).then((snap) => {
        if (active) setApprovedSnapshot(snap);
      });
    });

    return () => {
      active = false;
      if (unsubAuction) unsubAuction();
      if (unsubBids) unsubBids();
    };
  }, [slugOrId]);

  useEffect(() => {
    if (auction) {
      document.title = `${auction.title} — AutoSubastas`;
    }
    return () => {
      document.title = 'AutoSubastas — Subastas de vehículos clásicos, deportivos y de ocasión';
    };
  }, [auction]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Seguimiento y datos privados para vendedor o administrador (solo lectura en previsualización)
  useEffect(() => {
    if (!auction || (!isLocalPreview && isDemoAuction(auction)) || !firebaseUser) {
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
  }, [
    auction?.id,
    auction?.sellerId,
    auction?.isShowcasePreview,
    auction?.isDemo,
    firebaseUser?.uid,
    isAdmin,
    isLocalPreview,
  ]);

  const countdown = useMemo(
    () => (auction ? getCountdown(auction.endsAt, nowMs) : null),
    [auction, nowMs]
  );

  useEffect(() => {
    if (
      !isLocalPreview &&
      auction &&
      !isDemoAuction(auction) &&
      auction.status === 'active' &&
      countdown?.expired &&
      firebaseUser
    ) {
      void finalizeExpiredAuction(auction.id);
    }
  }, [
    auction?.id,
    auction?.status,
    auction?.isShowcasePreview,
    auction?.isDemo,
    countdown?.expired,
    firebaseUser,
    isLocalPreview,
  ]);

  const minNextBid = useMemo(() => {
    if (!auction) return 0;
    return auction.currentBid === 0
      ? auction.startingPrice
      : auction.currentBid + auction.minIncrement;
  }, [auction]);

  useEffect(() => {
    if (minNextBid > 0) {
      setBidAmountInput(String(minNextBid));
      setConfirmingBidAmount(null);
    }
  }, [minNextBid]);

  const handleRequestBidConfirmation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!auction) return;
    setBidError(null);
    setBidSuccess(null);

    if (isLocalPreview) {
      return;
    }

    if (!firebaseUser || !userAccount) {
      openAuthModal('Inicia sesión con tu cuenta verificada para participar en esta subasta.');
      return;
    }

    if (isDemoAuction(auction)) {
      setBidError(
        'Este vehículo pertenece al catálogo de demostración de desarrollo y no admite pujas reales.'
      );
      return;
    }

    if (auction.sellerId === firebaseUser.uid) {
      setBidError('No puedes pujar en un vehículo publicado por ti mismo.');
      return;
    }

    if (auction.highestBidderId && auction.highestBidderId === firebaseUser.uid) {
      setBidError('Ya tienes la puja más alta en esta subasta.');
      return;
    }

    if (Date.now() < toDate(auction.startsAt).getTime()) {
      setBidError('Esta subasta todavía no ha comenzado.');
      return;
    }

    const numericAmount = Number(bidAmountInput.replace(/[^\d]/g, ''));
    if (!Number.isFinite(numericAmount) || numericAmount < minNextBid) {
      setBidError(`Introduce un importe mínimo de ${formatCurrencyEur(minNextBid)}.`);
      return;
    }

    setConfirmingBidAmount(numericAmount);
  };

  const handleConfirmBid = async () => {
    if (!auction || !firebaseUser || !userAccount || confirmingBidAmount === null) return;
    if (isLocalPreview) return;
    setBidError(null);
    setBidSuccess(null);
    setSubmittingBid(true);

    try {
      const res = await placeAtomicBid({
        auctionId: auction.id,
        amount: confirmingBidAmount,
        user: firebaseUser,
        userAccount,
        settings,
      });
      const messages: string[] = [
        `Puja registrada correctamente por ${formatCurrencyEur(confirmingBidAmount)}.`,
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
      setConfirmingBidAmount(null);
    } catch (err) {
      if (isLocalPreviewWriteBlockedError(err)) {
        return;
      }
      console.error('Error al registrar puja:', err);
      setBidError(
        err instanceof Error ? err.message : 'No se pudo procesar tu puja. Inténtalo de nuevo.'
      );
    } finally {
      setSubmittingBid(false);
    }
  };

  const handleToggleFollow = async () => {
    if (!auction || isLocalPreview) return;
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
      if (isLocalPreviewWriteBlockedError(err)) {
        return;
      }
      console.error('Error al actualizar seguimiento:', err);
      setBidError(err instanceof Error ? err.message : 'No se pudo actualizar el seguimiento.');
    } finally {
      setFollowBusy(false);
    }
  };

  if (loading) {
    return (
      <main className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-12">
        <div className="animate-pulse space-y-6">
          <div className="h-5 w-40 bg-[#DCE3EC] rounded" />
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-7 aspect-[4/3] bg-[#DCE3EC] rounded-2xl" />
            <div className="lg:col-span-5 h-96 bg-[#DCE3EC] rounded-2xl" />
          </div>
        </div>
      </main>
    );
  }

  if (!auction) {
    return (
      <main className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-16 text-center">
        <h1 className="font-display text-3xl font-semibold text-[#0F1E36]">
          Subasta no encontrada
        </h1>
        <p className="mt-3 text-sm text-[#475569]">
          El anuncio puede haber sido retirado o aún encontrarse en revisión.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[#0F1E36] px-5 py-2.5 text-sm font-medium text-white min-h-[44px]"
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
  const startsAtMs = toDate(auction.startsAt).getTime();
  const isUpcoming = auction.status === 'active' && startsAtMs > nowMs;
  const startsCountdown = isUpcoming ? getCountdown(auction.startsAt, nowMs) : null;
  const antiSnipingCapReached = hasReachedAntiSnipingCap(auction);
  const canBid =
    auction.status === 'active' &&
    !isUpcoming &&
    !countdown?.expired &&
    !isSeller &&
    !isHighestBidder;
  const isLive = auction.status === 'active' && !isUpcoming && !countdown?.expired;

  return (
    <main className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      {/* Navegación superior y acciones */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-sm font-medium text-[#475569] hover:text-[#0F1E36] transition-colors min-h-[40px]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Volver a subastas</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {isSeller && auction.status === 'draft' && (
            <Link
              to={`/publicar?draft=${auction.id}`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F1E36] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1A2F50] min-h-[40px]"
            >
              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Seguir editando borrador</span>
            </Link>
          )}
          {isSeller && auction.status === 'rejected' && (
            <Link
              to={`/publicar?resubmit=${auction.id}`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#C2410C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#9A3412] min-h-[40px]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Crear nueva versión (v{(auction.version || 1) + 1})</span>
            </Link>
          )}
          {!isDemoAuction(auction) && auction.status !== 'draft' && (
            <button
              type="button"
              disabled={followBusy || isLocalPreview}
              title={isLocalPreview ? LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE : undefined}
              onClick={() => void handleToggleFollow()}
              className="inline-flex items-center gap-2 rounded-lg border border-[#DCE3EC] bg-white px-3.5 py-2 text-xs font-semibold text-[#0F1E36] hover:bg-[#F4F6F9] disabled:opacity-55 disabled:cursor-not-allowed disabled:hover:bg-white transition-colors min-h-[40px]"
            >
              {following ? (
                <>
                  <BookmarkCheck className="h-4 w-4 text-[#C2410C]" aria-hidden="true" />
                  <span>{isLocalPreview ? 'Siguiendo lote (solo vista)' : 'Siguiendo lote'}</span>
                </>
              ) : (
                <>
                  <Bookmark className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
                  <span>{isLocalPreview ? 'Seguir subasta (deshabilitado)' : 'Seguir subasta'}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Encabezado rápido visible arriba del pliegue */}
      <header className="mb-6 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#64748B]">
          <span className="font-semibold text-[#0F1E36] uppercase tracking-wider">
            {CATEGORY_LABELS[auction.category]}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {auction.location}, {auction.province}
          </span>
          <span aria-hidden="true">·</span>
          <span>Vendedor: {auction.sellerName}</span>
          {auction.version && auction.version > 1 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono font-semibold text-[#0F1E36]">
                Versión {auction.version}
              </span>
            </>
          )}
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-semibold text-[#0F1E36] leading-tight">
            {auction.title}
          </h1>
          <VehicleConditionCompactLabels
            itvStatus={auction.itvStatus}
            mechanicalStatus={auction.mechanicalStatus}
            drivableStatus={auction.drivableStatus}
            pickupCondition={auction.pickupCondition}
            compact
          />
        </div>
      </header>

      {/* Estructura PDP contigua: galería + vídeo + estado izquierda / módulo de puja estable derecha */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* COLUMNA IZQUIERDA (7 cols) */}
        <div className="lg:col-span-7 space-y-7">
          {/* Galería fotográfica */}
          <div className="space-y-3">
            <div className="overflow-hidden rounded-2xl bg-[#E5EAF2] border border-[#DCE3EC] aspect-[4/3]">
              <VehicleImage
                src={gallery[selectedPhotoIdx] || auction.coverImage}
                alt={auction.title}
                loading="eager"
                className="h-full w-full object-cover"
              />
            </div>

            {gallery.length > 1 && (
              <div className="grid grid-cols-4 sm:grid-cols-6 gap-2.5">
                {gallery.map((photo, idx) => (
                  <button
                    key={`${photo}-${idx}`}
                    type="button"
                    onClick={() => setSelectedPhotoIdx(idx)}
                    className={`overflow-hidden rounded-lg aspect-[4/3] border transition-all ${
                      idx === selectedPhotoIdx
                        ? 'border-[#C2410C] ring-2 ring-[#C2410C]/40'
                        : 'border-[#DCE3EC] opacity-80 hover:opacity-100'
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

          {/* Vídeo opcional de YouTube (solo si existe videoId válido) */}
          {auction.youtubeVideoId && (
            <YouTubeEmbed videoId={auction.youtubeVideoId} vehicleTitle={auction.title} />
          )}

          {/* Bloque estructurado y visible de Estado y Condiciones (ITV, Mecánica, Arranque, Desplazamiento, Recogida) */}
          <VehicleConditionPanel auction={auction} />

          {/* Ficha técnica */}
          <section className="rounded-xl bg-white border border-[#DCE3EC] p-6">
            <h2 className="font-display text-xl font-semibold text-[#0F1E36]">
              Ficha técnica del vehículo
            </h2>
            <dl className="mt-5 grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-4 text-sm">
              <div>
                <dt className="text-xs text-[#64748B]">Marca y modelo</dt>
                <dd className="mt-0.5 font-semibold text-[#1E293B]">
                  {auction.make} {auction.model}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#64748B]">Año</dt>
                <dd className="mt-0.5 font-mono tabular-nums font-semibold text-[#1E293B]">
                  {auction.year}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#64748B]">Kilometraje</dt>
                <dd className="mt-0.5 font-mono tabular-nums font-semibold text-[#1E293B]">
                  {formatKilometers(auction.mileageKm)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#64748B]">Combustible</dt>
                <dd className="mt-0.5 font-semibold text-[#1E293B]">{auction.fuel}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#64748B]">Transmisión</dt>
                <dd className="mt-0.5 font-semibold text-[#1E293B]">{auction.transmission}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#64748B]">Potencia</dt>
                <dd className="mt-0.5 font-mono tabular-nums font-semibold text-[#1E293B]">
                  {auction.powerHp} CV
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#64748B]">Color exterior</dt>
                <dd className="mt-0.5 font-semibold text-[#1E293B]">{auction.exteriorColor}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#64748B]">Ubicación</dt>
                <dd className="mt-0.5 font-semibold text-[#1E293B]">
                  {auction.location}, {auction.province}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#64748B]">Categoría</dt>
                <dd className="mt-0.5 font-semibold text-[#1E293B]">
                  {CATEGORY_LABELS[auction.category]}
                </dd>
              </div>
            </dl>
          </section>

          {/* Descripción y aspectos destacados */}
          <section className="rounded-xl bg-white border border-[#DCE3EC] p-6 space-y-6">
            <div>
              <h2 className="font-display text-xl font-semibold text-[#0F1E36]">
                Descripción e historial
              </h2>
              <p className="mt-3 text-sm sm:text-[15px] leading-relaxed text-[#334155] whitespace-pre-line">
                {auction.description}
              </p>
            </div>

            {auction.highlights && auction.highlights.length > 0 && (
              <div className="pt-5 border-t border-[#EDF1F7]">
                <h3 className="text-sm font-semibold text-[#0F1E36]">Aspectos destacados</h3>
                <ul className="mt-3 space-y-2 text-sm text-[#334155] list-disc pl-5">
                  {auction.highlights.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* Garantía de inmutabilidad e instantánea de aprobación */}
          {approvedSnapshot && (
            <section className="rounded-xl bg-[#EDF1F7] border border-[#DCE3EC] p-5 flex items-start gap-3">
              <FileCheck2 className="h-5 w-5 text-[#0F1E36] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-xs text-[#334155] space-y-1">
                <p className="font-semibold text-[#0F1E36]">
                  Anuncio inmutable — Instantánea de aprobación archivada (v
                  {approvedSnapshot.version})
                </p>
                <p className="leading-relaxed">
                  Los datos técnicos, estado mecánico, ITV, condiciones de recogida, fotografías
                  ({approvedSnapshot.galleryImages.length})
                  {approvedSnapshot.youtubeVideoId ? ' y vídeo de YouTube' : ''} quedaron
                  congelados e inmutables en servidor tras su aprobación el{' '}
                  <strong className="font-mono">{formatDateTimeEs(approvedSnapshot.approvedAt)}</strong>.
                </p>
              </div>
            </section>
          )}

          {/* Información privada: SOLO visible para vendedor propietario o administrador */}
          {privateDetails && (isAdmin || isSeller) && (
            <section className="rounded-xl bg-[#0F1E36] text-white p-6">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#FDBA74]">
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

        {/* COLUMNA DERECHA (5 cols, sticky): MÓDULO DE PUJA PROMINENTE + HISTORIAL */}
        <aside className="lg:col-span-5 lg:sticky lg:top-20 space-y-6">
          <div className="overflow-hidden rounded-2xl bg-white border border-[#DCE3EC] shadow-sm">
            {/* Banda superior Navy con estado de subasta y cuenta atrás */}
            <div className="bg-[#0F1E36] text-white px-6 py-4 flex items-center justify-between gap-4">
              <div>
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                  Estado del lote
                </span>
                <span className="mt-0.5 block text-sm font-semibold text-white">
                  {isUpcoming ? 'Próxima subasta' : getEffectiveStatusLabel(auction, nowMs)}
                </span>
              </div>
              <div className="text-right">
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                  {isUpcoming ? 'Apertura' : 'Cierre'}
                </span>
                <span
                  className={`mt-0.5 inline-flex items-center gap-1.5 font-mono text-lg font-semibold tabular-nums ${
                    isLive && countdown?.urgent ? 'text-[#FDBA74]' : 'text-white'
                  }`}
                >
                  <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {isUpcoming
                      ? `Abre en ${startsCountdown?.compact || ''}`
                      : isLive
                        ? countdown?.compact
                        : formatDateTimeEs(auction.endsAt)}
                  </span>
                </span>
              </div>
            </div>

            <div className="p-6 space-y-5">
              {/* Precio actual y reserva */}
              <div className="flex items-end justify-between gap-4 pb-5 border-b border-[#EDF1F7]">
                <div>
                  <span className="block text-xs font-medium text-[#64748B]">
                    {auction.currentBid > 0 ? 'Puja más alta actual' : 'Precio de salida'}
                  </span>
                  <span className="mt-1 block font-mono text-3xl sm:text-4xl font-bold tabular-nums text-[#0F1E36]">
                    {formatCurrencyEur(
                      auction.currentBid > 0 ? auction.currentBid : auction.startingPrice
                    )}
                  </span>
                  <span className="mt-1 block text-xs text-[#475569]">
                    {auction.bidCount} {auction.bidCount === 1 ? 'puja' : 'pujas'}
                    {auction.highestBidderName ? ` · Líder: ${auction.highestBidderName}` : ''}
                  </span>
                </div>

                <div className="text-right space-y-1">
                  <span
                    className={`inline-block rounded-md border px-2.5 py-1 text-xs font-semibold ${
                      !auction.hasReserve || auction.reserveMet
                        ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]'
                        : 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]'
                    }`}
                  >
                    {!auction.hasReserve
                      ? 'Sin reserva'
                      : auction.reserveMet
                        ? 'Reserva alcanzada'
                        : 'Reserva no alcanzada'}
                  </span>
                  <span className="block text-[11px] font-mono tabular-nums text-[#64748B]">
                    Increm. mín.: {formatCurrencyEur(auction.minIncrement)}
                  </span>
                </div>
              </div>

              {auction.cancelReason && (
                <div className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] p-3.5 text-xs text-[#991B1B]">
                  <strong>Motivo de moderación:</strong> {auction.cancelReason}
                </div>
              )}

              {/* Formulario de puja con confirmación explícita anti-pulsaciones accidentales */}
              {isLocalPreview && isLive ? (
                <div className="space-y-4">
                  <div className="rounded-xl bg-[#F8FAFC] border border-[#DCE3EC] p-4 space-y-1.5 text-xs text-[#334155]">
                    <p className="font-semibold text-[#0F1E36]">
                      Pujas deshabilitadas en modo previsualización
                    </p>
                    <p className="leading-relaxed">
                      {LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE} Puedes consultar los importes, la
                      reserva, la cuenta atrás y el historial ficticio.
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="bid-amount-preview"
                      className="block text-xs font-semibold text-[#0F1E36] mb-1.5"
                    >
                      Siguiente puja orientativa (mínimo {formatCurrencyEur(minNextBid)})
                    </label>
                    <input
                      id="bid-amount-preview"
                      type="number"
                      value={bidAmountInput}
                      readOnly
                      disabled
                      className="w-full rounded-lg border border-[#DCE3EC] bg-[#F4F6F9] px-4 py-3 font-mono text-lg font-bold tabular-nums text-[#64748B] min-h-[48px] cursor-not-allowed"
                    />
                  </div>

                  <button
                    type="button"
                    disabled
                    title={LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE}
                    className="w-full rounded-lg bg-[#94A3B8] px-6 py-3.5 text-sm font-semibold text-white cursor-not-allowed min-h-[48px]"
                  >
                    Pujar ahora (deshabilitado en previsualización)
                  </button>

                  {bidError && (
                    <p className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] px-3.5 py-2.5 text-xs text-[#991B1B]">
                      {bidError}
                    </p>
                  )}

                  <div className="flex items-start gap-2 text-xs text-[#64748B] pt-1">
                    <ShieldCheck
                      className="h-4 w-4 text-[#0F1E36] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>
                      Anti-sniping configurado ({settings.antiSnipingWindowSeconds}s / +
                      {settings.antiSnipingExtensionSeconds}s). Comisión comprador:{' '}
                      {settings.commissionsEnabled
                        ? formatCurrencyEur(settings.buyerCommissionEur)
                        : '0 € (lanzamiento gratuito)'}
                      .
                    </span>
                  </div>
                </div>
              ) : isDemoAuction(auction) ? (
                <div className="rounded-xl bg-[#FFFBEB] border border-[#FDE68A] p-4 space-y-2.5 text-xs text-[#92400E]">
                  <p className="font-semibold">
                    Vehículo de demostración (solo desarrollo — sin pujas reales)
                  </p>
                  <p className="leading-relaxed">
                    Este anuncio es ficticio y existe únicamente para pruebas en desarrollo. No
                    admite pujas, seguimiento ni notificaciones reales.
                  </p>
                  <Link
                    to="/publicar"
                    className="inline-flex items-center justify-center rounded-lg bg-[#0F1E36] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1A2F50] transition-colors min-h-[40px]"
                  >
                    Publicar un vehículo real
                  </Link>
                </div>
              ) : canBid ? (
                <form onSubmit={handleRequestBidConfirmation} className="space-y-4">
                  <div>
                    <label
                      htmlFor="bid-amount"
                      className="block text-xs font-semibold text-[#0F1E36] mb-1.5"
                    >
                      Tu puja en euros (mínimo {formatCurrencyEur(minNextBid)})
                    </label>
                    <input
                      id="bid-amount"
                      type="number"
                      min={minNextBid}
                      step={auction.minIncrement}
                      value={bidAmountInput}
                      onChange={(e) => {
                        setBidAmountInput(e.target.value);
                        setConfirmingBidAmount(null);
                      }}
                      className="w-full rounded-lg border border-[#CBD5E1] bg-[#F4F6F9] focus:bg-white focus:border-[#0F1E36] focus:outline-none px-4 py-3 font-mono text-lg font-bold tabular-nums text-[#0F1E36] min-h-[48px]"
                      required
                    />
                  </div>

                  {/* Accesos rápidos de puja */}
                  <div className="grid grid-cols-3 gap-2">
                    {[0, 1, 2].map((mult) => {
                      const quick = minNextBid + mult * auction.minIncrement;
                      return (
                        <button
                          key={quick}
                          type="button"
                          onClick={() => {
                            setBidAmountInput(String(quick));
                            setConfirmingBidAmount(null);
                          }}
                          className="rounded-lg border border-[#DCE3EC] bg-[#F4F6F9] px-2.5 py-2.5 font-mono text-xs font-semibold tabular-nums text-[#0F1E36] hover:border-[#0F1E36] hover:bg-white transition-colors min-h-[42px]"
                        >
                          {formatCurrencyEur(quick)}
                        </button>
                      );
                    })}
                  </div>

                  {/* Doble confirmación segura contra toques accidentales en móvil */}
                  {confirmingBidAmount !== null ? (
                    <div className="rounded-xl bg-[#FFF7ED] border border-[#FDBA74] p-4 space-y-3">
                      <p className="text-xs font-semibold text-[#9A3412]">
                        Confirma tu puja vinculante por{' '}
                        <span className="font-mono text-sm font-bold">
                          {formatCurrencyEur(confirmingBidAmount)}
                        </span>
                      </p>
                      <p className="text-[11px] text-[#7C2D12] leading-relaxed">
                        La puja se registrará de forma atómica e irrevocable en Firestore.
                      </p>
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          disabled={submittingBid}
                          onClick={() => setConfirmingBidAmount(null)}
                          className="rounded-lg border border-[#DCE3EC] bg-white px-4 py-2.5 text-xs font-semibold text-[#1E293B] hover:bg-[#F4F6F9] min-h-[44px]"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={submittingBid}
                          onClick={() => void handleConfirmBid()}
                          className="rounded-lg bg-[#C2410C] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#9A3412] disabled:opacity-60 min-h-[44px]"
                        >
                          {submittingBid ? 'Registrando...' : 'Confirmar puja'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="submit"
                      disabled={submittingBid}
                      className="w-full rounded-lg bg-[#C2410C] px-6 py-3.5 text-sm font-semibold text-white hover:bg-[#9A3412] disabled:opacity-60 transition-colors min-h-[48px]"
                    >
                      Pujar ahora
                    </button>
                  )}

                  {bidError && (
                    <p className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] px-3.5 py-2.5 text-xs text-[#991B1B]">
                      {bidError}
                    </p>
                  )}

                  {bidSuccess && (
                    <p className="rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] px-3.5 py-2.5 text-xs font-medium text-[#166534]">
                      {bidSuccess}
                    </p>
                  )}

                  <div className="flex items-start gap-2 text-xs text-[#64748B] pt-1">
                    <ShieldCheck
                      className="h-4 w-4 text-[#0F1E36] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>
                      {antiSnipingCapReached
                        ? 'Límite máximo de prórrogas anti-sniping alcanzado (+60 min); la subasta cerrará en la hora fijada.'
                        : `Anti-sniping activo (${settings.antiSnipingWindowSeconds}s / +${settings.antiSnipingExtensionSeconds}s, máx. +60 min).`}{' '}
                      Comisión comprador:{' '}
                      {settings.commissionsEnabled
                        ? formatCurrencyEur(settings.buyerCommissionEur)
                        : '0 € (lanzamiento gratuito)'}
                      .
                    </span>
                  </div>
                </form>
              ) : isHighestBidder && isLive ? (
                <div className="rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] p-4 space-y-2.5">
                  <p className="text-sm font-semibold text-[#166534]">
                    Actualmente lideras esta subasta con la puja más alta.
                  </p>
                  <p className="text-xs text-[#166534]/90 leading-relaxed">
                    Para evitar autopujas innecesarias, no puedes volver a pujar mientras conserves
                    el liderato. Te notificaremos si otro participante supera tu oferta.
                  </p>
                  {bidSuccess && (
                    <p className="rounded-lg bg-white/80 border border-[#BBF7D0] px-3 py-2 text-xs font-medium text-[#166534]">
                      {bidSuccess}
                    </p>
                  )}
                  <div className="flex items-start gap-2 text-xs text-[#166534]/80 pt-1">
                    <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      {antiSnipingCapReached
                        ? 'Límite máximo de prórrogas anti-sniping alcanzado (+60 min).'
                        : `Anti-sniping activo (${settings.antiSnipingWindowSeconds}s / +${settings.antiSnipingExtensionSeconds}s, máx. +60 min).`}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-[#F4F6F9] border border-[#DCE3EC] p-4 text-sm text-[#475569]">
                  {isUpcoming
                    ? `Subasta próxima programada. Apertura prevista el ${formatDateTimeEs(auction.startsAt)} con precio de salida de ${formatCurrencyEur(auction.startingPrice)}.`
                    : isSeller
                      ? auction.status === 'draft'
                        ? 'Este anuncio es un borrador privado. Puedes seguir editándolo antes de enviarlo a revisión.'
                        : auction.status === 'pending_review'
                          ? 'Tu anuncio está pendiente de revisión y congelado. No se permiten cambios mientras moderación lo evalúa.'
                          : 'Eres el vendedor de este vehículo. Por seguridad y transparencia no está permitido pujar en tus propios anuncios.'
                      : auction.status === 'active' && countdown?.expired
                        ? 'El plazo de esta subasta ha concluido y ya no admite nuevas pujas.'
                        : `Estado actual del anuncio: ${STATUS_LABELS[auction.status]}.`}
                </div>
              )}

              <ShareAuctionBar auction={auction} />
            </div>
          </div>

          {/* Historial de pujas en directo */}
          <div className="rounded-2xl bg-white border border-[#DCE3EC] p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-[#0F1E36]">
                Historial de pujas
              </h2>
              <span className="font-mono text-xs tabular-nums text-[#64748B]">
                {bids.length} recientes
              </span>
            </div>

            {bids.length === 0 ? (
              <p className="mt-4 text-sm text-[#475569]">
                Aún no hay pujas registradas. Abre la subasta desde{' '}
                <span className="font-mono tabular-nums font-semibold text-[#0F1E36]">
                  {formatCurrencyEur(auction.startingPrice)}
                </span>
                .
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-[#EDF1F7]">
                {bids.map((bid, idx) => (
                  <li
                    key={bid.id}
                    className="py-3 flex items-center justify-between gap-3 text-sm"
                  >
                    <div>
                      <span className="font-semibold text-[#1E293B]">
                        {bid.bidderName}
                        {idx === 0 ? ' (líder)' : ''}
                      </span>
                      <span className="block text-xs text-[#64748B]">
                        {formatRelativeTimeEs(bid.createdAt)}
                      </span>
                    </div>
                    <span className="font-mono font-bold tabular-nums text-[#0F1E36]">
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
