import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Search, SlidersHorizontal } from 'lucide-react';
import { AuctionCard } from '../components/AuctionCard';
import { VehicleImage } from '../components/VehicleImage';
import { useAuth } from '../context/AuthContext';
import { SHOWCASE_AUCTIONS } from '../data/showcaseCatalog';
import {
  CATEGORY_LABELS,
  formatCurrencyEur,
  formatKilometers,
  getCountdown,
  isAuctionEffectivelyEnded,
  toDate,
} from '../lib/format';
import { listPublicAuctions } from '../services/auctionService';
import type { Auction, VehicleCategory } from '../types/models';

type SortOption = 'ending_soon' | 'highest_bid' | 'lowest_bid' | 'newest';
type OriginFilter = 'all' | 'real' | 'demo';

const CATEGORY_TABS: Array<{ id: 'all' | VehicleCategory; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'clasico', label: 'Clásicos' },
  { id: 'deportivo', label: 'Deportivos' },
  { id: 'coleccion', label: 'Colección' },
  { id: 'segunda_mano', label: 'Segunda mano' },
  { id: 'todoterreno', label: '4x4' },
];

export const HomePage: React.FC = () => {
  const { settings } = useAuth();
  const [liveAuctions, setLiveAuctions] = useState<Auction[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedCategory, setSelectedCategory] = useState<'all' | VehicleCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'active' | 'ended' | 'all'>('active');
  const [originFilter, setOriginFilter] = useState<OriginFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('ending_soon');
  const [searchTerm, setSearchTerm] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const fetchCatalog = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await listPublicAuctions(40);
      setLiveAuctions(data);
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      if (raw.includes('Missing or insufficient permissions')) {
        setLoadError(
          'Firestore ha rechazado la lectura de subastas por permisos. Verifica las reglas desplegadas en Firebase.'
        );
      } else {
        setLoadError(
          'No se pudo leer el catálogo real desde Firestore. Se muestran únicamente los ejemplos ficticios locales.'
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchCatalog();
  }, [fetchCatalog]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Combinar anuncios reales persistidos en Firestore (siempre primero) + ejemplos ficticios marcados
  const demoAuctions = useMemo(() => {
    const realIds = new Set(liveAuctions.map((a) => a.id));
    return SHOWCASE_AUCTIONS.map((s) => s.auction).filter((demo) => !realIds.has(demo.id));
  }, [liveAuctions]);

  const catalogSource: Auction[] = useMemo(() => {
    return [...liveAuctions, ...demoAuctions];
  }, [liveAuctions, demoAuctions]);

  const heroAuction = useMemo(() => {
    return (
      liveAuctions.find((a) => a.featured && !isAuctionEffectivelyEnded(a, nowMs)) ||
      liveAuctions.find((a) => !isAuctionEffectivelyEnded(a, nowMs)) ||
      demoAuctions[0] ||
      catalogSource[0]
    );
  }, [liveAuctions, demoAuctions, catalogSource, nowMs]);

  const filteredAuctions = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return catalogSource
      .filter((a) => {
        if (originFilter === 'real' && a.isShowcasePreview) return false;
        if (originFilter === 'demo' && !a.isShowcasePreview) return false;
        const effectivelyEnded = isAuctionEffectivelyEnded(a, nowMs);
        if (statusFilter === 'active' && effectivelyEnded) return false;
        if (statusFilter === 'ended' && !effectivelyEnded) return false;
        if (selectedCategory !== 'all' && a.category !== selectedCategory) return false;
        if (q) {
          const hay = `${a.title} ${a.make} ${a.model} ${a.location} ${a.province} ${a.year}`.toLowerCase();
          return hay.includes(q);
        }
        return true;
      })
      .sort((a, b) => {
        // Anuncios reales de Firestore siempre por delante de los ejemplos ficticios
        if (Boolean(a.isShowcasePreview) !== Boolean(b.isShowcasePreview)) {
          return a.isShowcasePreview ? 1 : -1;
        }
        const priceA = a.currentBid > 0 ? a.currentBid : a.startingPrice;
        const priceB = b.currentBid > 0 ? b.currentBid : b.startingPrice;
        if (sortBy === 'ending_soon') {
          return toDate(a.endsAt).getTime() - toDate(b.endsAt).getTime();
        }
        if (sortBy === 'highest_bid') return priceB - priceA;
        if (sortBy === 'lowest_bid') return priceA - priceB;
        return toDate(b.createdAt).getTime() - toDate(a.createdAt).getTime();
      });
  }, [catalogSource, nowMs, originFilter, searchTerm, selectedCategory, sortBy, statusFilter]);

  const heroCountdown = heroAuction ? getCountdown(heroAuction.endsAt, nowMs) : null;
  const heroPrice = heroAuction
    ? heroAuction.currentBid > 0
      ? heroAuction.currentBid
      : heroAuction.startingPrice
    : 0;

  return (
    <main className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
      {/* Sección 1: Hero editorial 2 columnas */}
      {heroAuction && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch rounded-2xl bg-white border border-[#E4E6E8] overflow-hidden">
          <div className="lg:col-span-5 flex flex-col justify-between p-6 sm:p-8 lg:p-10">
            <div>
              <div className="flex items-center flex-wrap gap-2 text-xs text-[#555D66]">
                <span
                  className={
                    heroAuction.isShowcasePreview
                      ? 'font-semibold text-[#92400E]'
                      : 'font-semibold text-[#166534]'
                  }
                >
                  {heroAuction.isShowcasePreview
                    ? 'Ejemplo ficticio de demostración'
                    : 'Anuncio real en directo'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{CATEGORY_LABELS[heroAuction.category]}</span>
                <span aria-hidden="true">·</span>
                <span>{heroAuction.location}</span>
              </div>

              <h1 className="mt-3 font-display text-[clamp(2rem,3.6vw,3rem)] font-semibold leading-[1.1] tracking-tight text-[#111315]">
                {heroAuction.title}
              </h1>

              <p className="mt-4 text-sm sm:text-[15px] leading-relaxed text-[#555D66] line-clamp-3">
                {heroAuction.description}
              </p>

              <div className="mt-6 grid grid-cols-3 gap-4 pt-5 border-t border-[#ECEEEB]">
                <div>
                  <span className="block text-xs text-[#6B7280]">
                    {heroAuction.currentBid > 0 ? 'Puja actual' : 'Salida'}
                  </span>
                  <span className="mt-1 block font-mono text-lg sm:text-xl font-semibold tabular-nums text-[#111315]">
                    {formatCurrencyEur(heroPrice)}
                  </span>
                </div>
                <div>
                  <span className="block text-xs text-[#6B7280]">Tiempo restante</span>
                  <span className="mt-1 block font-mono text-lg sm:text-xl font-semibold tabular-nums text-[#111315]">
                    {heroCountdown?.compact}
                  </span>
                </div>
                <div>
                  <span className="block text-xs text-[#6B7280]">Kilometraje</span>
                  <span className="mt-1 block font-mono text-base sm:text-lg font-medium tabular-nums text-[#111315]">
                    {formatKilometers(heroAuction.mileageKm)}
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link
                to={`/subasta/${heroAuction.slug || heroAuction.id}`}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#B91C1C] px-6 py-3 text-sm font-semibold text-white hover:bg-[#991B1B] transition-colors whitespace-nowrap min-h-[44px]"
              >
                <span>{heroAuction.isShowcasePreview ? 'Ver ficha de ejemplo' : 'Ver lote y pujar'}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                to="/publicar"
                className="inline-flex items-center justify-center rounded-lg px-2 py-2 text-sm font-medium text-[#111315] underline underline-offset-4 decoration-[#D4D7DC] hover:decoration-[#111315] transition-colors whitespace-nowrap"
              >
                Subastar mi vehículo
              </Link>
            </div>
          </div>

          <Link
            to={`/subasta/${heroAuction.slug || heroAuction.id}`}
            className="lg:col-span-7 relative min-h-[260px] sm:min-h-[360px] lg:min-h-[440px] bg-[#ECEEEB] block overflow-hidden group"
          >
            <VehicleImage
              src={heroAuction.coverImage}
              alt={heroAuction.title}
              loading="eager"
              className="h-full w-full lg:h-full object-cover transition-transform duration-500 group-hover:scale-[1.02]"
            />
          </Link>
        </section>
      )}

      {/* Sección 2: Catálogo de subastas (reales en Firestore + ejemplos ficticios claramente identificados) */}
      <section className="mt-14">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#111315]">
              Catálogo de subastas
            </h2>
            <p className="mt-1 text-sm text-[#555D66]">
              {liveAuctions.length} {liveAuctions.length === 1 ? 'anuncio real' : 'anuncios reales'} en
              Firestore · {demoAuctions.length} ejemplos ficticios de muestra ·{' '}
              {settings.commissionsEnabled
                ? `Comisión: ${settings.buyerCommissionEur} € comprador / ${settings.sellerCommissionEur} € vendedor`
                : 'Lanzamiento sin comisiones (0 €)'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start">
            <div className="flex items-center gap-1 p-1 bg-[#ECEEEB] rounded-lg">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'real', label: `Reales (${liveAuctions.length})` },
                  { id: 'demo', label: `Ejemplos (${demoAuctions.length})` },
                ] as const
              ).map((org) => (
                <button
                  key={org.id}
                  type="button"
                  onClick={() => setOriginFilter(org.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    originFilter === org.id
                      ? 'bg-white text-[#111315] shadow-xs'
                      : 'text-[#555D66] hover:text-[#111315]'
                  }`}
                >
                  {org.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#ECEEEB] rounded-lg">
              {(
                [
                  { id: 'active', label: 'En directo' },
                  { id: 'ended', label: 'Finalizadas' },
                  { id: 'all', label: 'Todas' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    statusFilter === tab.id
                      ? 'bg-white text-[#111315] shadow-xs'
                      : 'text-[#555D66] hover:text-[#111315]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Barra de filtros y búsqueda */}
        <div className="mt-6 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4 pb-6 border-b border-[#E4E6E8]">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
            {CATEGORY_TABS.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-[38px] ${
                  selectedCategory === cat.id
                    ? 'bg-[#111315] text-white'
                    : 'bg-white border border-[#E4E6E8] text-[#555D66] hover:text-[#111315]'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="relative flex-1 sm:w-64">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#6B7280]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar marca, modelo o ciudad..."
                className="w-full rounded-lg border border-[#E4E6E8] bg-white pl-9 pr-3 py-2 text-sm text-[#111315] placeholder:text-[#8A9199] min-h-[40px]"
              />
            </div>

            <div className="relative flex items-center">
              <SlidersHorizontal
                className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#6B7280]"
                aria-hidden="true"
              />
              <select
                aria-label="Ordenar subastas"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="w-full sm:w-auto rounded-lg border border-[#E4E6E8] bg-white pl-8 pr-8 py-2 text-sm text-[#111315] min-h-[40px]"
              >
                <option value="ending_soon">Finalizan pronto</option>
                <option value="highest_bid">Puja más alta</option>
                <option value="lowest_bid">Puja más baja</option>
                <option value="newest">Más recientes</option>
              </select>
            </div>
          </div>
        </div>

        {loadError && (
          <p className="mt-4 text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-4 py-2.5">
            {loadError}
          </p>
        )}

        {/* Cuadrícula de lotes */}
        {loading ? (
          <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="rounded-xl bg-white border border-[#E4E6E8] overflow-hidden animate-pulse"
              >
                <div className="aspect-[4/3] bg-[#ECEEEB]" />
                <div className="p-5 space-y-3">
                  <div className="h-3 w-2/3 bg-[#ECEEEB] rounded" />
                  <div className="h-5 w-4/5 bg-[#ECEEEB] rounded" />
                  <div className="h-4 w-1/2 bg-[#ECEEEB] rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredAuctions.length === 0 ? (
          <div className="mt-10 rounded-xl bg-white border border-[#E4E6E8] p-12 text-center">
            <h3 className="font-display text-xl font-semibold text-[#111315]">
              {originFilter === 'real'
                ? 'Todavía no hay anuncios reales publicados en directo'
                : 'No hay subastas que coincidan con tu búsqueda'}
            </h3>
            <p className="mt-2 text-sm text-[#555D66]">
              {originFilter === 'real'
                ? 'Publica el primer vehículo real o aprueba anuncios pendientes desde el panel de administración.'
                : 'Prueba a cambiar la categoría, el origen o el estado para ver otros vehículos.'}
            </p>
            <div className="mt-5 flex items-center justify-center gap-3">
              {originFilter === 'real' && (
                <Link
                  to="/publicar"
                  className="rounded-lg bg-[#B91C1C] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#991B1B] transition-colors"
                >
                  Publicar primer vehículo
                </Link>
              )}
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('all');
                  setStatusFilter('all');
                  setOriginFilter('all');
                  setSearchTerm('');
                }}
                className="rounded-lg bg-[#111315] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#272B30] transition-colors"
              >
                Ver todo el catálogo
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredAuctions.map((auction) => (
              <AuctionCard key={auction.id} auction={auction} />
            ))}
          </div>
        )}
      </section>

      {/* Sección 3: Cómo funciona */}
      <section className="mt-20 pt-14 border-t border-[#E4E6E8]">
        <div className="max-w-2xl">
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#111315]">
            Subastas directas diseñadas para entusiastas y vendedores particulares
          </h2>
          <p className="mt-2 text-sm sm:text-[15px] text-[#555D66] leading-relaxed">
            Cada anuncio dispone de su propia URL individual para compartir directamente en
            WhatsApp, Instagram o Facebook y atraer pujadores desde tu propia audiencia.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-8">
          <div>
            <h3 className="text-base font-semibold text-[#111315]">
              01. Publica y fija tus condiciones
            </h3>
            <p className="mt-2 text-sm text-[#555D66] leading-relaxed">
              Sube fotografías nítidas, detalla el historial de mantenimiento y elige entre venta
              sin reserva o con precio de reserva estrictamente confidencial.
            </p>
          </div>

          <div>
            <h3 className="text-base font-semibold text-[#111315]">
              02. Pujas atómicas en tiempo real
            </h3>
            <p className="mt-2 text-sm text-[#555D66] leading-relaxed">
              Todas las pujas se validan en el servidor con registro inmutable y extensión
              automática anti-sniping de 2 minutos en los instantes finales.
            </p>
          </div>

          <div>
            <h3 className="text-base font-semibold text-[#111315]">
              03. Control y transparencia total
            </h3>
            <p className="mt-2 text-sm text-[#555D66] leading-relaxed">
              Revisión previa de anuncios, historial de actividad auditable y cero comisiones
              durante todo el lanzamiento de la plataforma.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
};
