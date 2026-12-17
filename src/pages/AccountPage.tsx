import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Trash2 } from 'lucide-react';
import { VehicleImage } from '../components/VehicleImage';
import { useAuth } from '../context/AuthContext';
import {
  STATUS_LABELS,
  formatCurrencyEur,
  formatDateTimeEs,
} from '../lib/format';
import {
  loadUserDashboardData,
  markNotificationAsRead,
  toggleWatchlist,
  updateUserProfile,
  type UserDashboardData,
} from '../services/auctionService';

type AccountTab = 'bids' | 'watchlist' | 'listings' | 'notifications' | 'activity' | 'profile';

export const AccountPage: React.FC = () => {
  const { authReady, firebaseUser, userAccount, isAdmin, openAuthModal, refreshAccount } = useAuth();
  const [activeTab, setActiveTab] = useState<AccountTab>('bids');
  const [data, setData] = useState<UserDashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [province, setProvince] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);

  const fetchDashboard = useCallback(async () => {
    if (!firebaseUser) return;
    setLoading(true);
    try {
      const result = await loadUserDashboardData(firebaseUser.uid);
      setData(result);
    } finally {
      setLoading(false);
    }
  }, [firebaseUser]);

  useEffect(() => {
    if (firebaseUser) {
      void fetchDashboard();
    }
  }, [firebaseUser, fetchDashboard]);

  useEffect(() => {
    if (userAccount) {
      setDisplayName(userAccount.displayName || '');
      setPhone(userAccount.phone || '');
      setCity(userAccount.city || '');
      setProvince(userAccount.province || '');
    }
  }, [userAccount]);

  if (!authReady) {
    return (
      <main className="mx-auto max-w-[1200px] px-4 py-12">
        <div className="h-48 rounded-xl bg-white border border-[#E4E6E8] animate-pulse" />
      </main>
    );
  }

  if (!firebaseUser || !userAccount) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="rounded-xl bg-white border border-[#E4E6E8] p-8">
          <h1 className="font-display text-2xl font-semibold text-[#111315]">Área de usuario</h1>
          <p className="mt-2 text-sm text-[#555D66]">
            Inicia sesión para consultar tus pujas, subastas seguidas, anuncios publicados y
            notificaciones.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal()}
            className="mt-6 rounded-lg bg-[#111315] px-6 py-2.5 text-sm font-medium text-white"
          >
            Acceder a mi cuenta
          </button>
        </div>
      </main>
    );
  }

  const unreadCount = data?.notifications.filter((n) => !n.read).length || 0;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileMsg(null);
    try {
      await updateUserProfile(firebaseUser.uid, { displayName, phone, city, province });
      await refreshAccount();
      setProfileMsg('Perfil actualizado correctamente.');
    } catch (err) {
      setProfileMsg(err instanceof Error ? err.message : 'No se pudo guardar el perfil.');
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <main className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#111315]">
            {userAccount.displayName}
          </h1>
          <p className="mt-1 text-sm text-[#555D66]">
            {userAccount.email} · {isAdmin ? 'Administrador general' : 'Usuario registrado'} ·
            Estado: {userAccount.status === 'active' ? 'Activo' : 'Suspendido'}
          </p>
        </div>

        <Link
          to="/publicar"
          className="inline-flex items-center justify-center rounded-lg bg-[#B91C1C] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#991B1B] transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          Publicar vehículo
        </Link>
      </div>

      {/* Pestañas de navegación */}
      <div className="mt-8 flex items-center gap-1.5 overflow-x-auto pb-2 border-b border-[#E4E6E8]">
        {(
          [
            { id: 'bids', label: `Mis pujas (${data?.myBids.length || 0})` },
            { id: 'watchlist', label: `Siguiendo (${data?.watchlist.length || 0})` },
            { id: 'listings', label: `Mis anuncios (${data?.myAuctions.length || 0})` },
            {
              id: 'notifications',
              label: `Notificaciones${unreadCount > 0 ? ` (${unreadCount})` : ''}`,
            },
            { id: 'activity', label: 'Historial' },
            { id: 'profile', label: 'Perfil' },
          ] as Array<{ id: AccountTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-[38px] ${
              activeTab === tab.id
                ? 'bg-[#111315] text-white'
                : 'text-[#555D66] hover:bg-[#ECEEEB] hover:text-[#111315]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="mt-6">
        {loading && activeTab !== 'profile' ? (
          <div className="h-44 rounded-xl bg-white border border-[#E4E6E8] animate-pulse" />
        ) : null}

        {/* 1. Mis pujas */}
        {!loading && activeTab === 'bids' && (
          <section className="rounded-xl bg-white border border-[#E4E6E8] divide-y divide-[#ECEEEB]">
            {!data?.myBids.length ? (
              <div className="p-10 text-center text-sm text-[#555D66]">
                Todavía no has realizado ninguna puja.{' '}
                <Link to="/" className="font-medium text-[#111315] underline">
                  Explorar subastas activas
                </Link>
              </div>
            ) : (
              data.myBids.map((bid) => (
                <div
                  key={bid.id}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-4">
                    <div className="h-14 w-20 rounded-lg overflow-hidden bg-[#ECEEEB] shrink-0">
                      <VehicleImage
                        src={bid.coverImage}
                        alt={bid.auctionTitle}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div>
                      <Link
                        to={`/subasta/${bid.auctionSlug}`}
                        className="font-medium text-[#111315] hover:text-[#B91C1C]"
                      >
                        {bid.auctionTitle}
                      </Link>
                      <p className="text-xs text-[#6B7280] mt-0.5">
                        {formatDateTimeEs(bid.createdAt)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-4">
                    <span className="font-mono text-base font-semibold tabular-nums text-[#111315]">
                      {formatCurrencyEur(bid.amount)}
                    </span>
                    <Link
                      to={`/subasta/${bid.auctionSlug}`}
                      className="text-xs font-medium text-[#555D66] hover:text-[#111315] underline"
                    >
                      Ver subasta
                    </Link>
                  </div>
                </div>
              ))
            )}
          </section>
        )}

        {/* 2. Siguiendo */}
        {!loading && activeTab === 'watchlist' && (
          <section className="rounded-xl bg-white border border-[#E4E6E8] divide-y divide-[#ECEEEB]">
            {!data?.watchlist.length ? (
              <div className="p-10 text-center text-sm text-[#555D66]">
                No estás siguiendo ninguna subasta todavía.
              </div>
            ) : (
              data.watchlist.map((item) => (
                <div
                  key={item.auctionId}
                  className="p-4 sm:p-5 flex items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="h-14 w-20 rounded-lg overflow-hidden bg-[#ECEEEB] shrink-0">
                      <VehicleImage
                        src={item.coverImage}
                        alt={item.auctionTitle}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <Link
                      to={`/subasta/${item.auctionSlug}`}
                      className="font-medium text-[#111315] hover:text-[#B91C1C] truncate"
                    >
                      {item.auctionTitle}
                    </Link>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await toggleWatchlist(
                        firebaseUser.uid,
                        { id: item.auctionId, slug: item.auctionSlug, title: item.auctionTitle, coverImage: item.coverImage } as never,
                        true
                      );
                      await fetchDashboard();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E6E8] px-3 py-1.5 text-xs text-[#555D66] hover:text-[#B91C1C]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Dejar de seguir</span>
                  </button>
                </div>
              ))
            )}
          </section>
        )}

        {/* 3. Mis anuncios */}
        {!loading && activeTab === 'listings' && (
          <section className="rounded-xl bg-white border border-[#E4E6E8] divide-y divide-[#ECEEEB]">
            {!data?.myAuctions.length ? (
              <div className="p-10 text-center text-sm text-[#555D66]">
                Aún no has publicado ningún vehículo.
              </div>
            ) : (
              data.myAuctions.map((lot) => (
                <div
                  key={lot.id}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-4">
                    <div className="h-14 w-20 rounded-lg overflow-hidden bg-[#ECEEEB] shrink-0">
                      <VehicleImage
                        src={lot.coverImage}
                        alt={lot.title}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div>
                      <Link
                        to={`/subasta/${lot.slug}`}
                        className="font-medium text-[#111315] hover:text-[#B91C1C]"
                      >
                        {lot.title}
                      </Link>
                      <p className="text-xs text-[#555D66] mt-0.5">
                        {STATUS_LABELS[lot.status]} · {lot.bidCount} pujas ·{' '}
                        <span className="font-mono tabular-nums">
                          {formatCurrencyEur(lot.currentBid > 0 ? lot.currentBid : lot.startingPrice)}
                        </span>
                      </p>
                      {lot.cancelReason && (
                        <p className="text-xs text-[#991B1B] mt-1">Motivo: {lot.cancelReason}</p>
                      )}
                    </div>
                  </div>
                  <Link
                    to={`/subasta/${lot.slug}`}
                    className="rounded-lg border border-[#E4E6E8] px-3.5 py-2 text-xs font-medium text-[#111315] hover:bg-[#F8F8F6] self-start sm:self-auto"
                  >
                    Abrir ficha
                  </Link>
                </div>
              ))
            )}
          </section>
        )}

        {/* 4. Notificaciones */}
        {!loading && activeTab === 'notifications' && (
          <section className="rounded-xl bg-white border border-[#E4E6E8] divide-y divide-[#ECEEEB]">
            {!data?.notifications.length ? (
              <div className="p-10 text-center text-sm text-[#555D66]">
                No tienes notificaciones pendientes.
              </div>
            ) : (
              data.notifications.map((ntf) => (
                <div
                  key={ntf.id}
                  className={`p-4 sm:p-5 flex items-start justify-between gap-4 ${
                    ntf.read ? 'bg-white' : 'bg-[#F8F8F6]'
                  }`}
                >
                  <div>
                    <p className="text-sm font-semibold text-[#111315]">{ntf.title}</p>
                    <p className="mt-1 text-sm text-[#555D66]">{ntf.message}</p>
                    <p className="mt-1 text-xs text-[#6B7280]">{formatDateTimeEs(ntf.createdAt)}</p>
                  </div>
                  {!ntf.read && (
                    <button
                      type="button"
                      onClick={async () => {
                        await markNotificationAsRead(firebaseUser.uid, ntf.id);
                        await fetchDashboard();
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#D4D7DC] bg-white px-3 py-1.5 text-xs font-medium text-[#111315] shrink-0"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Leída</span>
                    </button>
                  )}
                </div>
              ))
            )}
          </section>
        )}

        {/* 5. Historial de actividad */}
        {!loading && activeTab === 'activity' && (
          <section className="rounded-xl bg-white border border-[#E4E6E8] divide-y divide-[#ECEEEB]">
            {!data?.activityLogs.length ? (
              <div className="p-10 text-center text-sm text-[#555D66]">
                Sin operaciones registradas todavía.
              </div>
            ) : (
              data.activityLogs.map((log) => (
                <div key={log.id} className="p-4 flex items-baseline justify-between gap-4 text-sm">
                  <span className="text-[#111315]">{log.summary}</span>
                  <span className="font-mono text-xs tabular-nums text-[#6B7280] shrink-0">
                    {formatDateTimeEs(log.createdAt)}
                  </span>
                </div>
              ))
            )}
          </section>
        )}

        {/* 6. Perfil personal */}
        {activeTab === 'profile' && (
          <form
            onSubmit={(e) => void handleSaveProfile(e)}
            className="max-w-xl rounded-xl bg-white border border-[#E4E6E8] p-6 space-y-4"
          >
            <div>
              <label className="block text-xs font-medium text-[#111315] mb-1">
                Correo electrónico verificado (solo lectura)
              </label>
              <input
                type="email"
                value={userAccount.email}
                disabled
                className="w-full rounded-lg border border-[#E4E6E8] bg-[#F8F8F6] px-3.5 py-2.5 text-sm text-[#6B7280]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111315] mb-1">
                Nombre público *
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111315] mb-1">
                Teléfono privado (nunca visible públicamente)
              </label>
              <input
                type="tel"
                maxLength={30}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+34 600 000 000"
                className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#111315] mb-1">Localidad</label>
                <input
                  type="text"
                  maxLength={80}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#111315] mb-1">Provincia</label>
                <input
                  type="text"
                  maxLength={60}
                  value={province}
                  onChange={(e) => setProvince(e.target.value)}
                  className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
            </div>

            {profileMsg && (
              <p className="text-xs font-medium text-[#166534] bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg px-3.5 py-2">
                {profileMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={savingProfile}
              className="rounded-lg bg-[#111315] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#272B30] disabled:opacity-60"
            >
              {savingProfile ? 'Guardando...' : 'Guardar cambios'}
            </button>
          </form>
        )}
      </div>
    </main>
  );
};
