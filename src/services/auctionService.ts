import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { SHOWCASE_AUCTIONS } from '../data/showcaseCatalog';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  formatPublicBidderName,
  generateSafeId,
  generateSlug,
  toDate,
} from '../lib/format';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  DEFAULT_PLATFORM_SETTINGS,
  VALIDATION_LIMITS,
  type AccountStatus,
  type AccountType,
  type AdminRecord,
  type Auction,
  type AuctionPrivateDetails,
  type AuditLog,
  type Bid,
  type NotificationItem,
  type PlatformSettings,
  type UserAccount,
  type UserBidIndex,
  type VehicleCategory,
  type WatchlistItem,
} from '../types/models';

// ==================== AUTENTICACIÓN, ROLES Y USUARIOS ====================

function sanitizeDisplayName(raw: string | null | undefined, email: string | null | undefined): string {
  const candidate = (raw || email?.split('@')[0] || 'Usuario').trim();
  const safe = candidate.length >= 2 ? candidate : `${candidate} AutoSubastas`;
  return safe.slice(0, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
}

export async function checkIsAdmin(firebaseUser: User | null): Promise<boolean> {
  if (!firebaseUser || !firebaseUser.emailVerified) return false;
  if (firebaseUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
    return true;
  }
  const path = `admins/${firebaseUser.uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', firebaseUser.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function ensureUserDocuments(firebaseUser: User): Promise<UserAccount> {
  const uid = firebaseUser.uid;
  const userRef = doc(db, 'users', uid);
  const publicRef = doc(db, 'publicProfiles', uid);
  const userPath = `users/${uid}`;

  try {
    const existingSnap = await getDoc(userRef);
    if (existingSnap.exists()) {
      return existingSnap.data() as UserAccount;
    }

    const displayName = sanitizeDisplayName(firebaseUser.displayName, firebaseUser.email);
    const email = (firebaseUser.email || '').slice(0, VALIDATION_LIMITS.EMAIL_MAX);
    const photoURL = (firebaseUser.photoURL || '').slice(0, 500);

    const batch = writeBatch(db);
    // Rol SIEMPRE 'user' desde el cliente — las reglas bloquean cualquier intento de auto-admin
    batch.set(userRef, {
      uid,
      email,
      displayName,
      photoURL,
      phone: '',
      city: '',
      province: '',
      role: 'user',
      accountType: 'standard',
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(publicRef, {
      uid,
      displayName,
      photoURL,
      city: '',
      verified: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const logId = generateSafeId('log');
    batch.set(doc(db, 'auditLogs', logId), {
      id: logId,
      actorId: uid,
      actorName: displayName,
      actorRole: 'user',
      action: 'user_registered',
      targetType: 'user',
      targetId: uid,
      summary: `Alta de nueva cuenta verificada (${displayName}).`,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    const fresh = await getDoc(userRef);
    return fresh.data() as UserAccount;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function updateUserProfile(
  uid: string,
  updates: { displayName: string; phone: string; city: string; province: string }
): Promise<void> {
  const displayName = updates.displayName.trim().slice(0, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
  if (displayName.length < VALIDATION_LIMITS.DISPLAY_NAME_MIN) {
    throw new Error('El nombre debe tener al menos 2 caracteres.');
  }
  const phone = updates.phone.trim().slice(0, VALIDATION_LIMITS.PHONE_MAX);
  const city = updates.city.trim().slice(0, VALIDATION_LIMITS.CITY_MAX);
  const province = updates.province.trim().slice(0, VALIDATION_LIMITS.PROVINCE_MAX);

  const path = `users/${uid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid), {
      displayName,
      phone,
      city,
      province,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'publicProfiles', uid), {
      displayName,
      city,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ==================== CATÁLOGO Y SUBASTAS ====================

export async function getPlatformSettings(): Promise<PlatformSettings> {
  const path = 'platformSettings/config';
  try {
    const snap = await getDoc(doc(db, 'platformSettings', 'config'));
    if (snap.exists()) {
      return snap.data() as PlatformSettings;
    }
    return {
      ...DEFAULT_PLATFORM_SETTINGS,
      updatedAt: null,
      updatedBy: 'system',
    };
  } catch {
    return {
      ...DEFAULT_PLATFORM_SETTINGS,
      updatedAt: null,
      updatedBy: 'system',
    };
  }
}

export async function listPublicAuctions(maxResults = 30): Promise<Auction[]> {
  const path = 'auctions';
  try {
    const q = query(
      collection(db, 'auctions'),
      where('status', 'in', ['active', 'ended_sold', 'ended_no_sale']),
      limit(maxResults)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => d.data() as Auction);
    return items.sort((a, b) => {
      if (a.status === 'active' && b.status !== 'active') return -1;
      if (a.status !== 'active' && b.status === 'active') return 1;
      if (a.featured !== b.featured) return a.featured ? -1 : 1;
      return toDate(a.endsAt).getTime() - toDate(b.endsAt).getTime();
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function findAuctionBySlugOrId(slugOrId: string): Promise<Auction | null> {
  const clean = slugOrId.trim();
  if (!clean) return null;

  // 1. Intento directo por ID de documento
  if (VALIDATION_LIMITS.ID_PATTERN.test(clean)) {
    try {
      const direct = await getDoc(doc(db, 'auctions', clean));
      if (direct.exists()) return direct.data() as Auction;
    } catch {
      // Continuar con búsqueda por slug
    }
  }

  // 2. Búsqueda por slug público (URL compartible)
  try {
    const q = query(
      collection(db, 'auctions'),
      where('status', 'in', ['active', 'ended_sold', 'ended_no_sale']),
      where('slug', '==', clean),
      limit(1)
    );
    const snap = await getDocs(q);
    if (!snap.empty) {
      return snap.docs[0].data() as Auction;
    }
  } catch (error) {
    console.warn('Error buscando subasta por slug:', error);
  }

  // 3. Fallback a lote de demostración local si aún no se ha cargado el catálogo inicial
  const preview = SHOWCASE_AUCTIONS.find(
    (s) => s.auction.id === clean || s.auction.slug === clean
  );
  return preview ? preview.auction : null;
}

export function subscribeToAuction(
  auctionId: string,
  onData: (auction: Auction | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `auctions/${auctionId}`;
  return onSnapshot(
    doc(db, 'auctions', auctionId),
    (snap) => {
      onData(snap.exists() ? (snap.data() as Auction) : null);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.GET, path);
      }
    }
  );
}

export function subscribeToAuctionBids(
  auctionId: string,
  onData: (bids: Bid[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `auctions/${auctionId}/bids`;
  const q = query(
    collection(db, 'auctions', auctionId, 'bids'),
    orderBy('amount', 'desc'),
    limit(20)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as Bid));
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    }
  );
}

// ==================== PUJAS ATÓMICAS Y CIERRE AUTOMÁTICO ====================

export async function placeAtomicBid(params: {
  auctionId: string;
  amount: number;
  user: User;
  userAccount: UserAccount;
  settings: PlatformSettings;
}): Promise<{ newBidId: string; extended: boolean }> {
  const { auctionId, amount, user, userAccount, settings } = params;
  if (userAccount.status !== 'active') {
    throw new Error('Tu cuenta se encuentra suspendida y no puede realizar pujas.');
  }
  const roundedAmount = Math.round(amount);
  const auctionRef = doc(db, 'auctions', auctionId);
  const bidId = generateSafeId('bid');
  const bidderPublicName = formatPublicBidderName(userAccount.displayName);
  let extended = false;

  try {
    await runTransaction(db, async (tx) => {
      const auctionSnap = await tx.get(auctionRef);
      if (!auctionSnap.exists()) {
        throw new Error('La subasta no existe o no está publicada en la base de datos.');
      }
      const auction = auctionSnap.data() as Auction;

      if (auction.status !== 'active') {
        throw new Error('Esta subasta ya no acepta pujas.');
      }
      if (auction.sellerId === user.uid) {
        throw new Error('No puedes pujar en un vehículo publicado por ti mismo.');
      }

      const nowMs = Date.now();
      const endsAtDate = toDate(auction.endsAt);
      if (nowMs >= endsAtDate.getTime()) {
        throw new Error('El tiempo de esta subasta ha concluido.');
      }

      const minRequired =
        auction.currentBid === 0
          ? auction.startingPrice
          : auction.currentBid + auction.minIncrement;

      if (roundedAmount < minRequired) {
        throw new Error(
          `La puja mínima actual es de ${new Intl.NumberFormat('es-ES').format(minRequired)} €.`
        );
      }

      // Protección anti-sniping: si la puja entra en los últimos N segundos, amplía el cierre
      let nextEndsAt: Timestamp | Date = auction.endsAt;
      const windowMs = (settings.antiSnipingWindowSeconds || 120) * 1000;
      const extMs = Math.min(180, settings.antiSnipingExtensionSeconds || 120) * 1000;
      if (endsAtDate.getTime() - nowMs <= windowMs && extMs > 0) {
        nextEndsAt = Timestamp.fromDate(new Date(endsAtDate.getTime() + extMs));
        extended = true;
      }

      const bidRef = doc(db, 'auctions', auctionId, 'bids', bidId);
      tx.set(bidRef, {
        id: bidId,
        auctionId,
        bidderId: user.uid,
        bidderName: bidderPublicName,
        amount: roundedAmount,
        createdAt: serverTimestamp(),
      });

      const userBidRef = doc(db, 'userBids', bidId);
      tx.set(userBidRef, {
        id: bidId,
        userId: user.uid,
        auctionId,
        auctionSlug: auction.slug,
        auctionTitle: auction.title,
        coverImage: auction.coverImage,
        amount: roundedAmount,
        createdAt: serverTimestamp(),
      });

      tx.update(auctionRef, {
        currentBid: roundedAmount,
        bidCount: auction.bidCount + 1,
        highestBidderId: user.uid,
        highestBidderName: bidderPublicName,
        lastBidId: bidId,
        endsAt: nextEndsAt,
        updatedAt: serverTimestamp(),
      });

      // Notificación interna para el pujador superado (solo si era otro usuario real)
      if (
        auction.highestBidderId &&
        auction.highestBidderId !== user.uid &&
        !auction.highestBidderId.startsWith('preview_')
      ) {
        const outbidNotifId = generateSafeId('ntf');
        tx.set(doc(db, 'users', auction.highestBidderId, 'notifications', outbidNotifId), {
          id: outbidNotifId,
          userId: auction.highestBidderId,
          type: 'outbid',
          title: 'Han superado tu puja',
          message: `Nueva puja de ${new Intl.NumberFormat('es-ES').format(roundedAmount)} € en ${auction.title}.`,
          auctionId,
          read: false,
          createdAt: serverTimestamp(),
        });
      }

      // Registro histórico inmutable
      const logId = generateSafeId('log');
      tx.set(doc(db, 'auditLogs', logId), {
        id: logId,
        actorId: user.uid,
        actorName: bidderPublicName,
        actorRole: 'user',
        action: 'bid_placed',
        targetType: 'auction',
        targetId: auctionId,
        summary: `Puja de ${new Intl.NumberFormat('es-ES').format(roundedAmount)} € en "${auction.title}".`,
        createdAt: serverTimestamp(),
      });
    });

    return { newBidId: bidId, extended };
  } catch (error) {
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `auctions/${auctionId}/bids/${bidId}`);
  }
}

export async function finalizeExpiredAuction(auctionId: string): Promise<void> {
  const auctionRef = doc(db, 'auctions', auctionId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(auctionRef);
      if (!snap.exists()) return;
      const auction = snap.data() as Auction;
      if (auction.status !== 'active') return;
      if (Date.now() < toDate(auction.endsAt).getTime()) return;
      const finalStatus =
        auction.bidCount > 0 && (!auction.hasReserve || auction.reserveMet)
          ? 'ended_sold'
          : 'ended_no_sale';
      tx.update(auctionRef, {
        status: finalStatus,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    console.warn('Cierre automático pendiente o ya aplicado:', error);
  }
}

// ==================== PUBLICACIÓN DE VEHÍCULOS ====================

export interface SubmitVehicleInput {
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

export async function submitVehicleAuction(
  input: SubmitVehicleInput,
  user: User,
  userAccount: UserAccount,
  isAdmin: boolean
): Promise<{ auctionId: string; slug: string; status: 'pending_review' | 'active' }> {
  if (userAccount.status !== 'active') {
    throw new Error('Tu cuenta está suspendida y no puede publicar vehículos.');
  }

  const auctionId = generateSafeId('lot');
  const slug = generateSlug(input.make, input.model, input.year, auctionId.slice(-5));
  const cleanHighlights = input.highlights
    .map((h) => h.trim().slice(0, VALIDATION_LIMITS.HIGHLIGHT_MAX_LEN))
    .filter(Boolean)
    .slice(0, VALIDATION_LIMITS.HIGHLIGHTS_MAX_COUNT);

  const cleanGallery = input.galleryImages
    .map((img) => img.trim().slice(0, 1000))
    .filter(Boolean)
    .slice(0, VALIDATION_LIMITS.GALLERY_MAX_COUNT);

  if (cleanGallery.length === 0) {
    throw new Error('Debes incluir al menos una fotografía del vehículo.');
  }

  const durationDays = Math.min(30, Math.max(1, Math.round(input.durationDays)));
  const startsAt = Timestamp.fromDate(new Date());
  const endsAt = Timestamp.fromDate(new Date(Date.now() + durationDays * 24 * 3600 * 1000));
  const initialStatus: 'pending_review' | 'active' =
    isAdmin && input.publishImmediatelyAsAdmin ? 'active' : 'pending_review';

  const batch = writeBatch(db);
  const auctionRef = doc(db, 'auctions', auctionId);
  const privateRef = doc(db, 'auctions', auctionId, 'private', 'details');

  batch.set(auctionRef, {
    id: auctionId,
    slug,
    title: input.title.trim().slice(0, VALIDATION_LIMITS.TITLE_MAX),
    make: input.make.trim().slice(0, VALIDATION_LIMITS.MAKE_MAX),
    model: input.model.trim().slice(0, VALIDATION_LIMITS.MODEL_MAX),
    year: Math.round(input.year),
    mileageKm: Math.max(0, Math.round(input.mileageKm)),
    category: input.category,
    fuel: input.fuel.trim().slice(0, 40),
    transmission: input.transmission.trim().slice(0, 40),
    powerHp: Math.max(1, Math.round(input.powerHp)),
    exteriorColor: input.exteriorColor.trim().slice(0, 40),
    location: input.location.trim().slice(0, 80),
    province: input.province.trim().slice(0, 60),
    description: input.description.trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX),
    highlights: cleanHighlights,
    coverImage: cleanGallery[0],
    galleryImages: cleanGallery,
    sellerId: user.uid,
    sellerName: formatPublicBidderName(userAccount.displayName),
    startingPrice: Math.round(input.startingPrice),
    minIncrement: Math.round(input.minIncrement),
    currentBid: 0,
    bidCount: 0,
    highestBidderId: '',
    highestBidderName: '',
    lastBidId: '',
    hasReserve: Boolean(input.hasReserve && input.reservePrice > 0),
    reserveMet: false,
    status: initialStatus,
    featured: false,
    promoted: false,
    startsAt,
    endsAt,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Precio de reserva y datos de contacto aislados en subcolección privada
  batch.set(privateRef, {
    auctionId,
    sellerId: user.uid,
    reservePrice: input.hasReserve ? Math.max(0, Math.round(input.reservePrice)) : 0,
    vin: input.vin.trim().toUpperCase().slice(0, VALIDATION_LIMITS.VIN_MAX),
    registrationPlate: input.registrationPlate.trim().toUpperCase().slice(0, VALIDATION_LIMITS.PLATE_MAX),
    sellerPhone: input.sellerPhone.trim().slice(0, VALIDATION_LIMITS.PHONE_MAX),
    sellerEmail: userAccount.email,
    moderationNotes: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const logId = generateSafeId('log');
  batch.set(doc(db, 'auditLogs', logId), {
    id: logId,
    actorId: user.uid,
    actorName: userAccount.displayName,
    actorRole: isAdmin ? 'admin' : 'user',
    action: 'auction_submitted',
    targetType: 'auction',
    targetId: auctionId,
    summary: `Vehículo enviado: "${input.title.trim()}" (${initialStatus === 'active' ? 'publicación directa' : 'en revisión'}).`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return { auctionId, slug, status: initialStatus };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `auctions/${auctionId}`);
  }
}

// ==================== SEGUIMIENTO Y MI CUENTA ====================

export async function toggleWatchlist(
  userId: string,
  auction: Auction,
  currentlyFollowing: boolean
): Promise<boolean> {
  if (auction.isShowcasePreview) {
    throw new Error('Activa primero el catálogo en vivo desde el panel de administración para seguir subastas en tiempo real.');
  }
  const ref = doc(db, 'users', userId, 'watchlist', auction.id);
  const path = `users/${userId}/watchlist/${auction.id}`;
  try {
    if (currentlyFollowing) {
      await deleteDoc(ref);
      return false;
    }
    await setDoc(ref, {
      auctionId: auction.id,
      userId,
      auctionSlug: auction.slug,
      auctionTitle: auction.title,
      coverImage: auction.coverImage,
      createdAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function isFollowingAuction(userId: string, auctionId: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'users', userId, 'watchlist', auctionId));
    return snap.exists();
  } catch {
    return false;
  }
}

export interface UserDashboardData {
  myAuctions: Auction[];
  myBids: UserBidIndex[];
  watchlist: WatchlistItem[];
  notifications: NotificationItem[];
  activityLogs: AuditLog[];
}

export async function loadUserDashboardData(uid: string): Promise<UserDashboardData> {
  try {
    const [auctionsSnap, bidsSnap, watchSnap, notifSnap, logsSnap] = await Promise.all([
      getDocs(query(collection(db, 'auctions'), where('sellerId', '==', uid), limit(30))),
      getDocs(query(collection(db, 'userBids'), where('userId', '==', uid), limit(30))),
      getDocs(query(collection(db, 'users', uid, 'watchlist'), limit(30))),
      getDocs(query(collection(db, 'users', uid, 'notifications'), limit(25))),
      getDocs(query(collection(db, 'auditLogs'), where('actorId', '==', uid), limit(30))),
    ]);

    const byDateDesc = <T extends { createdAt: Timestamp | Date | null }>(a: T, b: T) =>
      toDate(b.createdAt).getTime() - toDate(a.createdAt).getTime();

    return {
      myAuctions: auctionsSnap.docs.map((d) => d.data() as Auction).sort(byDateDesc),
      myBids: bidsSnap.docs.map((d) => d.data() as UserBidIndex).sort(byDateDesc),
      watchlist: watchSnap.docs.map((d) => d.data() as WatchlistItem).sort(byDateDesc),
      notifications: notifSnap.docs.map((d) => d.data() as NotificationItem).sort(byDateDesc),
      activityLogs: logsSnap.docs.map((d) => d.data() as AuditLog).sort(byDateDesc),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}`);
  }
}

export async function markNotificationAsRead(uid: string, notificationId: string): Promise<void> {
  const path = `users/${uid}/notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'notifications', notificationId), {
      read: true,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ==================== PANEL DE ADMINISTRACIÓN ====================

export interface AdminDashboardData {
  auctions: Auction[];
  users: UserAccount[];
  admins: AdminRecord[];
  settings: PlatformSettings;
  auditLogs: AuditLog[];
}

export async function loadAdminDashboardData(): Promise<AdminDashboardData> {
  try {
    const [auctionsSnap, usersSnap, adminsSnap, settings, logsSnap] = await Promise.all([
      getDocs(query(collection(db, 'auctions'), limit(40))),
      getDocs(query(collection(db, 'users'), limit(40))),
      getDocs(query(collection(db, 'admins'), limit(20))),
      getPlatformSettings(),
      getDocs(query(collection(db, 'auditLogs'), limit(40))),
    ]);

    const byDateDesc = <T extends { createdAt: Timestamp | Date | null }>(a: T, b: T) =>
      toDate(b.createdAt).getTime() - toDate(a.createdAt).getTime();

    return {
      auctions: auctionsSnap.docs.map((d) => d.data() as Auction).sort(byDateDesc),
      users: usersSnap.docs.map((d) => d.data() as UserAccount).sort(byDateDesc),
      admins: adminsSnap.docs.map((d) => d.data() as AdminRecord).sort(byDateDesc),
      settings,
      auditLogs: logsSnap.docs.map((d) => d.data() as AuditLog).sort(byDateDesc),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'admin_dashboard');
  }
}

export async function getAuctionPrivateDetails(auctionId: string): Promise<AuctionPrivateDetails | null> {
  const path = `auctions/${auctionId}/private/details`;
  try {
    const snap = await getDoc(doc(db, 'auctions', auctionId, 'private', 'details'));
    return snap.exists() ? (snap.data() as AuctionPrivateDetails) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function moderateAuction(params: {
  auction: Auction;
  action: 'approve' | 'reject' | 'cancel';
  reason?: string;
  durationDays?: number;
  adminUser: User;
  adminName: string;
}): Promise<void> {
  const { auction, action, reason = '', durationDays = 7, adminUser, adminName } = params;
  const batch = writeBatch(db);
  const auctionRef = doc(db, 'auctions', auction.id);

  if (action === 'approve') {
    const now = new Date();
    const ends = new Date(now.getTime() + Math.min(30, Math.max(1, durationDays)) * 24 * 3600 * 1000);
    batch.update(auctionRef, {
      status: 'active',
      startsAt: Timestamp.fromDate(now),
      endsAt: Timestamp.fromDate(ends),
      updatedAt: serverTimestamp(),
    });
  } else if (action === 'reject') {
    batch.update(auctionRef, {
      status: 'rejected',
      cancelReason: reason.trim().slice(0, VALIDATION_LIMITS.CANCEL_REASON_MAX) || 'No cumple los requisitos de publicación.',
      updatedAt: serverTimestamp(),
    });
  } else {
    const cleanReason = reason.trim().slice(0, VALIDATION_LIMITS.CANCEL_REASON_MAX);
    if (cleanReason.length < 5) {
      throw new Error('Debes indicar un motivo justificado para cancelar la subasta.');
    }
    batch.update(auctionRef, {
      status: 'cancelled',
      cancelReason: cleanReason,
      updatedAt: serverTimestamp(),
    });
  }

  if (auction.sellerId && auction.sellerId !== 'house_autosubastas') {
    const ntfId = generateSafeId('ntf');
    const typeMap = {
      approve: 'auction_approved',
      reject: 'auction_rejected',
      cancel: 'auction_cancelled',
    } as const;
    const titleMap = {
      approve: 'Tu vehículo ya está en subasta',
      reject: 'Publicación rechazada en revisión',
      cancel: 'Subasta cancelada por administración',
    };
    const msgMap = {
      approve: `"${auction.title}" ha sido aprobado y ya admite pujas en directo.`,
      reject: `"${auction.title}" ha sido rechazado. Motivo: ${reason || 'Revisa la ficha del vehículo.'}`,
      cancel: `"${auction.title}" ha sido cancelada. Motivo: ${reason}`,
    };
    batch.set(doc(db, 'users', auction.sellerId, 'notifications', ntfId), {
      id: ntfId,
      userId: auction.sellerId,
      type: typeMap[action],
      title: titleMap[action],
      message: msgMap[action].slice(0, 500),
      auctionId: auction.id,
      read: false,
      createdAt: serverTimestamp(),
    });
  }

  const logId = generateSafeId('log');
  batch.set(doc(db, 'auditLogs', logId), {
    id: logId,
    actorId: adminUser.uid,
    actorName: adminName,
    actorRole: 'admin',
    action: `auction_${action}`,
    targetType: 'auction',
    targetId: auction.id,
    summary: `Moderación (${action}) sobre "${auction.title}"${reason ? ` — ${reason}` : ''}.`.slice(0, 400),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `auctions/${auction.id}`);
  }
}

export async function updateAuctionAdminFlags(params: {
  auctionId: string;
  featured?: boolean;
  promoted?: boolean;
  reserveMet?: boolean;
}): Promise<void> {
  const { auctionId, ...flags } = params;
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (typeof flags.featured === 'boolean') payload.featured = flags.featured;
  if (typeof flags.promoted === 'boolean') payload.promoted = flags.promoted;
  if (typeof flags.reserveMet === 'boolean') payload.reserveMet = flags.reserveMet;

  try {
    await updateDoc(doc(db, 'auctions', auctionId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `auctions/${auctionId}`);
  }
}

export async function updateUserByAdmin(params: {
  targetUser: UserAccount;
  status: AccountStatus;
  accountType: AccountType;
  suspendedReason?: string;
  adminUser: User;
  adminName: string;
}): Promise<void> {
  const { targetUser, status, accountType, suspendedReason = '', adminUser, adminName } = params;
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', targetUser.uid), {
    status,
    accountType,
    suspendedReason: status === 'suspended' ? suspendedReason.trim().slice(0, 300) : '',
    updatedAt: serverTimestamp(),
  });

  const logId = generateSafeId('log');
  batch.set(doc(db, 'auditLogs', logId), {
    id: logId,
    actorId: adminUser.uid,
    actorName: adminName,
    actorRole: 'admin',
    action: status === 'suspended' ? 'user_suspended' : 'user_updated',
    targetType: 'user',
    targetId: targetUser.uid,
    summary: `Usuario ${targetUser.displayName} actualizado: estado=${status}, cuenta=${accountType}.`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUser.uid}`);
  }
}

export async function grantAdminRole(params: {
  targetUid: string;
  targetEmail: string;
  adminUser: User;
  adminName: string;
}): Promise<void> {
  const { targetUid, targetEmail, adminUser, adminName } = params;
  const batch = writeBatch(db);
  batch.set(doc(db, 'admins', targetUid), {
    uid: targetUid,
    email: targetEmail.trim().slice(0, VALIDATION_LIMITS.EMAIL_MAX),
    grantedBy: adminUser.uid,
    createdAt: serverTimestamp(),
  });
  const logId = generateSafeId('log');
  batch.set(doc(db, 'auditLogs', logId), {
    id: logId,
    actorId: adminUser.uid,
    actorName: adminName,
    actorRole: 'admin',
    action: 'admin_granted',
    targetType: 'admin',
    targetId: targetUid,
    summary: `Permisos de administrador concedidos a ${targetEmail}.`,
    createdAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `admins/${targetUid}`);
  }
}

export async function revokeAdminRole(targetUid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'admins', targetUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `admins/${targetUid}`);
  }
}

export async function savePlatformSettings(
  settings: Omit<PlatformSettings, 'updatedAt' | 'updatedBy'>,
  adminUser: User,
  adminName: string
): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(db, 'platformSettings', 'config'), {
    ...settings,
    updatedBy: adminUser.uid,
    updatedAt: serverTimestamp(),
  });
  const logId = generateSafeId('log');
  batch.set(doc(db, 'auditLogs', logId), {
    id: logId,
    actorId: adminUser.uid,
    actorName: adminName,
    actorRole: 'admin',
    action: 'settings_updated',
    targetType: 'platformSettings',
    targetId: 'config',
    summary: `Reglas actualizadas (comisiones=${settings.commissionsEnabled ? 'activas' : 'desactivadas'}, aprobación=${settings.requireAdminApproval ? 'sí' : 'no'}).`,
    createdAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'platformSettings/config');
  }
}

/**
 * Acción explícita de administrador (ejecutada una única vez bajo demanda)
 * para inicializar los 6 lotes de demostración reales y la configuración base en Firestore.
 */
export async function seedInitialShowcaseCatalog(adminUser: User, adminName: string): Promise<number> {
  const batch = writeBatch(db);
  let count = 0;

  for (const item of SHOWCASE_AUCTIONS) {
    const existing = await getDoc(doc(db, 'auctions', item.auction.id));
    if (existing.exists()) continue;

    const now = Date.now();
    const startsAt = Timestamp.fromDate(new Date(now));
    const durationMs = Math.max(12 * 3600 * 1000, toDate(item.auction.endsAt).getTime() - now);
    const endsAt = Timestamp.fromDate(new Date(now + durationMs));

    batch.set(doc(db, 'auctions', item.auction.id), {
      id: item.auction.id,
      slug: item.auction.slug,
      title: item.auction.title,
      make: item.auction.make,
      model: item.auction.model,
      year: item.auction.year,
      mileageKm: item.auction.mileageKm,
      category: item.auction.category,
      fuel: item.auction.fuel,
      transmission: item.auction.transmission,
      powerHp: item.auction.powerHp,
      exteriorColor: item.auction.exteriorColor,
      location: item.auction.location,
      province: item.auction.province,
      description: item.auction.description,
      highlights: item.auction.highlights,
      coverImage: item.auction.coverImage,
      galleryImages: item.auction.galleryImages,
      sellerId: 'house_autosubastas',
      sellerName: item.auction.sellerName,
      startingPrice: item.auction.startingPrice,
      minIncrement: item.auction.minIncrement,
      currentBid: 0,
      bidCount: 0,
      highestBidderId: '',
      highestBidderName: '',
      lastBidId: '',
      hasReserve: item.auction.hasReserve,
      reserveMet: false,
      status: 'active',
      featured: false,
      promoted: false,
      startsAt,
      endsAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'auctions', item.auction.id, 'private', 'details'), {
      auctionId: item.auction.id,
      sellerId: 'house_autosubastas',
      reservePrice: item.privateDetails.reservePrice,
      vin: item.privateDetails.vin,
      registrationPlate: item.privateDetails.registrationPlate,
      sellerPhone: item.privateDetails.sellerPhone,
      sellerEmail: item.privateDetails.sellerEmail,
      moderationNotes: 'Lote inicial verificado para puesta en marcha.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    count++;
  }

  // Configuración inicial con todas las comisiones desactivadas
  const settingsSnap = await getDoc(doc(db, 'platformSettings', 'config'));
  if (!settingsSnap.exists()) {
    batch.set(doc(db, 'platformSettings', 'config'), {
      ...DEFAULT_PLATFORM_SETTINGS,
      updatedBy: adminUser.uid,
      updatedAt: serverTimestamp(),
    });
  }

  if (count > 0 || !settingsSnap.exists()) {
    const logId = generateSafeId('log');
    batch.set(doc(db, 'auditLogs', logId), {
      id: logId,
      actorId: adminUser.uid,
      actorName: adminName,
      actorRole: 'admin',
      action: 'catalog_initialized',
      targetType: 'system',
      targetId: 'initial_catalog',
      summary: `Catálogo inicial activado en Firestore (${count} lotes publicados).`,
      createdAt: serverTimestamp(),
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'auctions');
    }
  }

  return count;
}
