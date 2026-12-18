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
import {
  db,
  FIREBASE_RUNTIME_CONFIG,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  formatPublicBidderName,
  generateSafeId,
  generateSlug,
  isValidPickupCondition,
  toDate,
} from '../lib/format';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  DEFAULT_PLATFORM_SETTINGS,
  VALIDATION_LIMITS,
  isDemoAuction,
  type AccountStatus,
  type AccountType,
  type AdminRecord,
  type Auction,
  type AuctionApprovedSnapshot,
  type AuctionPrivateDetails,
  type AuditLog,
  type Bid,
  type DrivableStatus,
  type EngineStartStatus,
  type ItvStatus,
  type MechanicalStatus,
  type NotificationItem,
  type PickupCondition,
  type PlatformSettings,
  type UserAccount,
  type UserBidIndex,
  type VehicleCategory,
  type WatchlistItem,
} from '../types/models';
import { isValidYouTubeVideoId } from '../lib/youtube';

// ==================== AUTENTICACIÓN, ROLES Y USUARIOS ====================

function sanitizeDisplayName(raw: string | null | undefined, email: string | null | undefined): string {
  const candidate = (raw || email?.split('@')[0] || 'Usuario').trim();
  const safe = candidate.length >= 2 ? candidate : `${candidate} AutoSubastas`;
  return safe.slice(0, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
}

export function isOwnerAdminUser(firebaseUser: User | null): boolean {
  return Boolean(
    firebaseUser &&
      firebaseUser.emailVerified &&
      firebaseUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
  );
}

export async function checkIsAdmin(
  firebaseUser: User | null,
  knownAccount?: UserAccount | null
): Promise<boolean> {
  if (!firebaseUser || !firebaseUser.emailVerified) return false;
  if (isOwnerAdminUser(firebaseUser)) {
    return true;
  }
  try {
    const [adminSnap, userSnap] = await Promise.all([
      getDoc(doc(db, 'admins', firebaseUser.uid)),
      knownAccount ? Promise.resolve(null) : getDoc(doc(db, 'users', firebaseUser.uid)),
    ]);
    if (!adminSnap.exists()) return false;
    const account = knownAccount ?? (userSnap?.exists() ? (userSnap.data() as UserAccount) : null);
    return Boolean(account && account.status === 'active');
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

    // ID determinista vinculado 1-a-1 a la creación del usuario en firestore.rules
    const logId = `log_reg_${uid}`;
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

export function isDemoCatalogEnvironmentEnabled(): boolean {
  return Boolean(import.meta.env.DEV || import.meta.env.MODE === 'test');
}

export function isDedicatedDevFirebaseProject(): boolean {
  return isDemoCatalogEnvironmentEnabled() && FIREBASE_RUNTIME_CONFIG.isDedicatedDevProject;
}

function mapDemoDocToAuction(data: Record<string, unknown>, id: string): Auction {
  const coverImage = typeof data.coverImage === 'string' ? data.coverImage : '';
  return {
    id,
    slug: typeof data.slug === 'string' ? data.slug : id,
    title: typeof data.title === 'string' ? data.title : 'Vehículo de demostración',
    make: typeof data.make === 'string' ? data.make : '',
    model: typeof data.model === 'string' ? data.model : '',
    year: typeof data.year === 'number' ? data.year : 2000,
    mileageKm: typeof data.mileageKm === 'number' ? data.mileageKm : 0,
    category: (data.category as VehicleCategory) || 'clasico',
    fuel: typeof data.fuel === 'string' ? data.fuel : 'Gasolina',
    transmission: typeof data.transmission === 'string' ? data.transmission : 'Manual',
    powerHp: typeof data.powerHp === 'number' ? data.powerHp : 150,
    exteriorColor: typeof data.exteriorColor === 'string' ? data.exteriorColor : '',
    location: typeof data.location === 'string' ? data.location : 'Madrid',
    province: typeof data.province === 'string' ? data.province : 'Madrid',
    description: typeof data.description === 'string' ? data.description : '',
    highlights: [],
    coverImage,
    galleryImages: coverImage ? [coverImage] : [],
    youtubeVideoId: '',
    itvStatus: (data.itvStatus as ItvStatus) || 'desconocido',
    mechanicalStatus: (data.mechanicalStatus as MechanicalStatus) || 'desconocido',
    engineStartStatus: (data.engineStartStatus as EngineStartStatus) || 'no_comprobado',
    drivableStatus: (data.drivableStatus as DrivableStatus) || 'no_comprobado',
    pickupCondition: isValidPickupCondition(data.pickupCondition)
      ? data.pickupCondition
      : undefined,
    conditionNotes: typeof data.conditionNotes === 'string' ? data.conditionNotes : '',
    sellerDeclarationAccepted: true,
    sellerDeclarationUserId: 'demo_catalog_dev',
    version: 1,
    previousVersionId: '',
    sellerId: 'demo_catalog_dev',
    sellerName: typeof data.sellerName === 'string' ? data.sellerName : 'Catálogo Demo',
    startingPrice: typeof data.startingPrice === 'number' ? data.startingPrice : 1000,
    minIncrement: typeof data.minIncrement === 'number' ? data.minIncrement : 250,
    currentBid: 0,
    bidCount: 0,
    highestBidderId: '',
    highestBidderName: '',
    lastBidId: '',
    hasReserve: false,
    reserveMet: false,
    status: 'active',
    featured: Boolean(data.featured),
    promoted: false,
    startsAt: (data.startsAt as Timestamp) || new Date(),
    endsAt: (data.endsAt as Timestamp) || new Date(Date.now() + 86400_000),
    createdAt: (data.createdAt as Timestamp) || null,
    updatedAt: (data.updatedAt as Timestamp) || null,
    isDemo: true,
    isShowcasePreview: true,
  };
}

/**
 * Lee /demoAuctions ÚNICAMENTE cuando la app corre en desarrollo conectada a un
 * proyecto Firebase Spark independiente de desarrollo (`firestore.dev.rules`).
 * En producción devuelve siempre [] sin consultar /demoAuctions.
 */
export async function listDevDemoAuctions(maxItems = 24): Promise<Auction[]> {
  if (!isDedicatedDevFirebaseProject()) {
    return [];
  }
  try {
    const snap = await getDocs(query(collection(db, 'demoAuctions'), limit(maxItems)));
    return snap.docs.map((d) => mapDemoDocToAuction(d.data() as Record<string, unknown>, d.id));
  } catch (error) {
    console.warn('No se pudo leer /demoAuctions en el proyecto de desarrollo:', error);
    return [];
  }
}

export async function findAuctionBySlugOrId(slugOrId: string): Promise<Auction | null> {
  const clean = slugOrId.trim();
  if (!clean) return null;

  // 1. Intento directo por ID de documento en subastas reales
  if (VALIDATION_LIMITS.ID_PATTERN.test(clean)) {
    try {
      const direct = await getDoc(doc(db, 'auctions', clean));
      if (direct.exists()) return direct.data() as Auction;
    } catch {
      // Continuar con búsqueda por slug
    }
  }

  // 2. Búsqueda por slug público (URL compartible) en subastas reales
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

  // 3. Catálogo de demostración estrictamente limitado a entorno de desarrollo o pruebas
  if (isDedicatedDevFirebaseProject()) {
    try {
      if (VALIDATION_LIMITS.ID_PATTERN.test(clean)) {
        const directDemo = await getDoc(doc(db, 'demoAuctions', clean));
        if (directDemo.exists()) {
          return mapDemoDocToAuction(directDemo.data() as Record<string, unknown>, directDemo.id);
        }
      }
      const demoBySlug = await getDocs(
        query(collection(db, 'demoAuctions'), where('slug', '==', clean), limit(1))
      );
      if (!demoBySlug.empty) {
        const first = demoBySlug.docs[0];
        return mapDemoDocToAuction(first.data() as Record<string, unknown>, first.id);
      }
    } catch {
      // Continuar con vista previa local en desarrollo
    }
  }

  if (isDemoCatalogEnvironmentEnabled()) {
    const preview = SHOWCASE_AUCTIONS.find(
      (s) => s.auction.id === clean || s.auction.slug === clean
    );
    if (preview) {
      return { ...preview.auction, isShowcasePreview: true, isDemo: true };
    }
  }

  return null;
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

function isPermissionDeniedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code || '') : '';
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return code === 'permission-denied' || msg.includes('permission-denied') || msg.includes('missing or insufficient permissions');
}

function getNormalizedAntiSnipingParams(settings: PlatformSettings): {
  windowSec: number;
  extSec: number;
} {
  const rawWindow = Number.isFinite(settings.antiSnipingWindowSeconds)
    ? Math.round(settings.antiSnipingWindowSeconds)
    : DEFAULT_PLATFORM_SETTINGS.antiSnipingWindowSeconds;
  const rawExt = Number.isFinite(settings.antiSnipingExtensionSeconds)
    ? Math.round(settings.antiSnipingExtensionSeconds)
    : DEFAULT_PLATFORM_SETTINGS.antiSnipingExtensionSeconds;

  return {
    windowSec: Math.max(0, Math.min(VALIDATION_LIMITS.ANTI_SNIPING_WINDOW_MAX, rawWindow)),
    extSec: Math.max(0, Math.min(VALIDATION_LIMITS.ANTI_SNIPING_EXTENSION_MAX, rawExt)),
  };
}

export async function placeAtomicBid(params: {
  auctionId: string;
  amount: number;
  user: User;
  userAccount: UserAccount;
  settings: PlatformSettings;
}): Promise<{ newBidId: string; extended: boolean; extensionSeconds: number; reserveMet: boolean }> {
  const { auctionId, amount, user, userAccount, settings } = params;
  if (userAccount.status !== 'active') {
    throw new Error('Tu cuenta se encuentra suspendida y no puede realizar pujas.');
  }
  const roundedAmount = Math.round(amount);
  const auctionRef = doc(db, 'auctions', auctionId);
  const bidderPublicName = formatPublicBidderName(userAccount.displayName);
  const { windowSec, extSec } = getNormalizedAntiSnipingParams(settings);

  const executeAttempt = async (options: {
    forceReserveMet?: boolean;
    forceSnipingOverride?: boolean;
  }): Promise<{ newBidId: string; extended: boolean; extensionSeconds: number; reserveMet: boolean }> => {
    const bidId = generateSafeId('bid');
    let extended = false;
    let finalReserveMet = false;

    await runTransaction(db, async (tx) => {
      const auctionSnap = await tx.get(auctionRef);
      if (!auctionSnap.exists()) {
        throw new Error('La subasta no existe o no está publicada en la base de datos.');
      }
      const auction = auctionSnap.data() as Auction;

      if (isDemoAuction(auction)) {
        throw new Error('Los vehículos de demostración no admiten pujas reales.');
      }
      if (auction.status !== 'active') {
        throw new Error('Esta subasta ya no acepta pujas.');
      }
      if (auction.sellerId === user.uid) {
        throw new Error('No puedes pujar en un vehículo publicado por ti mismo.');
      }

      const nowMs = Date.now();
      const endsAtDate = toDate(auction.endsAt);
      const remainingMs = endsAtDate.getTime() - nowMs;
      if (remainingMs <= 0) {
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

      // Fórmula anti-sniping unificada con firestore.rules (validada en servidor contra request.time)
      const inSnipingWindow =
        typeof options.forceSnipingOverride === 'boolean'
          ? options.forceSnipingOverride && windowSec > 0 && extSec > 0
          : windowSec > 0 && extSec > 0 && remainingMs <= windowSec * 1000;

      let nextEndsAt: Timestamp | Date = auction.endsAt;
      if (inSnipingWindow) {
        nextEndsAt = Timestamp.fromMillis(endsAtDate.getTime() + extSec * 1000);
        extended = true;
      } else {
        extended = false;
      }

      // Estado de reserva verificado en servidor contra /auctions/{id}/private/details
      finalReserveMet = !auction.hasReserve
        ? false
        : auction.reserveMet
          ? true
          : Boolean(options.forceReserveMet);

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
        reserveMet: finalReserveMet,
        endsAt: nextEndsAt,
        updatedAt: serverTimestamp(),
      });

      // Notificación determinista (1-a-1) para el anterior máximo pujador real
      if (
        auction.highestBidderId &&
        auction.highestBidderId !== user.uid &&
        !auction.highestBidderId.startsWith('preview_')
      ) {
        const outbidNotifId = `outbid_${bidId}`;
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

      // Registro histórico inmutable con ID determinista vinculado a la puja real
      const logId = `log_bid_${bidId}`;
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

    return {
      newBidId: bidId,
      extended,
      extensionSeconds: extended ? extSec : 0,
      reserveMet: finalReserveMet,
    };
  };

  try {
    return await executeAttempt({ forceReserveMet: false });
  } catch (firstErr) {
    if (!isPermissionDeniedError(firstErr)) {
      throw firstErr;
    }

    // Reconciliación controlada ante validaciones del servidor (reserva confidencial alcanzada
    // o leve desfase de reloj del dispositivo en el borde de la ventana anti-sniping).
    const snap = await getDoc(auctionRef).catch(() => null);
    const current = snap?.exists() ? (snap.data() as Auction) : null;
    if (!current || current.status !== 'active' || current.sellerId === user.uid) {
      handleFirestoreError(firstErr, OperationType.WRITE, `auctions/${auctionId}/bids`);
    }

    const remainingMs = toDate(current.endsAt).getTime() - Date.now();
    const nearSnipingBoundary =
      windowSec > 0 && extSec > 0 && Math.abs(remainingMs - windowSec * 1000) <= 20000;
    const defaultInWindow = windowSec > 0 && extSec > 0 && remainingMs <= windowSec * 1000;

    const candidates: Array<{ forceReserveMet: boolean; forceSnipingOverride?: boolean }> = [];
    if (current.hasReserve && !current.reserveMet) {
      candidates.push({ forceReserveMet: true });
    }
    if (nearSnipingBoundary) {
      candidates.push({
        forceReserveMet: current.hasReserve ? current.reserveMet : false,
        forceSnipingOverride: !defaultInWindow,
      });
      if (current.hasReserve && !current.reserveMet) {
        candidates.push({
          forceReserveMet: true,
          forceSnipingOverride: !defaultInWindow,
        });
      }
    }

    let lastError: unknown = firstErr;
    for (const candidate of candidates) {
      try {
        return await executeAttempt(candidate);
      } catch (err) {
        lastError = err;
        if (!isPermissionDeniedError(err)) {
          throw err;
        }
      }
    }

    handleFirestoreError(lastError, OperationType.WRITE, `auctions/${auctionId}/bids`);
  }
}

export async function finalizeExpiredAuction(
  auctionId: string
): Promise<'ended_sold' | 'ended_no_sale' | null> {
  const auctionRef = doc(db, 'auctions', auctionId);

  const attemptClose = async (
    overrideReserveMet?: boolean
  ): Promise<'ended_sold' | 'ended_no_sale' | null> => {
    let closedStatus: 'ended_sold' | 'ended_no_sale' | null = null;
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(auctionRef);
      if (!snap.exists()) return;
      const auction = snap.data() as Auction;
      if (auction.status !== 'active') return;
      if (Date.now() < toDate(auction.endsAt).getTime()) return;

      const resolvedReserveMet = !auction.hasReserve
        ? false
        : typeof overrideReserveMet === 'boolean'
          ? overrideReserveMet
          : auction.reserveMet;

      const finalStatus: 'ended_sold' | 'ended_no_sale' =
        auction.bidCount > 0 && (!auction.hasReserve || resolvedReserveMet)
          ? 'ended_sold'
          : 'ended_no_sale';

      tx.update(auctionRef, {
        status: finalStatus,
        reserveMet: resolvedReserveMet,
        updatedAt: serverTimestamp(),
      });
      closedStatus = finalStatus;
    });
    return closedStatus;
  };

  try {
    return await attemptClose();
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      // Compatibilidad con lotes previos cuya reserva se alcanzó antes de esta actualización:
      // firestore.rules verifica el valor real contra /private/details y solo acepta el exacto.
      try {
        const snap = await getDoc(auctionRef);
        if (snap.exists()) {
          const auction = snap.data() as Auction;
          if (auction.status === 'active' && auction.hasReserve) {
            return await attemptClose(!auction.reserveMet);
          }
        }
      } catch (retryError) {
        console.warn('Cierre automático pendiente o ya aplicado:', retryError);
      }
    }
    console.warn('Cierre automático pendiente o ya aplicado:', error);
    return null;
  }
}

// ==================== PUBLICACIÓN, BORRADORES Y VERSIONADO ====================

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
  conditionNotes: string;
  sellerDeclarationAccepted?: boolean;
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

function buildSnapshotPayloadFromAuction(
  auction: Pick<
    Auction,
    | 'id'
    | 'version'
    | 'previousVersionId'
    | 'title'
    | 'make'
    | 'model'
    | 'year'
    | 'mileageKm'
    | 'category'
    | 'fuel'
    | 'transmission'
    | 'powerHp'
    | 'exteriorColor'
    | 'location'
    | 'province'
    | 'description'
    | 'highlights'
    | 'coverImage'
    | 'galleryImages'
    | 'youtubeVideoId'
    | 'itvStatus'
    | 'mechanicalStatus'
    | 'engineStartStatus'
    | 'drivableStatus'
    | 'pickupCondition'
    | 'conditionNotes'
    | 'startingPrice'
    | 'minIncrement'
    | 'hasReserve'
    | 'sellerId'
    | 'sellerDeclarationAccepted'
    | 'sellerDeclarationUserId'
  >,
  approvedBy: string,
  approvedByName: string
) {
  return {
    auctionId: auction.id,
    version: auction.version || 1,
    previousVersionId: auction.previousVersionId || '',
    title: auction.title,
    make: auction.make,
    model: auction.model,
    year: auction.year,
    mileageKm: auction.mileageKm,
    category: auction.category,
    fuel: auction.fuel,
    transmission: auction.transmission,
    powerHp: auction.powerHp,
    exteriorColor: auction.exteriorColor,
    location: auction.location,
    province: auction.province,
    description: auction.description,
    highlights: auction.highlights,
    coverImage: auction.coverImage,
    galleryImages: auction.galleryImages,
    youtubeVideoId: auction.youtubeVideoId || '',
    itvStatus: auction.itvStatus || 'desconocido',
    mechanicalStatus: auction.mechanicalStatus || 'desconocido',
    engineStartStatus: auction.engineStartStatus || 'no_comprobado',
    drivableStatus: auction.drivableStatus || 'no_comprobado',
    pickupCondition: (() => {
      if (!isValidPickupCondition(auction.pickupCondition)) {
        throw new Error(
          'El anuncio no tiene definidas las condiciones de recogida y transporte y no puede aprobarse sin completar este campo.'
        );
      }
      return auction.pickupCondition;
    })(),
    conditionNotes: auction.conditionNotes || '',
    startingPrice: auction.startingPrice,
    minIncrement: auction.minIncrement,
    hasReserve: auction.hasReserve,
    sellerId: auction.sellerId,
    sellerDeclarationAccepted: Boolean(auction.sellerDeclarationAccepted),
    sellerDeclarationUserId: auction.sellerDeclarationUserId || '',
    approvedBy,
    approvedByName: approvedByName.trim().slice(0, 80) || 'Administración',
    approvedAt: serverTimestamp(),
  };
}

function normalizeVehicleFields(input: SubmitVehicleInput) {
  const cleanHighlights = input.highlights
    .map((h) => h.trim().slice(0, VALIDATION_LIMITS.HIGHLIGHT_MAX_LEN))
    .filter(Boolean)
    .slice(0, VALIDATION_LIMITS.HIGHLIGHTS_MAX_COUNT);

  const cleanGallery = input.galleryImages
    .map((img) => img.trim().slice(0, 1000))
    .filter(Boolean)
    .slice(0, VALIDATION_LIMITS.GALLERY_MAX_COUNT);

  const cleanYoutubeId = (input.youtubeVideoId || '').trim();
  if (cleanYoutubeId && !isValidYouTubeVideoId(cleanYoutubeId)) {
    throw new Error('El identificador del vídeo de YouTube no es válido.');
  }

  const durationDays = Math.min(30, Math.max(1, Math.round(input.durationDays || 7)));
  const startsAt = Timestamp.fromDate(new Date());
  const endsAt = Timestamp.fromDate(new Date(Date.now() + durationDays * 24 * 3600 * 1000));
  const hasValidReserve = Boolean(input.hasReserve && input.reservePrice > 0);
  const finalReservePrice = hasValidReserve ? Math.max(1, Math.round(input.reservePrice)) : 0;

  return {
    title: (input.title.trim() || `${input.year} ${input.make} ${input.model}`).slice(
      0,
      VALIDATION_LIMITS.TITLE_MAX
    ),
    make: input.make.trim().slice(0, VALIDATION_LIMITS.MAKE_MAX),
    model: input.model.trim().slice(0, VALIDATION_LIMITS.MODEL_MAX),
    year: Math.round(input.year),
    mileageKm: Math.max(0, Math.round(input.mileageKm)),
    category: input.category,
    fuel: input.fuel.trim().slice(0, 40),
    transmission: input.transmission.trim().slice(0, 40),
    powerHp: Math.max(1, Math.round(input.powerHp)),
    exteriorColor: (input.exteriorColor.trim() || 'No especificado').slice(0, 40),
    location: input.location.trim().slice(0, 80),
    province: input.province.trim().slice(0, 60),
    description: input.description.trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX),
    highlights: cleanHighlights,
    galleryImages: cleanGallery,
    youtubeVideoId: cleanYoutubeId,
    itvStatus: input.itvStatus,
    mechanicalStatus: input.mechanicalStatus,
    engineStartStatus: input.engineStartStatus,
    drivableStatus: input.drivableStatus,
    pickupCondition: input.pickupCondition,
    conditionNotes: (input.conditionNotes || '').trim().slice(0, VALIDATION_LIMITS.CONDITION_NOTES_MAX),
    version: Math.max(1, Math.round(input.version || 1)),
    previousVersionId: (input.previousVersionId || '').trim(),
    startingPrice: Math.round(input.startingPrice),
    minIncrement: Math.round(input.minIncrement),
    hasReserve: hasValidReserve,
    reservePrice: finalReservePrice,
    startsAt,
    endsAt,
  };
}

/**
 * Guarda o actualiza un anuncio en estado borrador ('draft').
 * Solo en estado borrador el vendedor podrá modificar todos los campos, fotos y vídeo.
 */
export async function saveDraftAuction(
  input: SubmitVehicleInput,
  user: User,
  userAccount: UserAccount
): Promise<{ auctionId: string; slug: string }> {
  if (userAccount.status !== 'active') {
    throw new Error('Tu cuenta está suspendida y no puede crear borradores.');
  }

  const normalized = normalizeVehicleFields(input);
  if (normalized.galleryImages.length === 0) {
    throw new Error('Sube al menos una fotografía antes de guardar el borrador en Firestore.');
  }
  if (normalized.description.length < VALIDATION_LIMITS.DESCRIPTION_MIN) {
    throw new Error('La descripción debe tener al menos 20 caracteres para guardar el borrador.');
  }

  const auctionId =
    input.auctionId && VALIDATION_LIMITS.ID_PATTERN.test(input.auctionId)
      ? input.auctionId
      : generateSafeId('lot');
  const auctionRef = doc(db, 'auctions', auctionId);
  const privateRef = doc(db, 'auctions', auctionId, 'private', 'details');
  const existingSnap = input.isExistingDraft ? await getDoc(auctionRef) : null;
  const isUpdate = Boolean(existingSnap && existingSnap.exists());

  if (isUpdate && (existingSnap!.data() as Auction).status !== 'draft') {
    throw new Error('Este anuncio ya fue enviado a revisión y se encuentra congelado.');
  }

  const slug = isUpdate
    ? (existingSnap!.data() as Auction).slug
    : generateSlug(normalized.make, normalized.model, normalized.year, auctionId.slice(-5));

  const batch = writeBatch(db);

  if (isUpdate) {
    batch.update(auctionRef, {
      title: normalized.title,
      make: normalized.make,
      model: normalized.model,
      year: normalized.year,
      mileageKm: normalized.mileageKm,
      category: normalized.category,
      fuel: normalized.fuel,
      transmission: normalized.transmission,
      powerHp: normalized.powerHp,
      exteriorColor: normalized.exteriorColor,
      location: normalized.location,
      province: normalized.province,
      description: normalized.description,
      highlights: normalized.highlights,
      coverImage: normalized.galleryImages[0],
      galleryImages: normalized.galleryImages,
      youtubeVideoId: normalized.youtubeVideoId,
      itvStatus: normalized.itvStatus,
      mechanicalStatus: normalized.mechanicalStatus,
      engineStartStatus: normalized.engineStartStatus,
      drivableStatus: normalized.drivableStatus,
      pickupCondition: normalized.pickupCondition,
      conditionNotes: normalized.conditionNotes,
      startingPrice: normalized.startingPrice,
      minIncrement: normalized.minIncrement,
      hasReserve: normalized.hasReserve,
      startsAt: normalized.startsAt,
      endsAt: normalized.endsAt,
      updatedAt: serverTimestamp(),
    });
    batch.update(privateRef, {
      reservePrice: normalized.reservePrice,
      vin: input.vin.trim().toUpperCase().slice(0, VALIDATION_LIMITS.VIN_MAX),
      registrationPlate: input.registrationPlate
        .trim()
        .toUpperCase()
        .slice(0, VALIDATION_LIMITS.PLATE_MAX),
      sellerPhone: input.sellerPhone.trim().slice(0, VALIDATION_LIMITS.PHONE_MAX),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(auctionRef, {
      id: auctionId,
      slug,
      title: normalized.title,
      make: normalized.make,
      model: normalized.model,
      year: normalized.year,
      mileageKm: normalized.mileageKm,
      category: normalized.category,
      fuel: normalized.fuel,
      transmission: normalized.transmission,
      powerHp: normalized.powerHp,
      exteriorColor: normalized.exteriorColor,
      location: normalized.location,
      province: normalized.province,
      description: normalized.description,
      highlights: normalized.highlights,
      coverImage: normalized.galleryImages[0],
      galleryImages: normalized.galleryImages,
      youtubeVideoId: normalized.youtubeVideoId,
      itvStatus: normalized.itvStatus,
      mechanicalStatus: normalized.mechanicalStatus,
      engineStartStatus: normalized.engineStartStatus,
      drivableStatus: normalized.drivableStatus,
      pickupCondition: normalized.pickupCondition,
      conditionNotes: normalized.conditionNotes,
      sellerDeclarationAccepted: false,
      sellerDeclarationUserId: '',
      version: normalized.version,
      previousVersionId: normalized.previousVersionId,
      sellerId: user.uid,
      sellerName: formatPublicBidderName(userAccount.displayName),
      startingPrice: normalized.startingPrice,
      minIncrement: normalized.minIncrement,
      currentBid: 0,
      bidCount: 0,
      highestBidderId: '',
      highestBidderName: '',
      lastBidId: '',
      hasReserve: normalized.hasReserve,
      reserveMet: false,
      status: 'draft',
      featured: false,
      promoted: false,
      startsAt: normalized.startsAt,
      endsAt: normalized.endsAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(privateRef, {
      auctionId,
      sellerId: user.uid,
      reservePrice: normalized.reservePrice,
      vin: input.vin.trim().toUpperCase().slice(0, VALIDATION_LIMITS.VIN_MAX),
      registrationPlate: input.registrationPlate
        .trim()
        .toUpperCase()
        .slice(0, VALIDATION_LIMITS.PLATE_MAX),
      sellerPhone: input.sellerPhone.trim().slice(0, VALIDATION_LIMITS.PHONE_MAX),
      sellerEmail: userAccount.email,
      moderationNotes: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return { auctionId, slug };
  } catch (error) {
    handleFirestoreError(error, isUpdate ? OperationType.UPDATE : OperationType.CREATE, `auctions/${auctionId}`);
  }
}

export async function getAuctionForEditing(
  auctionId: string
): Promise<{ auction: Auction; privateDetails: AuctionPrivateDetails | null } | null> {
  if (!VALIDATION_LIMITS.ID_PATTERN.test(auctionId)) return null;
  try {
    const [auctionSnap, privSnap] = await Promise.all([
      getDoc(doc(db, 'auctions', auctionId)),
      getDoc(doc(db, 'auctions', auctionId, 'private', 'details')).catch(() => null),
    ]);
    if (!auctionSnap.exists()) return null;
    return {
      auction: auctionSnap.data() as Auction,
      privateDetails: privSnap?.exists() ? (privSnap.data() as AuctionPrivateDetails) : null,
    };
  } catch {
    return null;
  }
}

export async function getAuctionApprovedSnapshot(
  auctionId: string
): Promise<AuctionApprovedSnapshot | null> {
  if (!VALIDATION_LIMITS.ID_PATTERN.test(auctionId)) return null;
  try {
    const snap = await getDoc(doc(db, 'auctions', auctionId, 'snapshots', 'approved'));
    return snap.exists() ? (snap.data() as AuctionApprovedSnapshot) : null;
  } catch {
    return null;
  }
}

export async function submitVehicleAuction(
  input: SubmitVehicleInput,
  user: User,
  userAccount: UserAccount,
  isAdmin: boolean,
  settings?: PlatformSettings
): Promise<{ auctionId: string; slug: string; status: 'pending_review' | 'active' }> {
  if (userAccount.status !== 'active') {
    throw new Error('Tu cuenta está suspendida y no puede publicar vehículos.');
  }
  if (!input.sellerDeclarationAccepted) {
    throw new Error(
      'Debes aceptar obligatoriamente la declaración de veracidad del vendedor antes de enviar el anuncio a revisión.'
    );
  }

  const normalized = normalizeVehicleFields(input);
  if (normalized.galleryImages.length === 0) {
    throw new Error('Debes incluir al menos una fotografía del vehículo.');
  }

  const auctionId =
    input.auctionId && VALIDATION_LIMITS.ID_PATTERN.test(input.auctionId)
      ? input.auctionId
      : generateSafeId('lot');
  const auctionRef = doc(db, 'auctions', auctionId);
  const privateRef = doc(db, 'auctions', auctionId, 'private', 'details');

  const existingSnap = input.isExistingDraft ? await getDoc(auctionRef) : null;
  const submittingFromDraft = Boolean(existingSnap && existingSnap.exists());

  if (submittingFromDraft && (existingSnap!.data() as Auction).status !== 'draft') {
    throw new Error('Este anuncio ya fue enviado anteriormente y permanece bloqueado.');
  }

  const slug = submittingFromDraft
    ? (existingSnap!.data() as Auction).slug
    : generateSlug(normalized.make, normalized.model, normalized.year, auctionId.slice(-5));

  const requireApproval = settings ? settings.requireAdminApproval : true;
  const initialStatus: 'pending_review' | 'active' =
    (isAdmin && input.publishImmediatelyAsAdmin) || (!isAdmin && !requireApproval)
      ? 'active'
      : 'pending_review';

  const batch = writeBatch(db);

  if (submittingFromDraft) {
    batch.update(auctionRef, {
      title: normalized.title,
      make: normalized.make,
      model: normalized.model,
      year: normalized.year,
      mileageKm: normalized.mileageKm,
      category: normalized.category,
      fuel: normalized.fuel,
      transmission: normalized.transmission,
      powerHp: normalized.powerHp,
      exteriorColor: normalized.exteriorColor,
      location: normalized.location,
      province: normalized.province,
      description: normalized.description,
      highlights: normalized.highlights,
      coverImage: normalized.galleryImages[0],
      galleryImages: normalized.galleryImages,
      youtubeVideoId: normalized.youtubeVideoId,
      itvStatus: normalized.itvStatus,
      mechanicalStatus: normalized.mechanicalStatus,
      engineStartStatus: normalized.engineStartStatus,
      drivableStatus: normalized.drivableStatus,
      pickupCondition: normalized.pickupCondition,
      conditionNotes: normalized.conditionNotes,
      sellerDeclarationAccepted: true,
      sellerDeclarationUserId: user.uid,
      sellerDeclarationAt: serverTimestamp(),
      startingPrice: normalized.startingPrice,
      minIncrement: normalized.minIncrement,
      hasReserve: normalized.hasReserve,
      status: initialStatus,
      startsAt: normalized.startsAt,
      endsAt: normalized.endsAt,
      updatedAt: serverTimestamp(),
    });
    batch.update(privateRef, {
      reservePrice: normalized.reservePrice,
      vin: input.vin.trim().toUpperCase().slice(0, VALIDATION_LIMITS.VIN_MAX),
      registrationPlate: input.registrationPlate
        .trim()
        .toUpperCase()
        .slice(0, VALIDATION_LIMITS.PLATE_MAX),
      sellerPhone: input.sellerPhone.trim().slice(0, VALIDATION_LIMITS.PHONE_MAX),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(auctionRef, {
      id: auctionId,
      slug,
      title: normalized.title,
      make: normalized.make,
      model: normalized.model,
      year: normalized.year,
      mileageKm: normalized.mileageKm,
      category: normalized.category,
      fuel: normalized.fuel,
      transmission: normalized.transmission,
      powerHp: normalized.powerHp,
      exteriorColor: normalized.exteriorColor,
      location: normalized.location,
      province: normalized.province,
      description: normalized.description,
      highlights: normalized.highlights,
      coverImage: normalized.galleryImages[0],
      galleryImages: normalized.galleryImages,
      youtubeVideoId: normalized.youtubeVideoId,
      itvStatus: normalized.itvStatus,
      mechanicalStatus: normalized.mechanicalStatus,
      engineStartStatus: normalized.engineStartStatus,
      drivableStatus: normalized.drivableStatus,
      pickupCondition: normalized.pickupCondition,
      conditionNotes: normalized.conditionNotes,
      sellerDeclarationAccepted: true,
      sellerDeclarationUserId: user.uid,
      sellerDeclarationAt: serverTimestamp(),
      version: normalized.version,
      previousVersionId: normalized.previousVersionId,
      sellerId: user.uid,
      sellerName: formatPublicBidderName(userAccount.displayName),
      startingPrice: normalized.startingPrice,
      minIncrement: normalized.minIncrement,
      currentBid: 0,
      bidCount: 0,
      highestBidderId: '',
      highestBidderName: '',
      lastBidId: '',
      hasReserve: normalized.hasReserve,
      reserveMet: false,
      status: initialStatus,
      featured: false,
      promoted: false,
      startsAt: normalized.startsAt,
      endsAt: normalized.endsAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(privateRef, {
      auctionId,
      sellerId: user.uid,
      reservePrice: normalized.reservePrice,
      vin: input.vin.trim().toUpperCase().slice(0, VALIDATION_LIMITS.VIN_MAX),
      registrationPlate: input.registrationPlate
        .trim()
        .toUpperCase()
        .slice(0, VALIDATION_LIMITS.PLATE_MAX),
      sellerPhone: input.sellerPhone.trim().slice(0, VALIDATION_LIMITS.PHONE_MAX),
      sellerEmail: userAccount.email,
      moderationNotes: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // Si se publica directamente en estado 'active', generamos atómicamente la instantánea inmutable
  if (initialStatus === 'active') {
    const versionVal = submittingFromDraft
      ? (existingSnap!.data() as Auction).version || 1
      : normalized.version;
    const prevVersionVal = submittingFromDraft
      ? (existingSnap!.data() as Auction).previousVersionId || ''
      : normalized.previousVersionId;

    batch.set(
      doc(db, 'auctions', auctionId, 'snapshots', 'approved'),
      buildSnapshotPayloadFromAuction(
        {
          id: auctionId,
          version: versionVal,
          previousVersionId: prevVersionVal,
          title: normalized.title,
          make: normalized.make,
          model: normalized.model,
          year: normalized.year,
          mileageKm: normalized.mileageKm,
          category: normalized.category,
          fuel: normalized.fuel,
          transmission: normalized.transmission,
          powerHp: normalized.powerHp,
          exteriorColor: normalized.exteriorColor,
          location: normalized.location,
          province: normalized.province,
          description: normalized.description,
          highlights: normalized.highlights,
          coverImage: normalized.galleryImages[0],
          galleryImages: normalized.galleryImages,
          youtubeVideoId: normalized.youtubeVideoId,
          itvStatus: normalized.itvStatus,
          mechanicalStatus: normalized.mechanicalStatus,
          engineStartStatus: normalized.engineStartStatus,
          drivableStatus: normalized.drivableStatus,
          pickupCondition: normalized.pickupCondition,
          conditionNotes: normalized.conditionNotes,
          startingPrice: normalized.startingPrice,
          minIncrement: normalized.minIncrement,
          hasReserve: normalized.hasReserve,
          sellerId: user.uid,
          sellerDeclarationAccepted: true,
          sellerDeclarationUserId: user.uid,
        },
        user.uid,
        userAccount.displayName
      )
    );
  }

  // ID determinista vinculado 1-a-1 al envío a revisión en firestore.rules
  const logId = `log_sub_${auctionId}`;
  batch.set(doc(db, 'auditLogs', logId), {
    id: logId,
    actorId: user.uid,
    actorName: userAccount.displayName,
    actorRole: isAdmin ? 'admin' : 'user',
    action: 'auction_submitted',
    targetType: 'auction',
    targetId: auctionId,
    summary: `Vehículo enviado (v${normalized.version}): "${normalized.title}" (${
      initialStatus === 'active' ? 'publicación directa' : 'en revisión y congelado'
    }).`.slice(0, 400),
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
  if (isDemoAuction(auction)) {
    throw new Error('Los vehículos de demostración no admiten seguimiento ni notificaciones reales.');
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
    // Instantánea pública e inmutable de toda la ficha revisada y aprobada
    batch.set(
      doc(db, 'auctions', auction.id, 'snapshots', 'approved'),
      buildSnapshotPayloadFromAuction(auction, adminUser.uid, adminName)
    );
  } else if (action === 'reject') {
    const cleanReason =
      reason.trim().slice(0, VALIDATION_LIMITS.CANCEL_REASON_MAX) ||
      'No cumple los requisitos de publicación.';
    if (cleanReason.length < VALIDATION_LIMITS.CANCEL_REASON_MIN) {
      throw new Error('Debes indicar un motivo de al menos 5 caracteres para rechazar la publicación.');
    }
    batch.update(auctionRef, {
      status: 'rejected',
      cancelReason: cleanReason,
      updatedAt: serverTimestamp(),
    });
  } else {
    const cleanReason = reason.trim().slice(0, VALIDATION_LIMITS.CANCEL_REASON_MAX);
    if (cleanReason.length < VALIDATION_LIMITS.CANCEL_REASON_MIN) {
      throw new Error('Debes indicar un motivo justificado (mín. 5 caracteres) para cancelar la subasta.');
    }
    batch.update(auctionRef, {
      status: 'cancelled',
      cancelReason: cleanReason,
      updatedAt: serverTimestamp(),
    });
  }

  if (auction.sellerId && !isDemoAuction(auction)) {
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

  const logId = `log_${action}_${auction.id}`;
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
}): Promise<void> {
  const { auctionId, ...flags } = params;
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (typeof flags.featured === 'boolean') payload.featured = flags.featured;
  if (typeof flags.promoted === 'boolean') payload.promoted = flags.promoted;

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
  const cleanReason = status === 'suspended' ? suspendedReason.trim().slice(0, 300) : '';
  const statusChanged = status !== targetUser.status;
  const accountTypeChanged = accountType !== targetUser.accountType;
  const reasonChanged = cleanReason !== (targetUser.suspendedReason || '');
  if (!statusChanged && !accountTypeChanged && !reasonChanged) {
    return;
  }

  const logId = generateSafeId('log_usr');
  const action = statusChanged
    ? status === 'suspended'
      ? 'user_suspended'
      : 'user_reactivated'
    : 'user_updated';

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', targetUser.uid), {
    status,
    accountType,
    suspendedReason: cleanReason,
    lastAdminAuditLogId: logId,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'auditLogs', logId), {
    id: logId,
    actorId: adminUser.uid,
    actorName: adminName,
    actorRole: 'admin',
    action,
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
  if (!isOwnerAdminUser(adminUser)) {
    throw new Error('Solo el administrador propietario puede conceder permisos de administrador.');
  }
  const logId = generateSafeId('log_adm_grant');
  const batch = writeBatch(db);
  batch.set(doc(db, 'admins', targetUid), {
    uid: targetUid,
    email: targetEmail.trim().slice(0, VALIDATION_LIMITS.EMAIL_MAX),
    grantedBy: adminUser.uid,
    auditLogId: logId,
    createdAt: serverTimestamp(),
  });
  batch.set(doc(db, 'auditLogs', logId), {
    id: logId,
    actorId: adminUser.uid,
    actorName: adminName,
    actorRole: 'admin',
    action: 'admin_granted',
    targetType: 'admin',
    targetId: targetUid,
    summary: `Permisos de administrador delegado concedidos a ${targetEmail}.`,
    createdAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `admins/${targetUid}`);
  }
}

export async function revokeAdminRole(params: {
  targetUid: string;
  targetEmail: string;
  adminUser: User;
  adminName: string;
}): Promise<void> {
  const { targetUid, targetEmail, adminUser, adminName } = params;
  if (!isOwnerAdminUser(adminUser)) {
    throw new Error('Solo el administrador propietario puede revocar permisos de administrador.');
  }
  const adminRef = doc(db, 'admins', targetUid);
  const existingSnap = await getDoc(adminRef);
  if (!existingSnap.exists()) {
    return;
  }
  const existingData = existingSnap.data() as AdminRecord;
  const logId = existingData.auditLogId
    ? `rev_${existingData.auditLogId}`
    : `rev_legacy_${targetUid}`;

  const batch = writeBatch(db);
  batch.delete(adminRef);
  batch.set(doc(db, 'auditLogs', logId), {
    id: logId,
    actorId: adminUser.uid,
    actorName: adminName,
    actorRole: 'admin',
    action: 'admin_revoked',
    targetType: 'admin',
    targetId: targetUid,
    summary: `Permisos de administrador delegado revocados a ${targetEmail}.`,
    createdAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `admins/${targetUid}`);
  }
}

export async function savePlatformSettings(
  settings: Omit<PlatformSettings, 'updatedAt' | 'updatedBy' | 'lastAuditLogId'>,
  adminUser: User,
  adminName: string
): Promise<void> {
  if (!isOwnerAdminUser(adminUser)) {
    throw new Error(
      'Solo el administrador propietario puede modificar la configuración global de la plataforma.'
    );
  }
  const normalizedSettings: Omit<PlatformSettings, 'updatedAt' | 'updatedBy' | 'lastAuditLogId'> = {
    ...settings,
    antiSnipingWindowSeconds: Math.max(
      0,
      Math.min(VALIDATION_LIMITS.ANTI_SNIPING_WINDOW_MAX, Math.round(settings.antiSnipingWindowSeconds))
    ),
    antiSnipingExtensionSeconds: Math.max(
      0,
      Math.min(VALIDATION_LIMITS.ANTI_SNIPING_EXTENSION_MAX, Math.round(settings.antiSnipingExtensionSeconds))
    ),
  };
  const logId = generateSafeId('log_cfg');
  const batch = writeBatch(db);
  batch.set(doc(db, 'platformSettings', 'config'), {
    ...normalizedSettings,
    lastAuditLogId: logId,
    updatedBy: adminUser.uid,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'auditLogs', logId), {
    id: logId,
    actorId: adminUser.uid,
    actorName: adminName,
    actorRole: 'admin',
    action: 'settings_updated',
    targetType: 'platformSettings',
    targetId: 'config',
    summary: `Reglas actualizadas (comisiones=${normalizedSettings.commissionsEnabled ? 'activas' : 'desactivadas'}, aprobación=${normalizedSettings.requireAdminApproval ? 'sí' : 'no'}, anti-sniping=${normalizedSettings.antiSnipingWindowSeconds}s/+${normalizedSettings.antiSnipingExtensionSeconds}s).`,
    createdAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'platformSettings/config');
  }
}

/**
 * Acción restringida EXCLUSIVAMENTE al proyecto Firebase Spark independiente de desarrollo
 * (`firestore.dev.rules`) y al propietario. En producción, `firestore.rules` deniega
 * incondicionalmente cualquier lectura o escritura sobre `/demoAuctions`.
 */
export async function seedInitialShowcaseCatalog(adminUser: User, _adminName: string): Promise<number> {
  if (!isDemoCatalogEnvironmentEnabled()) {
    throw new Error(
      'La carga del catálogo ficticio de demostración está bloqueada en producción.'
    );
  }
  if (!isDedicatedDevFirebaseProject()) {
    throw new Error(
      'Configura un proyecto Firebase Spark de desarrollo independiente (VITE_FIREBASE_DEV_*) con firestore.dev.rules; el proyecto de producción bloquea /demoAuctions incondicionalmente.'
    );
  }
  if (!isOwnerAdminUser(adminUser)) {
    throw new Error(
      'Solo el administrador propietario puede gestionar el catálogo de demostración en el proyecto de desarrollo.'
    );
  }

  let count = 0;

  for (const item of SHOWCASE_AUCTIONS) {
    const demoRef = doc(db, 'demoAuctions', item.auction.id);
    const existing = await getDoc(demoRef);
    if (existing.exists()) continue;

    const now = Date.now();
    const startsAt = Timestamp.fromDate(new Date(now));
    const durationMs = Math.max(12 * 3600 * 1000, toDate(item.auction.endsAt).getTime() - now);
    const endsAt = Timestamp.fromDate(new Date(now + durationMs));

    try {
      await setDoc(demoRef, {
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
        coverImage: item.auction.coverImage,
        itvStatus: item.auction.itvStatus,
        mechanicalStatus: item.auction.mechanicalStatus,
        engineStartStatus: item.auction.engineStartStatus,
        drivableStatus: item.auction.drivableStatus,
        pickupCondition: item.auction.pickupCondition,
        conditionNotes: item.auction.conditionNotes || '',
        isDemo: true,
        demoOnly: true,
        sellerId: 'demo_catalog_dev',
        sellerName: `${item.auction.sellerName} (Demo)`,
        startingPrice: item.auction.startingPrice,
        minIncrement: item.auction.minIncrement,
        status: 'active',
        featured: Boolean(item.auction.featured),
        startsAt,
        endsAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      count++;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `demoAuctions/${item.auction.id}`);
    }
  }

  return count;
}
