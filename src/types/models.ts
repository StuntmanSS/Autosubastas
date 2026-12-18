import type { Timestamp } from 'firebase/firestore';

export type VehicleCategory =
  | 'clasico'
  | 'deportivo'
  | 'coleccion'
  | 'segunda_mano'
  | 'todoterreno'
  | 'moto';

export type AuctionStatus =
  | 'pending_review'
  | 'active'
  | 'ended_sold'
  | 'ended_no_sale'
  | 'rejected'
  | 'cancelled';

export type AccountStatus = 'active' | 'suspended';
export type AccountType = 'standard' | 'pro';

// Constantes sincronizadas palabra por palabra con firebase-blueprint.json y firestore.rules
export const VALIDATION_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  SLUG_PATTERN: /^[a-z0-9-]+$/,
  DISPLAY_NAME_MIN: 2,
  DISPLAY_NAME_MAX: 80,
  EMAIL_MAX: 160,
  PHONE_MAX: 30,
  CITY_MAX: 80,
  PROVINCE_MAX: 60,
  TITLE_MIN: 5,
  TITLE_MAX: 120,
  MAKE_MIN: 2,
  MAKE_MAX: 50,
  MODEL_MIN: 1,
  MODEL_MAX: 60,
  DESCRIPTION_MIN: 20,
  DESCRIPTION_MAX: 4000,
  HIGHLIGHTS_MAX_COUNT: 12,
  HIGHLIGHT_MAX_LEN: 160,
  GALLERY_MAX_COUNT: 12,
  VIN_MAX: 32,
  PLATE_MAX: 20,
  CANCEL_REASON_MIN: 5,
  CANCEL_REASON_MAX: 500,
  YEAR_MIN: 1900,
  YEAR_MAX: 2030,
  STARTING_PRICE_MIN: 100,
  STARTING_PRICE_MAX: 20000000,
  MIN_INCREMENT_MIN: 50,
  MIN_INCREMENT_MAX: 50000,
  ANTI_SNIPING_WINDOW_MAX: 600,
  ANTI_SNIPING_EXTENSION_MAX: 180,
} as const;

export const BOOTSTRAPPED_ADMIN_EMAIL = 'stuntmanparts@gmail.com';

export interface UserAccount {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  phone?: string;
  city?: string;
  province?: string;
  role: 'user';
  accountType: AccountType;
  status: AccountStatus;
  suspendedReason?: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface PublicProfile {
  uid: string;
  displayName: string;
  photoURL?: string;
  city?: string;
  verified: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface AdminRecord {
  uid: string;
  email: string;
  grantedBy: string;
  createdAt: Timestamp | null;
}

export interface Auction {
  id: string;
  slug: string;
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
  coverImage: string;
  galleryImages: string[];
  sellerId: string;
  sellerName: string;
  startingPrice: number;
  minIncrement: number;
  currentBid: number;
  bidCount: number;
  highestBidderId: string;
  highestBidderName: string;
  lastBidId: string;
  hasReserve: boolean;
  reserveMet: boolean;
  status: AuctionStatus;
  featured: boolean;
  promoted: boolean;
  cancelReason?: string;
  startsAt: Timestamp | Date;
  endsAt: Timestamp | Date;
  createdAt: Timestamp | Date | null;
  updatedAt: Timestamp | Date | null;
  /** Solo en memoria cuando el catálogo muestra lotes locales de muestra antes del primer seed */
  isShowcasePreview?: boolean;
}

export interface AuctionPrivateDetails {
  auctionId: string;
  sellerId: string;
  reservePrice: number;
  vin?: string;
  registrationPlate?: string;
  sellerPhone?: string;
  sellerEmail: string;
  moderationNotes?: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface Bid {
  id: string;
  auctionId: string;
  bidderId: string;
  bidderName: string;
  amount: number;
  createdAt: Timestamp | Date | null;
}

export interface UserBidIndex {
  id: string;
  userId: string;
  auctionId: string;
  auctionSlug: string;
  auctionTitle: string;
  coverImage: string;
  amount: number;
  createdAt: Timestamp | null;
}

export interface WatchlistItem {
  auctionId: string;
  userId: string;
  auctionSlug: string;
  auctionTitle: string;
  coverImage: string;
  createdAt: Timestamp | null;
}

export type NotificationType =
  | 'outbid'
  | 'bid_placed'
  | 'auction_approved'
  | 'auction_rejected'
  | 'auction_cancelled'
  | 'system';

export interface NotificationItem {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  auctionId?: string;
  read: boolean;
  createdAt: Timestamp | null;
}

export interface PlatformSettings {
  platformName: string;
  requireAdminApproval: boolean;
  defaultAuctionDurationDays: number;
  antiSnipingWindowSeconds: number;
  antiSnipingExtensionSeconds: number;
  minBidIncrementEur: number;
  commissionsEnabled: boolean;
  buyerCommissionEur: number;
  sellerCommissionEur: number;
  featuredListingsEnabled: boolean;
  promotedListingsEnabled: boolean;
  proAccountsEnabled: boolean;
  updatedAt: Timestamp | null;
  updatedBy: string;
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: 'user' | 'admin';
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt: Timestamp | null;
}

export const DEFAULT_PLATFORM_SETTINGS: Omit<PlatformSettings, 'updatedAt' | 'updatedBy'> = {
  platformName: 'AutoSubastas',
  requireAdminApproval: true,
  defaultAuctionDurationDays: 7,
  antiSnipingWindowSeconds: 120,
  antiSnipingExtensionSeconds: 120,
  minBidIncrementEur: 250,
  commissionsEnabled: false,
  buyerCommissionEur: 50,
  sellerCommissionEur: 50,
  featuredListingsEnabled: false,
  promotedListingsEnabled: false,
  proAccountsEnabled: false,
};
