import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Clock, MapPin, Search, SlidersHorizontal } from 'lucide-react';
import { AuctionCard } from '../components/AuctionCard';
import { VehicleConditionCompactLabels } from '../components/VehicleConditionBadges';
import { VehicleImage } from '../components/VehicleImage';
import {
  CATEGORY_LABELS,
  ITV_STATUS_LABELS,
  MECHANICAL_STATUS_LABELS,
  formatCurrencyEur,
  formatKilometers,
  getCountdown,
  toDate,
} from '../lib/format';
import {
  isDemoCatalogEnvironmentEnabled,
  listDevDemoAuctions,
  listPublicAuctions,
} from '../services/auctionService';
import type { Auction, ItvStatus, MechanicalStatus, VehicleCategory } from '../types/models';

type SortOption = 'ending_soon' | 'newest' | 'highest_bid' | 'lowest_bid';

const ALL_CATEGORIES: Array<{ value: 'all' | VehicleCategory; label: string }> = [
  { value: 'all', label: 'Todas' },
  { value: 'clasico', label: CATEGORY_LABELS.clasico },
  { value: 'deportivo', label: CATEGORY_LABELS.deportivo },
  { value: 'coleccion', label: CATEGORY_LABELS.coleccion },
  { value: 'segunda_mano', label: CATEGORY_LABELS.segunda_mano },
  { value: 'todoterreno', label: CATEGORY_LABELS.todoterreno },
  { value: 'moto', label: CATEGORY_LABELS.moto },
];

export const HomePage: React.FC = () => {
  const [auctions, setAuctions] = useState<Auction[]>([]);
  const [usingDevDemoCollection, setUsingDevDemoCollection] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const isDevDemoAllowed = isDemoCatalogEnvironmentEnabled();

  const [category, setCategory] = useState<'all' | VehicleCategory>('all');
  const [itvFilter, setItvFilter] = useState<'all' | ItvStatus>('all');
  const [mechanicalFilter, setMechanicalFilter] = useState<'all' | MechanicalStatus>('all');
  const [sortBy, setSortBy] = useState<SortOption>('ending_soon');
  const [searchQuery, setSearchQuery] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadCatalog = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const live = await listPublicAuctions(36);
      if (live.length > 0) {
        setAuctions(live);
        setUsingDevDemoCollection(false);
      } else if (isDevDemoAllowed) {
        const devDemos = await listDevDemoAuctions(24);
        setAuctions(devDemos);
        setUsingDevDemoCollection(devDemos.length > 0);
      } else {
        setAuctions([]);
        setUsingDevDemoCollection(false);
      }
    } catch (err) {
      console.error('Error cargando catálogo:', err);
      // Nunca sustituir silenciosamente un fallo de consulta real por datos ficticios
      setAuctions([]);
      setUsingDevDemoCollection(false);
      setLoadError('No se pudo cargar el catálogo en este momento. Inténtalo de nuevo.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCatalog();
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const activeAuctions = useMemo(
    () =>
      auctions.filter(
        (a) =>
          a.status === 'active' &&
          toDate(a.startsAt).getTime() <= nowMs &&
          toDate(a.endsAt).getTime() > nowMs
      ),
    [auctions, nowMs]
  );

  const upcomingAuctions = useMemo(
    () =>
      auctions
        .filter((a) => a.status === 'active' && toDate(a.startsAt).getTime() > nowMs)
        .sort((a, b) => toDate(a.startsAt).getTime() - toDate(b.startsAt).getTime()),
    [auctions, nowMs]
  );

  const endedAuctions = useMemo(
    () =>
      auctions
        .filter(
          (a) =>
            a.status === 'ended_sold' ||
            a.status === 'ended_no_sale' ||
            (a.status === 'active' && toDate(a.endsAt).getTime() <= nowMs)
        )
        .sort((a, b) => toDate(b.endsAt).getTime() - toDate(a.endsAt).getTime()),
    [auctions, nowMs]
  );

  const heroAuction = useMemo(() => {
    const pool = activeAuctions.length > 0 ? activeAuctions : auctions;
    return pool.find((a) => a.featured) || pool[0] || null;
  }, [activeAuctions, auctions]);

  const endingSoonAuctions = useMemo(() => {
    return [...activeAuctions]
      .filter((a) => !heroAuction || a.id !== heroAuction.id)
      .sort((a, b) => toDate(a.endsAt).getTime() - toDate(b.endsAt).getTime())
      .slice(0, 3);
  }, [activeAuctions, heroAuction]);

  const hasActiveFilters =
    category !== 'all' ||
    itvFilter !== 'all' ||
    mechanicalFilter !== 'all' ||
    searchQuery.trim().length > 0;

  const filteredCatalog = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    const list = auctions.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (itvFilter !== 'all' && (item.itvStatus || 'desconocido') !== itvFilter) return false;
      if (
        mechanicalFilter !== 'all' &&
        (item.mechanicalStatus || 'desconocido') !== mechanicalFilter
      ) {
        return false;
      }
      if (!term) return true;
      return (
        item.title.toLowerCase().includes(term) ||
        item.make.toLowerCase().includes(term) ||
        item.model.toLowerCase().includes(term) ||
        item.location.toLowerCase().includes(term) ||
        item.province.toLowerCase().includes(term) ||
        String(item.year).includes(term)
      );
    });

    return list.sort((a, b) => {
      if (sortBy === 'newest') {
        return toDate(b.createdAt).getTime() - toDate(a.createdAt).getTime();
      }
      if (sortBy === 'highest_bid') {
        return (b.currentBid || b.startingPrice) - (a.currentBid || a.startingPrice);
      }
      if (sortBy === 'lowest_bid') {
        return (a.currentBid || a.startingPrice) - (b.currentBid || b.startingPrice);
      }
      return toDate(a.endsAt).getTime() - toDate(b.endsAt).getTime();
    });
  }, [auctions, category, itvFilter, mechanicalFilter, searchQuery, sortBy]);

  const heroCountdown = heroAuction ? getCountdown(heroAuction.endsAt, nowMs) : null;

  return (
    <main className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-6 sm:py-9 space-y-12">
      {loadError && (
        <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] px-5 py-4 text-sm">
          {loadError}
        </div>
      )}

      {/* Aviso explícito SOLO en entorno de desarrollo cuando se muestra /demoAuctions */}
      {usingDevDemoCollection && isDevDemoAllowed && (
        <div className="rounded-xl bg-[#0F1E36] text-white px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="text-xs sm:text-sm text-[#E2E8F0] leading-relaxed">
            <strong className="text-white">Catálogo de demostración (solo desarrollo):</strong>{' '}
            estos vehículos ficticios proceden de la colección aislada de desarrollo y nunca se
            publican en producción.
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link
              to="/publicar"
              className="rounded-lg bg-[#C2410C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#9A3412] transition-colors min-h-[38px] inline-flex items-center"
            >
              Publicar vehículo real
            </Link>
          </div>
        </div>
      )}

      {/* SECCIÓN 1: SUBASTA DESTACADA (HERO EDITORIAL) */}
      {heroAuction && (
        <section
          aria-label="Subasta destacada"
          className="overflow-hidden rounded-2xl bg-white border border-[#DCE3EC] shadow-sm"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12">
            <Link
              to={`/subasta/${heroAuction.slug || heroAuction.id}`}
              className="lg:col-span-7 relative aspect-[16/10] lg:aspect-auto lg:min-h-[420px] overflow-hidden bg-[#E5EAF2] block"
            >
              <VehicleImage
                src={heroAuction.coverImage}
                alt={heroAuction.title}
                loading="eager"
                className="h-full w-full object-cover transition-transform duration-500 hover:scale-[1.02]"
              />
              <div className="absolute left-4 top-4 inline-flex items-center gap-2 rounded-md bg-[#0F1E36]/90 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-sm">
                <span>Subasta destacada</span>
              </div>
            </Link>

            <div className="lg:col-span-5 p-6 sm:p-8 flex flex-col justify-between bg-white">
              <div>
                <div className="flex items-center flex-wrap gap-2 text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                  <span>{CATEGORY_LABELS[heroAuction.category]}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 normal-case font-medium text-[#475569]">
                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                    {heroAuction.location}, {heroAuction.province}
                  </span>
                </div>

                <h1 className="mt-2.5 font-display text-2xl sm:text-3xl font-semibold text-[#0F1E36] leading-tight">
                  <Link
                    to={`/subasta/${heroAuction.slug || heroAuction.id}`}
                    className="hover:text-[#C2410C] transition-colors"
                  >
                    {heroAuction.title}
                  </Link>
                </h1>

                <p className="mt-2 text-xs sm:text-sm text-[#475569] font-mono tabular-nums">
                  {heroAuction.year} · {formatKilometers(heroAuction.mileageKm)} ·{' '}
                  {heroAuction.powerHp} CV · {heroAuction.transmission}
                </p>

                <div className="mt-4">
                  <VehicleConditionCompactLabels
                    itvStatus={heroAuction.itvStatus}
                    mechanicalStatus={heroAuction.mechanicalStatus}
                    drivableStatus={heroAuction.drivableStatus}
                    pickupCondition={heroAuction.pickupCondition}
                    compact
                  />
                </div>

                <p className="mt-4 text-sm text-[#475569] leading-relaxed line-clamp-3">
                  {heroAuction.description}
                </p>
              </div>

              <div className="mt-6 pt-5 border-t border-[#EDF1F7] space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <span className="block text-xs font-medium text-[#64748B]">
                      {heroAuction.currentBid > 0 ? 'Puja actual' : 'Precio de salida'}
                    </span>
                    <span className="mt-0.5 block font-mono text-2xl sm:text-3xl font-semibold tabular-nums text-[#0F1E36]">
                      {formatCurrencyEur(
                        heroAuction.currentBid > 0
                          ? heroAuction.currentBid
                          : heroAuction.startingPrice
                      )}
                    </span>
                    <span className="text-xs text-[#64748B]">
                      {heroAuction.bidCount} {heroAuction.bidCount === 1 ? 'puja' : 'pujas'} ·{' '}
                      {heroAuction.hasReserve
                        ? heroAuction.reserveMet
                          ? 'Reserva alcanzada'
                          : 'Con reserva'
                        : 'Sin reserva'}
                    </span>
                  </div>

                  <div>
                    <span className="block text-xs font-medium text-[#64748B]">
                      Tiempo restante
                    </span>
                    <span
                      className={`mt-0.5 inline-flex items-center gap-1.5 font-mono text-2xl sm:text-3xl font-semibold tabular-nums ${
                        heroCountdown?.urgent ? 'text-[#C2410C]' : 'text-[#0F1E36]'
                      }`}
                    >
                      <Clock className="h-5 w-5 shrink-0" aria-hidden="true" />
                      <span>{heroCountdown?.compact || '—'}</span>
                    </span>
                    <span className="block text-xs text-[#64748B]">
                      Protección anti-sniping activa
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Link
                    to={`/subasta/${heroAuction.slug || heroAuction.id}`}
                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-[#C2410C] px-5 py-3 text-sm font-semibold text-white hover:bg-[#9A3412] transition-colors min-h-[46px]"
                  >
                    <span>Ver subasta y pujar</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <Link
                    to="/publicar"
                    className="inline-flex items-center justify-center rounded-lg border border-[#DCE3EC] bg-white px-4 py-3 text-sm font-semibold text-[#0F1E36] hover:bg-[#F4F6F9] transition-colors min-h-[46px]"
                  >
                    Vender vehículo
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* SECCIÓN 2: PRÓXIMAS A FINALIZAR */}
      {!loading && !hasActiveFilters && endingSoonAuctions.length > 0 && (
        <section aria-labelledby="ending-soon-heading" className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <h2
                id="ending-soon-heading"
                className="font-display text-2xl font-semibold text-[#0F1E36]"
              >
                Próximas a finalizar
              </h2>
              <p className="mt-1 text-sm text-[#64748B]">
                Vehículos con cierre más cercano y extensión automática anti-sniping.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSortBy('ending_soon');
                document.getElementById('catalogo-completo')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="text-xs font-semibold text-[#0F1E36] hover:text-[#C2410C] inline-flex items-center gap-1 self-start sm:self-auto"
            >
              <span>Ver todas por cierre</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {endingSoonAuctions.map((lot) => (
              <AuctionCard key={lot.id} auction={lot} nowMs={nowMs} />
            ))}
          </div>
        </section>
      )}

      {/* SECCIÓN 2B: PRÓXIMAS SUBASTAS */}
      {!loading && !hasActiveFilters && upcomingAuctions.length > 0 && (
        <section aria-labelledby="upcoming-heading" className="space-y-5">
          <div>
            <h2
              id="upcoming-heading"
              className="font-display text-2xl font-semibold text-[#0F1E36]"
            >
              Próximas subastas
            </h2>
            <p className="mt-1 text-sm text-[#64748B]">
              Vehículos verificados con apertura programada próximamente.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {upcomingAuctions.map((lot) => (
              <AuctionCard key={lot.id} auction={lot} nowMs={nowMs} />
            ))}
          </div>
        </section>
      )}

      {/* SECCIÓN 2C: SUBASTAS FINALIZADAS */}
      {!loading && !hasActiveFilters && endedAuctions.length > 0 && (
        <section aria-labelledby="ended-heading" className="space-y-5">
          <div>
            <h2
              id="ended-heading"
              className="font-display text-2xl font-semibold text-[#0F1E36]"
            >
              Subastas finalizadas
            </h2>
            <p className="mt-1 text-sm text-[#64748B]">
              Resultados históricos cerrados con precio final adjudicado o sin reserva alcanzada.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {endedAuctions.slice(0, 3).map((lot) => (
              <AuctionCard key={lot.id} auction={lot} nowMs={nowMs} />
            ))}
          </div>
        </section>
      )}

      {/* SECCIÓN 3: BUSCADOR, CATEGORÍAS, FILTROS Y ÚLTIMOS VEHÍCULOS PUBLICADOS */}
      <section
        id="catalogo-completo"
        aria-labelledby="latest-catalog-heading"
        className="space-y-6"
      >
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2
              id="latest-catalog-heading"
              className="font-display text-2xl sm:text-3xl font-semibold text-[#0F1E36]"
            >
              {hasActiveFilters ? 'Resultados de búsqueda' : 'Últimos vehículos publicados'}
            </h2>
            <p className="mt-1 text-sm text-[#64748B]">
              Filtra por categoría, estado de ITV, mecánica o busca directamente por marca, modelo y
              ciudad.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-[#64748B]">
            {filteredCatalog.length} {filteredCatalog.length === 1 ? 'vehículo' : 'vehículos'}
          </span>
        </div>

        {/* Barra de categorías */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {ALL_CATEGORIES.map((cat) => (
            <button
              key={cat.value}
              type="button"
              onClick={() => setCategory(cat.value)}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[40px] ${
                category === cat.value
                  ? 'bg-[#0F1E36] text-white'
                  : 'bg-white border border-[#DCE3EC] text-[#475569] hover:border-[#0F1E36]/40 hover:text-[#0F1E36]'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Buscador + Filtros estructurados (ITV, Estado mecánico, Orden) */}
        <div className="rounded-xl bg-white border border-[#DCE3EC] p-4 grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5 relative">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64748B]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar marca, modelo, año o ciudad..."
              aria-label="Buscar vehículos"
              className="w-full rounded-lg border border-[#DCE3EC] bg-[#F4F6F9] pl-10 pr-3.5 py-2.5 text-sm text-[#1E293B] placeholder:text-[#64748B] focus:bg-white focus:border-[#0F1E36] focus:outline-none min-h-[44px]"
            />
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Filtrar por estado de ITV"
              value={itvFilter}
              onChange={(e) => setItvFilter(e.target.value as 'all' | ItvStatus)}
              className="w-full rounded-lg border border-[#DCE3EC] bg-white px-3 py-2.5 text-xs font-medium text-[#1E293B] min-h-[44px]"
            >
              <option value="all">ITV: Todas</option>
              {(Object.keys(ITV_STATUS_LABELS) as ItvStatus[]).map((key) => (
                <option key={key} value={key}>
                  {ITV_STATUS_LABELS[key]}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              aria-label="Filtrar por estado mecánico"
              value={mechanicalFilter}
              onChange={(e) => setMechanicalFilter(e.target.value as 'all' | MechanicalStatus)}
              className="w-full rounded-lg border border-[#DCE3EC] bg-white px-3 py-2.5 text-xs font-medium text-[#1E293B] min-h-[44px]"
            >
              <option value="all">Mecánica: Todas</option>
              {(Object.keys(MECHANICAL_STATUS_LABELS) as MechanicalStatus[]).map((key) => (
                <option key={key} value={key}>
                  {MECHANICAL_STATUS_LABELS[key]}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <div className="relative">
              <SlidersHorizontal
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#64748B]"
                aria-hidden="true"
              />
              <select
                aria-label="Ordenar subastas"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="w-full rounded-lg border border-[#DCE3EC] bg-white pl-8 pr-2.5 py-2.5 text-xs font-medium text-[#1E293B] min-h-[44px]"
              >
                <option value="ending_soon">Cierre más próximo</option>
                <option value="newest">Más recientes</option>
                <option value="highest_bid">Puja más alta</option>
                <option value="lowest_bid">Puja más baja</option>
              </select>
            </div>
          </div>
        </div>

        {/* Grid uniforme de subastas */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3, 4, 5, 6].map((idx) => (
              <div
                key={idx}
                className="h-96 rounded-xl bg-white border border-[#DCE3EC] animate-pulse"
              />
            ))}
          </div>
        ) : filteredCatalog.length === 0 ? (
          <div className="rounded-xl bg-white border border-[#DCE3EC] p-12 text-center space-y-3">
            <p className="text-base font-semibold text-[#0F1E36]">
              No hay vehículos que coincidan con esos filtros
            </p>
            <p className="text-sm text-[#64748B]">
              Prueba a limpiar el buscador o seleccionar otra categoría de vehículo.
            </p>
            <button
              type="button"
              onClick={() => {
                setCategory('all');
                setItvFilter('all');
                setMechanicalFilter('all');
                setSearchQuery('');
              }}
              className="mt-2 inline-flex items-center justify-center rounded-lg bg-[#0F1E36] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1A2F50] min-h-[40px]"
            >
              Restablecer filtros
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredCatalog.map((auction) => (
              <AuctionCard key={auction.id} auction={auction} nowMs={nowMs} />
            ))}
          </div>
        )}
      </section>
    </main>
  );
};
