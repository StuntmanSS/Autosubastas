import type { User } from 'firebase/auth';
import type { Unsubscribe } from 'firebase/firestore';
import {
  assertNotLocalPreview,
  isLocalPreviewEnabled,
} from '../lib/previewMode';
import {
  previewFindAuctionBySlugOrId,
  previewGetAuctionApprovedSnapshot,
  previewGetAuctionForEditing,
  previewGetAuctionPrivateDetails,
  previewGetPlatformSettings,
  previewIsFollowingAuction,
  previewListPublicAuctions,
  previewLoadAdminDashboardData,
  previewLoadUserDashboardData,
  previewSubscribeToAuction,
  previewSubscribeToAuctionBids,
} from './localPreviewAdapter';
import type {
  AccountStatus,
  AccountType,
  AdminRecord,
  Auction,
  AuctionApprovedSnapshot,
  AuctionPrivateDetails,
  AuditLog,
  Bid,
  DrivableStatus,
  EngineStartStatus,
  ItvStatus,
  MechanicalStatus,
  NotificationItem,
  PickupCondition,
  PlatformSettings,
  UserAccount,
  UserBidIndex,
  VehicleCategory,
  WatchlistItem,
} from '../types/models';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../types/models';

export interface SubmitVehicleInput {
  auctionId?: string;
  isExistingDraft?: boolean;
  title: string;
  make: string;
  model: string;
  year: number;
  mileageKm: number;
  category: VehicleCategory;
  fuel: string;
  transmission: string;
  powerHp: number;
  exteriorColor: string;
  location: string;
  province: string;
  description: string;
  highlights: string[];
  galleryImages: string[];
  youtubeVideoId?: string;
  itvStatus: ItvStatus;
  mechanicalStatus: MechanicalStatus;
  engineStartStatus: EngineStartStatus;
  drivableStatus: DrivableStatus;
  pickupCondition: PickupCondition;
  conditionNotes?: string;
  sellerDeclarationAccepted: boolean;
  version?: number;
  previousVersionId?: string;
  startingPrice: number;
  minIncrement: number;
  durationDays: number;
  hasReserve: boolean;
  reservePrice: number;
  vin: string;
  registrationPlate: string;
  sellerPhone: string;
  publishImmediatelyAsAdmin?: boolean;
}

export interface UserDashboardData {
  myBids: UserBidIndex[];
  watchlist: WatchlistItem[];
  myAuctions: Auction[];
  notifications: NotificationItem[];
  activityLogs: AuditLog[];
}

export interface AdminDashboardData {
  auctions: Auction[];
  users: UserAccount[];
  admins: AdminRecord[];
  auditLogs: AuditLog[];
  settings: PlatformSettings;
}

export interface RuntimeEnvironmentSummary {
  projectId: string;
  firestoreDatabaseId: string;
  environment: 'development' | 'production' | 'local_preview';
  isDedicatedDevProject: boolean;
}

type FirebaseAuctionModule = typeof import('./firebaseAuctionService');
let firebaseModulePromise: Promise<FirebaseAuctionModule> | null = null;
let cachedRuntimeSummary: RuntimeEnvironmentSummary | null = null;

async function loadFirebaseService(): Promise<FirebaseAuctionModule> {
  assertNotLocalPreview('acceso a Firebase Firestore');
  if (!firebaseModulePromise) {
    firebaseModulePromise = import('./firebaseAuctionService');
  }
  return firebaseModulePromise;
}

export async function getRuntimeEnvironmentSummary(): Promise<RuntimeEnvironmentSummary> {
  if (isLocalPreviewEnabled()) {
    return {
      projectId: 'sin-conexion-firebase',
      firestoreDatabaseId: 'memoria-local',
      environment: 'local_preview',
      isDedicatedDevProject: false,
    };
  }
  if (cachedRuntimeSummary) return cachedRuntimeSummary;
  const { FIREBASE_RUNTIME_CONFIG } = await import('../lib/firebase');
  cachedRuntimeSummary = {
    projectId: FIREBASE_RUNTIME_CONFIG.projectId,
    firestoreDatabaseId: FIREBASE_RUNTIME_CONFIG.firestoreDatabaseId,
    environment: FIREBASE_RUNTIME_CONFIG.environment,
    isDedicatedDevProject: FIREBASE_RUNTIME_CONFIG.isDedicatedDevProject,
  };
  return cachedRuntimeSummary;
}

export function isOwnerAdminUser(firebaseUser: User | null): boolean {
  if (isLocalPreviewEnabled()) {
    return Boolean(firebaseUser && firebaseUser.uid.startsWith('preview_uid_admin'));
  }
  if (!firebaseUser?.email || !firebaseUser.emailVerified) return false;
  return firebaseUser.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
}

export async function checkIsAdmin(
  firebaseUser: User | null,
  knownAccount?: UserAccount | null
): Promise<boolean> {
  if (isLocalPreviewEnabled()) {
    return isOwnerAdminUser(firebaseUser);
  }
  const mod = await loadFirebaseService();
  return mod.checkIsAdmin(firebaseUser, knownAccount);
}

export async function ensureUserDocuments(firebaseUser: User): Promise<UserAccount> {
  assertNotLocalPreview('sincronización de usuario');
  const mod = await loadFirebaseService();
  return mod.ensureUserDocuments(firebaseUser);
}

export async function updateUserProfile(
  uid: string,
  updates: { displayName: string; phone: string; city: string; province: string }
): Promise<void> {
  assertNotLocalPreview('actualizar perfil de usuario');
  const mod = await loadFirebaseService();
  return mod.updateUserProfile(uid, updates);
}

export async function getPlatformSettings(): Promise<PlatformSettings> {
  if (isLocalPreviewEnabled()) {
    return previewGetPlatformSettings();
  }
  const mod = await loadFirebaseService();
  return mod.getPlatformSettings();
}

export async function listPublicAuctions(maxResults = 30): Promise<Auction[]> {
  if (isLocalPreviewEnabled()) {
    return previewListPublicAuctions(maxResults);
  }
  const mod = await loadFirebaseService();
  return mod.listPublicAuctions(maxResults);
}

export function isDemoCatalogEnvironmentEnabled(): boolean {
  if (isLocalPreviewEnabled()) return false;
  return Boolean(import.meta.env.DEV && !import.meta.env.PROD);
}

export function isDedicatedDevFirebaseProject(): boolean {
  if (isLocalPreviewEnabled()) return false;
  return Boolean(cachedRuntimeSummary?.isDedicatedDevProject);
}

export async function listDevDemoAuctions(maxItems = 24): Promise<Auction[]> {
  if (isLocalPreviewEnabled()) {
    return [];
  }
  const mod = await loadFirebaseService();
  return mod.listDevDemoAuctions(maxItems);
}

export async function findAuctionBySlugOrId(slugOrId: string): Promise<Auction | null> {
  if (isLocalPreviewEnabled()) {
    return previewFindAuctionBySlugOrId(slugOrId);
  }
  const mod = await loadFirebaseService();
  return mod.findAuctionBySlugOrId(slugOrId);
}

export function subscribeToAuction(
  auctionId: string,
  onData: (auction: Auction | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (isLocalPreviewEnabled()) {
    return previewSubscribeToAuction(auctionId, onData);
  }
  let cancelled = false;
  let innerUnsub: Unsubscribe | null = null;
  void loadFirebaseService()
    .then((mod) => {
      if (cancelled) return;
      innerUnsub = mod.subscribeToAuction(auctionId, onData, onError);
    })
    .catch((err) => {
      onError?.(err instanceof Error ? err : new Error(String(err)));
    });
  return () => {
    cancelled = true;
    innerUnsub?.();
  };
}

export function subscribeToAuctionBids(
  auctionId: string,
  onData: (bids: Bid[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (isLocalPreviewEnabled()) {
    return previewSubscribeToAuctionBids(auctionId, onData);
  }
  let cancelled = false;
  let innerUnsub: Unsubscribe | null = null;
  void loadFirebaseService()
    .then((mod) => {
      if (cancelled) return;
      innerUnsub = mod.subscribeToAuctionBids(auctionId, onData, onError);
    })
    .catch((err) => {
      onError?.(err instanceof Error ? err : new Error(String(err)));
    });
  return () => {
    cancelled = true;
    innerUnsub?.();
  };
}

export async function placeAtomicBid(
  ...args: Parameters<FirebaseAuctionModule['placeAtomicBid']>
): ReturnType<FirebaseAuctionModule['placeAtomicBid']> {
  assertNotLocalPreview('realizar puja');
  const mod = await loadFirebaseService();
  return mod.placeAtomicBid(...args);
}

export async function finalizeExpiredAuction(
  ...args: Parameters<FirebaseAuctionModule['finalizeExpiredAuction']>
): ReturnType<FirebaseAuctionModule['finalizeExpiredAuction']> {
  assertNotLocalPreview('cerrar o adjudicar subasta');
  const mod = await loadFirebaseService();
  return mod.finalizeExpiredAuction(...args);
}

export async function saveDraftAuction(
  ...args: Parameters<FirebaseAuctionModule['saveDraftAuction']>
): ReturnType<FirebaseAuctionModule['saveDraftAuction']> {
  assertNotLocalPreview('guardar borrador');
  const mod = await loadFirebaseService();
  return mod.saveDraftAuction(...args);
}

export async function getAuctionForEditing(
  auctionId: string
): Promise<{ auction: Auction; privateDetails: AuctionPrivateDetails | null } | null> {
  if (isLocalPreviewEnabled()) {
    return previewGetAuctionForEditing(auctionId);
  }
  const mod = await loadFirebaseService();
  return mod.getAuctionForEditing(auctionId);
}

export async function getAuctionApprovedSnapshot(
  auctionId: string
): Promise<AuctionApprovedSnapshot | null> {
  if (isLocalPreviewEnabled()) {
    return previewGetAuctionApprovedSnapshot(auctionId);
  }
  const mod = await loadFirebaseService();
  return mod.getAuctionApprovedSnapshot(auctionId);
}

export async function submitVehicleAuction(
  ...args: Parameters<FirebaseAuctionModule['submitVehicleAuction']>
): ReturnType<FirebaseAuctionModule['submitVehicleAuction']> {
  assertNotLocalPreview('enviar vehículo a revisión o publicar');
  const mod = await loadFirebaseService();
  return mod.submitVehicleAuction(...args);
}

export async function toggleWatchlist(
  ...args: Parameters<FirebaseAuctionModule['toggleWatchlist']>
): ReturnType<FirebaseAuctionModule['toggleWatchlist']> {
  assertNotLocalPreview('modificar seguimiento de subasta');
  const mod = await loadFirebaseService();
  return mod.toggleWatchlist(...args);
}

export async function isFollowingAuction(userId: string, auctionId: string): Promise<boolean> {
  if (isLocalPreviewEnabled()) {
    return previewIsFollowingAuction(userId, auctionId);
  }
  const mod = await loadFirebaseService();
  return mod.isFollowingAuction(userId, auctionId);
}

export async function loadUserDashboardData(uid: string): Promise<UserDashboardData> {
  if (isLocalPreviewEnabled()) {
    return previewLoadUserDashboardData(uid);
  }
  const mod = await loadFirebaseService();
  return mod.loadUserDashboardData(uid);
}

export async function markNotificationAsRead(uid: string, notificationId: string): Promise<void> {
  assertNotLocalPreview('marcar notificación como leída');
  const mod = await loadFirebaseService();
  return mod.markNotificationAsRead(uid, notificationId);
}

export async function loadAdminDashboardData(): Promise<AdminDashboardData> {
  if (isLocalPreviewEnabled()) {
    return previewLoadAdminDashboardData();
  }
  const mod = await loadFirebaseService();
  return mod.loadAdminDashboardData();
}

export async function getAuctionPrivateDetails(
  auctionId: string
): Promise<AuctionPrivateDetails | null> {
  if (isLocalPreviewEnabled()) {
    return previewGetAuctionPrivateDetails(auctionId);
  }
  const mod = await loadFirebaseService();
  return mod.getAuctionPrivateDetails(auctionId);
}

export async function moderateAuction(
  ...args: Parameters<FirebaseAuctionModule['moderateAuction']>
): ReturnType<FirebaseAuctionModule['moderateAuction']> {
  assertNotLocalPreview(`moderar subasta (${args[0].action})`);
  const mod = await loadFirebaseService();
  return mod.moderateAuction(...args);
}

export async function updateAuctionAdminFlags(
  ...args: Parameters<FirebaseAuctionModule['updateAuctionAdminFlags']>
): ReturnType<FirebaseAuctionModule['updateAuctionAdminFlags']> {
  assertNotLocalPreview('actualizar marcas administrativas de subasta');
  const mod = await loadFirebaseService();
  return mod.updateAuctionAdminFlags(...args);
}

export async function updateUserByAdmin(
  ...args: Parameters<FirebaseAuctionModule['updateUserByAdmin']>
): ReturnType<FirebaseAuctionModule['updateUserByAdmin']> {
  assertNotLocalPreview('modificar cuenta de usuario');
  const mod = await loadFirebaseService();
  return mod.updateUserByAdmin(...args);
}

export async function grantAdminRole(
  ...args: Parameters<FirebaseAuctionModule['grantAdminRole']>
): ReturnType<FirebaseAuctionModule['grantAdminRole']> {
  assertNotLocalPreview('conceder rol de administrador');
  const mod = await loadFirebaseService();
  return mod.grantAdminRole(...args);
}

export async function revokeAdminRole(
  ...args: Parameters<FirebaseAuctionModule['revokeAdminRole']>
): ReturnType<FirebaseAuctionModule['revokeAdminRole']> {
  assertNotLocalPreview('revocar rol de administrador');
  const mod = await loadFirebaseService();
  return mod.revokeAdminRole(...args);
}

export async function savePlatformSettings(
  ...args: Parameters<FirebaseAuctionModule['savePlatformSettings']>
): ReturnType<FirebaseAuctionModule['savePlatformSettings']> {
  assertNotLocalPreview('guardar configuración global');
  const mod = await loadFirebaseService();
  return mod.savePlatformSettings(...args);
}

export async function seedInitialShowcaseCatalog(
  ...args: Parameters<FirebaseAuctionModule['seedInitialShowcaseCatalog']>
): ReturnType<FirebaseAuctionModule['seedInitialShowcaseCatalog']> {
  assertNotLocalPreview('sembrar catálogo de demostración en Firestore');
  const mod = await loadFirebaseService();
  return mod.seedInitialShowcaseCatalog(...args);
}
