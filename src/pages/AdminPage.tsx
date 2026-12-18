import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, Lock, Shield } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { FIREBASE_RUNTIME_CONFIG } from '../lib/firebase';
import { getActiveMediaProvider } from '../services/mediaService';
import {
  formatCurrencyEur,
  formatDateTimeEs,
  getEffectiveStatusLabel,
  toDate,
} from '../lib/format';
import {
  finalizeExpiredAuction,
  getAuctionPrivateDetails,
  grantAdminRole,
  loadAdminDashboardData,
  moderateAuction,
  revokeAdminRole,
  savePlatformSettings,
  seedInitialShowcaseCatalog,
  updateAuctionAdminFlags,
  updateUserByAdmin,
  type AdminDashboardData,
} from '../services/auctionService';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  VALIDATION_LIMITS,
  type Auction,
  type AuctionPrivateDetails,
  type PlatformSettings,
} from '../types/models';

type AdminTab = 'auctions' | 'users' | 'settings' | 'audit';

export const AdminPage: React.FC = () => {
  const { authReady, firebaseUser, userAccount, isAdmin, isOwnerAdmin, refreshSettings } =
    useAuth();
  const [tab, setTab] = useState<AdminTab>('auctions');
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [auctionFilter, setAuctionFilter] = useState<'all' | 'pending_review' | 'active'>('all');
  const [privateMap, setPrivateMap] = useState<Record<string, AuctionPrivateDetails | null>>({});
  const [reasonInputs, setReasonInputs] = useState<Record<string, string>>({});
  const [settingsDraft, setSettingsDraft] = useState<Omit<PlatformSettings, 'updatedAt' | 'updatedBy'> | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const res = await loadAdminDashboardData();
      setData(res);
      setSettingsDraft({
        platformName: res.settings.platformName,
        requireAdminApproval: res.settings.requireAdminApproval,
        defaultAuctionDurationDays: res.settings.defaultAuctionDurationDays,
        antiSnipingWindowSeconds: res.settings.antiSnipingWindowSeconds,
        antiSnipingExtensionSeconds: res.settings.antiSnipingExtensionSeconds,
        minBidIncrementEur: res.settings.minBidIncrementEur,
        commissionsEnabled: res.settings.commissionsEnabled,
        buyerCommissionEur: res.settings.buyerCommissionEur,
        sellerCommissionEur: res.settings.sellerCommissionEur,
        featuredListingsEnabled: res.settings.featuredListingsEnabled,
        promotedListingsEnabled: res.settings.promotedListingsEnabled,
        proAccountsEnabled: res.settings.proAccountsEnabled,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authReady && isAdmin) {
      void loadAll();
    }
  }, [authReady, isAdmin, loadAll]);

  if (!authReady) {
    return (
      <main className="mx-auto max-w-[1280px] px-4 py-12">
        <div className="h-48 rounded-xl bg-white border border-[#E4E6E8] animate-pulse" />
      </main>
    );
  }

  if (!firebaseUser || !isAdmin) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="rounded-xl bg-white border border-[#E4E6E8] p-8">
          <Shield className="mx-auto h-8 w-8 text-[#B91C1C]" aria-hidden="true" />
          <h1 className="mt-3 font-display text-2xl font-semibold text-[#111315]">
            Acceso restringido a administración
          </h1>
          <p className="mt-2 text-sm text-[#555D66]">
            Solo las cuentas con rol de administrador verificado pueden acceder a este panel.
          </p>
          <Link
            to="/"
            className="mt-6 inline-block rounded-lg bg-[#111315] px-5 py-2.5 text-sm font-medium text-white"
          >
            Volver al inicio
          </Link>
        </div>
      </main>
    );
  }

  const adminName = userAccount?.displayName || firebaseUser.displayName || 'Administrador';

  const handleInspectPrivate = async (auctionId: string) => {
    setBusyId(auctionId);
    try {
      const details = await getAuctionPrivateDetails(auctionId);
      setPrivateMap((prev) => ({ ...prev, [auctionId]: details }));
    } finally {
      setBusyId(null);
    }
  };

  const handleModerate = async (auction: Auction, action: 'approve' | 'reject' | 'cancel') => {
    setFeedback(null);
    setBusyId(auction.id);
    try {
      await moderateAuction({
        auction,
        action,
        reason: reasonInputs[auction.id] || '',
        durationDays: settingsDraft?.defaultAuctionDurationDays || 7,
        adminUser: firebaseUser,
        adminName,
      });
      setFeedback(`Acción "${action}" aplicada correctamente sobre "${auction.title}".`);
      await loadAll();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'No se pudo completar la moderación.');
    } finally {
      setBusyId(null);
    }
  };

  const handleFinalizeExpired = async (auction: Auction) => {
    setFeedback(null);
    setBusyId(auction.id);
    try {
      const finalStatus = await finalizeExpiredAuction(auction.id);
      setFeedback(
        finalStatus
          ? `Subasta "${auction.title}" cerrada en servidor con estado: ${
              finalStatus === 'ended_sold' ? 'Adjudicada' : 'Finalizada sin adjudicación'
            }.`
          : `No se pudo confirmar el cierre de "${auction.title}". Comprueba que el plazo haya vencido.`
      );
      await loadAll();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'No se pudo cerrar la subasta vencida.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsDraft) return;
    setBusyId('settings');
    setFeedback(null);
    try {
      await savePlatformSettings(settingsDraft, firebaseUser, adminName);
      await refreshSettings();
      await loadAll();
      setFeedback('Configuración global guardada en Firestore.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'No se pudo guardar la configuración.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSeedInitial = async () => {
    setBusyId('seed');
    setFeedback(null);
    try {
      const count = await seedInitialShowcaseCatalog(firebaseUser, adminName);
      setFeedback(
        count > 0
          ? `Se han publicado ${count} lotes iniciales en Firestore.`
          : 'Los lotes iniciales ya estaban publicados.'
      );
      await loadAll();
    } finally {
      setBusyId(null);
    }
  };

  const filteredAuctions = (data?.auctions || []).filter((a) =>
    auctionFilter === 'all' ? true : a.status === auctionFilter
  );

  const pendingCount = (data?.auctions || []).filter((a) => a.status === 'pending_review').length;
  const activeCount = (data?.auctions || []).filter((a) => a.status === 'active').length;

  return (
    <main className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#111315]">
            Panel de administración
          </h1>
          <p className="mt-1 text-sm text-[#555D66]">
            Control integral de moderación, usuarios, precios de reserva, comisiones futuras y
            auditoría.
          </p>
        </div>

        <button
          type="button"
          disabled={busyId === 'seed'}
          onClick={() => void handleSeedInitial()}
          className="rounded-lg border border-[#D4D7DC] bg-white px-4 py-2.5 text-xs font-medium text-[#111315] hover:bg-[#F8F8F6] transition-colors self-start md:self-auto"
        >
          {busyId === 'seed' ? 'Creando lotes...' : 'Copiar ejemplos a Firestore (pruebas)'}
        </button>
      </div>

      {/* Diagnóstico de infraestructura gratuita (solo visible en Administración) */}
      <div className="mt-5 rounded-xl bg-white border border-[#E4E6E8] p-4 text-xs text-[#555D66] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            Proyecto Firebase:{' '}
            <strong className="font-mono text-[#111315]">{FIREBASE_RUNTIME_CONFIG.projectId}</strong>
          </span>
          <span>
            Firestore (nivel gratuito):{' '}
            <strong className="font-mono text-[#111315]">
              {FIREBASE_RUNTIME_CONFIG.firestoreDatabaseId}
            </strong>
          </span>
          <span>
            Almacenamiento de fotos:{' '}
            <strong className="text-[#111315]">
              {getActiveMediaProvider() === 'cloudinary_free'
                ? 'Cloudinary Free (CDN gratuito sin tarjeta)'
                : 'Firestore gratuito comprimido (/auctionMedia)'}
            </strong>
          </span>
        </div>
        <span className="font-medium text-[#166534] whitespace-nowrap">
          0 € · Sin plan Blaze ni Gemini API
        </span>
      </div>

      {/* Resumen numérico sobrio */}
      <div className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-white border border-[#E4E6E8] p-5">
          <span className="text-xs text-[#6B7280]">Pendientes de revisión</span>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#B91C1C]">
            {pendingCount}
          </p>
        </div>
        <div className="rounded-xl bg-white border border-[#E4E6E8] p-5">
          <span className="text-xs text-[#6B7280]">Subastas activas</span>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#111315]">
            {activeCount}
          </p>
        </div>
        <div className="rounded-xl bg-white border border-[#E4E6E8] p-5">
          <span className="text-xs text-[#6B7280]">Usuarios registrados</span>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#111315]">
            {data?.users.length || 0}
          </p>
        </div>
        <div className="rounded-xl bg-white border border-[#E4E6E8] p-5">
          <span className="text-xs text-[#6B7280]">Modelo económico</span>
          <p className="mt-1 text-base font-semibold text-[#111315]">
            {data?.settings.commissionsEnabled ? 'Comisiones activas' : 'Gratuito (0 €)'}
          </p>
        </div>
      </div>

      {feedback && (
        <div className="mt-5 rounded-lg bg-[#111315] text-white px-4 py-3 text-xs font-medium">
          {feedback}
        </div>
      )}

      {/* Pestañas */}
      <div className="mt-8 flex items-center gap-1.5 overflow-x-auto pb-2 border-b border-[#E4E6E8]">
        {(
          [
            { id: 'auctions', label: `Vehículos y subastas (${data?.auctions.length || 0})` },
            { id: 'users', label: `Usuarios y roles (${data?.users.length || 0})` },
            { id: 'settings', label: 'Reglas y comisiones' },
            { id: 'audit', label: `Auditoría (${data?.auditLogs.length || 0})` },
          ] as Array<{ id: AdminTab; label: string }>
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-4 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 min-h-[38px] ${
              tab === item.id
                ? 'bg-[#111315] text-white'
                : 'text-[#555D66] hover:bg-[#ECEEEB] hover:text-[#111315]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="mt-6 h-52 rounded-xl bg-white border border-[#E4E6E8] animate-pulse" />
      ) : (
        <div className="mt-6">
          {/* TAB 1: SUBASTAS */}
          {tab === 'auctions' && (
            <section className="space-y-4">
              <div className="flex items-center gap-2">
                {(
                  [
                    { id: 'all', label: 'Todas' },
                    { id: 'pending_review', label: `Pendientes (${pendingCount})` },
                    { id: 'active', label: `En directo (${activeCount})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setAuctionFilter(f.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium ${
                      auctionFilter === f.id
                        ? 'bg-[#111315] text-white'
                        : 'bg-white border border-[#E4E6E8] text-[#555D66]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="rounded-xl bg-white border border-[#E4E6E8] divide-y divide-[#ECEEEB]">
                {filteredAuctions.length === 0 ? (
                  <div className="p-8 text-center text-sm text-[#555D66]">
                    No hay vehículos en este estado.
                  </div>
                ) : (
                  filteredAuctions.map((lot) => {
                    const priv = privateMap[lot.id];
                    const isExpiredActive =
                      lot.status === 'active' && toDate(lot.endsAt).getTime() <= Date.now();
                    return (
                      <div key={lot.id} className="p-5 space-y-4">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                          <div>
                            <div className="flex items-center flex-wrap gap-2 text-xs text-[#555D66]">
                              <span className="font-semibold text-[#111315]">
                                {getEffectiveStatusLabel(lot)}
                              </span>
                              {lot.hasReserve && (
                                <>
                                  <span>·</span>
                                  <span
                                    className={
                                      lot.reserveMet
                                        ? 'font-medium text-[#166534]'
                                        : 'text-[#6B7280]'
                                    }
                                  >
                                    {lot.reserveMet ? 'Reserva alcanzada' : 'Reserva pendiente'}
                                  </span>
                                </>
                              )}
                              <span>·</span>
                              <span>Vendedor: {lot.sellerName}</span>
                              <span>·</span>
                              <span>{lot.location}</span>
                              <span>·</span>
                              <span className="font-mono tabular-nums">
                                Puja: {formatCurrencyEur(lot.currentBid || lot.startingPrice)} ({lot.bidCount})
                              </span>
                            </div>
                            <Link
                              to={`/subasta/${lot.slug}`}
                              className="mt-1 block font-display text-lg font-semibold text-[#111315] hover:text-[#B91C1C]"
                            >
                              {lot.title}
                            </Link>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleInspectPrivate(lot.id)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D7DC] px-3 py-1.5 text-xs font-medium text-[#111315] hover:bg-[#F8F8F6]"
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Ver reserva y privados</span>
                            </button>

                            {lot.status === 'pending_review' && (
                              <>
                                <button
                                  type="button"
                                  disabled={busyId === lot.id}
                                  onClick={() => void handleModerate(lot, 'approve')}
                                  className="rounded-lg bg-[#166534] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#14532D]"
                                >
                                  Aprobar y publicar
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === lot.id}
                                  onClick={() => void handleModerate(lot, 'reject')}
                                  className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-1.5 text-xs font-semibold text-[#991B1B]"
                                >
                                  Rechazar
                                </button>
                              </>
                            )}

                            {lot.status === 'active' && (
                              <>
                                {!isExpiredActive && (
                                  <button
                                    type="button"
                                    disabled={busyId === lot.id}
                                    onClick={async () => {
                                      setBusyId(lot.id);
                                      setFeedback(null);
                                      try {
                                        await updateAuctionAdminFlags({
                                          auctionId: lot.id,
                                          featured: !lot.featured,
                                        });
                                        await loadAll();
                                      } catch (err) {
                                        setFeedback(
                                          err instanceof Error
                                            ? err.message
                                            : 'No se pudo actualizar el estado destacado.'
                                        );
                                      } finally {
                                        setBusyId(null);
                                      }
                                    }}
                                    className="rounded-lg border border-[#D4D7DC] px-3 py-1.5 text-xs font-medium text-[#111315]"
                                  >
                                    {lot.featured ? 'Quitar destacado' : 'Destacar'}
                                  </button>
                                )}
                                {isExpiredActive && (
                                  <button
                                    type="button"
                                    disabled={busyId === lot.id}
                                    onClick={() => void handleFinalizeExpired(lot)}
                                    className="rounded-lg bg-[#111315] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#272B30]"
                                  >
                                    Cerrar subasta vencida
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={busyId === lot.id}
                                  onClick={() => void handleModerate(lot, 'cancel')}
                                  className="rounded-lg bg-[#B91C1C] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#991B1B]"
                                >
                                  Cancelar subasta
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {(lot.status === 'pending_review' || lot.status === 'active') && (
                          <div className="max-w-xl">
                            <input
                              type="text"
                              value={reasonInputs[lot.id] || ''}
                              onChange={(e) =>
                                setReasonInputs((prev) => ({
                                  ...prev,
                                  [lot.id]: e.target.value,
                                }))
                              }
                              placeholder="Motivo obligatorio para rechazar o cancelar esta subasta..."
                              className="w-full rounded-lg border border-[#E4E6E8] px-3 py-2 text-xs"
                            />
                          </div>
                        )}

                        {priv && (
                          <div className="rounded-lg bg-[#F8F8F6] border border-[#E4E6E8] p-4 text-xs grid grid-cols-1 sm:grid-cols-4 gap-3">
                            <div>
                              <span className="text-[#6B7280] flex items-center gap-1">
                                <Lock className="h-3 w-3" /> Reserva confidencial
                              </span>
                              <span className="mt-0.5 block font-mono font-semibold text-[#111315]">
                                {priv.reservePrice > 0
                                  ? `${formatCurrencyEur(priv.reservePrice)} (${
                                      lot.currentBid >= priv.reservePrice
                                        ? 'Alcanzada'
                                        : 'No alcanzada'
                                    })`
                                  : 'Sin reserva'}
                              </span>
                            </div>
                            <div>
                              <span className="text-[#6B7280]">Bastidor (VIN)</span>
                              <span className="mt-0.5 block font-mono text-[#111315]">
                                {priv.vin || '—'}
                              </span>
                            </div>
                            <div>
                              <span className="text-[#6B7280]">Matrícula</span>
                              <span className="mt-0.5 block font-mono text-[#111315]">
                                {priv.registrationPlate || '—'}
                              </span>
                            </div>
                            <div>
                              <span className="text-[#6B7280]">Contacto vendedor</span>
                              <span className="mt-0.5 block text-[#111315]">
                                {priv.sellerEmail} {priv.sellerPhone ? `· ${priv.sellerPhone}` : ''}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          )}

          {/* TAB 2: USUARIOS Y ADMINISTRADORES */}
          {tab === 'users' && (
            <section className="space-y-6">
              <div className="rounded-xl bg-white border border-[#E4E6E8] p-5">
                <h2 className="text-sm font-semibold text-[#111315]">
                  Seguridad del rol de administrador
                </h2>
                <p className="mt-1 text-xs text-[#555D66]">
                  Únicamente el administrador propietario verificado ({BOOTSTRAPPED_ADMIN_EMAIL})
                  puede conceder o revocar permisos de administrador en Firestore. Los
                  administradores delegados pueden moderar subastas y gestionar cuentas estándar,
                  pero no elevar ni revocar administradores.
                </p>
                {!isOwnerAdmin && (
                  <p className="mt-2 text-xs font-medium text-[#92400E]">
                    Sesión iniciada como administrador delegado: los controles de concesión y
                    revocación de administradores están reservados exclusivamente al propietario.
                  </p>
                )}
              </div>

              <div className="rounded-xl bg-white border border-[#E4E6E8] divide-y divide-[#ECEEEB]">
                {(data?.users || []).map((u) => {
                  const isOwnerRow =
                    u.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
                  const isOtherAdmin =
                    isOwnerRow || Boolean(data?.admins.some((a) => a.uid === u.uid));
                  const isSelf = u.uid === firebaseUser.uid;
                  return (
                    <div
                      key={u.uid}
                      className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                      <div>
                        <p className="text-sm font-semibold text-[#111315]">
                          {u.displayName}{' '}
                          <span className="text-xs font-normal text-[#6B7280]">({u.email})</span>
                        </p>
                        <p className="text-xs text-[#555D66] mt-0.5">
                          Estado: {u.status === 'active' ? 'Activo' : 'Suspendido'} · Cuenta:{' '}
                          {u.accountType === 'pro' ? 'Profesional' : 'Estándar'} · Rol:{' '}
                          {isOwnerRow
                            ? 'Administrador propietario'
                            : isOtherAdmin
                              ? 'Administrador delegado'
                              : 'Usuario registrado'}
                        </p>
                      </div>

                      {!isSelf && !isOwnerRow && (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={busyId === u.uid}
                            onClick={async () => {
                              setBusyId(u.uid);
                              setFeedback(null);
                              try {
                                await updateUserByAdmin({
                                  targetUser: u,
                                  status: u.status === 'active' ? 'suspended' : 'active',
                                  accountType: u.accountType,
                                  suspendedReason:
                                    u.status === 'active'
                                      ? 'Suspendido preventivamente por administración.'
                                      : '',
                                  adminUser: firebaseUser,
                                  adminName,
                                });
                                await loadAll();
                              } catch (err) {
                                setFeedback(
                                  err instanceof Error
                                    ? err.message
                                    : 'No se pudo actualizar el estado del usuario.'
                                );
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                              u.status === 'active'
                                ? 'border border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                                : 'bg-[#166534] text-white'
                            }`}
                          >
                            {u.status === 'active' ? 'Suspender usuario' : 'Reactivar usuario'}
                          </button>

                          {isOwnerAdmin &&
                            (!isOtherAdmin ? (
                              <button
                                type="button"
                                disabled={busyId === u.uid}
                                onClick={async () => {
                                  setBusyId(u.uid);
                                  setFeedback(null);
                                  try {
                                    await grantAdminRole({
                                      targetUid: u.uid,
                                      targetEmail: u.email,
                                      adminUser: firebaseUser,
                                      adminName,
                                    });
                                    setFeedback(`Permisos de administrador delegados a ${u.email}.`);
                                    await loadAll();
                                  } catch (err) {
                                    setFeedback(
                                      err instanceof Error
                                        ? err.message
                                        : 'No se pudo conceder el rol de administrador.'
                                    );
                                  } finally {
                                    setBusyId(null);
                                  }
                                }}
                                className="rounded-lg border border-[#D4D7DC] px-3 py-1.5 text-xs font-medium text-[#111315]"
                              >
                                Conceder admin
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busyId === u.uid}
                                onClick={async () => {
                                  setBusyId(u.uid);
                                  setFeedback(null);
                                  try {
                                    await revokeAdminRole({
                                      targetUid: u.uid,
                                      targetEmail: u.email,
                                      adminUser: firebaseUser,
                                      adminName,
                                    });
                                    setFeedback(`Permisos de administrador revocados a ${u.email}.`);
                                    await loadAll();
                                  } catch (err) {
                                    setFeedback(
                                      err instanceof Error
                                        ? err.message
                                        : 'No se pudo revocar el rol de administrador.'
                                    );
                                  } finally {
                                    setBusyId(null);
                                  }
                                }}
                                className="rounded-lg border border-[#D4D7DC] px-3 py-1.5 text-xs font-medium text-[#555D66]"
                              >
                                Revocar admin
                              </button>
                            ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* TAB 3: REGLAS GENERALES Y MODELO DE NEGOCIO FUTURO */}
          {tab === 'settings' && settingsDraft && (
            <form
              onSubmit={(e) => void handleSaveSettings(e)}
              className="grid grid-cols-1 lg:grid-cols-2 gap-6"
            >
              <div className="rounded-xl bg-white border border-[#E4E6E8] p-6 space-y-4">
                <h2 className="font-display text-xl font-semibold text-[#111315]">
                  Reglas generales de subasta
                </h2>

                <div>
                  <label className="block text-xs font-medium text-[#111315] mb-1">
                    Nombre visible de la plataforma
                  </label>
                  <input
                    type="text"
                    value={settingsDraft.platformName}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, platformName: e.target.value })
                    }
                    className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 text-sm"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#111315] mb-1">
                      Duración por defecto (días)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={settingsDraft.defaultAuctionDurationDays}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          defaultAuctionDurationDays: Number(e.target.value),
                        })
                      }
                      className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#111315] mb-1">
                      Incremento mínimo base (€)
                    </label>
                    <input
                      type="number"
                      min={50}
                      max={10000}
                      value={settingsDraft.minBidIncrementEur}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          minBidIncrementEur: Number(e.target.value),
                        })
                      }
                      className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 font-mono text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#111315] mb-1">
                      Ventana anti-sniping (seg)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={VALIDATION_LIMITS.ANTI_SNIPING_WINDOW_MAX}
                      value={settingsDraft.antiSnipingWindowSeconds}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          antiSnipingWindowSeconds: Number(e.target.value),
                        })
                      }
                      className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#111315] mb-1">
                      Extensión anti-sniping (seg)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={VALIDATION_LIMITS.ANTI_SNIPING_EXTENSION_MAX}
                      value={settingsDraft.antiSnipingExtensionSeconds}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          antiSnipingExtensionSeconds: Number(e.target.value),
                        })
                      }
                      className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 font-mono text-sm"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-3 pt-2">
                  <input
                    type="checkbox"
                    checked={settingsDraft.requireAdminApproval}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        requireAdminApproval: e.target.checked,
                      })
                    }
                    className="h-4 w-4 accent-[#B91C1C]"
                  />
                  <span className="text-sm text-[#111315]">
                    Exigir aprobación manual antes de publicar anuncios
                  </span>
                </label>
              </div>

              <div className="rounded-xl bg-white border border-[#E4E6E8] p-6 space-y-4">
                <h2 className="font-display text-xl font-semibold text-[#111315]">
                  Módulos económicos futuros (desactivados inicialmente)
                </h2>
                <p className="text-xs text-[#555D66]">
                  Arquitectura preparada para activar comisiones y servicios de pago sin rehacer
                  la base de datos. Mantén estas casillas desmarcadas durante la fase gratuita.
                </p>

                <label className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={settingsDraft.commissionsEnabled}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        commissionsEnabled: e.target.checked,
                      })
                    }
                    className="h-4 w-4 accent-[#B91C1C]"
                  />
                  <span className="text-sm font-medium text-[#111315]">
                    Activar comisiones por adjudicación
                  </span>
                </label>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#111315] mb-1">
                      Comisión comprador ganador (€)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={5000}
                      value={settingsDraft.buyerCommissionEur}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          buyerCommissionEur: Number(e.target.value),
                        })
                      }
                      className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#111315] mb-1">
                      Comisión vendedor (€)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={5000}
                      value={settingsDraft.sellerCommissionEur}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          sellerCommissionEur: Number(e.target.value),
                        })
                      }
                      className="w-full rounded-lg border border-[#D4D7DC] px-3.5 py-2.5 font-mono text-sm"
                    />
                  </div>
                </div>

                <div className="space-y-2.5 pt-2 border-t border-[#ECEEEB]">
                  <label className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={settingsDraft.featuredListingsEnabled}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          featuredListingsEnabled: e.target.checked,
                        })
                      }
                      className="h-4 w-4 accent-[#B91C1C]"
                    />
                    <span className="text-sm text-[#111315]">Anuncios destacados de pago</span>
                  </label>
                  <label className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={settingsDraft.promotedListingsEnabled}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          promotedListingsEnabled: e.target.checked,
                        })
                      }
                      className="h-4 w-4 accent-[#B91C1C]"
                    />
                    <span className="text-sm text-[#111315]">Publicaciones promocionadas</span>
                  </label>
                  <label className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={settingsDraft.proAccountsEnabled}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          proAccountsEnabled: e.target.checked,
                        })
                      }
                      className="h-4 w-4 accent-[#B91C1C]"
                    />
                    <span className="text-sm text-[#111315]">Cuentas profesionales / compraventas</span>
                  </label>
                </div>

                <div className="pt-3">
                  <button
                    type="submit"
                    disabled={busyId === 'settings'}
                    className="rounded-lg bg-[#111315] px-6 py-2.5 text-sm font-medium text-white hover:bg-[#272B30] disabled:opacity-60"
                  >
                    {busyId === 'settings' ? 'Guardando...' : 'Guardar configuración'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* TAB 4: AUDITORÍA */}
          {tab === 'audit' && (
            <section className="rounded-xl bg-white border border-[#E4E6E8] divide-y divide-[#ECEEEB]">
              {(data?.auditLogs || []).length === 0 ? (
                <div className="p-8 text-center text-sm text-[#555D66]">
                  No hay registros de auditoría todavía.
                </div>
              ) : (
                data!.auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                  >
                    <div>
                      <span className="font-medium text-[#111315]">{log.summary}</span>
                      <span className="block text-xs text-[#6B7280]">
                        Actor: {log.actorName} ({log.actorRole}) · Acción: {log.action}
                      </span>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-[#6B7280] shrink-0">
                      {formatDateTimeEs(log.createdAt)}
                    </span>
                  </div>
                ))
              )}
            </section>
          )}
        </div>
      )}
    </main>
  );
};
