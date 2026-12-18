import type { User } from 'firebase/auth';
import {
  buildLocalPreviewDataset,
  PREVIEW_ADMIN_UID,
  PREVIEW_USER_UID,
  type PreviewDataset,
} from '../data/localPreviewData';
import type { PreviewPersona } from '../lib/previewMode';
import type {
  AdminRecord,
  Auction,
  AuctionApprovedSnapshot,
  AuctionPrivateDetails,
  AuditLog,
  Bid,
  NotificationItem,
  PlatformSettings,
  UserAccount,
  UserBidIndex,
  WatchlistItem,
} from '../types/models';

export interface PreviewUserDashboardData {
  myBids: UserBidIndex[];
  watchlist: WatchlistItem[];
  myAuctions: Auction[];
  notifications: NotificationItem[];
  activityLogs: AuditLog[];
}

export interface PreviewAdminDashboardData {
  auctions: Auction[];
  users: UserAccount[];
  admins: AdminRecord[];
  auditLogs: AuditLog[];
  settings: PlatformSettings;
}

export interface PreviewSessionState {
  firebaseUser: User | null;
  userAccount: UserAccount | null;
  isAdmin: boolean;
  isOwnerAdmin: boolean;
}

let cachedDataset: PreviewDataset | null = null;

function getDataset(): PreviewDataset {
  if (!cachedDataset) {
    cachedDataset = buildLocalPreviewDataset();
  }
  return cachedDataset;
}

export function resetLocalPreviewDatasetCache(): void {
  cachedDataset = null;
}

export function previewGetPlatformSettings(): PlatformSettings {
  return getDataset().settings;
}

export function previewListPublicAuctions(maxResults = 36): Auction[] {
  const allowedStatuses = new Set(['active', 'ended_sold', 'ended_no_sale']);
  return getDataset()
    .auctions.filter((a) => allowedStatuses.has(a.status))
    .slice(0, maxResults);
}

export function previewFindAuctionBySlugOrId(slugOrId: string): Auction | null {
  const clean = slugOrId.trim();
  if (!clean) return null;
  return (
    getDataset().auctions.find((a) => a.slug === clean || a.id === clean) || null
  );
}

export function previewSubscribeToAuction(
  auctionId: string,
  onChange: (auction: Auction | null) => void
): () => void {
  const found = getDataset().auctions.find((a) => a.id === auctionId) || null;
  onChange(found);
  return () => {
    // Suscripción local de solo lectura sin conexión
  };
}

export function previewSubscribeToAuctionBids(
  auctionId: string,
  onChange: (bids: Bid[]) => void
): () => void {
  onChange(getDataset().bidsByAuction[auctionId] || []);
  return () => {
    // Suscripción local de solo lectura sin conexión
  };
}

export function previewGetAuctionForEditing(
  auctionId: string
): { auction: Auction; privateDetails: AuctionPrivateDetails | null } | null {
  const ds = getDataset();
  const auction = ds.auctions.find((a) => a.id === auctionId);
  if (!auction) return null;
  return {
    auction,
    privateDetails: ds.privateDetailsByAuction[auctionId] || null,
  };
}

export function previewGetAuctionApprovedSnapshot(
  auctionId: string
): AuctionApprovedSnapshot | null {
  return getDataset().approvedSnapshotsByAuction[auctionId] || null;
}

export function previewGetAuctionPrivateDetails(
  auctionId: string
): AuctionPrivateDetails | null {
  return getDataset().privateDetailsByAuction[auctionId] || null;
}

export function previewIsFollowingAuction(userId: string, auctionId: string): boolean {
  const list = getDataset().watchlistByUid[userId] || [];
  return list.some((item) => item.auctionId === auctionId);
}

export function previewLoadUserDashboardData(uid: string): PreviewUserDashboardData {
  const ds = getDataset();
  const targetUid = ds.userBidsByUid[uid] ? uid : PREVIEW_USER_UID;
  const myAuctions = ds.auctions.filter(
    (a) => a.sellerId === uid || a.sellerId === PREVIEW_USER_UID
  );
  const activityLogs = ds.auditLogs.filter(
    (log) => log.actorId === uid || log.actorId === PREVIEW_USER_UID
  );

  return {
    myBids: ds.userBidsByUid[targetUid] || [],
    watchlist: ds.watchlistByUid[targetUid] || [],
    myAuctions,
    notifications: ds.notificationsByUid[targetUid] || [],
    activityLogs,
  };
}

export function previewLoadAdminDashboardData(): PreviewAdminDashboardData {
  const ds = getDataset();
  return {
    auctions: ds.auctions,
    users: ds.users,
    admins: ds.admins,
    auditLogs: ds.auditLogs,
    settings: ds.settings,
  };
}

export function previewResolveMediaUrl(src: string): string {
  if (!src || src.startsWith('media://')) return '';
  return src;
}

export function previewGetSessionForPersona(persona: PreviewPersona): PreviewSessionState {
  if (persona === 'visitor') {
    return {
      firebaseUser: null,
      userAccount: null,
      isAdmin: false,
      isOwnerAdmin: false,
    };
  }

  const ds = getDataset();
  const isAdmin = persona === 'admin';
  const uid = isAdmin ? PREVIEW_ADMIN_UID : PREVIEW_USER_UID;
  const account = ds.users.find((u) => u.uid === uid) || ds.users[0];

  const syntheticUser = {
    uid: account.uid,
    email: account.email,
    displayName: account.displayName,
    emailVerified: true,
    isAnonymous: false,
    photoURL: null,
    providerData: [],
  } as unknown as User;

  return {
    firebaseUser: syntheticUser,
    userAccount: account,
    isAdmin,
    isOwnerAdmin: isAdmin,
  };
}
