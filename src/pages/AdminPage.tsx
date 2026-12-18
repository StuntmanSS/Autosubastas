import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Eye,
  FileCheck2,
  Lock,
  Shield,
  ShieldCheck,
  Video,
} from 'lucide-react';
import { VehicleConditionCompactLabels } from '../components/VehicleConditionBadges';
import { useAuth } from '../context/AuthContext';
import { getActiveMediaProvider } from '../services/mediaService';
import {
  DRIVABLE_STATUS_LABELS,
  ENGINE_START_LABELS,
  ITV_STATUS_LABELS,
  MECHANICAL_STATUS_LABELS,
  formatCurrencyEur,
  formatDateTimeEs,
  getEffectiveStatusLabel,
  getPickupConditionLabel,
  resolveDrivableStatus,
  resolveEngineStartStatus,
  resolveItvStatus,
  resolveMechanicalStatus,
  toDate,
} from '../lib/format';
import {
  LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE,
  isLocalPreviewWriteBlockedError,
} from '../lib/previewMode';
import {
  finalizeExpiredAuction,
  getAuctionApprovedSnapshot,
  getAuctionPrivateDetails,
  getRuntimeEnvironmentSummary,
  grantAdminRole,
  isDedicatedDevFirebaseProject,
  isDemoCatalogEnvironmentEnabled,
  loadAdminDashboardData,
  moderateAuction,
  revokeAdminRole,
  savePlatformSettings,
  seedInitialShowcaseCatalog,
  updateAuctionAdminFlags,
  updateUserByAdmin,
  type AdminDashboardData,
  type RuntimeEnvironmentSummary,
} from '../services/auctionService';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  VALIDATION_LIMITS,
  type Auction,
  type AuctionApprovedSnapshot,
  type AuctionPrivateDetails,
  type PlatformSettings,
} from '../types/models';

type AdminTab =
  | 'pending'
  | 'active'
  | 'closed'
  | 'users'
  | 'moderation'
  | 'settings'
  | 'audit';

export const AdminPage: React.FC = () => {
  const {
    authReady,
    firebaseUser,
    userAccount,
    isAdmin,
    isOwnerAdmin,
    isLocalPreview,
    refreshSettings,
  } = useAuth();
  const [tab, setTab] = useState<AdminTab>('pending');
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorFeedback, setErrorFeedback] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [runtimeSummary, setRuntimeSummary] = useState<RuntimeEnvironmentSummary>({
    environment: isLocalPreview ? 'local_preview' : 'development',
    projectId: isLocalPreview ? 'sin-conexion-firebase' : 'Cargando...',
    firestoreDatabaseId: isLocalPreview ? 'local-preview' : 'Cargando...',
    isDedicatedDevProject: false,
  });

  const [privateMap, setPrivateMap] = useState<Record<string, AuctionPrivateDetails | null>>({});
  const [snapshotMap, setSnapshotMap] = useState<Record<string, AuctionApprovedSnapshot | null>>(
    {}
  );
  const [snapshotLoaded, setSnapshotLoaded] = useState<Record<string, boolean>>({});
  const [reasonInputs, setReasonInputs] = useState<Record<string, string>>({});
  const [settingsDraft, setSettingsDraft] = useState<Omit<
    PlatformSettings,
    'updatedAt' | 'updatedBy' | 'lastAuditLogId'
  > | null>(null);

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
      void getRuntimeEnvironmentSummary().then((summary) => setRuntimeSummary(summary));
    }
  }, [authReady, isAdmin, loadAll]);

  if (!authReady) {
    return (
      <main className="mx-auto max-w-[1280px] px-4 py-12">
        <div className="h-48 rounded-xl bg-white border border-[#DCE3EC] animate-pulse" />
      </main>
    );
  }

  if (!firebaseUser || !isAdmin) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="rounded-xl bg-white border border-[#DCE3EC] p-8 shadow-sm">
          <Shield className="mx-auto h-8 w-8 text-[#C2410C]" aria-hidden="true" />
          <h1 className="mt-3 font-display text-2xl font-semibold text-[#0F1E36]">
            Acceso restringido a administración
          </h1>
          <p className="mt-2 text-sm text-[#475569]">
            Solo las cuentas con rol de administrador verificado y activo pueden acceder a este
            panel.
          </p>
          <Link
            to="/"
            className="mt-6 inline-block rounded-lg bg-[#0F1E36] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1E293B]"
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

  const handleInspectSnapshot = async (auctionId: string) => {
    setBusyId(`snap_${auctionId}`);
    try {
      const snap = await getAuctionApprovedSnapshot(auctionId);
      setSnapshotMap((prev) => ({ ...prev, [auctionId]: snap }));
      setSnapshotLoaded((prev) => ({ ...prev, [auctionId]: true }));
    } finally {
      setBusyId(null);
    }
  };

  const handleModerate = async (auction: Auction, action: 'approve' | 'reject' | 'cancel') => {
    setFeedback(null);
    setErrorFeedback(null);
    if (isLocalPreview) {
      return;
    }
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
      setFeedback(
        action === 'approve'
          ? `Subasta "${auction.title}" aprobada e instantánea inmutable creada.`
          : action === 'reject'
            ? `Subasta "${auction.title}" rechazada. El vendedor podrá presentar una nueva versión.`
            : `Subasta "${auction.title}" cancelada con registro de auditoría.`
      );
      await loadAll();
    } catch (err) {
      if (isLocalPreviewWriteBlockedError(err)) {
        return;
      }
      console.error('Error en moderación de subasta:', err);
      setErrorFeedback(err instanceof Error ? err.message : 'No se pudo completar la moderación.');
    } finally {
      setBusyId(null);
    }
  };

  const handleFinalizeExpired = async (auction: Auction) => {
    setFeedback(null);
    setErrorFeedback(null);
    if (isLocalPreview) {
      return;
    }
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
      if (isLocalPreviewWriteBlockedError(err)) {
        return;
      }
      console.error('Error al cerrar subasta vencida:', err);
      setErrorFeedback(err instanceof Error ? err.message : 'No se pudo cerrar la subasta vencida.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsDraft || isLocalPreview) return;
    setBusyId('settings');
    setFeedback(null);
    setErrorFeedback(null);
    try {
      await savePlatformSettings(settingsDraft, firebaseUser, adminName);
      await refreshSettings();
      await loadAll();
      setFeedback('Configuración global guardada en Firestore con auditoría obligatoria.');
    } catch (err) {
      if (isLocalPreviewWriteBlockedError(err)) {
        return;
      }
      console.error('Error al guardar configuración global:', err);
      setErrorFeedback(err instanceof Error ? err.message : 'No se pudo guardar la configuración.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSeedInitial = async () => {
    if (isLocalPreview) {
      return;
    }
    setBusyId('seed');
    setFeedback(null);
    setErrorFeedback(null);
    try {
      const count = await seedInitialShowcaseCatalog(firebaseUser, adminName);
      setFeedback(
        count > 0
          ? `Se han cargado ${count} vehículos ficticios en /demoAuctions (aislados de /auctions, solo desarrollo).`
          : 'Los vehículos de demostración ya existían en /demoAuctions.'
      );
      await loadAll();
    } catch (err) {
      if (isLocalPreviewWriteBlockedError(err)) {
        return;
      }
      console.error('Error al sembrar catálogo demo:', err);
      setErrorFeedback(
        err instanceof Error ? err.message : 'No se pudo cargar el catálogo de demostración.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const allAuctions = data?.auctions || [];
  const pendingAuctions = allAuctions.filter((a) => a.status === 'pending_review');
  const activeAuctions = allAuctions.filter((a) => a.status === 'active');
  const closedAuctions = allAuctions.filter(
    (a) =>
      a.status === 'ended_sold' ||
      a.status === 'ended_no_sale' ||
      a.status === 'rejected' ||
      a.status === 'cancelled' ||
      a.status === 'draft'
  );
  const approvedTrackAuctions = allAuctions.filter(
    (a) =>
      a.status === 'active' ||
      a.status === 'ended_sold' ||
      a.status === 'ended_no_sale' ||
      a.status === 'cancelled'
  );

  const renderPrivateBox = (lot: Auction) => {
    const priv = privateMap[lot.id];
    if (!priv) return null;
    return (
      <div className="rounded-lg bg-[#F4F6F9] border border-[#DCE3EC] p-4 text-xs grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div>
          <span className="text-[#64748B] flex items-center gap-1">
            <Lock className="h-3 w-3" aria-hidden="true" /> Reserva confidencial
          </span>
          <span className="mt-0.5 block font-mono font-semibold text-[#0F1E36]">
            {priv.reservePrice > 0
              ? `${formatCurrencyEur(priv.reservePrice)} (${
                  lot.currentBid >= priv.reservePrice ? 'Alcanzada' : 'No alcanzada'
                })`
              : 'Sin reserva'}
          </span>
        </div>
        <div>
          <span className="text-[#64748B]">Bastidor (VIN)</span>
          <span className="mt-0.5 block font-mono text-[#0F1E36]">{priv.vin || '—'}</span>
        </div>
        <div>
          <span className="text-[#64748B]">Matrícula</span>
          <span className="mt-0.5 block font-mono text-[#0F1E36]">
            {priv.registrationPlate || '—'}
          </span>
        </div>
        <div>
          <span className="text-[#64748B]">Contacto vendedor</span>
          <span className="mt-0.5 block text-[#0F1E36]">
            {priv.sellerEmail} {priv.sellerPhone ? `· ${priv.sellerPhone}` : ''}
          </span>
        </div>
      </div>
    );
  };

  return (
    <main className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
      {/* Cabecera Navy administrativa */}
      <div className="rounded-2xl bg-[#0F1E36] text-white p-6 sm:p-7 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
            <ShieldCheck className="h-4 w-4 text-[#EA580C]" aria-hidden="true" />
            <span>
              {isOwnerAdmin ? 'Administrador propietario' : 'Administrador delegado'}
            </span>
          </div>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-semibold text-white">
            Panel de administración
          </h1>
          <p className="mt-1.5 text-xs sm:text-sm text-[#CBD5E1]">
            Moderación de vehículos, verificación de instantáneas inmutables, control de usuarios,
            parámetros globales y auditoría obligatoria.
          </p>
        </div>

        {!isLocalPreview &&
          isDemoCatalogEnvironmentEnabled() &&
          isDedicatedDevFirebaseProject() &&
          isOwnerAdmin && (
            <button
              type="button"
              disabled={busyId === 'seed'}
              onClick={() => void handleSeedInitial()}
              className="rounded-lg border border-white/20 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/20 transition-colors self-start md:self-auto"
            >
              {busyId === 'seed'
                ? 'Cargando demo...'
                : 'Cargar catálogo demo en /demoAuctions (solo desarrollo)'}
            </button>
          )}
      </div>

      {isLocalPreview && (
        <div className="mt-4 rounded-xl bg-[#F8FAFC] border border-[#DCE3EC] p-4 text-xs text-[#334155]">
          <strong className="text-[#0F1E36]">Panel administrativo en modo previsualización:</strong>{' '}
          {LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE} Puedes explorar las 7 secciones, revisar
          instantáneas y consultar datos privados ficticios; los controles de escritura permanecen
          deshabilitados.
        </div>
      )}

      {/* Diagnóstico compacto de infraestructura Spark */}
      <div className="mt-5 rounded-xl bg-white border border-[#DCE3EC] p-4 text-xs text-[#475569] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            {isLocalPreview ? 'Origen de datos:' : 'Proyecto:'}{' '}
            <strong className="font-mono text-[#0F1E36]">
              {isLocalPreview ? 'datos ficticios locales' : runtimeSummary.projectId}
            </strong>
          </span>
          <span>
            {isLocalPreview ? 'Conexión:' : 'Firestore:'}{' '}
            <strong className="font-mono text-[#0F1E36]">
              {isLocalPreview ? 'sin conexión a Firebase' : runtimeSummary.firestoreDatabaseId}
            </strong>
          </span>
          <span>
            Medios:{' '}
            <strong className="text-[#0F1E36]">
              {isLocalPreview
                ? 'Fotografías locales de demostración (sin carga externa)'
                : getActiveMediaProvider() === 'cloudinary_free'
                  ? 'Cloudinary Free (sin tarjeta)'
                  : 'Firestore gratuito (/auctionMedia)'}
            </strong>
          </span>
        </div>
        <span className="font-semibold text-[#166534] whitespace-nowrap">
          {isLocalPreview
            ? 'Previsualización local aislada · Sin conexión a Firebase'
            : 'Plan Spark 0 € · Sin Blaze ni servicios de pago'}
        </span>
      </div>

      {/* Resumen numérico */}
      <div className="mt-5 grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setTab('pending')}
          className="text-left rounded-xl bg-white border border-[#DCE3EC] p-5 hover:border-[#0F1E36] transition-colors"
        >
          <span className="text-xs font-medium text-[#64748B]">Pendientes de revisión</span>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#C2410C]">
            {pendingAuctions.length}
          </p>
        </button>
        <button
          type="button"
          onClick={() => setTab('active')}
          className="text-left rounded-xl bg-white border border-[#DCE3EC] p-5 hover:border-[#0F1E36] transition-colors"
        >
          <span className="text-xs font-medium text-[#64748B]">Subastas activas</span>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F1E36]">
            {activeAuctions.length}
          </p>
        </button>
        <button
          type="button"
          onClick={() => setTab('closed')}
          className="text-left rounded-xl bg-white border border-[#DCE3EC] p-5 hover:border-[#0F1E36] transition-colors"
        >
          <span className="text-xs font-medium text-[#64748B]">Finalizadas y archivo</span>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F1E36]">
            {closedAuctions.length}
          </p>
        </button>
        <button
          type="button"
          onClick={() => setTab('users')}
          className="text-left rounded-xl bg-white border border-[#DCE3EC] p-5 hover:border-[#0F1E36] transition-colors"
        >
          <span className="text-xs font-medium text-[#64748B]">Usuarios registrados</span>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F1E36]">
            {data?.users.length || 0}
          </p>
        </button>
      </div>

      {feedback && (
        <div className="mt-5 rounded-lg bg-[#0F1E36] text-white px-4 py-3 text-xs font-medium">
          {feedback}
        </div>
      )}

      {errorFeedback && (
        <div className="mt-5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] px-4 py-3 text-xs font-medium">
          {errorFeedback}
        </div>
      )}

      {/* Pestañas claramente separadas */}
      <div className="mt-7 flex items-center gap-1.5 overflow-x-auto pb-2 border-b border-[#DCE3EC]">
        {(
          [
            { id: 'pending', label: `Pendientes (${pendingAuctions.length})` },
            { id: 'active', label: `Activas (${activeAuctions.length})` },
            { id: 'closed', label: `Finalizadas (${closedAuctions.length})` },
            { id: 'users', label: `Usuarios (${data?.users.length || 0})` },
            { id: 'moderation', label: 'Instantáneas y moderación' },
            { id: 'settings', label: 'Configuración' },
            { id: 'audit', label: `Auditoría (${data?.auditLogs.length || 0})` },
          ] as Array<{ id: AdminTab; label: string }>
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 min-h-[38px] transition-colors ${
              tab === item.id
                ? 'bg-[#0F1E36] text-white'
                : 'text-[#475569] hover:bg-white hover:text-[#0F1E36]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="mt-6 h-52 rounded-xl bg-white border border-[#DCE3EC] animate-pulse" />
      ) : (
        <div className="mt-6">
          {/* 1. PENDIENTES DE REVISIÓN */}
          {tab === 'pending' && (
            <section className="space-y-4">
              <div className="rounded-xl bg-[#F8FAFC] border border-[#DCE3EC] p-4 text-xs text-[#334155]">
                {isLocalPreview ? (
                  <>
                    Los anuncios pendientes se muestran en <strong>modo de solo lectura</strong>{' '}
                    con datos ficticios locales. Puedes inspeccionar los datos privados y la ficha;
                    las acciones de aprobación y rechazo permanecen deshabilitadas.
                  </>
                ) : (
                  <>
                    Los anuncios pendientes están <strong>congelados en Firestore</strong>: ni el
                    vendedor ni administración pueden modificar los datos del vehículo, estado
                    mecánico, ITV, reserva, vídeo ni fotografías. Al aprobar, se crea atómicamente
                    la instantánea inmutable de aprobación.
                  </>
                )}
              </div>

              <div className="rounded-xl bg-white border border-[#DCE3EC] divide-y divide-[#EDF1F7]">
                {pendingAuctions.length === 0 ? (
                  <div className="p-10 text-center text-sm text-[#475569]">
                    No hay vehículos pendientes de revisión en este momento.
                  </div>
                ) : (
                  pendingAuctions.map((lot) => (
                    <div key={lot.id} className="p-5 space-y-4">
                      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                        <div className="space-y-2">
                          <div className="flex items-center flex-wrap gap-2 text-xs text-[#475569]">
                            <span className="rounded bg-[#FFFBEB] border border-[#FDE68A] px-2 py-0.5 font-semibold text-[#92400E]">
                              Pendiente · Congelado
                            </span>
                            <span className="rounded bg-[#F4F6F9] border border-[#DCE3EC] px-2 py-0.5 font-mono font-semibold text-[#0F1E36]">
                              v{lot.version || 1}
                            </span>
                            {lot.previousVersionId && (
                              <span className="text-[11px] text-[#64748B]">
                                Reenvío de {lot.previousVersionId}
                              </span>
                            )}
                            {lot.youtubeVideoId && (
                              <span className="inline-flex items-center gap-1 rounded bg-[#F4F6F9] border border-[#DCE3EC] px-2 py-0.5 text-[11px] font-medium text-[#0F1E36]">
                                <Video className="h-3 w-3" aria-hidden="true" />
                                YouTube: {lot.youtubeVideoId}
                              </span>
                            )}
                          </div>

                          <Link
                            to={`/subasta/${lot.slug}`}
                            className="block font-display text-lg font-semibold text-[#0F1E36] hover:text-[#C2410C]"
                          >
                            {lot.title}
                          </Link>

                          <p className="text-xs text-[#475569]">
                            Vendedor: <strong>{lot.sellerName}</strong> · {lot.location} (
                            {lot.province}) · Salida:{' '}
                            <strong className="font-mono text-[#0F1E36]">
                              {formatCurrencyEur(lot.startingPrice)}
                            </strong>{' '}
                            · {lot.galleryImages.length} fotos
                          </p>

                          <VehicleConditionCompactLabels
                            itvStatus={lot.itvStatus}
                            mechanicalStatus={lot.mechanicalStatus}
                            drivableStatus={lot.drivableStatus}
                            pickupCondition={lot.pickupCondition}
                            compact
                          />

                          <p className="text-xs text-[#475569]">
                            Arranque:{' '}
                            <strong>
                              {ENGINE_START_LABELS[resolveEngineStartStatus(lot.engineStartStatus)]}
                            </strong>{' '}
                            · Desplazamiento:{' '}
                            <strong>
                              {DRIVABLE_STATUS_LABELS[resolveDrivableStatus(lot.drivableStatus)]}
                            </strong>{' '}
                            · Recogida:{' '}
                            <strong>
                              {getPickupConditionLabel(lot.pickupCondition)}
                            </strong>
                          </p>

                          <p className="inline-flex items-center gap-1.5 text-xs text-[#166534]">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              Declaración de veracidad aceptada por el vendedor
                              {lot.sellerDeclarationAt
                                ? ` (${formatDateTimeEs(lot.sellerDeclarationAt)})`
                                : ''}
                            </span>
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleInspectPrivate(lot.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-semibold text-[#0F1E36] hover:bg-[#F4F6F9]"
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Ver reserva y privados</span>
                          </button>

                          <button
                            type="button"
                            disabled={busyId === lot.id || isLocalPreview}
                            title={isLocalPreview ? LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE : undefined}
                            onClick={() => void handleModerate(lot, 'approve')}
                            className="rounded-lg bg-[#166534] px-4 py-2 text-xs font-semibold text-white hover:bg-[#14532D] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-[#166534]"
                          >
                            Aprobar y publicar
                          </button>

                          <button
                            type="button"
                            disabled={busyId === lot.id || isLocalPreview}
                            title={isLocalPreview ? LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE : undefined}
                            onClick={() => void handleModerate(lot, 'reject')}
                            className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-2 text-xs font-semibold text-[#991B1B] hover:bg-[#FEE2E2] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-[#FEF2F2]"
                          >
                            Rechazar
                          </button>
                        </div>
                      </div>

                      <div className="max-w-xl">
                        <input
                          type="text"
                          disabled={isLocalPreview}
                          title={isLocalPreview ? LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE : undefined}
                          value={reasonInputs[lot.id] || ''}
                          onChange={(e) =>
                            setReasonInputs((prev) => ({ ...prev, [lot.id]: e.target.value }))
                          }
                          placeholder={
                            isLocalPreview
                              ? 'Acciones de moderación deshabilitadas en modo previsualización'
                              : 'Motivo obligatorio si rechazas este anuncio (mínimo 5 caracteres)...'
                          }
                          className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-xs text-[#1E293B] disabled:bg-[#F4F6F9] disabled:text-[#64748B] disabled:cursor-not-allowed"
                        />
                      </div>

                      {renderPrivateBox(lot)}
                    </div>
                  ))
                )}
              </div>
            </section>
          )}

          {/* 2. SUBASTAS ACTIVAS */}
          {tab === 'active' && (
            <section className="rounded-xl bg-white border border-[#DCE3EC] divide-y divide-[#EDF1F7]">
              {activeAuctions.length === 0 ? (
                <div className="p-10 text-center text-sm text-[#475569]">
                  No hay subastas activas en este momento.
                </div>
              ) : (
                activeAuctions.map((lot) => {
                  const isExpiredActive = toDate(lot.endsAt).getTime() <= Date.now();
                  return (
                    <div key={lot.id} className="p-5 space-y-4">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="space-y-1.5">
                          <div className="flex items-center flex-wrap gap-2 text-xs text-[#475569]">
                            <span className="font-semibold text-[#166534]">
                              {getEffectiveStatusLabel(lot)}
                            </span>
                            <span>·</span>
                            <span className="font-mono text-[#0F1E36]">v{lot.version || 1}</span>
                            {lot.hasReserve && (
                              <>
                                <span>·</span>
                                <span
                                  className={
                                    lot.reserveMet
                                      ? 'font-semibold text-[#166534]'
                                      : 'text-[#64748B]'
                                  }
                                >
                                  {lot.reserveMet ? 'Reserva alcanzada' : 'Reserva pendiente'}
                                </span>
                              </>
                            )}
                            <span>·</span>
                            <span>Vendedor: {lot.sellerName}</span>
                            <span>·</span>
                            <span className="font-mono font-semibold tabular-nums text-[#0F1E36]">
                              Puja: {formatCurrencyEur(lot.currentBid || lot.startingPrice)} (
                              {lot.bidCount})
                            </span>
                          </div>

                          <Link
                            to={`/subasta/${lot.slug}`}
                            className="block font-display text-lg font-semibold text-[#0F1E36] hover:text-[#C2410C]"
                          >
                            {lot.title}
                          </Link>

                          <VehicleConditionCompactLabels
                            itvStatus={lot.itvStatus}
                            mechanicalStatus={lot.mechanicalStatus}
                            drivableStatus={lot.drivableStatus}
                            pickupCondition={lot.pickupCondition}
                            compact
                          />

                          <p className="text-xs text-[#475569]">
                            Desplazamiento:{' '}
                            <strong className="text-[#1E293B]">
                              {DRIVABLE_STATUS_LABELS[resolveDrivableStatus(lot.drivableStatus)]}
                            </strong>{' '}
                            · Recogida:{' '}
                            <strong className="text-[#1E293B]">
                              {getPickupConditionLabel(lot.pickupCondition)}
                            </strong>
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleInspectPrivate(lot.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] px-3 py-2 text-xs font-semibold text-[#0F1E36] hover:bg-[#F4F6F9]"
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Privados</span>
                          </button>

                          {!isExpiredActive && (
                            <button
                              type="button"
                              disabled={busyId === lot.id || isLocalPreview}
                              title={isLocalPreview ? LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE : undefined}
                              onClick={async () => {
                                if (isLocalPreview) return;
                                setBusyId(lot.id);
                                setFeedback(null);
                                setErrorFeedback(null);
                                try {
                                  await updateAuctionAdminFlags({
                                    auctionId: lot.id,
                                    featured: !lot.featured,
                                  });
                                  await loadAll();
                                } catch (err) {
                                  if (isLocalPreviewWriteBlockedError(err)) return;
                                  console.error('Error al actualizar destacado:', err);
                                  setErrorFeedback(
                                    err instanceof Error
                                      ? err.message
                                      : 'No se pudo actualizar el estado destacado.'
                                  );
                                } finally {
                                  setBusyId(null);
                                }
                              }}
                              className="rounded-lg border border-[#CBD5E1] px-3 py-2 text-xs font-semibold text-[#0F1E36] hover:bg-[#F4F6F9] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-white"
                            >
                              {lot.featured ? 'Quitar destacado' : 'Destacar'}
                            </button>
                          )}

                          {isExpiredActive && (
                            <button
                              type="button"
                              disabled={busyId === lot.id || isLocalPreview}
                              title={isLocalPreview ? LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE : undefined}
                              onClick={() => void handleFinalizeExpired(lot)}
                              className="rounded-lg bg-[#0F1E36] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1E293B] disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              Cerrar vencida
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={busyId === lot.id || isLocalPreview}
                            title={isLocalPreview ? LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE : undefined}
                            onClick={() => void handleModerate(lot, 'cancel')}
                            className="rounded-lg bg-[#C2410C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#9A3412] disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            Cancelar subasta
                          </button>
                        </div>
                      </div>

                      <div className="max-w-xl">
                        <input
                          type="text"
                          disabled={isLocalPreview}
                          title={isLocalPreview ? LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE : undefined}
                          value={reasonInputs[lot.id] || ''}
                          onChange={(e) =>
                            setReasonInputs((prev) => ({ ...prev, [lot.id]: e.target.value }))
                          }
                          placeholder={
                            isLocalPreview
                              ? 'Acciones de cancelación deshabilitadas en modo previsualización'
                              : 'Motivo obligatorio para cancelar esta subasta...'
                          }
                          className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-xs text-[#1E293B] disabled:bg-[#F4F6F9] disabled:text-[#64748B] disabled:cursor-not-allowed"
                        />
                      </div>

                      {renderPrivateBox(lot)}
                    </div>
                  );
                })
              )}
            </section>
          )}

          {/* 3. FINALIZADAS, RECHAZADAS, CANCELADAS Y BORRADORES */}
          {tab === 'closed' && (
            <section className="rounded-xl bg-white border border-[#DCE3EC] divide-y divide-[#EDF1F7]">
              {closedAuctions.length === 0 ? (
                <div className="p-10 text-center text-sm text-[#475569]">
                  No hay subastas finalizadas ni archivadas todavía.
                </div>
              ) : (
                closedAuctions.map((lot) => (
                  <div key={lot.id} className="p-5 space-y-3">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#475569]">
                          <span className="font-semibold text-[#0F1E36]">
                            {getEffectiveStatusLabel(lot)}
                          </span>
                          <span>·</span>
                          <span className="font-mono">v{lot.version || 1}</span>
                          <span>·</span>
                          <span>Vendedor: {lot.sellerName}</span>
                          <span>·</span>
                          <span className="font-mono tabular-nums font-semibold text-[#0F1E36]">
                            {formatCurrencyEur(lot.currentBid || lot.startingPrice)} ({lot.bidCount}{' '}
                            pujas)
                          </span>
                        </div>
                        <Link
                          to={`/subasta/${lot.slug}`}
                          className="block font-display text-base font-semibold text-[#0F1E36] hover:text-[#C2410C]"
                        >
                          {lot.title}
                        </Link>
                        <VehicleConditionCompactLabels
                          itvStatus={lot.itvStatus}
                          mechanicalStatus={lot.mechanicalStatus}
                          drivableStatus={lot.drivableStatus}
                          pickupCondition={lot.pickupCondition}
                          compact
                        />
                        <p className="text-xs text-[#475569]">
                          Desplazamiento:{' '}
                          <strong className="text-[#1E293B]">
                            {DRIVABLE_STATUS_LABELS[resolveDrivableStatus(lot.drivableStatus)]}
                          </strong>{' '}
                          · Recogida:{' '}
                          <strong className="text-[#1E293B]">
                            {getPickupConditionLabel(lot.pickupCondition)}
                          </strong>
                        </p>
                        {lot.cancelReason && (
                          <p className="text-xs text-[#991B1B]">Motivo: {lot.cancelReason}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleInspectPrivate(lot.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-xs font-semibold text-[#0F1E36]"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Privados</span>
                        </button>
                        <Link
                          to={`/subasta/${lot.slug}`}
                          className="rounded-lg border border-[#DCE3EC] px-3 py-1.5 text-xs font-semibold text-[#0F1E36] hover:bg-[#F4F6F9]"
                        >
                          Ver ficha
                        </Link>
                      </div>
                    </div>
                    {renderPrivateBox(lot)}
                  </div>
                ))
              )}
            </section>
          )}

          {/* 4. USUARIOS Y ROLES */}
          {tab === 'users' && (
            <section className="space-y-5">
              <div className="rounded-xl bg-white border border-[#DCE3EC] p-5">
                <h2 className="text-sm font-semibold text-[#0F1E36]">
                  {isLocalPreview
                    ? 'Jerarquía de administradores y usuarios (datos ficticios locales)'
                    : 'Jerarquía de administradores protegida en Firestore'}
                </h2>
                <p className="mt-1 text-xs text-[#475569]">
                  {isLocalPreview
                    ? `${LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE} Los botones de suspensión y delegación de permisos aparecen deshabilitados.`
                    : `Únicamente el administrador propietario verificado (${BOOTSTRAPPED_ADMIN_EMAIL}) puede conceder o revocar permisos de administrador. Si se suspende a un administrador delegado, pierde de inmediato todos sus privilegios en Firestore.`}
                </p>
                {!isOwnerAdmin && (
                  <p className="mt-2 text-xs font-semibold text-[#92400E]">
                    Sesión iniciada como administrador delegado: los controles de gestión de
                    administradores están reservados exclusivamente al propietario.
                  </p>
                )}
              </div>

              <div className="rounded-xl bg-white border border-[#DCE3EC] divide-y divide-[#EDF1F7]">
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
                        <p className="text-sm font-semibold text-[#0F1E36]">
                          {u.displayName}{' '}
                          <span className="text-xs font-normal text-[#64748B]">({u.email})</span>
                        </p>
                        <p className="text-xs text-[#475569] mt-0.5">
                          Estado:{' '}
                          <strong
                            className={
                              u.status === 'active' ? 'text-[#166534]' : 'text-[#991B1B]'
                            }
                          >
                            {u.status === 'active' ? 'Activo' : 'Suspendido'}
                          </strong>{' '}
                          · Cuenta: {u.accountType === 'pro' ? 'Profesional' : 'Estándar'} · Rol:{' '}
                          {isOwnerRow
                            ? 'Administrador propietario'
                            : isOtherAdmin
                              ? 'Administrador delegado'
                              : 'Usuario registrado'}
                        </p>
                      </div>

                      {!isSelf && !isOwnerRow && (isOwnerAdmin || !isOtherAdmin) && (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={busyId === u.uid || isLocalPreview}
                            title={isLocalPreview ? LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE : undefined}
                            onClick={async () => {
                              if (isLocalPreview) return;
                              setBusyId(u.uid);
                              setFeedback(null);
                              setErrorFeedback(null);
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
                                if (isLocalPreviewWriteBlockedError(err)) return;
                                console.error('Error al actualizar usuario:', err);
                                setErrorFeedback(
                                  err instanceof Error
                                    ? err.message
                                    : 'No se pudo actualizar el estado del usuario.'
                                );
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className={`rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed ${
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
                                disabled={busyId === u.uid || isLocalPreview}
                                title={
                                  isLocalPreview ? LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE : undefined
                                }
                                onClick={async () => {
                                  if (isLocalPreview) return;
                                  setBusyId(u.uid);
                                  setFeedback(null);
                                  setErrorFeedback(null);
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
                                    if (isLocalPreviewWriteBlockedError(err)) return;
                                    console.error('Error al conceder rol admin:', err);
                                    setErrorFeedback(
                                      err instanceof Error
                                        ? err.message
                                        : 'No se pudo conceder el rol de administrador.'
                                    );
                                  } finally {
                                    setBusyId(null);
                                  }
                                }}
                                className="rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-xs font-semibold text-[#0F1E36] hover:bg-[#F4F6F9] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-white"
                              >
                                Conceder admin
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busyId === u.uid || isLocalPreview}
                                title={
                                  isLocalPreview ? LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE : undefined
                                }
                                onClick={async () => {
                                  if (isLocalPreview) return;
                                  setBusyId(u.uid);
                                  setFeedback(null);
                                  setErrorFeedback(null);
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
                                    if (isLocalPreviewWriteBlockedError(err)) return;
                                    console.error('Error al revocar rol admin:', err);
                                    setErrorFeedback(
                                      err instanceof Error
                                        ? err.message
                                        : 'No se pudo revocar el rol de administrador.'
                                    );
                                  } finally {
                                    setBusyId(null);
                                  }
                                }}
                                className="rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-xs font-semibold text-[#475569] hover:bg-[#F4F6F9] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-white"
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

          {/* 5. INSTANTÁNEAS INMUTABLES Y MODERACIÓN */}
          {tab === 'moderation' && (
            <section className="space-y-4">
              <div className="rounded-xl bg-white border border-[#DCE3EC] p-5 space-y-1.5">
                <h2 className="text-sm font-semibold text-[#0F1E36]">
                  Verificación de instantáneas de aprobación inmutables
                </h2>
                <p className="text-xs text-[#475569] leading-relaxed">
                  {isLocalPreview ? (
                    <>
                      Vista de demostración con instantáneas ficticias almacenadas localmente.
                      Pulsa «Inspeccionar instantánea» para consultar el resumen inmutable de cada
                      lote sin conexión a Firebase.
                    </>
                  ) : (
                    <>
                      Cada subasta aprobada conserva un documento inmutable en{' '}
                      <code className="font-mono text-[#0F1E36]">
                        /auctions/{'{auctionId}'}/snapshots/approved
                      </code>{' '}
                      creado atómicamente durante la aprobación. Las reglas de Firestore impiden
                      editar o borrar esa instantánea y bloquean cualquier alteración silenciosa del
                      anuncio.
                    </>
                  )}
                </p>
              </div>

              <div className="rounded-xl bg-white border border-[#DCE3EC] divide-y divide-[#EDF1F7]">
                {approvedTrackAuctions.length === 0 ? (
                  <div className="p-10 text-center text-sm text-[#475569]">
                    Todavía no existen subastas aprobadas para inspeccionar instantáneas.
                  </div>
                ) : (
                  approvedTrackAuctions.map((lot) => {
                    const snap = snapshotMap[lot.id];
                    const wasChecked = snapshotLoaded[lot.id];
                    const intact =
                      snap &&
                      snap.title === lot.title &&
                      snap.itvStatus === resolveItvStatus(lot.itvStatus) &&
                      snap.mechanicalStatus === resolveMechanicalStatus(lot.mechanicalStatus) &&
                      (snap.youtubeVideoId || '') === (lot.youtubeVideoId || '') &&
                      snap.galleryImages.length === lot.galleryImages.length;

                    return (
                      <div key={lot.id} className="p-5 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <p className="font-semibold text-[#0F1E36]">
                              {lot.title}{' '}
                              <span className="font-mono text-xs text-[#64748B]">
                                (v{lot.version || 1})
                              </span>
                            </p>
                            <p className="text-xs text-[#64748B]">
                              Estado actual: {getEffectiveStatusLabel(lot)} · ID: {lot.id}
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={busyId === `snap_${lot.id}`}
                            onClick={() => void handleInspectSnapshot(lot.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-semibold text-[#0F1E36] hover:bg-[#F4F6F9] self-start sm:self-auto"
                          >
                            <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {busyId === `snap_${lot.id}`
                                ? 'Consultando...'
                                : 'Inspeccionar instantánea'}
                            </span>
                          </button>
                        </div>

                        {wasChecked && !snap && (
                          <p className="text-xs text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-3 py-2">
                            Este lote fue publicado antes de activar las instantáneas de aprobación
                            y no dispone de registro previo en{' '}
                            <code className="font-mono">/snapshots/approved</code>.
                          </p>
                        )}

                        {snap && (
                          <div className="rounded-lg bg-[#F4F6F9] border border-[#DCE3EC] p-4 text-xs space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span
                                className={`inline-flex items-center gap-1.5 font-semibold ${
                                  intact ? 'text-[#166534]' : 'text-[#991B1B]'
                                }`}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                {intact
                                  ? 'Integridad verificada: la ficha activa coincide exactamente con la instantánea aprobada.'
                                  : 'Diferencia detectada respecto a la instantánea.'}
                              </span>
                              <span className="font-mono text-[11px] text-[#64748B]">
                                Aprobado por {snap.approvedByName} ·{' '}
                                {formatDateTimeEs(snap.approvedAt)}
                              </span>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-[#DCE3EC] text-[#334155]">
                              <div>
                                <span className="block text-[#64748B]">ITV aprobada</span>
                                <strong>{ITV_STATUS_LABELS[snap.itvStatus]}</strong>
                              </div>
                              <div>
                                <span className="block text-[#64748B]">Mecánica aprobada</span>
                                <strong>{MECHANICAL_STATUS_LABELS[snap.mechanicalStatus]}</strong>
                              </div>
                              <div>
                                <span className="block text-[#64748B]">Medios congelados</span>
                                <strong>
                                  {snap.galleryImages.length} fotos
                                  {snap.youtubeVideoId ? ` · Vídeo ${snap.youtubeVideoId}` : ''}
                                </strong>
                              </div>
                              <div>
                                <span className="block text-[#64748B]">Declaración vendedor</span>
                                <strong>
                                  {snap.sellerDeclarationAccepted ? 'Aceptada y registrada' : 'No'}
                                </strong>
                              </div>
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

          {/* 6. CONFIGURACIÓN GLOBAL (SOLO PROPIETARIO) */}
          {tab === 'settings' && settingsDraft && (
            <div className="space-y-4">
              {isLocalPreview ? (
                <div className="rounded-xl bg-[#F8FAFC] border border-[#DCE3EC] p-4 text-xs text-[#334155]">
                  <strong className="text-[#0F1E36]">Configuración ficticia en solo lectura:</strong>{' '}
                  {LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE}
                </div>
              ) : (
                !isOwnerAdmin && (
                  <div className="rounded-xl bg-[#FFFBEB] border border-[#FDE68A] p-4 text-xs text-[#92400E]">
                    Solo el administrador propietario verificado ({BOOTSTRAPPED_ADMIN_EMAIL}) puede
                    modificar la configuración global de la plataforma. Los administradores
                    delegados pueden consultarla en modo de solo lectura.
                  </div>
                )
              )}
              <form onSubmit={(e) => void handleSaveSettings(e)}>
                <fieldset
                  disabled={!isOwnerAdmin || isLocalPreview}
                  className="grid grid-cols-1 lg:grid-cols-2 gap-6 disabled:opacity-75"
                >
                  <div className="rounded-xl bg-white border border-[#DCE3EC] p-6 space-y-4">
                    <h2 className="font-display text-xl font-semibold text-[#0F1E36]">
                      Reglas generales de subasta
                    </h2>

                    <div>
                      <label className="block text-xs font-semibold text-[#0F1E36] mb-1">
                        Nombre visible de la plataforma
                      </label>
                      <input
                        type="text"
                        value={settingsDraft.platformName}
                        onChange={(e) =>
                          setSettingsDraft({ ...settingsDraft, platformName: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-[#0F1E36] mb-1">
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
                          className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 font-mono text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[#0F1E36] mb-1">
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
                          className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 font-mono text-sm"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-[#0F1E36] mb-1">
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
                          className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 font-mono text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[#0F1E36] mb-1">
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
                          className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 font-mono text-sm"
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
                        className="h-4 w-4 accent-[#C2410C]"
                      />
                      <span className="text-sm text-[#1E293B]">
                        Exigir aprobación manual antes de publicar anuncios
                      </span>
                    </label>
                  </div>

                  <div className="rounded-xl bg-white border border-[#DCE3EC] p-6 space-y-4">
                    <h2 className="font-display text-xl font-semibold text-[#0F1E36]">
                      Módulos económicos futuros (desactivados)
                    </h2>
                    <p className="text-xs text-[#475569]">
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
                        className="h-4 w-4 accent-[#C2410C]"
                      />
                      <span className="text-sm font-medium text-[#1E293B]">
                        Activar comisiones por adjudicación
                      </span>
                    </label>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-[#0F1E36] mb-1">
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
                          className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 font-mono text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[#0F1E36] mb-1">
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
                          className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 font-mono text-sm"
                        />
                      </div>
                    </div>

                    <div className="space-y-2.5 pt-2 border-t border-[#EDF1F7]">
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
                          className="h-4 w-4 accent-[#C2410C]"
                        />
                        <span className="text-sm text-[#1E293B]">Anuncios destacados de pago</span>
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
                          className="h-4 w-4 accent-[#C2410C]"
                        />
                        <span className="text-sm text-[#1E293B]">Publicaciones promocionadas</span>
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
                          className="h-4 w-4 accent-[#C2410C]"
                        />
                        <span className="text-sm text-[#1E293B]">
                          Cuentas profesionales / compraventas
                        </span>
                      </label>
                    </div>

                    {isOwnerAdmin && (
                      <div className="pt-3">
                        <button
                          type="submit"
                          disabled={busyId === 'settings' || isLocalPreview}
                          title={isLocalPreview ? LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE : undefined}
                          className="rounded-lg bg-[#0F1E36] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#1E293B] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                        >
                          {busyId === 'settings'
                            ? 'Guardando...'
                            : isLocalPreview
                              ? 'Guardar configuración (deshabilitado)'
                              : 'Guardar configuración'}
                        </button>
                      </div>
                    )}
                  </div>
                </fieldset>
              </form>
            </div>
          )}

          {/* 7. AUDITORÍA */}
          {tab === 'audit' && (
            <section className="rounded-xl bg-white border border-[#DCE3EC] divide-y divide-[#EDF1F7]">
              {(data?.auditLogs || []).length === 0 ? (
                <div className="p-10 text-center text-sm text-[#475569]">
                  No hay registros de auditoría todavía.
                </div>
              ) : (
                data!.auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                  >
                    <div>
                      <span className="font-semibold text-[#0F1E36]">{log.summary}</span>
                      <span className="block text-xs text-[#64748B]">
                        Actor: {log.actorName} ({log.actorRole}) · Acción: {log.action}
                      </span>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-[#64748B] shrink-0">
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
