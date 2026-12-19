/**
 * AutoSubastas — Suite Ejecutable de Pruebas de Seguridad de Firestore Rules
 * (Primera, Segunda, Tercera y Cuarta Auditoría Externa)
 *
 * Ejecución reproducible (incluye firebase-tools en devDependencies; requiere Node.js 20+ y Java 21+):
 *   npm run test:rules
 *
 * Ejecución directa (si el emulador de Firestore ya escucha en 127.0.0.1:8080):
 *   npm run test:rules:direct
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestContext,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';

const PROJECT_ID = 'autosubastas-rules-test-prod';
const DEV_PROJECT_ID = 'autosubastas-rules-test-dev';
const OWNER_EMAIL = 'stuntmanparts@gmail.com';
const SAMPLE_IMAGE_URL = 'https://res.cloudinary.com/demo/image/upload/v1/car_front.jpg';
const SAMPLE_IMAGE_URL_2 = 'https://res.cloudinary.com/demo/image/upload/v1/car_rear.jpg';
const SAMPLE_JPEG_DATA_URL = 'data:image/jpeg;base64,AAAA1234567890+/==ABCDEFGHIJ';
const SAMPLE_PNG_DATA_URL = 'data:image/png;base64,AAAA1234567890+/==ABCDEFGHIJ';
const SAMPLE_WEBP_DATA_URL = 'data:image/webp;base64,AAAA1234567890+/==ABCDEFGHIJ';

let testEnv: RulesTestEnvironment;
let devTestEnv: RulesTestEnvironment;

function dbOf(ctx: RulesTestContext): Firestore {
  return ctx.firestore() as unknown as Firestore;
}

function nowFloorSecMs(): number {
  return Math.floor(Date.now() / 1000) * 1000;
}

function makeValidSlug(prefix: string, rawId: string): string {
  return `${prefix}-${rawId}`
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 140);
}

function makeUserDoc(
  uid: string,
  email: string,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  const now = Timestamp.fromMillis(nowFloorSecMs() - 60_000);
  return {
    uid,
    email,
    displayName: `Usuario ${uid}`,
    role: 'user',
    accountType: 'standard',
    status: 'active',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makePlatformSettings(
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  const now = Timestamp.fromMillis(nowFloorSecMs() - 60_000);
  return {
    platformName: 'AutoSubastas',
    requireAdminApproval: true,
    defaultAuctionDurationDays: 7,
    antiSnipingWindowSeconds: 120,
    antiSnipingExtensionSeconds: 120,
    minBidIncrementEur: 250,
    commissionsEnabled: false,
    buyerCommissionEur: 0,
    sellerCommissionEur: 0,
    featuredListingsEnabled: false,
    promotedListingsEnabled: false,
    proAccountsEnabled: false,
    lastAuditLogId: 'log_cfg_seed_001',
    updatedAt: now,
    updatedBy: 'ownerAdmin',
    ...overrides,
  };
}

function makeAuctionDoc(
  auctionId: string,
  sellerId: string,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  const baseMs = nowFloorSecMs();
  const created = Timestamp.fromMillis(baseMs - 3600_000);
  const endsAt = Timestamp.fromMillis(baseMs + 3600_000);
  return {
    id: auctionId,
    slug: makeValidSlug('porsche-911', auctionId),
    title: 'Porsche 911 Carrera 3.2 1988',
    make: 'Porsche',
    model: '911 Carrera',
    year: 1988,
    mileageKm: 112000,
    category: 'clasico',
    fuel: 'Gasolina',
    transmission: 'Manual 5 vel.',
    powerHp: 231,
    exteriorColor: 'Rojo Guardia',
    location: 'Madrid',
    province: 'Madrid',
    description:
      'Unidad nacional con libro de revisiones sellado y mantenimiento reciente documentado en taller especialista.',
    highlights: ['Libro oficial completo', 'Matching numbers', 'ITV vigente'],
    coverImage: SAMPLE_IMAGE_URL,
    galleryImages: [SAMPLE_IMAGE_URL, SAMPLE_IMAGE_URL_2],
    youtubeVideoId: '',
    itvStatus: 'en_vigor',
    mechanicalStatus: 'funciona_correctamente',
    engineStartStatus: 'arranca',
    drivableStatus: 'se_desplaza',
    pickupCondition: 'comprador',
    conditionNotes: '',
    sellerDeclarationAccepted: true,
    sellerDeclarationUserId: sellerId,
    sellerDeclarationAt: created,
    version: 1,
    previousVersionId: '',
    sellerId,
    sellerName: 'Vendedor Verificado',
    startingPrice: 20000,
    minIncrement: 500,
    currentBid: 0,
    bidCount: 0,
    highestBidderId: '',
    highestBidderName: '',
    lastBidId: '',
    hasReserve: true,
    reserveMet: false,
    status: 'active',
    featured: false,
    promoted: false,
    startsAt: created,
    endsAt,
    createdAt: created,
    updatedAt: created,
    ...overrides,
  };
}

function makeApprovedSnapshotDoc(
  auction: Record<string, unknown>,
  approvedBy: string,
  approvedByName: string
): Record<string, unknown> {
  return {
    auctionId: auction.id,
    version: auction.version ?? 1,
    previousVersionId: auction.previousVersionId ?? '',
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
    youtubeVideoId: auction.youtubeVideoId ?? '',
    itvStatus: auction.itvStatus,
    mechanicalStatus: auction.mechanicalStatus,
    engineStartStatus: auction.engineStartStatus,
    drivableStatus: auction.drivableStatus,
    pickupCondition: auction.pickupCondition,
    conditionNotes: auction.conditionNotes ?? '',
    startingPrice: auction.startingPrice,
    minIncrement: auction.minIncrement,
    hasReserve: auction.hasReserve,
    sellerId: auction.sellerId,
    sellerDeclarationAccepted: true,
    sellerDeclarationUserId: auction.sellerId,
    approvedBy,
    approvedByName,
    approvedAt: serverTimestamp(),
  };
}

function makePrivateDetailsDoc(
  auctionId: string,
  sellerId: string,
  reservePrice: number,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  const created = Timestamp.fromMillis(nowFloorSecMs() - 3600_000);
  return {
    auctionId,
    sellerId,
    reservePrice,
    vin: 'WP0ZZZ91ZJS100001',
    registrationPlate: 'M-1234-KL',
    sellerPhone: '+34600000001',
    sellerEmail: 'seller@autosubastas.es',
    createdAt: created,
    updatedAt: created,
    ...overrides,
  };
}

function addBidAuditLog(
  batch: ReturnType<typeof writeBatch>,
  db: Firestore,
  params: { bidId: string; bidderId: string; bidderName: string; auctionId: string; amount: number }
): void {
  const logId = `log_bid_${params.bidId}`;
  batch.set(doc(db, 'auditLogs', logId), {
    id: logId,
    actorId: params.bidderId,
    actorName: params.bidderName,
    actorRole: 'user',
    action: 'bid_placed',
    targetType: 'auction',
    targetId: params.auctionId,
    summary: `Puja registrada por ${params.amount} €.`,
    createdAt: serverTimestamp(),
  });
}

async function seedBaseFixtures(): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = dbOf(ctx);
    const now = Timestamp.fromMillis(nowFloorSecMs() - 60_000);

    await setDoc(doc(db, 'platformSettings', 'config'), makePlatformSettings());

    await setDoc(doc(db, 'users', 'ownerAdmin'), makeUserDoc('ownerAdmin', OWNER_EMAIL));

    // Administrador delegado ACTIVO
    await setDoc(
      doc(db, 'users', 'delegatedAdmin'),
      makeUserDoc('delegatedAdmin', 'mod@autosubastas.es')
    );
    await setDoc(doc(db, 'admins', 'delegatedAdmin'), {
      uid: 'delegatedAdmin',
      email: 'mod@autosubastas.es',
      grantedBy: 'ownerAdmin',
      auditLogId: 'log_adm_grant_seed_1',
      createdAt: now,
    });

    // Segundo administrador delegado ACTIVO (para probar jerarquía entre delegados)
    await setDoc(
      doc(db, 'users', 'delegatedAdmin2'),
      makeUserDoc('delegatedAdmin2', 'mod2@autosubastas.es')
    );
    await setDoc(doc(db, 'admins', 'delegatedAdmin2'), {
      uid: 'delegatedAdmin2',
      email: 'mod2@autosubastas.es',
      grantedBy: 'ownerAdmin',
      auditLogId: 'log_adm_grant_seed_2',
      createdAt: now,
    });

    // Administrador delegado SUSPENDIDO (debe perder privilegios inmediatamente)
    await setDoc(
      doc(db, 'users', 'suspendedAdmin'),
      makeUserDoc('suspendedAdmin', 'suspended_mod@autosubastas.es', {
        status: 'suspended',
        suspendedReason: 'Suspendido por el propietario',
      })
    );
    await setDoc(doc(db, 'admins', 'suspendedAdmin'), {
      uid: 'suspendedAdmin',
      email: 'suspended_mod@autosubastas.es',
      grantedBy: 'ownerAdmin',
      auditLogId: 'log_adm_grant_seed_3',
      createdAt: now,
    });

    // Administrador delegado SIN cuenta en /users/{uid}
    await setDoc(doc(db, 'admins', 'orphanAdmin'), {
      uid: 'orphanAdmin',
      email: 'orphan_mod@autosubastas.es',
      grantedBy: 'ownerAdmin',
      auditLogId: 'log_adm_grant_seed_4',
      createdAt: now,
    });

    await setDoc(doc(db, 'users', 'seller1'), makeUserDoc('seller1', 'seller@autosubastas.es'));
    await setDoc(doc(db, 'users', 'bidder1'), makeUserDoc('bidder1', 'bidder1@autosubastas.es'));
    await setDoc(doc(db, 'users', 'bidder2'), makeUserDoc('bidder2', 'bidder2@autosubastas.es'));
    await setDoc(
      doc(db, 'users', 'suspendedUser'),
      makeUserDoc('suspendedUser', 'suspended@autosubastas.es', {
        status: 'suspended',
        suspendedReason: 'Incumplimiento de normas',
      })
    );

    // Subasta activa con reserva de 25.000 €, fuera de ventana anti-sniping
    await setDoc(doc(db, 'auctions', 'lot_active'), makeAuctionDoc('lot_active', 'seller1'));
    await setDoc(
      doc(db, 'auctions', 'lot_active', 'private', 'details'),
      makePrivateDetailsDoc('lot_active', 'seller1', 25000)
    );

    // Borrador editable del vendedor (sin sellerDeclarationAt, tal como exige la regla de draft)
    const lotDraftDoc = makeAuctionDoc('lot_draft', 'seller1', {
      status: 'draft',
      sellerDeclarationAccepted: false,
      sellerDeclarationUserId: '',
    });
    delete lotDraftDoc.sellerDeclarationAt;
    await setDoc(doc(db, 'auctions', 'lot_draft'), lotDraftDoc);
    await setDoc(
      doc(db, 'auctions', 'lot_draft', 'private', 'details'),
      makePrivateDetailsDoc('lot_draft', 'seller1', 26000)
    );

    // Subasta pendiente de moderación (congelada)
    await setDoc(
      doc(db, 'auctions', 'lot_pending'),
      makeAuctionDoc('lot_pending', 'seller1', { status: 'pending_review' })
    );
    await setDoc(
      doc(db, 'auctions', 'lot_pending', 'private', 'details'),
      makePrivateDetailsDoc('lot_pending', 'seller1', 30000)
    );

    // Subasta ya finalizada (ended_sold)
    await setDoc(
      doc(db, 'auctions', 'lot_sold'),
      makeAuctionDoc('lot_sold', 'seller1', {
        status: 'ended_sold',
        currentBid: 27000,
        bidCount: 2,
        highestBidderId: 'bidder2',
        highestBidderName: 'Pujador 2',
        lastBidId: 'bid_sold_1',
        reserveMet: true,
        endsAt: Timestamp.fromMillis(nowFloorSecMs() - 60_000),
      })
    );
    await setDoc(
      doc(db, 'auctions', 'lot_sold', 'private', 'details'),
      makePrivateDetailsDoc('lot_sold', 'seller1', 25000)
    );

    // Subasta rechazada (rejected)
    await setDoc(
      doc(db, 'auctions', 'lot_rejected'),
      makeAuctionDoc('lot_rejected', 'seller1', {
        status: 'rejected',
        cancelReason: 'Documentación incompleta',
      })
    );
    await setDoc(
      doc(db, 'auctions', 'lot_rejected', 'private', 'details'),
      makePrivateDetailsDoc('lot_rejected', 'seller1', 25000)
    );

    // Subasta finalizada sin venta (ended_no_sale)
    await setDoc(
      doc(db, 'auctions', 'lot_no_sale'),
      makeAuctionDoc('lot_no_sale', 'seller1', {
        status: 'ended_no_sale',
        currentBid: 21000,
        bidCount: 1,
        highestBidderId: 'bidder1',
        highestBidderName: 'Pujador 1',
        lastBidId: 'bid_nosale_1',
        reserveMet: false,
        endsAt: Timestamp.fromMillis(nowFloorSecMs() - 60_000),
      })
    );
    await setDoc(
      doc(db, 'auctions', 'lot_no_sale', 'private', 'details'),
      makePrivateDetailsDoc('lot_no_sale', 'seller1', 25000)
    );

    // Subasta cancelada (cancelled)
    await setDoc(
      doc(db, 'auctions', 'lot_cancelled'),
      makeAuctionDoc('lot_cancelled', 'seller1', {
        status: 'cancelled',
        cancelReason: 'Retirada por incidencia verificada',
      })
    );
    await setDoc(
      doc(db, 'auctions', 'lot_cancelled', 'private', 'details'),
      makePrivateDetailsDoc('lot_cancelled', 'seller1', 25000)
    );
  });
}

function authCtx(uid: string, email: string, emailVerified = true): RulesTestContext {
  return testEnv.authenticatedContext(uid, {
    email,
    email_verified: emailVerified,
  });
}

function devAuthCtx(uid: string, email: string, emailVerified = true): RulesTestContext {
  return devTestEnv.authenticatedContext(uid, {
    email,
    email_verified: emailVerified,
  });
}

beforeAll(async () => {
  const prodRules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
  const devRules = readFileSync(resolve(process.cwd(), 'firestore.dev.rules'), 'utf8');
  const [emuHost, emuPortRaw] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');
  const emuPort = Number(emuPortRaw) || 8080;

  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: prodRules,
      host: emuHost || '127.0.0.1',
      port: emuPort,
    },
  });

  devTestEnv = await initializeTestEnvironment({
    projectId: DEV_PROJECT_ID,
    firestore: {
      rules: devRules,
      host: emuHost || '127.0.0.1',
      port: emuPort,
    },
  });
});

afterAll(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
  if (devTestEnv) {
    await devTestEnv.cleanup();
  }
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await devTestEnv.clearFirestore();
  await seedBaseFixtures();
});

describe('1. Dirty Dozen — Ataques Críticos (deben ser DENEGADOS)', () => {
  it('DD-01: impide auto-elevación a role=admin en el registro de usuario', async () => {
    const attackerDb = dbOf(authCtx('attacker1', 'attacker@evil.com'));
    const batch = writeBatch(attackerDb);
    batch.set(doc(attackerDb, 'users', 'attacker1'), {
      uid: 'attacker1',
      email: 'attacker@evil.com',
      displayName: 'Atacante',
      role: 'admin',
      accountType: 'standard',
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(attackerDb, 'auditLogs', 'log_reg_attacker1'), {
      id: 'log_reg_attacker1',
      actorId: 'attacker1',
      actorName: 'Atacante',
      actorRole: 'user',
      action: 'user_registered',
      targetType: 'user',
      targetId: 'attacker1',
      summary: 'Registro malicioso',
      createdAt: serverTimestamp(),
    });
    await assertFails(batch.commit());
  });

  it('DD-02: impide auto-creación en /admins/{uid} desde una cuenta normal', async () => {
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    await assertFails(
      setDoc(doc(bidderDb, 'admins', 'bidder1'), {
        uid: 'bidder1',
        email: 'bidder1@autosubastas.es',
        grantedBy: 'bidder1',
        auditLogId: 'log_adm_grant_fake',
        createdAt: serverTimestamp(),
      })
    );
  });

  it('DD-03: impide que un usuario suspendido se reactive a sí mismo', async () => {
    const suspendedDb = dbOf(authCtx('suspendedUser', 'suspended@autosubastas.es'));
    await assertFails(
      updateDoc(doc(suspendedDb, 'users', 'suspendedUser'), {
        status: 'active',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('DD-04: bloquea correo propietario si email_verified es false', async () => {
    const fakeOwnerDb = dbOf(authCtx('fakeOwner', OWNER_EMAIL, false));
    await assertFails(getDoc(doc(fakeOwnerDb, 'users', 'seller1')));
    const dd04EndsMs = nowFloorSecMs() + 86400_000;
    await assertFails(
      updateDoc(doc(fakeOwnerDb, 'auctions', 'lot_pending'), {
        status: 'active',
        startsAt: serverTimestamp(),
        endsAt: Timestamp.fromMillis(dd04EndsMs),
        maxEndsAt: Timestamp.fromMillis(dd04EndsMs + 3600_000),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('DD-05: impide leer PII de otro usuario (/users/{otherUid})', async () => {
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    await assertFails(getDoc(doc(bidderDb, 'users', 'seller1')));
  });

  it('DD-06: mantiene oculto /auctions/{id}/private/details para visitantes y pujadores', async () => {
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    await assertFails(getDoc(doc(anonDb, 'auctions', 'lot_active', 'private', 'details')));
    await assertFails(getDoc(doc(bidderDb, 'auctions', 'lot_active', 'private', 'details')));
  });

  it('DD-07: impide que el vendedor puje por su propio vehículo', async () => {
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));
    const lotSnap = await getDoc(doc(sellerDb, 'auctions', 'lot_active'));
    const endsAt = lotSnap.data()!.endsAt as Timestamp;

    const batch = writeBatch(sellerDb);
    batch.set(doc(sellerDb, 'auctions', 'lot_active', 'bids', 'bid_self'), {
      id: 'bid_self',
      auctionId: 'lot_active',
      bidderId: 'seller1',
      bidderName: 'Vendedor',
      amount: 20000,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(sellerDb, 'auctions', 'lot_active'), {
      currentBid: 20000,
      bidCount: 1,
      highestBidderId: 'seller1',
      highestBidderName: 'Vendedor',
      lastBidId: 'bid_self',
      reserveMet: false,
      endsAt,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(batch, sellerDb, {
      bidId: 'bid_self',
      bidderId: 'seller1',
      bidderName: 'Vendedor',
      auctionId: 'lot_active',
      amount: 20000,
    });
    await assertFails(batch.commit());
  });

  it('DD-08: rechaza una puja huérfana sin transacción atómica sobre la subasta', async () => {
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    await assertFails(
      setDoc(doc(bidderDb, 'auctions', 'lot_active', 'bids', 'orphan_bid'), {
        id: 'orphan_bid',
        auctionId: 'lot_active',
        bidderId: 'bidder1',
        bidderName: 'Pujador 1',
        amount: 21000,
        createdAt: serverTimestamp(),
      })
    );
  });

  it('DD-09: rechaza puja por debajo del mínimo o cuando el plazo ya ha vencido', async () => {
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    const lotSnap = await getDoc(doc(bidderDb, 'auctions', 'lot_active'));
    const endsAt = lotSnap.data()!.endsAt as Timestamp;

    const lowBatch = writeBatch(bidderDb);
    lowBatch.set(doc(bidderDb, 'auctions', 'lot_active', 'bids', 'bid_low'), {
      id: 'bid_low',
      auctionId: 'lot_active',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 19500,
      createdAt: serverTimestamp(),
    });
    lowBatch.update(doc(bidderDb, 'auctions', 'lot_active'), {
      currentBid: 19500,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_low',
      reserveMet: false,
      endsAt,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(lowBatch, bidderDb, {
      bidId: 'bid_low',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_active',
      amount: 19500,
    });
    await assertFails(lowBatch.commit());

    const pastEnd = Timestamp.fromMillis(nowFloorSecMs() - 10_000);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      await setDoc(
        doc(db, 'auctions', 'lot_expired'),
        makeAuctionDoc('lot_expired', 'seller1', { endsAt: pastEnd })
      );
      await setDoc(
        doc(db, 'auctions', 'lot_expired', 'private', 'details'),
        makePrivateDetailsDoc('lot_expired', 'seller1', 25000)
      );
    });

    const lateBatch = writeBatch(bidderDb);
    lateBatch.set(doc(bidderDb, 'auctions', 'lot_expired', 'bids', 'bid_late'), {
      id: 'bid_late',
      auctionId: 'lot_expired',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 21000,
      createdAt: serverTimestamp(),
    });
    lateBatch.update(doc(bidderDb, 'auctions', 'lot_expired'), {
      currentBid: 21000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_late',
      reserveMet: false,
      endsAt: pastEnd,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(lateBatch, bidderDb, {
      bidId: 'bid_late',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_expired',
      amount: 21000,
    });
    await assertFails(lateBatch.commit());
  });

  it('DD-10: bloquea inyección de campos no autorizados (shadow update)', async () => {
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    await assertFails(
      updateDoc(doc(bidderDb, 'users', 'bidder1'), {
        displayName: 'Pujador Legítimo',
        role: 'admin',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('DD-11: rechaza payloads que superan los límites de tamaño', async () => {
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    await assertFails(
      updateDoc(doc(bidderDb, 'users', 'bidder1'), {
        displayName: 'X'.repeat(120),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('DD-12: garantiza inmutabilidad de pujas (/bids) y registros de auditoría (/auditLogs)', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      const now = Timestamp.fromMillis(nowFloorSecMs() - 30_000);
      await setDoc(doc(db, 'auctions', 'lot_active', 'bids', 'bid_existing'), {
        id: 'bid_existing',
        auctionId: 'lot_active',
        bidderId: 'bidder1',
        bidderName: 'Pujador 1',
        amount: 20000,
        createdAt: now,
      });
      await setDoc(doc(db, 'auditLogs', 'log_existing'), {
        id: 'log_existing',
        actorId: 'bidder1',
        actorName: 'Pujador 1',
        actorRole: 'user',
        action: 'bid_placed',
        targetType: 'auction',
        targetId: 'lot_active',
        summary: 'Puja registrada',
        createdAt: now,
      });
    });

    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));

    await assertFails(
      updateDoc(doc(bidderDb, 'auctions', 'lot_active', 'bids', 'bid_existing'), { amount: 99999 })
    );
    await assertFails(deleteDoc(doc(ownerDb, 'auctions', 'lot_active', 'bids', 'bid_existing')));
    await assertFails(
      updateDoc(doc(ownerDb, 'auditLogs', 'log_existing'), { summary: 'Manipulado' })
    );
    await assertFails(deleteDoc(doc(ownerDb, 'auditLogs', 'log_existing')));
  });
});

describe('2. Jerarquía de Administradores y Configuración Global (Segunda Auditoría #1 y #2)', () => {
  it('S2-01: administrador delegado suspendido pierde inmediatamente todos sus privilegios y no puede reactivarse', async () => {
    const suspAdminDb = dbOf(authCtx('suspendedAdmin', 'suspended_mod@autosubastas.es'));

    // No puede leer cuentas de terceros ni detalles privados de subastas
    await assertFails(getDoc(doc(suspAdminDb, 'users', 'seller1')));
    await assertFails(getDoc(doc(suspAdminDb, 'auctions', 'lot_active', 'private', 'details')));

    // No puede aprobar una subasta ni siquiera incluyendo el registro de auditoría
    const suspApproveEndsMs = nowFloorSecMs() + 7 * 86400_000;
    const approveBatch = writeBatch(suspAdminDb);
    approveBatch.update(doc(suspAdminDb, 'auctions', 'lot_pending'), {
      status: 'active',
      startsAt: serverTimestamp(),
      endsAt: Timestamp.fromMillis(suspApproveEndsMs),
      maxEndsAt: Timestamp.fromMillis(suspApproveEndsMs + 3600_000),
      updatedAt: serverTimestamp(),
    });
    approveBatch.set(doc(suspAdminDb, 'auditLogs', 'log_approve_lot_pending'), {
      id: 'log_approve_lot_pending',
      actorId: 'suspendedAdmin',
      actorName: 'Admin Suspendido',
      actorRole: 'admin',
      action: 'auction_approve',
      targetType: 'auction',
      targetId: 'lot_pending',
      summary: 'Intento de aprobación suspendido',
      createdAt: serverTimestamp(),
    });
    await assertFails(approveBatch.commit());

    // No puede auto-reactivarse modificando /users/suspendedAdmin
    const selfReactivate = writeBatch(suspAdminDb);
    selfReactivate.update(doc(suspAdminDb, 'users', 'suspendedAdmin'), {
      status: 'active',
      suspendedReason: '',
      lastAdminAuditLogId: 'log_usr_self_1',
      updatedAt: serverTimestamp(),
    });
    selfReactivate.set(doc(suspAdminDb, 'auditLogs', 'log_usr_self_1'), {
      id: 'log_usr_self_1',
      actorId: 'suspendedAdmin',
      actorName: 'Admin Suspendido',
      actorRole: 'admin',
      action: 'user_reactivated',
      targetType: 'user',
      targetId: 'suspendedAdmin',
      summary: 'Intento de auto-reactivación',
      createdAt: serverTimestamp(),
    });
    await assertFails(selfReactivate.commit());
  });

  it('S2-02: administrador delegado sin cuenta en /users o sin email verificado no tiene privilegios', async () => {
    const orphanDb = dbOf(authCtx('orphanAdmin', 'orphan_mod@autosubastas.es'));
    await assertFails(getDoc(doc(orphanDb, 'users', 'seller1')));

    const unverifiedDelegatedDb = dbOf(authCtx('delegatedAdmin', 'mod@autosubastas.es', false));
    await assertFails(getDoc(doc(unverifiedDelegatedDb, 'users', 'seller1')));
  });

  it('S2-03: propietario suspende a administrador delegado y este pierde inmediatamente el acceso', async () => {
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));
    const delegatedDb = dbOf(authCtx('delegatedAdmin', 'mod@autosubastas.es'));

    // Antes de la suspensión, el delegado activo puede leer cuentas para moderación
    await assertSucceeds(getDoc(doc(delegatedDb, 'users', 'seller1')));

    // Propietario suspende al delegado con auditoría obligatoria
    const suspBatch = writeBatch(ownerDb);
    suspBatch.update(doc(ownerDb, 'users', 'delegatedAdmin'), {
      status: 'suspended',
      suspendedReason: 'Suspensión preventiva por propietario',
      lastAdminAuditLogId: 'log_usr_susp_mod1',
      updatedAt: serverTimestamp(),
    });
    suspBatch.set(doc(ownerDb, 'auditLogs', 'log_usr_susp_mod1'), {
      id: 'log_usr_susp_mod1',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'user_suspended',
      targetType: 'user',
      targetId: 'delegatedAdmin',
      summary: 'Delegado suspendido',
      createdAt: serverTimestamp(),
    });
    await assertSucceeds(suspBatch.commit());

    // Inmediatamente después, el delegado pierde todo acceso administrativo
    await assertFails(getDoc(doc(delegatedDb, 'users', 'seller1')));
    await assertFails(getDoc(doc(delegatedDb, 'auctions', 'lot_active', 'private', 'details')));
  });

  it('S2-04: administrador delegado activo no puede moderar subastas directamente desde cliente (vía backend), pero puede suspender cuentas estándar sin tocar admins ni /admins', async () => {
    const delegatedDb = dbOf(authCtx('delegatedAdmin', 'mod@autosubastas.es'));

    // 1. Aprobación directa de subasta pendiente desde cliente -> DENEGADA (Alternativa B: cerrada a backend)
    const pendingSnap = await getDoc(doc(delegatedDb, 'auctions', 'lot_pending'));
    const pendingData = pendingSnap.data() as Record<string, unknown>;
    const delApproveEndsMs = nowFloorSecMs() + 7 * 86400_000;
    const approveBatch = writeBatch(delegatedDb);
    approveBatch.update(doc(delegatedDb, 'auctions', 'lot_pending'), {
      status: 'active',
      startsAt: serverTimestamp(),
      endsAt: Timestamp.fromMillis(delApproveEndsMs),
      maxEndsAt: Timestamp.fromMillis(delApproveEndsMs + 3600_000),
      updatedAt: serverTimestamp(),
    });
    approveBatch.set(
      doc(delegatedDb, 'auctions', 'lot_pending', 'snapshots', 'approved'),
      makeApprovedSnapshotDoc(pendingData, 'delegatedAdmin', 'Moderador')
    );
    approveBatch.set(doc(delegatedDb, 'auditLogs', 'log_approve_lot_pending'), {
      id: 'log_approve_lot_pending',
      actorId: 'delegatedAdmin',
      actorName: 'Moderador',
      actorRole: 'admin',
      action: 'auction_approve',
      targetType: 'auction',
      targetId: 'lot_pending',
      summary: 'Intento directo de aprobación desde cliente',
      createdAt: serverTimestamp(),
    });
    await assertFails(approveBatch.commit());

    // 2. Suspensión de usuario estándar con auditoría -> PERMITIDO
    const suspUserBatch = writeBatch(delegatedDb);
    suspUserBatch.update(doc(delegatedDb, 'users', 'bidder1'), {
      status: 'suspended',
      suspendedReason: 'Incumplimiento de pujas',
      lastAdminAuditLogId: 'log_usr_susp_b1',
      updatedAt: serverTimestamp(),
    });
    suspUserBatch.set(doc(delegatedDb, 'auditLogs', 'log_usr_susp_b1'), {
      id: 'log_usr_susp_b1',
      actorId: 'delegatedAdmin',
      actorName: 'Moderador',
      actorRole: 'admin',
      action: 'user_suspended',
      targetType: 'user',
      targetId: 'bidder1',
      summary: 'Suspensión de pujador estándar',
      createdAt: serverTimestamp(),
    });
    await assertSucceeds(suspUserBatch.commit());

    // 3. Delegado intenta suspender a otro administrador delegado -> DENEGADO
    const suspPeerBatch = writeBatch(delegatedDb);
    suspPeerBatch.update(doc(delegatedDb, 'users', 'delegatedAdmin2'), {
      status: 'suspended',
      suspendedReason: 'Intento entre pares',
      lastAdminAuditLogId: 'log_usr_susp_peer',
      updatedAt: serverTimestamp(),
    });
    suspPeerBatch.set(doc(delegatedDb, 'auditLogs', 'log_usr_susp_peer'), {
      id: 'log_usr_susp_peer',
      actorId: 'delegatedAdmin',
      actorName: 'Moderador',
      actorRole: 'admin',
      action: 'user_suspended',
      targetType: 'user',
      targetId: 'delegatedAdmin2',
      summary: 'Intento de suspender a otro delegado',
      createdAt: serverTimestamp(),
    });
    await assertFails(suspPeerBatch.commit());

    // 4. Delegado intenta conceder rol admin -> DENEGADO
    const grantBatch = writeBatch(delegatedDb);
    grantBatch.set(doc(delegatedDb, 'admins', 'bidder2'), {
      uid: 'bidder2',
      email: 'bidder2@autosubastas.es',
      grantedBy: 'delegatedAdmin',
      auditLogId: 'log_adm_grant_illegal',
      createdAt: serverTimestamp(),
    });
    grantBatch.set(doc(delegatedDb, 'auditLogs', 'log_adm_grant_illegal'), {
      id: 'log_adm_grant_illegal',
      actorId: 'delegatedAdmin',
      actorName: 'Moderador',
      actorRole: 'admin',
      action: 'admin_granted',
      targetType: 'admin',
      targetId: 'bidder2',
      summary: 'Intento ilegal',
      createdAt: serverTimestamp(),
    });
    await assertFails(grantBatch.commit());
  });

  it('S2-05: /platformSettings/config solo puede ser modificado por el propietario (delegado recibe PERMISSION_DENIED)', async () => {
    const delegatedDb = dbOf(authCtx('delegatedAdmin', 'mod@autosubastas.es'));
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));

    // Delegado intenta desactivar requireAdminApproval y alterar anti-sniping/comisiones -> DENEGADO
    const delCfgBatch = writeBatch(delegatedDb);
    delCfgBatch.set(
      doc(delegatedDb, 'platformSettings', 'config'),
      makePlatformSettings({
        requireAdminApproval: false,
        antiSnipingWindowSeconds: 0,
        commissionsEnabled: true,
        proAccountsEnabled: true,
        lastAuditLogId: 'log_cfg_del_1',
        updatedBy: 'delegatedAdmin',
        updatedAt: serverTimestamp(),
      })
    );
    delCfgBatch.set(doc(delegatedDb, 'auditLogs', 'log_cfg_del_1'), {
      id: 'log_cfg_del_1',
      actorId: 'delegatedAdmin',
      actorName: 'Moderador',
      actorRole: 'admin',
      action: 'settings_updated',
      targetType: 'platformSettings',
      targetId: 'config',
      summary: 'Intento de modificar configuración por delegado',
      createdAt: serverTimestamp(),
    });
    await assertFails(delCfgBatch.commit());

    // Propietario intenta actualizar configuración SIN registro de auditoría -> DENEGADO
    await assertFails(
      setDoc(
        doc(ownerDb, 'platformSettings', 'config'),
        makePlatformSettings({
          antiSnipingWindowSeconds: 180,
          lastAuditLogId: 'log_cfg_missing_1',
          updatedBy: 'ownerAdmin',
          updatedAt: serverTimestamp(),
        })
      )
    );

    // Propietario actualiza configuración CON registro de auditoría vinculado -> PERMITIDO
    const ownerCfgBatch = writeBatch(ownerDb);
    ownerCfgBatch.set(
      doc(ownerDb, 'platformSettings', 'config'),
      makePlatformSettings({
        antiSnipingWindowSeconds: 180,
        antiSnipingExtensionSeconds: 150,
        lastAuditLogId: 'log_cfg_owner_1',
        updatedBy: 'ownerAdmin',
        updatedAt: serverTimestamp(),
      })
    );
    ownerCfgBatch.set(doc(ownerDb, 'auditLogs', 'log_cfg_owner_1'), {
      id: 'log_cfg_owner_1',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'settings_updated',
      targetType: 'platformSettings',
      targetId: 'config',
      summary: 'Actualización legítima de anti-sniping por propietario',
      createdAt: serverTimestamp(),
    });
    await assertSucceeds(ownerCfgBatch.commit());
  });
});

describe('3. Registros de Auditoría Obligatorios y Bidireccionales (Segunda Auditoría #3)', () => {
  it('S2-06: registro de usuario exige /auditLogs/log_reg_{uid} atómico', async () => {
    const newUserDb = dbOf(authCtx('newUser1', 'new1@autosubastas.es'));

    // Sin auditoría -> DENEGADO
    await assertFails(
      setDoc(doc(newUserDb, 'users', 'newUser1'), {
        uid: 'newUser1',
        email: 'new1@autosubastas.es',
        displayName: 'Nuevo Usuario',
        role: 'user',
        accountType: 'standard',
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Con auditoría vinculada -> PERMITIDO
    const validReg = writeBatch(newUserDb);
    validReg.set(doc(newUserDb, 'users', 'newUser1'), {
      uid: 'newUser1',
      email: 'new1@autosubastas.es',
      displayName: 'Nuevo Usuario',
      role: 'user',
      accountType: 'standard',
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    validReg.set(doc(newUserDb, 'auditLogs', 'log_reg_newUser1'), {
      id: 'log_reg_newUser1',
      actorId: 'newUser1',
      actorName: 'Nuevo Usuario',
      actorRole: 'user',
      action: 'user_registered',
      targetType: 'user',
      targetId: 'newUser1',
      summary: 'Alta verificada',
      createdAt: serverTimestamp(),
    });
    await assertSucceeds(validReg.commit());
  });

  it('S2-07: publicación directa de subasta y /auditLogs/log_sub_* están cerradas desde cliente (Alternativa B)', async () => {
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));
    const endsAt = Timestamp.fromMillis(nowFloorSecMs() + 7 * 86400_000);

    // Sin auditoría -> DENEGADO
    const noLogBatch = writeBatch(sellerDb);
    noLogBatch.set(
      doc(sellerDb, 'auctions', 'lot_no_log'),
      makeAuctionDoc('lot_no_log', 'seller1', {
        status: 'pending_review',
        hasReserve: false,
        sellerDeclarationAccepted: true,
        sellerDeclarationUserId: 'seller1',
        sellerDeclarationAt: serverTimestamp(),
        startsAt: serverTimestamp(),
        endsAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    noLogBatch.set(
      doc(sellerDb, 'auctions', 'lot_no_log', 'private', 'details'),
      makePrivateDetailsDoc('lot_no_log', 'seller1', 0, {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(noLogBatch.commit());

    // Incluso con auditoría vinculada -> DENEGADO desde cliente (operación trasladada a backend)
    const okBatch = writeBatch(sellerDb);
    okBatch.set(
      doc(sellerDb, 'auctions', 'lot_with_log'),
      makeAuctionDoc('lot_with_log', 'seller1', {
        status: 'pending_review',
        hasReserve: false,
        sellerDeclarationAccepted: true,
        sellerDeclarationUserId: 'seller1',
        sellerDeclarationAt: serverTimestamp(),
        startsAt: serverTimestamp(),
        endsAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    okBatch.set(
      doc(sellerDb, 'auctions', 'lot_with_log', 'private', 'details'),
      makePrivateDetailsDoc('lot_with_log', 'seller1', 0, {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    okBatch.set(doc(sellerDb, 'auditLogs', 'log_sub_lot_with_log'), {
      id: 'log_sub_lot_with_log',
      actorId: 'seller1',
      actorName: 'Vendedor',
      actorRole: 'user',
      action: 'auction_submitted',
      targetType: 'auction',
      targetId: 'lot_with_log',
      summary: 'Intento directo de publicación desde cliente',
      createdAt: serverTimestamp(),
    });
    await assertFails(okBatch.commit());
  });

  it('S2-08: puja sin registro de auditoría es DENEGADA; con log_bid_{bidId} es PERMITIDA', async () => {
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    const lotSnap = await getDoc(doc(bidderDb, 'auctions', 'lot_active'));
    const endsAt = lotSnap.data()!.endsAt as Timestamp;

    // Sin auditoría -> DENEGADO
    const noLogBid = writeBatch(bidderDb);
    noLogBid.set(doc(bidderDb, 'auctions', 'lot_active', 'bids', 'bid_nolog'), {
      id: 'bid_nolog',
      auctionId: 'lot_active',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 21000,
      createdAt: serverTimestamp(),
    });
    noLogBid.update(doc(bidderDb, 'auctions', 'lot_active'), {
      currentBid: 21000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_nolog',
      reserveMet: false,
      endsAt,
      updatedAt: serverTimestamp(),
    });
    await assertFails(noLogBid.commit());

    // Con auditoría vinculada -> PERMITIDO
    const okBid = writeBatch(bidderDb);
    okBid.set(doc(bidderDb, 'auctions', 'lot_active', 'bids', 'bid_withlog'), {
      id: 'bid_withlog',
      auctionId: 'lot_active',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 21000,
      createdAt: serverTimestamp(),
    });
    okBid.update(doc(bidderDb, 'auctions', 'lot_active'), {
      currentBid: 21000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_withlog',
      reserveMet: false,
      endsAt,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(okBid, bidderDb, {
      bidId: 'bid_withlog',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_active',
      amount: 21000,
    });
    await assertSucceeds(okBid.commit());
  });

  it('S2-09: aprobación, rechazo, cancelación y gestión de admins exigen auditoría y bloquean registros administrativos fabricados', async () => {
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));

    // 1. Aprobación SIN registro de auditoría -> DENEGADO
    const noAuditEndsMs = nowFloorSecMs() + 7 * 86400_000;
    await assertFails(
      updateDoc(doc(ownerDb, 'auctions', 'lot_pending'), {
        status: 'active',
        startsAt: serverTimestamp(),
        endsAt: Timestamp.fromMillis(noAuditEndsMs),
        maxEndsAt: Timestamp.fromMillis(noAuditEndsMs + 3600_000),
        updatedAt: serverTimestamp(),
      })
    );

    // 2. Registro administrativo fabricado sin operación real (aprobación falsa) -> DENEGADO
    await assertFails(
      setDoc(doc(ownerDb, 'auditLogs', 'log_approve_lot_pending'), {
        id: 'log_approve_lot_pending',
        actorId: 'ownerAdmin',
        actorName: 'Propietario',
        actorRole: 'admin',
        action: 'auction_approve',
        targetType: 'auction',
        targetId: 'lot_pending',
        summary: 'Aprobación inexistente',
        createdAt: serverTimestamp(),
      })
    );

    // 3. Registro de configuración fabricado sin actualizar /platformSettings/config -> DENEGADO
    await assertFails(
      setDoc(doc(ownerDb, 'auditLogs', 'log_cfg_fake_1'), {
        id: 'log_cfg_fake_1',
        actorId: 'ownerAdmin',
        actorName: 'Propietario',
        actorRole: 'admin',
        action: 'settings_updated',
        targetType: 'platformSettings',
        targetId: 'config',
        summary: 'Cambio de configuración que no ocurrió',
        createdAt: serverTimestamp(),
      })
    );

    // 4. Cancelación directa desde cliente (incluso con registro vinculado por propietario) -> DENEGADA (Alternativa B)
    const cancelBatch = writeBatch(ownerDb);
    cancelBatch.update(doc(ownerDb, 'auctions', 'lot_active'), {
      status: 'cancelled',
      cancelReason: 'Incidencia verificada en documentación',
      updatedAt: serverTimestamp(),
    });
    cancelBatch.set(doc(ownerDb, 'auditLogs', 'log_cancel_lot_active'), {
      id: 'log_cancel_lot_active',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'auction_cancel',
      targetType: 'auction',
      targetId: 'lot_active',
      summary: 'Intento directo de cancelación desde cliente',
      createdAt: serverTimestamp(),
    });
    await assertFails(cancelBatch.commit());

    // 5. Concesión de admin SIN auditoría -> DENEGADO
    await assertFails(
      setDoc(doc(ownerDb, 'admins', 'bidder1'), {
        uid: 'bidder1',
        email: 'bidder1@autosubastas.es',
        grantedBy: 'ownerAdmin',
        auditLogId: 'log_adm_grant_missing',
        createdAt: serverTimestamp(),
      })
    );

    // 6. Concesión y revocación de admin CON auditoría vinculada -> PERMITIDO
    const grantBatch = writeBatch(ownerDb);
    grantBatch.set(doc(ownerDb, 'admins', 'bidder1'), {
      uid: 'bidder1',
      email: 'bidder1@autosubastas.es',
      grantedBy: 'ownerAdmin',
      auditLogId: 'log_adm_grant_b1',
      createdAt: serverTimestamp(),
    });
    grantBatch.set(doc(ownerDb, 'auditLogs', 'log_adm_grant_b1'), {
      id: 'log_adm_grant_b1',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'admin_granted',
      targetType: 'admin',
      targetId: 'bidder1',
      summary: 'Permisos delegados concedidos',
      createdAt: serverTimestamp(),
    });
    await assertSucceeds(grantBatch.commit());

    // Revocación SIN auditoría -> DENEGADO
    await assertFails(deleteDoc(doc(ownerDb, 'admins', 'bidder1')));

    // Revocación CON auditoría determinista rev_{auditLogId} -> PERMITIDO
    const revokeBatch = writeBatch(ownerDb);
    revokeBatch.delete(doc(ownerDb, 'admins', 'bidder1'));
    revokeBatch.set(doc(ownerDb, 'auditLogs', 'rev_log_adm_grant_b1'), {
      id: 'rev_log_adm_grant_b1',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'admin_revoked',
      targetType: 'admin',
      targetId: 'bidder1',
      summary: 'Permisos delegados revocados',
      createdAt: serverTimestamp(),
    });
    await assertSucceeds(revokeBatch.commit());
  });
});

describe('4. Reserva, Anti-Sniping, Índices, Notificaciones y Arrays', () => {
  it('AUD-01: calcula y verifica reserveMet automáticamente y bloquea falseo por cliente o admin', async () => {
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));
    const lotSnap = await getDoc(doc(bidderDb, 'auctions', 'lot_active'));
    const endsAt = lotSnap.data()!.endsAt as Timestamp;

    // 1. Puja de 21.000 € (< reserva 25.000 €) intentando falsear reserveMet: true -> DENEGADO
    const spoofTrue = writeBatch(bidderDb);
    spoofTrue.set(doc(bidderDb, 'auctions', 'lot_active', 'bids', 'bid_spoof_true'), {
      id: 'bid_spoof_true',
      auctionId: 'lot_active',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 21000,
      createdAt: serverTimestamp(),
    });
    spoofTrue.update(doc(bidderDb, 'auctions', 'lot_active'), {
      currentBid: 21000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_spoof_true',
      reserveMet: true,
      endsAt,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(spoofTrue, bidderDb, {
      bidId: 'bid_spoof_true',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_active',
      amount: 21000,
    });
    await assertFails(spoofTrue.commit());

    // 2. Puja de 26.000 € (>= reserva 25.000 €) intentando falsear reserveMet: false -> DENEGADO
    const spoofFalse = writeBatch(bidderDb);
    spoofFalse.set(doc(bidderDb, 'auctions', 'lot_active', 'bids', 'bid_spoof_false'), {
      id: 'bid_spoof_false',
      auctionId: 'lot_active',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 26000,
      createdAt: serverTimestamp(),
    });
    spoofFalse.update(doc(bidderDb, 'auctions', 'lot_active'), {
      currentBid: 26000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_spoof_false',
      reserveMet: false,
      endsAt,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(spoofFalse, bidderDb, {
      bidId: 'bid_spoof_false',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_active',
      amount: 26000,
    });
    await assertFails(spoofFalse.commit());

    // 3. Admin intentando alterar manualmente reserveMet: true -> DENEGADO
    await assertFails(
      updateDoc(doc(ownerDb, 'auctions', 'lot_active'), {
        reserveMet: true,
        updatedAt: serverTimestamp(),
      })
    );

    // 4. Puja legítima de 26.000 € con reserveMet: true + auditoría -> PERMITIDO
    const validReserveBid = writeBatch(bidderDb);
    validReserveBid.set(doc(bidderDb, 'auctions', 'lot_active', 'bids', 'bid_hits_reserve'), {
      id: 'bid_hits_reserve',
      auctionId: 'lot_active',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 26000,
      createdAt: serverTimestamp(),
    });
    validReserveBid.update(doc(bidderDb, 'auctions', 'lot_active'), {
      currentBid: 26000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_hits_reserve',
      reserveMet: true,
      endsAt,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(validReserveBid, bidderDb, {
      bidId: 'bid_hits_reserve',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_active',
      amount: 26000,
    });
    await assertSucceeds(validReserveBid.commit());
  });

  it('AUD-02: aplica anti-sniping solo dentro de la ventana y por los segundos exactos configurados', async () => {
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    const lotSnap = await getDoc(doc(bidderDb, 'auctions', 'lot_active'));
    const farEndsAt = lotSnap.data()!.endsAt as Timestamp;

    const badEarlyExtend = writeBatch(bidderDb);
    badEarlyExtend.set(doc(bidderDb, 'auctions', 'lot_active', 'bids', 'bid_bad_ext'), {
      id: 'bid_bad_ext',
      auctionId: 'lot_active',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 20500,
      createdAt: serverTimestamp(),
    });
    badEarlyExtend.update(doc(bidderDb, 'auctions', 'lot_active'), {
      currentBid: 20500,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_bad_ext',
      reserveMet: false,
      endsAt: Timestamp.fromMillis(farEndsAt.toMillis() + 120_000),
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(badEarlyExtend, bidderDb, {
      bidId: 'bid_bad_ext',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_active',
      amount: 20500,
    });
    await assertFails(badEarlyExtend.commit());

    const soonEndsAt = Timestamp.fromMillis(nowFloorSecMs() + 60_000);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      await setDoc(
        doc(db, 'auctions', 'lot_sniping'),
        makeAuctionDoc('lot_sniping', 'seller1', { endsAt: soonEndsAt })
      );
      await setDoc(
        doc(db, 'auctions', 'lot_sniping', 'private', 'details'),
        makePrivateDetailsDoc('lot_sniping', 'seller1', 25000)
      );
    });

    const wrongExt = writeBatch(bidderDb);
    wrongExt.set(doc(bidderDb, 'auctions', 'lot_sniping', 'bids', 'bid_wrong_ext'), {
      id: 'bid_wrong_ext',
      auctionId: 'lot_sniping',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 20500,
      createdAt: serverTimestamp(),
    });
    wrongExt.update(doc(bidderDb, 'auctions', 'lot_sniping'), {
      currentBid: 20500,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_wrong_ext',
      reserveMet: false,
      endsAt: Timestamp.fromMillis(soonEndsAt.toMillis() + 60_000),
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(wrongExt, bidderDb, {
      bidId: 'bid_wrong_ext',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_sniping',
      amount: 20500,
    });
    await assertFails(wrongExt.commit());

    const exactExt = writeBatch(bidderDb);
    exactExt.set(doc(bidderDb, 'auctions', 'lot_sniping', 'bids', 'bid_exact_ext'), {
      id: 'bid_exact_ext',
      auctionId: 'lot_sniping',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 20500,
      createdAt: serverTimestamp(),
    });
    exactExt.update(doc(bidderDb, 'auctions', 'lot_sniping'), {
      currentBid: 20500,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_exact_ext',
      reserveMet: false,
      endsAt: Timestamp.fromMillis(soonEndsAt.toMillis() + 120_000),
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(exactExt, bidderDb, {
      bidId: 'bid_exact_ext',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_sniping',
      amount: 20500,
    });
    await assertSucceeds(exactExt.commit());
  });

  it('AUD-03 y AUD-04: valida /userBids exacto y notificaciones outbid solo al líder previo real', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      await updateDoc(doc(db, 'auctions', 'lot_active'), {
        currentBid: 21000,
        bidCount: 1,
        highestBidderId: 'bidder1',
        highestBidderName: 'Pujador 1',
        lastBidId: 'bid_prev_1',
      });
    });

    const bidder2Db = dbOf(authCtx('bidder2', 'bidder2@autosubastas.es'));
    const lotSnap = await getDoc(doc(bidder2Db, 'auctions', 'lot_active'));
    const lot = lotSnap.data()!;

    // /userBids falsificado (importe distinto) -> DENEGADO
    const forgedIndex = writeBatch(bidder2Db);
    forgedIndex.set(doc(bidder2Db, 'auctions', 'lot_active', 'bids', 'bid_idx_bad'), {
      id: 'bid_idx_bad',
      auctionId: 'lot_active',
      bidderId: 'bidder2',
      bidderName: 'Pujador 2',
      amount: 22000,
      createdAt: serverTimestamp(),
    });
    forgedIndex.update(doc(bidder2Db, 'auctions', 'lot_active'), {
      currentBid: 22000,
      bidCount: 2,
      highestBidderId: 'bidder2',
      highestBidderName: 'Pujador 2',
      lastBidId: 'bid_idx_bad',
      reserveMet: false,
      endsAt: lot.endsAt,
      updatedAt: serverTimestamp(),
    });
    forgedIndex.set(doc(bidder2Db, 'userBids', 'bid_idx_bad'), {
      id: 'bid_idx_bad',
      userId: 'bidder2',
      auctionId: 'lot_active',
      auctionSlug: lot.slug,
      auctionTitle: lot.title,
      coverImage: lot.coverImage,
      amount: 99999,
      createdAt: serverTimestamp(),
    });
    addBidAuditLog(forgedIndex, bidder2Db, {
      bidId: 'bid_idx_bad',
      bidderId: 'bidder2',
      bidderName: 'Pujador 2',
      auctionId: 'lot_active',
      amount: 22000,
    });
    await assertFails(forgedIndex.commit());

    // Flujo completo válido: puja + userBids + notificación outbid a bidder1 + auditLog -> PERMITIDO
    const validFullBid = writeBatch(bidder2Db);
    validFullBid.set(doc(bidder2Db, 'auctions', 'lot_active', 'bids', 'bid_full_ok'), {
      id: 'bid_full_ok',
      auctionId: 'lot_active',
      bidderId: 'bidder2',
      bidderName: 'Pujador 2',
      amount: 22000,
      createdAt: serverTimestamp(),
    });
    validFullBid.update(doc(bidder2Db, 'auctions', 'lot_active'), {
      currentBid: 22000,
      bidCount: 2,
      highestBidderId: 'bidder2',
      highestBidderName: 'Pujador 2',
      lastBidId: 'bid_full_ok',
      reserveMet: false,
      endsAt: lot.endsAt,
      updatedAt: serverTimestamp(),
    });
    validFullBid.set(doc(bidder2Db, 'userBids', 'bid_full_ok'), {
      id: 'bid_full_ok',
      userId: 'bidder2',
      auctionId: 'lot_active',
      auctionSlug: lot.slug,
      auctionTitle: lot.title,
      coverImage: lot.coverImage,
      amount: 22000,
      createdAt: serverTimestamp(),
    });
    validFullBid.set(doc(bidder2Db, 'users', 'bidder1', 'notifications', 'outbid_bid_full_ok'), {
      id: 'outbid_bid_full_ok',
      userId: 'bidder1',
      type: 'outbid',
      title: 'Han superado tu puja',
      message: 'Nueva puja máxima de 22.000 €.',
      auctionId: 'lot_active',
      read: false,
      createdAt: serverTimestamp(),
    });
    addBidAuditLog(validFullBid, bidder2Db, {
      bidId: 'bid_full_ok',
      bidderId: 'bidder2',
      bidderName: 'Pujador 2',
      auctionId: 'lot_active',
      amount: 22000,
    });
    await assertSucceeds(validFullBid.commit());
  });

  it('AUD-05: valida todos los elementos de highlights y galleryImages (no solo el índice 0)', async () => {
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));
    const endsAt = Timestamp.fromMillis(nowFloorSecMs() + 7 * 86400_000);

    const badGalleryBatch = writeBatch(sellerDb);
    badGalleryBatch.set(
      doc(sellerDb, 'auctions', 'lot_bad_gallery'),
      makeAuctionDoc('lot_bad_gallery', 'seller1', {
        status: 'pending_review',
        hasReserve: false,
        galleryImages: [SAMPLE_IMAGE_URL, 'javascript:alert(1)'],
        startsAt: serverTimestamp(),
        endsAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    badGalleryBatch.set(
      doc(sellerDb, 'auctions', 'lot_bad_gallery', 'private', 'details'),
      makePrivateDetailsDoc('lot_bad_gallery', 'seller1', 0, {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    badGalleryBatch.set(doc(sellerDb, 'auditLogs', 'log_sub_lot_bad_gallery'), {
      id: 'log_sub_lot_bad_gallery',
      actorId: 'seller1',
      actorName: 'Vendedor',
      actorRole: 'user',
      action: 'auction_submitted',
      targetType: 'auction',
      targetId: 'lot_bad_gallery',
      summary: 'Intento con URL maliciosa',
      createdAt: serverTimestamp(),
    });
    await assertFails(badGalleryBatch.commit());
  });
});

describe('5. Protección de Fotografías y Validación MIME-to-DataURL (Segunda Auditoría #4 y #5 + Congelación)', () => {
  it('S2-10: permite crear fotografías solo en borrador (nuevo o draft), y la DENIEGA en pending_review (congelado), active, ended_sold, rejected y cancelled', async () => {
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));
    const anonDb = dbOf(testEnv.unauthenticatedContext());

    // 1. Antes de existir el documento de subasta (nuevo borrador) -> PERMITIDO
    await assertSucceeds(
      setDoc(doc(sellerDb, 'auctionMedia', 'media_draft_1'), {
        id: 'media_draft_1',
        ownerId: 'seller1',
        auctionId: 'lot_future_draft_123',
        dataUrl: SAMPLE_JPEG_DATA_URL,
        mimeType: 'image/jpeg',
        createdAt: serverTimestamp(),
      })
    );
    // Visitante NO puede leer fotografía de borrador -> DENEGADO
    await assertFails(getDoc(doc(anonDb, 'auctionMedia', 'media_draft_1')));

    // 2. Subasta en estado draft existente del vendedor -> PERMITIDO
    await assertSucceeds(
      setDoc(doc(sellerDb, 'auctionMedia', 'media_draft_existing'), {
        id: 'media_draft_existing',
        ownerId: 'seller1',
        auctionId: 'lot_draft',
        dataUrl: SAMPLE_JPEG_DATA_URL,
        mimeType: 'image/jpeg',
        createdAt: serverTimestamp(),
      })
    );

    // 3. Subasta en estado pending_review (congelado al enviar a revisión) -> DENEGADO
    await assertFails(
      setDoc(doc(sellerDb, 'auctionMedia', 'media_pending_denied'), {
        id: 'media_pending_denied',
        ownerId: 'seller1',
        auctionId: 'lot_pending',
        dataUrl: SAMPLE_JPEG_DATA_URL,
        mimeType: 'image/jpeg',
        createdAt: serverTimestamp(),
      })
    );

    // 4. Subasta en estado active -> DENEGADO
    await assertFails(
      setDoc(doc(sellerDb, 'auctionMedia', 'media_active_denied'), {
        id: 'media_active_denied',
        ownerId: 'seller1',
        auctionId: 'lot_active',
        dataUrl: SAMPLE_JPEG_DATA_URL,
        mimeType: 'image/jpeg',
        createdAt: serverTimestamp(),
      })
    );

    // 5. Subasta finalizada (ended_sold), rechazada (rejected) y cancelada (cancelled) -> DENEGADO
    for (const [id, targetAuction] of [
      ['media_sold_denied', 'lot_sold'],
      ['media_rej_denied', 'lot_rejected'],
      ['media_can_denied', 'lot_cancelled'],
    ]) {
      await assertFails(
        setDoc(doc(sellerDb, 'auctionMedia', id), {
          id,
          ownerId: 'seller1',
          auctionId: targetAuction,
          dataUrl: SAMPLE_JPEG_DATA_URL,
          mimeType: 'image/jpeg',
          createdAt: serverTimestamp(),
        })
      );
    }

    // 6. Fotografía ya asociada a subasta activa SÍ es legible públicamente e inmutable
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      await setDoc(doc(db, 'auctionMedia', 'media_published_1'), {
        id: 'media_published_1',
        ownerId: 'seller1',
        auctionId: 'lot_active',
        dataUrl: SAMPLE_JPEG_DATA_URL,
        mimeType: 'image/jpeg',
        createdAt: Timestamp.fromMillis(nowFloorSecMs() - 10_000),
      });
    });
    await assertSucceeds(getDoc(doc(anonDb, 'auctionMedia', 'media_published_1')));
    await assertFails(
      updateDoc(doc(sellerDb, 'auctionMedia', 'media_published_1'), {
        dataUrl: SAMPLE_PNG_DATA_URL,
      })
    );
    await assertFails(deleteDoc(doc(sellerDb, 'auctionMedia', 'media_published_1')));
  });

  it('S2-11: valida correspondencia exacta entre prefijo dataUrl y mimeType (JPEG, PNG y WebP)', async () => {
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));

    // Combinaciones incompatibles -> DENEGADO
    await assertFails(
      setDoc(doc(sellerDb, 'auctionMedia', 'media_mismatch_1'), {
        id: 'media_mismatch_1',
        ownerId: 'seller1',
        auctionId: 'lot_draft',
        dataUrl: SAMPLE_JPEG_DATA_URL,
        mimeType: 'image/png',
        createdAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(sellerDb, 'auctionMedia', 'media_mismatch_2'), {
        id: 'media_mismatch_2',
        ownerId: 'seller1',
        auctionId: 'lot_draft',
        dataUrl: SAMPLE_PNG_DATA_URL,
        mimeType: 'image/webp',
        createdAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(sellerDb, 'auctionMedia', 'media_mismatch_3'), {
        id: 'media_mismatch_3',
        ownerId: 'seller1',
        auctionId: 'lot_draft',
        dataUrl: SAMPLE_WEBP_DATA_URL,
        mimeType: 'image/jpeg',
        createdAt: serverTimestamp(),
      })
    );

    // Tres combinaciones válidas (JPEG, PNG y WebP) en borrador -> PERMITIDO
    await assertSucceeds(
      setDoc(doc(sellerDb, 'auctionMedia', 'media_ok_jpeg'), {
        id: 'media_ok_jpeg',
        ownerId: 'seller1',
        auctionId: 'lot_draft',
        dataUrl: SAMPLE_JPEG_DATA_URL,
        mimeType: 'image/jpeg',
        createdAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      setDoc(doc(sellerDb, 'auctionMedia', 'media_ok_png'), {
        id: 'media_ok_png',
        ownerId: 'seller1',
        auctionId: 'lot_draft',
        dataUrl: SAMPLE_PNG_DATA_URL,
        mimeType: 'image/png',
        createdAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      setDoc(doc(sellerDb, 'auctionMedia', 'media_ok_webp'), {
        id: 'media_ok_webp',
        ownerId: 'seller1',
        auctionId: 'lot_draft',
        dataUrl: SAMPLE_WEBP_DATA_URL,
        mimeType: 'image/webp',
        createdAt: serverTimestamp(),
      })
    );
  });

  it('AUD3-01: permite borrar fotografías únicamente al propietario en estado draft o antes de crear la subasta (denegado a terceros y admins)', async () => {
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));
    const otherUserDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    const delegatedDb = dbOf(authCtx('delegatedAdmin', 'mod@autosubastas.es'));
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));

    // 1. Fotografía de subasta todavía inexistente -> vendedor puede crear y borrar; tercero y admin NO pueden borrar
    await assertSucceeds(
      setDoc(doc(sellerDb, 'auctionMedia', 'media_pre_del_1'), {
        id: 'media_pre_del_1',
        ownerId: 'seller1',
        auctionId: 'lot_not_created_yet',
        dataUrl: SAMPLE_JPEG_DATA_URL,
        mimeType: 'image/jpeg',
        createdAt: serverTimestamp(),
      })
    );
    await assertFails(deleteDoc(doc(otherUserDb, 'auctionMedia', 'media_pre_del_1')));
    await assertFails(deleteDoc(doc(delegatedDb, 'auctionMedia', 'media_pre_del_1')));
    await assertFails(deleteDoc(doc(ownerDb, 'auctionMedia', 'media_pre_del_1')));
    await assertSucceeds(deleteDoc(doc(sellerDb, 'auctionMedia', 'media_pre_del_1')));

    // 2. Fotografía en subasta en estado draft -> vendedor propietario puede borrar; admin y tercero NO
    await assertSucceeds(
      setDoc(doc(sellerDb, 'auctionMedia', 'media_draft_del_1'), {
        id: 'media_draft_del_1',
        ownerId: 'seller1',
        auctionId: 'lot_draft',
        dataUrl: SAMPLE_PNG_DATA_URL,
        mimeType: 'image/png',
        createdAt: serverTimestamp(),
      })
    );
    await assertFails(deleteDoc(doc(otherUserDb, 'auctionMedia', 'media_draft_del_1')));
    await assertFails(deleteDoc(doc(delegatedDb, 'auctionMedia', 'media_draft_del_1')));
    await assertFails(deleteDoc(doc(ownerDb, 'auctionMedia', 'media_draft_del_1')));
    await assertSucceeds(deleteDoc(doc(sellerDb, 'auctionMedia', 'media_draft_del_1')));
  });

  it('AUD3-02: prohíbe crear, editar o borrar fotografías en pending_review, active, ended_sold, ended_no_sale, rejected y cancelled tanto para vendedor como para administradores', async () => {
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));
    const delegatedDb = dbOf(authCtx('delegatedAdmin', 'mod@autosubastas.es'));
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));

    const frozenTargets: Array<[string, string]> = [
      ['media_frz_pending', 'lot_pending'],
      ['media_frz_active', 'lot_active'],
      ['media_frz_sold', 'lot_sold'],
      ['media_frz_nosale', 'lot_no_sale'],
      ['media_frz_rejected', 'lot_rejected'],
      ['media_frz_cancelled', 'lot_cancelled'],
    ];

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      const createdAt = Timestamp.fromMillis(nowFloorSecMs() - 120_000);
      for (const [mediaId, auctionId] of frozenTargets) {
        await setDoc(doc(db, 'auctionMedia', mediaId), {
          id: mediaId,
          ownerId: 'seller1',
          auctionId,
          dataUrl: SAMPLE_JPEG_DATA_URL,
          mimeType: 'image/jpeg',
          createdAt,
        });
      }
    });

    for (const [mediaId, auctionId] of frozenTargets) {
      // Borrado DENEGADO para vendedor, administrador delegado y administrador propietario
      await assertFails(deleteDoc(doc(sellerDb, 'auctionMedia', mediaId)));
      await assertFails(deleteDoc(doc(delegatedDb, 'auctionMedia', mediaId)));
      await assertFails(deleteDoc(doc(ownerDb, 'auctionMedia', mediaId)));

      // Edición (update) DENEGADA para todos los roles
      await assertFails(
        updateDoc(doc(sellerDb, 'auctionMedia', mediaId), { dataUrl: SAMPLE_PNG_DATA_URL })
      );
      await assertFails(
        updateDoc(doc(delegatedDb, 'auctionMedia', mediaId), { dataUrl: SAMPLE_PNG_DATA_URL })
      );
      await assertFails(
        updateDoc(doc(ownerDb, 'auctionMedia', mediaId), { dataUrl: SAMPLE_PNG_DATA_URL })
      );

      // Alta de nuevas fotografías DENEGADA en todos los estados congelados/terminales
      await assertFails(
        setDoc(doc(sellerDb, 'auctionMedia', `new_${mediaId}`), {
          id: `new_${mediaId}`,
          ownerId: 'seller1',
          auctionId,
          dataUrl: SAMPLE_JPEG_DATA_URL,
          mimeType: 'image/jpeg',
          createdAt: serverTimestamp(),
        })
      );
      await assertFails(
        setDoc(doc(ownerDb, 'auctionMedia', `adm_${mediaId}`), {
          id: `adm_${mediaId}`,
          ownerId: 'ownerAdmin',
          auctionId,
          dataUrl: SAMPLE_JPEG_DATA_URL,
          mimeType: 'image/jpeg',
          createdAt: serverTimestamp(),
        })
      );
    }
  });
});

describe('6. Cierre de Subastas, Estados Terminales y Concurrencia (Segunda Auditoría #6)', () => {
  it('S2-12: impide cerrar antes de endsAt, impide adjudicar sin pujas o sin reserva, y evita adjudicaciones contradictorias en cierres simultáneos', async () => {
    const bidder1Db = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    const bidder2Db = dbOf(authCtx('bidder2', 'bidder2@autosubastas.es'));
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));

    // 1. Intentar cerrar subasta activa antes de su vencimiento -> DENEGADO
    await assertFails(
      updateDoc(doc(bidder1Db, 'auctions', 'lot_active'), {
        status: 'ended_no_sale',
        reserveMet: false,
        updatedAt: serverTimestamp(),
      })
    );

    const pastEnd = Timestamp.fromMillis(nowFloorSecMs() - 10_000);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      // Subasta vencida sin pujas y sin reserva -> solo puede cerrar como ended_no_sale
      await setDoc(
        doc(db, 'auctions', 'lot_exp_zero'),
        makeAuctionDoc('lot_exp_zero', 'seller1', {
          endsAt: pastEnd,
          hasReserve: false,
          reserveMet: false,
          bidCount: 0,
          currentBid: 0,
        })
      );
      await setDoc(
        doc(db, 'auctions', 'lot_exp_zero', 'private', 'details'),
        makePrivateDetailsDoc('lot_exp_zero', 'seller1', 0)
      );

      // Subasta vencida con puja inferior a la reserva -> solo puede cerrar como ended_no_sale
      await setDoc(
        doc(db, 'auctions', 'lot_exp_no_res'),
        makeAuctionDoc('lot_exp_no_res', 'seller1', {
          endsAt: pastEnd,
          currentBid: 22000,
          bidCount: 2,
          highestBidderId: 'bidder1',
          highestBidderName: 'Pujador 1',
          lastBidId: 'bid_1',
          hasReserve: true,
          reserveMet: false,
        })
      );
      await setDoc(
        doc(db, 'auctions', 'lot_exp_no_res', 'private', 'details'),
        makePrivateDetailsDoc('lot_exp_no_res', 'seller1', 25000)
      );

      // Subasta vencida con puja >= reserva -> solo puede cerrar como ended_sold
      await setDoc(
        doc(db, 'auctions', 'lot_exp_sold'),
        makeAuctionDoc('lot_exp_sold', 'seller1', {
          endsAt: pastEnd,
          currentBid: 27000,
          bidCount: 3,
          highestBidderId: 'bidder2',
          highestBidderName: 'Pujador 2',
          lastBidId: 'bid_2',
          hasReserve: true,
          reserveMet: true,
        })
      );
      await setDoc(
        doc(db, 'auctions', 'lot_exp_sold', 'private', 'details'),
        makePrivateDetailsDoc('lot_exp_sold', 'seller1', 25000)
      );
    });

    // 2. Adjudicar sin pujas -> DENEGADO; cerrar como ended_no_sale -> PERMITIDO
    await assertFails(
      updateDoc(doc(bidder1Db, 'auctions', 'lot_exp_zero'), {
        status: 'ended_sold',
        reserveMet: false,
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      updateDoc(doc(bidder1Db, 'auctions', 'lot_exp_zero'), {
        status: 'ended_no_sale',
        reserveMet: false,
        updatedAt: serverTimestamp(),
      })
    );

    // 3. Adjudicar sin haber alcanzado reserva -> DENEGADO; cerrar como ended_no_sale -> PERMITIDO
    await assertFails(
      updateDoc(doc(bidder1Db, 'auctions', 'lot_exp_no_res'), {
        status: 'ended_sold',
        reserveMet: false,
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      updateDoc(doc(bidder1Db, 'auctions', 'lot_exp_no_res'), {
        status: 'ended_no_sale',
        reserveMet: false,
        updatedAt: serverTimestamp(),
      })
    );

    // 4. Primer usuario cierra la subasta ganada -> PERMITIDO; segundo usuario intentando re-cerrar -> DENEGADO (ya es terminal)
    await assertSucceeds(
      updateDoc(doc(bidder1Db, 'auctions', 'lot_exp_sold'), {
        status: 'ended_sold',
        reserveMet: true,
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(bidder2Db, 'auctions', 'lot_exp_sold'), {
        status: 'ended_no_sale',
        reserveMet: false,
        updatedAt: serverTimestamp(),
      })
    );

    // 5. Intentar reactivar cualquier estado terminal (incluso como propietario) -> DENEGADO
    const reactivateEndsMs = nowFloorSecMs() + 86400_000;
    for (const terminalId of ['lot_exp_sold', 'lot_exp_no_res', 'lot_rejected', 'lot_cancelled']) {
      await assertFails(
        updateDoc(doc(ownerDb, 'auctions', terminalId), {
          status: 'active',
          startsAt: serverTimestamp(),
          endsAt: Timestamp.fromMillis(reactivateEndsMs),
          maxEndsAt: Timestamp.fromMillis(reactivateEndsMs + 3600_000),
          updatedAt: serverTimestamp(),
        })
      );
    }
  });
});

describe('7. Inmutabilidad Completa, Estado del Vehículo, Instantáneas, Versiones y YouTube', () => {
  it('IMM-01: bloquea edición directa de borradores (4a), reserva privada y envío a revisión (4b) desde cliente (Alternativa B)', async () => {
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));
    const endsAt = Timestamp.fromMillis(nowFloorSecMs() + 7 * 86400_000);

    // 1. Edición directa de borrador y /private/details desde cliente -> DENEGADA (vía backend)
    const editDraft = writeBatch(sellerDb);
    editDraft.update(doc(sellerDb, 'auctions', 'lot_draft'), {
      itvStatus: 'caducada',
      mechanicalStatus: 'funciona_con_averias',
      conditionNotes: 'Ligera pérdida en retén de dirección.',
      youtubeVideoId: 'dQw4w9WgXcQ',
      updatedAt: serverTimestamp(),
    });
    editDraft.update(doc(sellerDb, 'auctions', 'lot_draft', 'private', 'details'), {
      reservePrice: 28000,
      updatedAt: serverTimestamp(),
    });
    await assertFails(editDraft.commit());

    // 2. Enviar borrador SIN aceptar la declaración de veracidad -> DENEGADO
    const submitNoDecl = writeBatch(sellerDb);
    submitNoDecl.update(doc(sellerDb, 'auctions', 'lot_draft'), {
      status: 'pending_review',
      sellerDeclarationAccepted: false,
      startsAt: serverTimestamp(),
      endsAt,
      updatedAt: serverTimestamp(),
    });
    submitNoDecl.set(doc(sellerDb, 'auditLogs', 'log_sub_lot_draft'), {
      id: 'log_sub_lot_draft',
      actorId: 'seller1',
      actorName: 'Vendedor',
      actorRole: 'user',
      action: 'auction_submitted',
      targetType: 'auction',
      targetId: 'lot_draft',
      summary: 'Intento sin declaración',
      createdAt: serverTimestamp(),
    });
    await assertFails(submitNoDecl.commit());

    // 3. Enviar borrador directamente desde cliente incluso CON declaración + auditoría -> DENEGADO (vía backend)
    const submitOk = writeBatch(sellerDb);
    submitOk.update(doc(sellerDb, 'auctions', 'lot_draft'), {
      status: 'pending_review',
      sellerDeclarationAccepted: true,
      sellerDeclarationUserId: 'seller1',
      sellerDeclarationAt: serverTimestamp(),
      startsAt: serverTimestamp(),
      endsAt,
      updatedAt: serverTimestamp(),
    });
    submitOk.set(doc(sellerDb, 'auditLogs', 'log_sub_lot_draft'), {
      id: 'log_sub_lot_draft',
      actorId: 'seller1',
      actorName: 'Vendedor',
      actorRole: 'user',
      action: 'auction_submitted',
      targetType: 'auction',
      targetId: 'lot_draft',
      summary: 'Intento directo de envío 4b desde cliente',
      createdAt: serverTimestamp(),
    });
    await assertFails(submitOk.commit());
  });

  it('IMM-02: bloquea cualquier edición del anuncio o reserva una vez congelado en pending_review o aprobado en active (incluso por propietario)', async () => {
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));

    // Vendedor intenta modificar estado mecánico, ITV, vídeo o reserva en pending_review -> DENEGADO
    await assertFails(
      updateDoc(doc(sellerDb, 'auctions', 'lot_pending'), {
        mechanicalStatus: 'averiado',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(sellerDb, 'auctions', 'lot_pending', 'private', 'details'), {
        reservePrice: 35000,
        updatedAt: serverTimestamp(),
      })
    );

    // Propietario intenta alterar silenciosamente descripción, ITV, vídeo o reserva en active -> DENEGADO
    await assertFails(
      updateDoc(doc(ownerDb, 'auctions', 'lot_active'), {
        description: 'Descripción alterada silenciosamente por administrador',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(ownerDb, 'auctions', 'lot_active'), {
        itvStatus: 'sin_itv',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(ownerDb, 'auctions', 'lot_active'), {
        youtubeVideoId: 'dQw4w9WgXcQ',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(ownerDb, 'auctions', 'lot_active', 'private', 'details'), {
        reservePrice: 10000,
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('IMM-03: bloquea aprobación directa y creación de /snapshots/approved desde cliente; las instantáneas emitidas por backend son legibles e inmutables', async () => {
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    const pendingSnap = await getDoc(doc(ownerDb, 'auctions', 'lot_pending'));
    const pendingData = pendingSnap.data() as Record<string, unknown>;
    const snapEndsMs = nowFloorSecMs() + 7 * 86400_000;

    // 1. Aprobación directa con instantánea fiel + auditoría desde cliente -> DENEGADA incluso para propietario (Alternativa B)
    const okSnapBatch = writeBatch(ownerDb);
    okSnapBatch.update(doc(ownerDb, 'auctions', 'lot_pending'), {
      status: 'active',
      startsAt: serverTimestamp(),
      endsAt: Timestamp.fromMillis(snapEndsMs),
      maxEndsAt: Timestamp.fromMillis(snapEndsMs + 3600_000),
      updatedAt: serverTimestamp(),
    });
    okSnapBatch.set(
      doc(ownerDb, 'auctions', 'lot_pending', 'snapshots', 'approved'),
      makeApprovedSnapshotDoc(pendingData, 'ownerAdmin', 'Propietario')
    );
    okSnapBatch.set(doc(ownerDb, 'auditLogs', 'log_approve_lot_pending'), {
      id: 'log_approve_lot_pending',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'auction_approve',
      targetType: 'auction',
      targetId: 'lot_pending',
      summary: 'Intento directo desde cliente',
      createdAt: serverTimestamp(),
    });
    await assertFails(okSnapBatch.commit());

    // 2. Instantánea sembrada por backend en subasta activa: legible públicamente e inmutable (update/delete DENEGADOS)
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      const activeSnap = await getDoc(doc(db, 'auctions', 'lot_active'));
      await setDoc(doc(db, 'auctions', 'lot_active', 'snapshots', 'approved'), {
        ...makeApprovedSnapshotDoc(
          activeSnap.data() as Record<string, unknown>,
          'ownerAdmin',
          'Propietario'
        ),
        approvedAt: Timestamp.fromMillis(nowFloorSecMs() - 60_000),
      });
    });

    await assertSucceeds(getDoc(doc(anonDb, 'auctions', 'lot_active', 'snapshots', 'approved')));
    await assertFails(
      updateDoc(doc(ownerDb, 'auctions', 'lot_active', 'snapshots', 'approved'), {
        title: 'Intento de alteración posterior',
      })
    );
    await assertFails(deleteDoc(doc(ownerDb, 'auctions', 'lot_active', 'snapshots', 'approved')));
  });

  it('IMM-04 y IMM-05: bloquea creación directa desde cliente tanto de YouTube IDs maliciosos como de nuevas versiones v2 (trasladado a backend)', async () => {
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));
    const endsAt = Timestamp.fromMillis(nowFloorSecMs() + 7 * 86400_000);

    // 1. YouTube ID con HTML / iframe -> DENEGADO
    const badYoutube = writeBatch(sellerDb);
    badYoutube.set(
      doc(sellerDb, 'auctions', 'lot_bad_yt'),
      makeAuctionDoc('lot_bad_yt', 'seller1', {
        status: 'draft',
        hasReserve: false,
        youtubeVideoId: '<iframe src="x">',
        sellerDeclarationAccepted: false,
        sellerDeclarationUserId: '',
        startsAt: serverTimestamp(),
        endsAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    badYoutube.set(
      doc(sellerDb, 'auctions', 'lot_bad_yt', 'private', 'details'),
      makePrivateDetailsDoc('lot_bad_yt', 'seller1', 0, {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(badYoutube.commit());

    // 2. Nueva versión v2 basada en lot_rejected desde cliente -> DENEGADO (debe crearse vía backend)
    const resubmitBatch = writeBatch(sellerDb);
    resubmitBatch.set(
      doc(sellerDb, 'auctions', 'lot_rejected_v2'),
      makeAuctionDoc('lot_rejected_v2', 'seller1', {
        status: 'pending_review',
        hasReserve: false,
        version: 2,
        previousVersionId: 'lot_rejected',
        youtubeVideoId: 'dQw4w9WgXcQ',
        sellerDeclarationAccepted: true,
        sellerDeclarationUserId: 'seller1',
        sellerDeclarationAt: serverTimestamp(),
        startsAt: serverTimestamp(),
        endsAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    resubmitBatch.set(
      doc(sellerDb, 'auctions', 'lot_rejected_v2', 'private', 'details'),
      makePrivateDetailsDoc('lot_rejected_v2', 'seller1', 0, {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    resubmitBatch.set(doc(sellerDb, 'auditLogs', 'log_sub_lot_rejected_v2'), {
      id: 'log_sub_lot_rejected_v2',
      actorId: 'seller1',
      actorName: 'Vendedor',
      actorRole: 'user',
      action: 'auction_submitted',
      targetType: 'auction',
      targetId: 'lot_rejected_v2',
      summary: 'Intento directo v2 desde cliente',
      createdAt: serverTimestamp(),
    });
    await assertFails(resubmitBatch.commit());
  });
});

describe('8. Separación Real de Entornos y Bloqueo Absoluto de /demoAuctions en Producción (Cuarta Auditoría)', () => {
  function makeValidDemoDoc(demoId: string): Record<string, unknown> {
    const now = Timestamp.fromMillis(nowFloorSecMs());
    const endsAt = Timestamp.fromMillis(nowFloorSecMs() + 3 * 86400_000);
    return {
      id: demoId,
      slug: makeValidSlug('demo-porsche-911', demoId),
      title: '1973 Porsche 911 Carrera 2.7 RS (Demo)',
      make: 'Porsche',
      model: '911 Carrera RS',
      year: 1973,
      mileageKm: 68400,
      category: 'coleccion',
      fuel: 'Gasolina',
      transmission: 'Manual 5 vel.',
      powerHp: 210,
      exteriorColor: 'Blanco Grand Prix',
      location: 'Madrid',
      province: 'Madrid',
      description: 'Vehículo de demostración aislado para entorno de desarrollo y pruebas.',
      coverImage: '/src/assets/images/hero_porsche_911_classic_1797548452293.jpg',
      itvStatus: 'en_vigor',
      mechanicalStatus: 'funciona_correctamente',
      engineStartStatus: 'arranca',
      drivableStatus: 'se_desplaza',
      pickupCondition: 'acordar',
      conditionNotes: 'Solo demostración.',
      isDemo: true,
      demoOnly: true,
      sellerId: 'demo_catalog_dev',
      sellerName: 'Colección Demo (Demo)',
      startingPrice: 145000,
      minIncrement: 1000,
      status: 'active',
      featured: true,
      startsAt: now,
      endsAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
  }

  it('AUD3-03: producción impide crear subastas ficticias en /auctions (house_autosubastas, demo_catalog_dev o imágenes locales)', async () => {
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));
    const endsAt = Timestamp.fromMillis(nowFloorSecMs() + 7 * 86400_000);

    // 1. Intento de insertar en /auctions con sellerId ficticio -> DENEGADO incluso para propietario
    for (const fakeSeller of ['house_autosubastas', 'demo_catalog_dev']) {
      const lotId = `lot_fake_${fakeSeller}`;
      const fakeBatch = writeBatch(ownerDb);
      fakeBatch.set(
        doc(ownerDb, 'auctions', lotId),
        makeAuctionDoc(lotId, fakeSeller, {
          status: 'active',
          hasReserve: false,
          sellerDeclarationAccepted: true,
          sellerDeclarationUserId: fakeSeller,
          sellerDeclarationAt: serverTimestamp(),
          startsAt: serverTimestamp(),
          endsAt,
          maxEndsAt: Timestamp.fromMillis(endsAt.toMillis() + 3600_000),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      fakeBatch.set(
        doc(ownerDb, 'auctions', lotId, 'private', 'details'),
        makePrivateDetailsDoc(lotId, fakeSeller, 0, {
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      fakeBatch.set(doc(ownerDb, 'auditLogs', `log_sub_${lotId}`), {
        id: `log_sub_${lotId}`,
        actorId: 'ownerAdmin',
        actorName: 'Propietario',
        actorRole: 'admin',
        action: 'auction_submitted',
        targetType: 'auction',
        targetId: lotId,
        summary: 'Intento ficticio',
        createdAt: serverTimestamp(),
      });
      await assertFails(fakeBatch.commit());
    }

    // 2. Intento de insertar en /auctions usando imagen local del catálogo demo (/src/assets/images/...) -> DENEGADO
    const localAssetBatch = writeBatch(ownerDb);
    localAssetBatch.set(
      doc(ownerDb, 'auctions', 'lot_local_img'),
      makeAuctionDoc('lot_local_img', 'ownerAdmin', {
        status: 'pending_review',
        hasReserve: false,
        coverImage: '/src/assets/images/hero_porsche_911_classic_1797548452293.jpg',
        galleryImages: ['/src/assets/images/hero_porsche_911_classic_1797548452293.jpg'],
        sellerDeclarationAccepted: true,
        sellerDeclarationUserId: 'ownerAdmin',
        sellerDeclarationAt: serverTimestamp(),
        startsAt: serverTimestamp(),
        endsAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    localAssetBatch.set(
      doc(ownerDb, 'auctions', 'lot_local_img', 'private', 'details'),
      makePrivateDetailsDoc('lot_local_img', 'ownerAdmin', 0, {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    localAssetBatch.set(doc(ownerDb, 'auditLogs', 'log_sub_lot_local_img'), {
      id: 'log_sub_lot_local_img',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'auction_submitted',
      targetType: 'auction',
      targetId: 'lot_local_img',
      summary: 'Intento con imagen local demo',
      createdAt: serverTimestamp(),
    });
    await assertFails(localAssetBatch.commit());
  });

  it('AUD3-04: prohíbe pujas y notificaciones reales sobre vehículos demo y sobre subastas heredadas ficticias', async () => {
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));

    // Preparar subasta heredada con sellerId='house_autosubastas' para probar defensa en profundidad
    const legacyEndsAt = Timestamp.fromMillis(nowFloorSecMs() + 3600_000);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      await setDoc(
        doc(db, 'auctions', 'lot_legacy_house'),
        makeAuctionDoc('lot_legacy_house', 'house_autosubastas', {
          endsAt: legacyEndsAt,
        })
      );
      await setDoc(
        doc(db, 'auctions', 'lot_legacy_house', 'private', 'details'),
        makePrivateDetailsDoc('lot_legacy_house', 'house_autosubastas', 25000)
      );
    });

    // 1. Puja atómica contra subasta heredada house_autosubastas -> DENEGADO
    const legacyBid = writeBatch(bidderDb);
    legacyBid.set(doc(bidderDb, 'auctions', 'lot_legacy_house', 'bids', 'bid_legacy_1'), {
      id: 'bid_legacy_1',
      auctionId: 'lot_legacy_house',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 21000,
      createdAt: serverTimestamp(),
    });
    legacyBid.update(doc(bidderDb, 'auctions', 'lot_legacy_house'), {
      currentBid: 21000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_legacy_1',
      reserveMet: false,
      endsAt: legacyEndsAt,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(legacyBid, bidderDb, {
      bidId: 'bid_legacy_1',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_legacy_house',
      amount: 21000,
    });
    await assertFails(legacyBid.commit());

    // 2. Notificación administrativa referenciando subasta house_autosubastas -> DENEGADO
    await assertFails(
      setDoc(doc(ownerDb, 'users', 'bidder1', 'notifications', 'notif_legacy_1'), {
        id: 'notif_legacy_1',
        userId: 'bidder1',
        type: 'system',
        title: 'Aviso demo',
        message: 'No debería poder enviarse sobre una subasta ficticia.',
        auctionId: 'lot_legacy_house',
        read: false,
        createdAt: serverTimestamp(),
      })
    );

    // 3. Cualquier lectura o escritura en /demoAuctions/{demoId}/bids o /private -> DENEGADO siempre
    await assertFails(
      setDoc(doc(bidderDb, 'demoAuctions', 'demo_lot_1', 'bids', 'bid_demo_1'), {
        id: 'bid_demo_1',
        auctionId: 'demo_lot_1',
        bidderId: 'bidder1',
        bidderName: 'Pujador 1',
        amount: 150000,
        createdAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(ownerDb, 'demoAuctions', 'demo_lot_1', 'private', 'details'), {
        auctionId: 'demo_lot_1',
        sellerId: 'demo_catalog_dev',
        reservePrice: 160000,
      })
    );
  });

  it('AUD3-05 (CORREGIDO): en producción NINGÚN usuario ni el propietario puede leer, crear, modificar o eliminar /demoAuctions ni habilitar demoModeEnabled; las subastas reales siguen funcionando', async () => {
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    const delegatedDb = dbOf(authCtx('delegatedAdmin', 'mod@autosubastas.es'));
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));

    // Sembrar un documento preexistente en /demoAuctions sin reglas para verificar bloqueo total de lectura, edición y borrado
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      await setDoc(doc(db, 'demoAuctions', 'demo_preexisting'), {
        ...makeValidDemoDoc('demo_preexisting'),
        createdAt: Timestamp.fromMillis(nowFloorSecMs() - 60_000),
        updatedAt: Timestamp.fromMillis(nowFloorSecMs() - 60_000),
      });
    });

    // 1. Producción: NINGÚN usuario (anónimo, autenticado, delegado ni propietario) puede leer (get o list) /demoAuctions
    for (const db of [anonDb, bidderDb, delegatedDb, ownerDb]) {
      await assertFails(getDoc(doc(db, 'demoAuctions', 'demo_preexisting')));
      await assertFails(getDocs(collection(db, 'demoAuctions')));
    }

    // 2. Producción: NINGÚN usuario (ni el propietario) puede crear documentos en /demoAuctions
    for (const db of [anonDb, bidderDb, delegatedDb, ownerDb]) {
      await assertFails(
        setDoc(doc(db, 'demoAuctions', 'demo_new_prod'), makeValidDemoDoc('demo_new_prod'))
      );
    }

    // 3. Producción: NINGÚN usuario (ni el propietario) puede modificar ni eliminar documentos en /demoAuctions
    for (const db of [anonDb, bidderDb, delegatedDb, ownerDb]) {
      await assertFails(
        updateDoc(doc(db, 'demoAuctions', 'demo_preexisting'), {
          title: 'Intento de edición en producción',
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(deleteDoc(doc(db, 'demoAuctions', 'demo_preexisting')));
    }

    // 4. Producción: ni el propietario ni un delegado pueden habilitar demoModeEnabled en /platformSettings/config
    for (const [db, uid, roleName, val] of [
      [ownerDb, 'ownerAdmin', 'Propietario', true],
      [ownerDb, 'ownerAdmin', 'Propietario', false],
      [delegatedDb, 'delegatedAdmin', 'Moderador', true],
    ] as const) {
      const logId = `log_cfg_demo_deny_${uid}_${String(val)}`;
      const denyDemoSetting = writeBatch(db);
      denyDemoSetting.set(
        doc(db, 'platformSettings', 'config'),
        makePlatformSettings({
          demoModeEnabled: val,
          lastAuditLogId: logId,
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        })
      );
      denyDemoSetting.set(doc(db, 'auditLogs', logId), {
        id: logId,
        actorId: uid,
        actorName: roleName,
        actorRole: 'admin',
        action: 'settings_updated',
        targetType: 'platformSettings',
        targetId: 'config',
        summary: 'Intento de habilitar demoModeEnabled en producción',
        createdAt: serverTimestamp(),
      });
      await assertFails(denyDemoSetting.commit());
    }

    // 5. Producción: las operaciones reales (actualización legítima de configuración y pujas en /auctions) siguen funcionando
    const validCfgBatch = writeBatch(ownerDb);
    validCfgBatch.set(
      doc(ownerDb, 'platformSettings', 'config'),
      makePlatformSettings({
        minBidIncrementEur: 300,
        lastAuditLogId: 'log_cfg_prod_ok_1',
        updatedBy: 'ownerAdmin',
        updatedAt: serverTimestamp(),
      })
    );
    validCfgBatch.set(doc(ownerDb, 'auditLogs', 'log_cfg_prod_ok_1'), {
      id: 'log_cfg_prod_ok_1',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'settings_updated',
      targetType: 'platformSettings',
      targetId: 'config',
      summary: 'Actualización legítima en producción sin campos demo',
      createdAt: serverTimestamp(),
    });
    await assertSucceeds(validCfgBatch.commit());

    const lotSnap = await getDoc(doc(bidderDb, 'auctions', 'lot_active'));
    const endsAt = lotSnap.data()!.endsAt as Timestamp;
    const realBidBatch = writeBatch(bidderDb);
    realBidBatch.set(doc(bidderDb, 'auctions', 'lot_active', 'bids', 'bid_prod_real_1'), {
      id: 'bid_prod_real_1',
      auctionId: 'lot_active',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 21000,
      createdAt: serverTimestamp(),
    });
    realBidBatch.update(doc(bidderDb, 'auctions', 'lot_active'), {
      currentBid: 21000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_prod_real_1',
      reserveMet: false,
      endsAt,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(realBidBatch, bidderDb, {
      bidId: 'bid_prod_real_1',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_active',
      amount: 21000,
    });
    await assertSucceeds(realBidBatch.commit());
  });

  it('AUD4-01 (Desarrollo — firestore.dev.rules): el catálogo de demostración funciona en el proyecto Firebase de desarrollo manteniendo pujas y privados bloqueados', async () => {
    const devOwnerDb = dbOf(devAuthCtx('ownerAdmin', OWNER_EMAIL));
    const devDelegatedDb = dbOf(devAuthCtx('delegatedAdmin', 'mod@autosubastas.es'));
    const devBidderDb = dbOf(devAuthCtx('bidder1', 'bidder1@autosubastas.es'));
    const devAnonDb = dbOf(devTestEnv.unauthenticatedContext());

    // 1. Propietario crea documento demo válido en el proyecto de desarrollo -> PERMITIDO
    await assertSucceeds(
      setDoc(doc(devOwnerDb, 'demoAuctions', 'demo_dev_1'), makeValidDemoDoc('demo_dev_1'))
    );

    // 2. Visitante y usuario autenticado leen (get y list) /demoAuctions en desarrollo -> PERMITIDO
    await assertSucceeds(getDoc(doc(devAnonDb, 'demoAuctions', 'demo_dev_1')));
    await assertSucceeds(getDocs(collection(devAnonDb, 'demoAuctions')));
    await assertSucceeds(getDoc(doc(devBidderDb, 'demoAuctions', 'demo_dev_1')));

    // 3. Propietario puede actualizar y eliminar documentos demo en el proyecto de desarrollo -> PERMITIDO
    await assertSucceeds(
      setDoc(doc(devOwnerDb, 'demoAuctions', 'demo_dev_1'), {
        ...makeValidDemoDoc('demo_dev_1'),
        title: '1973 Porsche 911 Carrera 2.7 RS (Demo Actualizado)',
        updatedAt: serverTimestamp(),
      })
    );

    // 4. Un delegado o usuario normal NO puede escribir ni borrar en /demoAuctions ni siquiera en desarrollo -> DENEGADO
    await assertFails(
      setDoc(doc(devDelegatedDb, 'demoAuctions', 'demo_dev_2'), makeValidDemoDoc('demo_dev_2'))
    );
    await assertFails(deleteDoc(doc(devBidderDb, 'demoAuctions', 'demo_dev_1')));

    // 5. Incluso en desarrollo, /demoAuctions/*/bids y /demoAuctions/*/private siguen permanentemente bloqueados
    await assertFails(
      setDoc(doc(devBidderDb, 'demoAuctions', 'demo_dev_1', 'bids', 'bid_demo_dev_1'), {
        id: 'bid_demo_dev_1',
        auctionId: 'demo_dev_1',
        bidderId: 'bidder1',
        bidderName: 'Pujador 1',
        amount: 146000,
        createdAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(devOwnerDb, 'demoAuctions', 'demo_dev_1', 'private', 'details'), {
        auctionId: 'demo_dev_1',
        sellerId: 'demo_catalog_dev',
        reservePrice: 160000,
      })
    );

    // 6. Propietario limpia el documento demo en el proyecto de desarrollo -> PERMITIDO
    await assertSucceeds(deleteDoc(doc(devOwnerDb, 'demoAuctions', 'demo_dev_1')));
  });
});

describe('9. Bloque 1 — Temporalidad, autopujas, maxEndsAt, reserva y protección de pending_review', () => {
  it('B1-01: bloquea toda creación directa, envío 4b y aprobación 1a desde cliente (incluso con requireAdminApproval=false o como propietario)', async () => {
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));
    const baseMs = nowFloorSecMs();
    const ends7d = Timestamp.fromMillis(baseMs + 7 * 86400_000);

    const makeValidDraftDoc = (auctionId: string): Record<string, unknown> => {
      const draftDoc = makeAuctionDoc(auctionId, 'seller1', {
        status: 'draft',
        hasReserve: false,
        sellerDeclarationAccepted: false,
        sellerDeclarationUserId: '',
        startsAt: serverTimestamp(),
        endsAt: ends7d,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      delete draftDoc.sellerDeclarationAt;
      return draftDoc;
    };

    // 1. Creación de borrador directa desde cliente -> DENEGADA
    const validDraftBatch = writeBatch(sellerDb);
    validDraftBatch.set(
      doc(sellerDb, 'auctions', 'lot_b1_draft_ok'),
      makeValidDraftDoc('lot_b1_draft_ok')
    );
    validDraftBatch.set(
      doc(sellerDb, 'auctions', 'lot_b1_draft_ok', 'private', 'details'),
      makePrivateDetailsDoc('lot_b1_draft_ok', 'seller1', 0, {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(validDraftBatch.commit());

    // 2. Envío 4b directo desde cliente -> DENEGADO
    const draftToPendingOk = writeBatch(sellerDb);
    draftToPendingOk.update(doc(sellerDb, 'auctions', 'lot_draft'), {
      status: 'pending_review',
      sellerDeclarationAccepted: true,
      sellerDeclarationUserId: 'seller1',
      sellerDeclarationAt: serverTimestamp(),
      startsAt: serverTimestamp(),
      endsAt: ends7d,
      updatedAt: serverTimestamp(),
    });
    draftToPendingOk.set(doc(sellerDb, 'auditLogs', 'log_sub_lot_draft'), {
      id: 'log_sub_lot_draft',
      actorId: 'seller1',
      actorName: 'Vendedor',
      actorRole: 'user',
      action: 'auction_submitted',
      targetType: 'auction',
      targetId: 'lot_draft',
      summary: 'Intento directo 4b desde cliente',
      createdAt: serverTimestamp(),
    });
    await assertFails(draftToPendingOk.commit());

    // 3. Aprobación 1a directa desde cliente incluso como propietario -> DENEGADA
    const pendingSnap = await getDoc(doc(ownerDb, 'auctions', 'lot_pending'));
    const pendingData = pendingSnap.data() as Record<string, unknown>;
    const safe30dMs = baseMs + 30 * 86400_000 - 120_000;
    const approveBatch = writeBatch(ownerDb);
    approveBatch.update(doc(ownerDb, 'auctions', 'lot_pending'), {
      status: 'active',
      startsAt: serverTimestamp(),
      endsAt: Timestamp.fromMillis(safe30dMs),
      maxEndsAt: Timestamp.fromMillis(safe30dMs + 3600_000),
      updatedAt: serverTimestamp(),
    });
    approveBatch.set(
      doc(ownerDb, 'auctions', 'lot_pending', 'snapshots', 'approved'),
      makeApprovedSnapshotDoc(pendingData, 'ownerAdmin', 'Propietario')
    );
    approveBatch.set(doc(ownerDb, 'auditLogs', 'log_approve_lot_pending'), {
      id: 'log_approve_lot_pending',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'auction_approve',
      targetType: 'auction',
      targetId: 'lot_pending',
      summary: 'Intento directo 1a desde cliente',
      createdAt: serverTimestamp(),
    });
    await assertFails(approveBatch.commit());

    // 4. Incluso con requireAdminApproval == false, create active y 4b -> active están cerrados desde cliente
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(dbOf(ctx), 'platformSettings', 'config'), {
        requireAdminApproval: false,
      });
    });

    const directOkDoc = makeAuctionDoc('lot_b1_direct_ok', 'seller1', {
      status: 'active',
      hasReserve: false,
      sellerDeclarationAccepted: true,
      sellerDeclarationUserId: 'seller1',
      sellerDeclarationAt: serverTimestamp(),
      startsAt: serverTimestamp(),
      endsAt: ends7d,
      maxEndsAt: Timestamp.fromMillis(ends7d.toMillis() + 3600_000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const directOk = writeBatch(sellerDb);
    directOk.set(doc(sellerDb, 'auctions', 'lot_b1_direct_ok'), directOkDoc);
    directOk.set(
      doc(sellerDb, 'auctions', 'lot_b1_direct_ok', 'private', 'details'),
      makePrivateDetailsDoc('lot_b1_direct_ok', 'seller1', 0, {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    directOk.set(
      doc(sellerDb, 'auctions', 'lot_b1_direct_ok', 'snapshots', 'approved'),
      makeApprovedSnapshotDoc(directOkDoc, 'seller1', 'Vendedor Verificado')
    );
    directOk.set(doc(sellerDb, 'auditLogs', 'log_sub_lot_b1_direct_ok'), {
      id: 'log_sub_lot_b1_direct_ok',
      actorId: 'seller1',
      actorName: 'Vendedor',
      actorRole: 'user',
      action: 'auction_submitted',
      targetType: 'auction',
      targetId: 'lot_b1_direct_ok',
      summary: 'Intento directo active desde cliente',
      createdAt: serverTimestamp(),
    });
    await assertFails(directOk.commit());
  });

  it('B1-02: protege inmutabilidad de startsAt y maxEndsAt en pending_review, active y estados terminales', async () => {
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    const baseMs = nowFloorSecMs();

    // 1. En pending_review: rechazo (Acción 1b) intentando alterar startsAt o introducir maxEndsAt -> DENEGADO
    const rejectTamperStarts = writeBatch(ownerDb);
    rejectTamperStarts.update(doc(ownerDb, 'auctions', 'lot_pending'), {
      status: 'rejected',
      cancelReason: 'Motivo de rechazo válido',
      startsAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    rejectTamperStarts.set(doc(ownerDb, 'auditLogs', 'log_reject_lot_pending'), {
      id: 'log_reject_lot_pending',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'auction_reject',
      targetType: 'auction',
      targetId: 'lot_pending',
      summary: 'Rechazo manipulando startsAt',
      createdAt: serverTimestamp(),
    });
    await assertFails(rejectTamperStarts.commit());

    const rejectInjectCap = writeBatch(ownerDb);
    rejectInjectCap.update(doc(ownerDb, 'auctions', 'lot_pending'), {
      status: 'rejected',
      cancelReason: 'Motivo de rechazo válido',
      maxEndsAt: Timestamp.fromMillis(baseMs + 7 * 86400_000),
      updatedAt: serverTimestamp(),
    });
    rejectInjectCap.set(doc(ownerDb, 'auditLogs', 'log_reject_lot_pending'), {
      id: 'log_reject_lot_pending',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'auction_reject',
      targetType: 'auction',
      targetId: 'lot_pending',
      summary: 'Rechazo inyectando maxEndsAt',
      createdAt: serverTimestamp(),
    });
    await assertFails(rejectInjectCap.commit());

    // Vendedor intentando tocar startsAt o maxEndsAt en pending_review -> DENEGADO
    await assertFails(
      updateDoc(doc(sellerDb, 'auctions', 'lot_pending'), {
        startsAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(sellerDb, 'auctions', 'lot_pending'), {
        maxEndsAt: Timestamp.fromMillis(baseMs + 7 * 86400_000),
        updatedAt: serverTimestamp(),
      })
    );

    // 2. En active (con maxEndsAt): nadie (ni admin ni pujador) puede alterar startsAt ni maxEndsAt
    const activeEnds = Timestamp.fromMillis(baseMs + 3600_000);
    const activeCap = Timestamp.fromMillis(baseMs + 7200_000);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(dbOf(ctx), 'auctions', 'lot_b1_active_cap'),
        makeAuctionDoc('lot_b1_active_cap', 'seller1', {
          endsAt: activeEnds,
          maxEndsAt: activeCap,
        })
      );
      await setDoc(
        doc(dbOf(ctx), 'auctions', 'lot_b1_active_cap', 'private', 'details'),
        makePrivateDetailsDoc('lot_b1_active_cap', 'seller1', 25000)
      );
    });

    // Admin intentando modificar maxEndsAt o startsAt directamente o junto a Acción 1d (featured) -> DENEGADO
    await assertFails(
      updateDoc(doc(ownerDb, 'auctions', 'lot_b1_active_cap'), {
        maxEndsAt: Timestamp.fromMillis(activeCap.toMillis() + 3600_000),
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(ownerDb, 'auctions', 'lot_b1_active_cap'), {
        startsAt: Timestamp.fromMillis(baseMs - 7200_000),
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(ownerDb, 'auctions', 'lot_b1_active_cap'), {
        featured: true,
        startsAt: Timestamp.fromMillis(baseMs - 7200_000),
        updatedAt: serverTimestamp(),
      })
    );

    // Pujador intentando modificar maxEndsAt dentro de una puja -> DENEGADO
    const bidTamperCap = writeBatch(bidderDb);
    bidTamperCap.set(doc(bidderDb, 'auctions', 'lot_b1_active_cap', 'bids', 'bid_tamper_cap'), {
      id: 'bid_tamper_cap',
      auctionId: 'lot_b1_active_cap',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 21000,
      createdAt: serverTimestamp(),
    });
    bidTamperCap.update(doc(bidderDb, 'auctions', 'lot_b1_active_cap'), {
      currentBid: 21000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_tamper_cap',
      reserveMet: false,
      endsAt: activeEnds,
      maxEndsAt: Timestamp.fromMillis(activeCap.toMillis() + 3600_000),
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(bidTamperCap, bidderDb, {
      bidId: 'bid_tamper_cap',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_b1_active_cap',
      amount: 21000,
    });
    await assertFails(bidTamperCap.commit());

    // Pujador intentando modificar startsAt dentro de una puja por lo demás válida -> DENEGADO
    const bidTamperStarts = writeBatch(bidderDb);
    bidTamperStarts.set(
      doc(bidderDb, 'auctions', 'lot_b1_active_cap', 'bids', 'bid_tamper_starts'),
      {
        id: 'bid_tamper_starts',
        auctionId: 'lot_b1_active_cap',
        bidderId: 'bidder1',
        bidderName: 'Pujador 1',
        amount: 21000,
        createdAt: serverTimestamp(),
      }
    );
    bidTamperStarts.update(doc(bidderDb, 'auctions', 'lot_b1_active_cap'), {
      currentBid: 21000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_tamper_starts',
      reserveMet: false,
      startsAt: Timestamp.fromMillis(baseMs - 7200_000),
      endsAt: activeEnds,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(bidTamperStarts, bidderDb, {
      bidId: 'bid_tamper_starts',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_b1_active_cap',
      amount: 21000,
    });
    await assertFails(bidTamperStarts.commit());

    // 3. Estados terminales reales (ended_sold, ended_no_sale, rejected, cancelled):
    // ni siquiera Acción 1d (featured/promoted = false) puede alterar startsAt ni introducir/alterar maxEndsAt
    const terminalIds = ['lot_sold', 'lot_no_sale', 'lot_rejected', 'lot_cancelled'] as const;
    for (const terminalId of terminalIds) {
      await assertFails(
        updateDoc(doc(ownerDb, 'auctions', terminalId), {
          featured: false,
          promoted: false,
          startsAt: Timestamp.fromMillis(baseMs - 7200_000),
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(
        updateDoc(doc(ownerDb, 'auctions', terminalId), {
          featured: false,
          promoted: false,
          maxEndsAt: Timestamp.fromMillis(baseMs + 3600_000),
          updatedAt: serverTimestamp(),
        })
      );
    }

    // Subasta terminal que ya tiene maxEndsAt persistido: tampoco puede modificarlo ni alterar startsAt
    const terminalEndedAt = Timestamp.fromMillis(baseMs - 60_000);
    const terminalCap = Timestamp.fromMillis(baseMs + 3540_000);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(dbOf(ctx), 'auctions', 'lot_b1_sold_cap'),
        makeAuctionDoc('lot_b1_sold_cap', 'seller1', {
          status: 'ended_sold',
          currentBid: 27000,
          bidCount: 2,
          highestBidderId: 'bidder2',
          highestBidderName: 'Pujador 2',
          lastBidId: 'bid_sold_cap_1',
          reserveMet: true,
          endsAt: terminalEndedAt,
          maxEndsAt: terminalCap,
        })
      );
      await setDoc(
        doc(dbOf(ctx), 'auctions', 'lot_b1_sold_cap', 'private', 'details'),
        makePrivateDetailsDoc('lot_b1_sold_cap', 'seller1', 25000)
      );
    });

    await assertFails(
      updateDoc(doc(ownerDb, 'auctions', 'lot_b1_sold_cap'), {
        featured: false,
        promoted: false,
        maxEndsAt: Timestamp.fromMillis(terminalCap.toMillis() + 3600_000),
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(ownerDb, 'auctions', 'lot_b1_sold_cap'), {
        featured: false,
        promoted: false,
        startsAt: Timestamp.fromMillis(baseMs - 7200_000),
        updatedAt: serverTimestamp(),
      })
    );

    // Control positivo: Acción 1d legítima en estado terminal (sin tocar startsAt ni maxEndsAt) -> PERMITIDO
    await assertSucceeds(
      updateDoc(doc(ownerDb, 'auctions', 'lot_b1_sold_cap'), {
        featured: false,
        promoted: false,
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('B1-03: bloquea pujas antes de startsAt y bloquea autopujas consecutivas del mejor postor', async () => {
    const bidder1Db = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    const bidder2Db = dbOf(authCtx('bidder2', 'bidder2@autosubastas.es'));
    const baseMs = nowFloorSecMs();

    // 1. Subasta con startsAt en el futuro -> puja DENEGADA
    const futureStart = Timestamp.fromMillis(baseMs + 600_000);
    const futureEnd = Timestamp.fromMillis(baseMs + 3600_000);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(dbOf(ctx), 'auctions', 'lot_future_start'),
        makeAuctionDoc('lot_future_start', 'seller1', {
          startsAt: futureStart,
          endsAt: futureEnd,
          maxEndsAt: Timestamp.fromMillis(futureEnd.toMillis() + 3600_000),
        })
      );
      await setDoc(
        doc(dbOf(ctx), 'auctions', 'lot_future_start', 'private', 'details'),
        makePrivateDetailsDoc('lot_future_start', 'seller1', 25000)
      );
    });

    const earlyBid = writeBatch(bidder1Db);
    earlyBid.set(doc(bidder1Db, 'auctions', 'lot_future_start', 'bids', 'bid_early_1'), {
      id: 'bid_early_1',
      auctionId: 'lot_future_start',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 21000,
      createdAt: serverTimestamp(),
    });
    earlyBid.update(doc(bidder1Db, 'auctions', 'lot_future_start'), {
      currentBid: 21000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_early_1',
      reserveMet: false,
      endsAt: futureEnd,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(earlyBid, bidder1Db, {
      bidId: 'bid_early_1',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_future_start',
      amount: 21000,
    });
    await assertFails(earlyBid.commit());

    // 2. Autopuja consecutiva del mejor postor -> DENEGADA; contrapuja de bidder2 -> PERMITIDA
    const lotSnap = await getDoc(doc(bidder1Db, 'auctions', 'lot_active'));
    const endsAt = lotSnap.data()!.endsAt as Timestamp;

    // Primera puja de bidder1 -> PERMITIDA
    const b1First = writeBatch(bidder1Db);
    b1First.set(doc(bidder1Db, 'auctions', 'lot_active', 'bids', 'bid_seq_1'), {
      id: 'bid_seq_1',
      auctionId: 'lot_active',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 20500,
      createdAt: serverTimestamp(),
    });
    b1First.update(doc(bidder1Db, 'auctions', 'lot_active'), {
      currentBid: 20500,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_seq_1',
      reserveMet: false,
      endsAt,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(b1First, bidder1Db, {
      bidId: 'bid_seq_1',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_active',
      amount: 20500,
    });
    await assertSucceeds(b1First.commit());

    // Segunda puja consecutiva del mismo bidder1 -> DENEGADA
    const b1SelfOutbid = writeBatch(bidder1Db);
    b1SelfOutbid.set(doc(bidder1Db, 'auctions', 'lot_active', 'bids', 'bid_seq_self'), {
      id: 'bid_seq_self',
      auctionId: 'lot_active',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 21500,
      createdAt: serverTimestamp(),
    });
    b1SelfOutbid.update(doc(bidder1Db, 'auctions', 'lot_active'), {
      currentBid: 21500,
      bidCount: 2,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_seq_self',
      reserveMet: false,
      endsAt,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(b1SelfOutbid, bidder1Db, {
      bidId: 'bid_seq_self',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_active',
      amount: 21500,
    });
    await assertFails(b1SelfOutbid.commit());

    // Contrapuja legítima de bidder2 -> PERMITIDA
    const b2Counter = writeBatch(bidder2Db);
    b2Counter.set(doc(bidder2Db, 'auctions', 'lot_active', 'bids', 'bid_seq_2'), {
      id: 'bid_seq_2',
      auctionId: 'lot_active',
      bidderId: 'bidder2',
      bidderName: 'Pujador 2',
      amount: 21500,
      createdAt: serverTimestamp(),
    });
    b2Counter.update(doc(bidder2Db, 'auctions', 'lot_active'), {
      currentBid: 21500,
      bidCount: 2,
      highestBidderId: 'bidder2',
      highestBidderName: 'Pujador 2',
      lastBidId: 'bid_seq_2',
      reserveMet: false,
      endsAt,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(b2Counter, bidder2Db, {
      bidId: 'bid_seq_2',
      bidderId: 'bidder2',
      bidderName: 'Pujador 2',
      auctionId: 'lot_active',
      amount: 21500,
    });
    await assertSucceeds(b2Counter.commit());

    // Ahora bidder1 (ya superado) puede volver a pujar -> PERMITIDA
    const b1Return = writeBatch(bidder1Db);
    b1Return.set(doc(bidder1Db, 'auctions', 'lot_active', 'bids', 'bid_seq_3'), {
      id: 'bid_seq_3',
      auctionId: 'lot_active',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 22000,
      createdAt: serverTimestamp(),
    });
    b1Return.update(doc(bidder1Db, 'auctions', 'lot_active'), {
      currentBid: 22000,
      bidCount: 3,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_seq_3',
      reserveMet: false,
      endsAt,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(b1Return, bidder1Db, {
      bidId: 'bid_seq_3',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_active',
      amount: 22000,
    });
    await assertSucceeds(b1Return.commit());
  });

  it('B1-04: acota extensiones anti-sniping mediante maxEndsAt (recorte exacto y tope alcanzado) y mantiene fallback legado', async () => {
    const bidder1Db = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    const bidder2Db = dbOf(authCtx('bidder2', 'bidder2@autosubastas.es'));
    const baseMs = nowFloorSecMs();

    // 1. Subasta dentro de ventana anti-sniping a 50s de su techo maxEndsAt
    const nearCapEnds = Timestamp.fromMillis(baseMs + 60_000);
    const maxCap = Timestamp.fromMillis(nearCapEnds.toMillis() + 50_000);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(dbOf(ctx), 'auctions', 'lot_near_cap'),
        makeAuctionDoc('lot_near_cap', 'seller1', {
          endsAt: nearCapEnds,
          maxEndsAt: maxCap,
        })
      );
      await setDoc(
        doc(dbOf(ctx), 'auctions', 'lot_near_cap', 'private', 'details'),
        makePrivateDetailsDoc('lot_near_cap', 'seller1', 25000)
      );
    });

    // Intentar extender +120s superando maxEndsAt -> DENEGADO
    const overCapBid = writeBatch(bidder1Db);
    overCapBid.set(doc(bidder1Db, 'auctions', 'lot_near_cap', 'bids', 'bid_over_cap'), {
      id: 'bid_over_cap',
      auctionId: 'lot_near_cap',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 21000,
      createdAt: serverTimestamp(),
    });
    overCapBid.update(doc(bidder1Db, 'auctions', 'lot_near_cap'), {
      currentBid: 21000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_over_cap',
      reserveMet: false,
      endsAt: Timestamp.fromMillis(nearCapEnds.toMillis() + 120_000),
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(overCapBid, bidder1Db, {
      bidId: 'bid_over_cap',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_near_cap',
      amount: 21000,
    });
    await assertFails(overCapBid.commit());

    // Recorte exacto a maxEndsAt (+50s) -> PERMITIDO
    const clampBid = writeBatch(bidder1Db);
    clampBid.set(doc(bidder1Db, 'auctions', 'lot_near_cap', 'bids', 'bid_clamp_ok'), {
      id: 'bid_clamp_ok',
      auctionId: 'lot_near_cap',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 21000,
      createdAt: serverTimestamp(),
    });
    clampBid.update(doc(bidder1Db, 'auctions', 'lot_near_cap'), {
      currentBid: 21000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_clamp_ok',
      reserveMet: false,
      endsAt: maxCap,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(clampBid, bidder1Db, {
      bidId: 'bid_clamp_ok',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_near_cap',
      amount: 21000,
    });
    await assertSucceeds(clampBid.commit());

    // Ahora endsAt == maxEndsAt (tope alcanzado): extender de nuevo -> DENEGADO; mantener maxEndsAt -> PERMITIDO
    const pastCapAttempt = writeBatch(bidder2Db);
    pastCapAttempt.set(doc(bidder2Db, 'auctions', 'lot_near_cap', 'bids', 'bid_past_cap'), {
      id: 'bid_past_cap',
      auctionId: 'lot_near_cap',
      bidderId: 'bidder2',
      bidderName: 'Pujador 2',
      amount: 26000,
      createdAt: serverTimestamp(),
    });
    pastCapAttempt.update(doc(bidder2Db, 'auctions', 'lot_near_cap'), {
      currentBid: 26000,
      bidCount: 2,
      highestBidderId: 'bidder2',
      highestBidderName: 'Pujador 2',
      lastBidId: 'bid_past_cap',
      reserveMet: true,
      endsAt: Timestamp.fromMillis(maxCap.toMillis() + 120_000),
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(pastCapAttempt, bidder2Db, {
      bidId: 'bid_past_cap',
      bidderId: 'bidder2',
      bidderName: 'Pujador 2',
      auctionId: 'lot_near_cap',
      amount: 26000,
    });
    await assertFails(pastCapAttempt.commit());

    // Mantener endsAt == maxEndsAt y superar reserva (26.000 >= 25.000 => reserveMet: true) -> PERMITIDO
    const atCapOk = writeBatch(bidder2Db);
    atCapOk.set(doc(bidder2Db, 'auctions', 'lot_near_cap', 'bids', 'bid_at_cap_ok'), {
      id: 'bid_at_cap_ok',
      auctionId: 'lot_near_cap',
      bidderId: 'bidder2',
      bidderName: 'Pujador 2',
      amount: 26000,
      createdAt: serverTimestamp(),
    });
    atCapOk.update(doc(bidder2Db, 'auctions', 'lot_near_cap'), {
      currentBid: 26000,
      bidCount: 2,
      highestBidderId: 'bidder2',
      highestBidderName: 'Pujador 2',
      lastBidId: 'bid_at_cap_ok',
      reserveMet: true,
      endsAt: maxCap,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(atCapOk, bidder2Db, {
      bidId: 'bid_at_cap_ok',
      bidderId: 'bidder2',
      bidderName: 'Pujador 2',
      auctionId: 'lot_near_cap',
      amount: 26000,
    });
    await assertSucceeds(atCapOk.commit());

    // 2. Subasta legada sin maxEndsAt cuyo endsAt ya alcanzó el techo legado (startsAt + 31d)
    const legacyStarts = Timestamp.fromMillis(baseMs - 31 * 86400_000 + 60_000);
    const legacyAtCapEnd = Timestamp.fromMillis(legacyStarts.toMillis() + 31 * 86400_000);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(dbOf(ctx), 'auctions', 'lot_legacy_cap'),
        makeAuctionDoc('lot_legacy_cap', 'seller1', {
          startsAt: legacyStarts,
          endsAt: legacyAtCapEnd,
        })
      );
      await setDoc(
        doc(dbOf(ctx), 'auctions', 'lot_legacy_cap', 'private', 'details'),
        makePrivateDetailsDoc('lot_legacy_cap', 'seller1', 25000)
      );
    });

    // Extender por encima del techo legado -> DENEGADO
    const legacyOver = writeBatch(bidder1Db);
    legacyOver.set(doc(bidder1Db, 'auctions', 'lot_legacy_cap', 'bids', 'bid_leg_over'), {
      id: 'bid_leg_over',
      auctionId: 'lot_legacy_cap',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 21000,
      createdAt: serverTimestamp(),
    });
    legacyOver.update(doc(bidder1Db, 'auctions', 'lot_legacy_cap'), {
      currentBid: 21000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_leg_over',
      reserveMet: false,
      endsAt: Timestamp.fromMillis(legacyAtCapEnd.toMillis() + 120_000),
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(legacyOver, bidder1Db, {
      bidId: 'bid_leg_over',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_legacy_cap',
      amount: 21000,
    });
    await assertFails(legacyOver.commit());

    // Mantener endsAt sin retroceder en subasta legada en el techo -> PERMITIDO
    const legacyOk = writeBatch(bidder1Db);
    legacyOk.set(doc(bidder1Db, 'auctions', 'lot_legacy_cap', 'bids', 'bid_leg_ok'), {
      id: 'bid_leg_ok',
      auctionId: 'lot_legacy_cap',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 21000,
      createdAt: serverTimestamp(),
    });
    legacyOk.update(doc(bidder1Db, 'auctions', 'lot_legacy_cap'), {
      currentBid: 21000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_leg_ok',
      reserveMet: false,
      endsAt: legacyAtCapEnd,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(legacyOk, bidder1Db, {
      bidId: 'bid_leg_ok',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_legacy_cap',
      amount: 21000,
    });
    await assertSucceeds(legacyOk.commit());
  });
});

async function assertSemanticFails(promise: Promise<unknown>): Promise<void> {
  let caught: unknown;
  try {
    await promise;
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeDefined();
  const message = caught instanceof Error ? caught.message : String(caught);
  expect(message).toMatch(/PERMISSION_DENIED|permission-denied/i);
  expect(message).not.toMatch(/1000 expressions|maximum of 1000|evaluation error/i);
}

function makeTwelveHighlights(): string[] {
  return Array.from({ length: 12 }, (_, idx) => `Elemento destacado verificable numero ${idx + 1}`);
}

function makeTwelveGalleryImages(): string[] {
  return Array.from(
    { length: 12 },
    (_, idx) => `https://res.cloudinary.com/demo/image/upload/v1/car_photo_${idx + 1}.jpg`
  );
}

describe('10. Bloque 1 — Optimización de reglas, estrés 12+12, validación por acción y documentos históricos', () => {
  it('OPT-01: bloquea create directo desde cliente en Rutas A (draft), B (admin->active) y C (v2->pending_review) con 12+12 (Alternativa B)', async () => {
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));
    const highlights12 = makeTwelveHighlights();
    const gallery12 = makeTwelveGalleryImages();
    const baseMs = nowFloorSecMs();
    const endsAt = Timestamp.fromMillis(baseMs + 7 * 86400_000);
    const maxEndsAt = Timestamp.fromMillis(endsAt.toMillis() + 3600_000);

    // Ruta A: borrador (draft) -> DENEGADO semántico desde cliente
    const draftDoc = makeAuctionDoc('lot_stress_draft', 'seller1', {
      status: 'draft',
      highlights: highlights12,
      galleryImages: gallery12,
      coverImage: gallery12[0],
      sellerDeclarationAccepted: false,
      sellerDeclarationUserId: '',
      startsAt: serverTimestamp(),
      endsAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    delete draftDoc.sellerDeclarationAt;
    const draftBatch = writeBatch(sellerDb);
    draftBatch.set(doc(sellerDb, 'auctions', 'lot_stress_draft'), draftDoc);
    draftBatch.set(
      doc(sellerDb, 'auctions', 'lot_stress_draft', 'private', 'details'),
      makePrivateDetailsDoc('lot_stress_draft', 'seller1', 25000, {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSemanticFails(draftBatch.commit());

    // Ruta B: publicación directa admin -> active -> DENEGADO semántico desde cliente
    const directDoc = makeAuctionDoc('lot_stress_direct', 'ownerAdmin', {
      status: 'active',
      highlights: highlights12,
      galleryImages: gallery12,
      coverImage: gallery12[0],
      sellerDeclarationAccepted: true,
      sellerDeclarationUserId: 'ownerAdmin',
      sellerDeclarationAt: serverTimestamp(),
      startsAt: serverTimestamp(),
      endsAt,
      maxEndsAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const directBatch = writeBatch(ownerDb);
    directBatch.set(doc(ownerDb, 'auctions', 'lot_stress_direct'), directDoc);
    directBatch.set(
      doc(ownerDb, 'auctions', 'lot_stress_direct', 'private', 'details'),
      makePrivateDetailsDoc('lot_stress_direct', 'ownerAdmin', 25000, {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    directBatch.set(
      doc(ownerDb, 'auctions', 'lot_stress_direct', 'snapshots', 'approved'),
      makeApprovedSnapshotDoc(directDoc, 'ownerAdmin', 'Propietario')
    );
    directBatch.set(doc(ownerDb, 'auditLogs', 'log_sub_lot_stress_direct'), {
      id: 'log_sub_lot_stress_direct',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'auction_submitted',
      targetType: 'auction',
      targetId: 'lot_stress_direct',
      summary: 'Intento directo Ruta B.',
      createdAt: serverTimestamp(),
    });
    await assertSemanticFails(directBatch.commit());

    // Ruta C v2 -> DENEGADO semántico desde cliente
    const v2Doc = makeAuctionDoc('lot_stress_v2', 'seller1', {
      status: 'pending_review',
      version: 2,
      previousVersionId: 'lot_rejected',
      highlights: highlights12,
      galleryImages: gallery12,
      coverImage: gallery12[0],
      sellerDeclarationAccepted: true,
      sellerDeclarationUserId: 'seller1',
      sellerDeclarationAt: serverTimestamp(),
      startsAt: serverTimestamp(),
      endsAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const v2Batch = writeBatch(sellerDb);
    v2Batch.set(doc(sellerDb, 'auctions', 'lot_stress_v2'), v2Doc);
    v2Batch.set(
      doc(sellerDb, 'auctions', 'lot_stress_v2', 'private', 'details'),
      makePrivateDetailsDoc('lot_stress_v2', 'seller1', 25000, {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    v2Batch.set(doc(sellerDb, 'auditLogs', 'log_sub_lot_stress_v2'), {
      id: 'log_sub_lot_stress_v2',
      actorId: 'seller1',
      actorName: 'Vendedor Verificado',
      actorRole: 'user',
      action: 'auction_submitted',
      targetType: 'auction',
      targetId: 'lot_stress_v2',
      summary: 'Intento directo Ruta C.',
      createdAt: serverTimestamp(),
    });
    await assertSemanticFails(v2Batch.commit());
  });

  it('OPT-02: bloquea update directo desde cliente en Acciones 4a (draft->draft) y 4b (draft->pending_review y draft->active)', async () => {
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));
    const highlights12 = makeTwelveHighlights();
    const gallery12 = makeTwelveGalleryImages();
    const baseMs = nowFloorSecMs();
    const endsAt = Timestamp.fromMillis(baseMs + 7 * 86400_000);
    const maxEndsAt = Timestamp.fromMillis(endsAt.toMillis() + 3600_000);

    // Acción 4a -> DENEGADA desde cliente
    await assertSemanticFails(
      updateDoc(doc(sellerDb, 'auctions', 'lot_draft'), {
        title: 'Intento directo 4a desde cliente',
        highlights: highlights12,
        coverImage: gallery12[0],
        galleryImages: gallery12,
        updatedAt: serverTimestamp(),
      })
    );

    // Acción 4b (usuario) -> DENEGADA desde cliente
    const submit4bPending = writeBatch(sellerDb);
    submit4bPending.update(doc(sellerDb, 'auctions', 'lot_draft'), {
      status: 'pending_review',
      sellerDeclarationAccepted: true,
      sellerDeclarationUserId: 'seller1',
      sellerDeclarationAt: serverTimestamp(),
      startsAt: serverTimestamp(),
      endsAt,
      updatedAt: serverTimestamp(),
    });
    submit4bPending.set(doc(sellerDb, 'auditLogs', 'log_sub_lot_draft'), {
      id: 'log_sub_lot_draft',
      actorId: 'seller1',
      actorName: 'Vendedor Verificado',
      actorRole: 'user',
      action: 'auction_submitted',
      targetType: 'auction',
      targetId: 'lot_draft',
      summary: 'Intento directo 4b.',
      createdAt: serverTimestamp(),
    });
    await assertSemanticFails(submit4bPending.commit());

    // Acción 4b (admin: draft -> active) -> DENEGADA desde cliente
    const adminDraftDoc = makeAuctionDoc('lot_admin_draft_12', 'ownerAdmin', {
      status: 'draft',
      highlights: highlights12,
      galleryImages: gallery12,
      coverImage: gallery12[0],
      sellerDeclarationAccepted: false,
      sellerDeclarationUserId: '',
    });
    delete adminDraftDoc.sellerDeclarationAt;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      await setDoc(doc(db, 'auctions', 'lot_admin_draft_12'), adminDraftDoc);
      await setDoc(
        doc(db, 'auctions', 'lot_admin_draft_12', 'private', 'details'),
        makePrivateDetailsDoc('lot_admin_draft_12', 'ownerAdmin', 25000)
      );
    });

    const submit4bActive = writeBatch(ownerDb);
    submit4bActive.update(doc(ownerDb, 'auctions', 'lot_admin_draft_12'), {
      status: 'active',
      sellerDeclarationAccepted: true,
      sellerDeclarationUserId: 'ownerAdmin',
      sellerDeclarationAt: serverTimestamp(),
      startsAt: serverTimestamp(),
      endsAt,
      maxEndsAt,
      updatedAt: serverTimestamp(),
    });
    submit4bActive.set(
      doc(ownerDb, 'auctions', 'lot_admin_draft_12', 'snapshots', 'approved'),
      makeApprovedSnapshotDoc(adminDraftDoc, 'ownerAdmin', 'Propietario')
    );
    submit4bActive.set(doc(ownerDb, 'auditLogs', 'log_sub_lot_admin_draft_12'), {
      id: 'log_sub_lot_admin_draft_12',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'auction_submitted',
      targetType: 'auction',
      targetId: 'lot_admin_draft_12',
      summary: 'Intento directo 4b admin.',
      createdAt: serverTimestamp(),
    });
    await assertSemanticFails(submit4bActive.commit());
  });

  it('OPT-03: bloquea 1a/1b/1c directos desde cliente y permite Acciones 1d, 2 y 3 sobre subastas activas con 12 highlights + 12 galleryImages', async () => {
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    const highlights12 = makeTwelveHighlights();
    const gallery12 = makeTwelveGalleryImages();
    const baseMs = nowFloorSecMs();
    const endsAt = Timestamp.fromMillis(baseMs + 7 * 86400_000);
    const maxEndsAt = Timestamp.fromMillis(endsAt.toMillis() + 3600_000);

    const pendingApproveDoc = makeAuctionDoc('lot_12_approve', 'seller1', {
      status: 'pending_review',
      highlights: highlights12,
      galleryImages: gallery12,
      coverImage: gallery12[0],
    });
    const activeDoc12 = makeAuctionDoc('lot_12_active', 'seller1', {
      status: 'active',
      highlights: highlights12,
      galleryImages: gallery12,
      coverImage: gallery12[0],
      endsAt,
      maxEndsAt,
    });
    const pendingRejectDoc = makeAuctionDoc('lot_12_reject', 'seller1', {
      status: 'pending_review',
      highlights: highlights12,
      galleryImages: gallery12,
      coverImage: gallery12[0],
    });
    const activeCancelDoc = makeAuctionDoc('lot_12_cancel', 'seller1', {
      status: 'active',
      highlights: highlights12,
      galleryImages: gallery12,
      coverImage: gallery12[0],
    });
    const activeCloseDoc = makeAuctionDoc('lot_12_close', 'seller1', {
      status: 'active',
      highlights: highlights12,
      galleryImages: gallery12,
      coverImage: gallery12[0],
      currentBid: 26000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_12_close',
      reserveMet: true,
      endsAt: Timestamp.fromMillis(baseMs - 60_000),
    });

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      for (const item of [
        pendingApproveDoc,
        activeDoc12,
        pendingRejectDoc,
        activeCancelDoc,
        activeCloseDoc,
      ]) {
        const id = item.id as string;
        await setDoc(doc(db, 'auctions', id), item);
        await setDoc(
          doc(db, 'auctions', id, 'private', 'details'),
          makePrivateDetailsDoc(id, 'seller1', 25000)
        );
      }
    });

    // Acción 1a directa -> DENEGADA (trasladada a backend)
    const b1a = writeBatch(ownerDb);
    b1a.update(doc(ownerDb, 'auctions', 'lot_12_approve'), {
      status: 'active',
      startsAt: serverTimestamp(),
      endsAt,
      maxEndsAt,
      updatedAt: serverTimestamp(),
    });
    b1a.set(
      doc(ownerDb, 'auctions', 'lot_12_approve', 'snapshots', 'approved'),
      makeApprovedSnapshotDoc(pendingApproveDoc, 'ownerAdmin', 'Propietario')
    );
    b1a.set(doc(ownerDb, 'auditLogs', 'log_approve_lot_12_approve'), {
      id: 'log_approve_lot_12_approve',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'auction_approve',
      targetType: 'auction',
      targetId: 'lot_12_approve',
      summary: 'Intento directo 1a.',
      createdAt: serverTimestamp(),
    });
    await assertSemanticFails(b1a.commit());

    // Acción 1d: featured / promoted sobre subasta activa (12+12) -> PERMITIDA
    await assertSucceeds(
      updateDoc(doc(ownerDb, 'auctions', 'lot_12_active'), {
        featured: true,
        promoted: true,
        updatedAt: serverTimestamp(),
      })
    );

    // Acción 2: puja atómica sobre subasta activa (12+12) -> PERMITIDA
    const b2 = writeBatch(bidderDb);
    b2.set(doc(bidderDb, 'auctions', 'lot_12_active', 'bids', 'bid_12_ok'), {
      id: 'bid_12_ok',
      auctionId: 'lot_12_active',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 26000,
      createdAt: serverTimestamp(),
    });
    b2.update(doc(bidderDb, 'auctions', 'lot_12_active'), {
      currentBid: 26000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_12_ok',
      reserveMet: true,
      endsAt,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(b2, bidderDb, {
      bidId: 'bid_12_ok',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_12_active',
      amount: 26000,
    });
    await assertSucceeds(b2.commit());

    // Acción 1b directa -> DENEGADA (trasladada a backend)
    const b1b = writeBatch(ownerDb);
    b1b.update(doc(ownerDb, 'auctions', 'lot_12_reject'), {
      status: 'rejected',
      cancelReason: 'Falta informe oficial de mantenimiento',
      updatedAt: serverTimestamp(),
    });
    b1b.set(doc(ownerDb, 'auditLogs', 'log_reject_lot_12_reject'), {
      id: 'log_reject_lot_12_reject',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'auction_reject',
      targetType: 'auction',
      targetId: 'lot_12_reject',
      summary: 'Intento directo 1b.',
      createdAt: serverTimestamp(),
    });
    await assertSemanticFails(b1b.commit());

    // Acción 1c directa -> DENEGADA (trasladada a backend)
    const b1c = writeBatch(ownerDb);
    b1c.update(doc(ownerDb, 'auctions', 'lot_12_cancel'), {
      status: 'cancelled',
      cancelReason: 'Incidencia administrativa verificada',
      updatedAt: serverTimestamp(),
    });
    b1c.set(doc(ownerDb, 'auditLogs', 'log_cancel_lot_12_cancel'), {
      id: 'log_cancel_lot_12_cancel',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'auction_cancel',
      targetType: 'auction',
      targetId: 'lot_12_cancel',
      summary: 'Intento directo 1c.',
      createdAt: serverTimestamp(),
    });
    await assertSemanticFails(b1c.commit());

    // Acción 3: cerrar active vencida -> ended_sold (12+12) -> PERMITIDA
    await assertSucceeds(
      updateDoc(doc(bidderDb, 'auctions', 'lot_12_close'), {
        status: 'ended_sold',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('OPT-04: bloquea toda creación directa desde cliente en /auctions sin superar límite de expresiones', async () => {
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));
    const baseMs = nowFloorSecMs();
    const endsAt = Timestamp.fromMillis(baseMs + 7 * 86400_000);
    const gallery12 = makeTwelveGalleryImages();
    const highlights12 = makeTwelveHighlights();

    const createDraftAttempt = (id: string, overrides: Record<string, unknown>) => {
      const d = makeAuctionDoc(id, 'seller1', {
        status: 'draft',
        sellerDeclarationAccepted: false,
        sellerDeclarationUserId: '',
        startsAt: serverTimestamp(),
        endsAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        ...overrides,
      });
      delete d.sellerDeclarationAt;
      const b = writeBatch(sellerDb);
      b.set(doc(sellerDb, 'auctions', id), d);
      b.set(
        doc(sellerDb, 'auctions', id, 'private', 'details'),
        makePrivateDetailsDoc(id, 'seller1', 25000, {
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      return b.commit();
    };

    for (const count of [0, 5, 11]) {
      const gl = gallery12.slice(0, Math.max(1, count));
      await assertSemanticFails(
        createDraftAttempt(`lot_arr_closed_${count}`, {
          highlights: highlights12.slice(0, count),
          coverImage: gl[0],
          galleryImages: gl,
        })
      );
    }
  });

  it('OPT-05: valida rechazos semánticos de esquema en create y de tipos/rangos en acciones 1b, 1c, 1d y 2', async () => {
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    const baseMs = nowFloorSecMs();
    const endsAt = Timestamp.fromMillis(baseMs + 7 * 86400_000);

    // Create sin campo obligatorio (title ausente) -> DENEGADO semántico
    const missingTitle = makeAuctionDoc('lot_no_title', 'seller1', {
      status: 'draft',
      sellerDeclarationAccepted: false,
      sellerDeclarationUserId: '',
      startsAt: serverTimestamp(),
      endsAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    delete missingTitle.sellerDeclarationAt;
    delete missingTitle.title;
    const missingBatch = writeBatch(sellerDb);
    missingBatch.set(doc(sellerDb, 'auctions', 'lot_no_title'), missingTitle);
    missingBatch.set(
      doc(sellerDb, 'auctions', 'lot_no_title', 'private', 'details'),
      makePrivateDetailsDoc('lot_no_title', 'seller1', 25000, {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSemanticFails(missingBatch.commit());

    // Create con campo extra no autorizado -> DENEGADO semántico
    const extraField = makeAuctionDoc('lot_extra_field', 'seller1', {
      status: 'draft',
      sellerDeclarationAccepted: false,
      sellerDeclarationUserId: '',
      startsAt: serverTimestamp(),
      endsAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      unauthorizedExtra: 'evil',
    });
    delete extraField.sellerDeclarationAt;
    const extraBatch = writeBatch(sellerDb);
    extraBatch.set(doc(sellerDb, 'auctions', 'lot_extra_field'), extraField);
    extraBatch.set(
      doc(sellerDb, 'auctions', 'lot_extra_field', 'private', 'details'),
      makePrivateDetailsDoc('lot_extra_field', 'seller1', 25000, {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSemanticFails(extraBatch.commit());

    // Acción 1b: cancelReason > 500 chars -> DENEGADO semántico
    const rejectTooLong = writeBatch(ownerDb);
    rejectTooLong.update(doc(ownerDb, 'auctions', 'lot_pending'), {
      status: 'rejected',
      cancelReason: 'r'.repeat(501),
      updatedAt: serverTimestamp(),
    });
    rejectTooLong.set(doc(ownerDb, 'auditLogs', 'log_reject_lot_pending'), {
      id: 'log_reject_lot_pending',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'auction_reject',
      targetType: 'auction',
      targetId: 'lot_pending',
      summary: 'Motivo demasiado largo',
      createdAt: serverTimestamp(),
    });
    await assertSemanticFails(rejectTooLong.commit());

    // Acción 1c: cancelReason no-string -> DENEGADO semántico
    const cancelNonString = writeBatch(ownerDb);
    cancelNonString.update(doc(ownerDb, 'auctions', 'lot_active'), {
      status: 'cancelled',
      cancelReason: 12345,
      updatedAt: serverTimestamp(),
    });
    cancelNonString.set(doc(ownerDb, 'auditLogs', 'log_cancel_lot_active'), {
      id: 'log_cancel_lot_active',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'auction_cancel',
      targetType: 'auction',
      targetId: 'lot_active',
      summary: 'Motivo no string',
      createdAt: serverTimestamp(),
    });
    await assertSemanticFails(cancelNonString.commit());

    // Acción 1d: featured no booleano y promoted no booleano -> DENEGADO semántico
    await assertSemanticFails(
      updateDoc(doc(ownerDb, 'auctions', 'lot_active'), {
        featured: 'true',
        updatedAt: serverTimestamp(),
      })
    );
    await assertSemanticFails(
      updateDoc(doc(ownerDb, 'auctions', 'lot_active'), {
        promoted: 1,
        updatedAt: serverTimestamp(),
      })
    );

    // Acción 2: currentBid > 50.000.000, bidCount decimal, highestBidderName > 80 y reserveMet string
    const lotSnap = await getDoc(doc(bidderDb, 'auctions', 'lot_active'));
    const activeEndsAt = lotSnap.data()!.endsAt as Timestamp;

    const badBidAmount = writeBatch(bidderDb);
    badBidAmount.set(doc(bidderDb, 'auctions', 'lot_active', 'bids', 'bid_over_50m'), {
      id: 'bid_over_50m',
      auctionId: 'lot_active',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 50000001,
      createdAt: serverTimestamp(),
    });
    badBidAmount.update(doc(bidderDb, 'auctions', 'lot_active'), {
      currentBid: 50000001,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_over_50m',
      reserveMet: true,
      endsAt: activeEndsAt,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(badBidAmount, bidderDb, {
      bidId: 'bid_over_50m',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_active',
      amount: 50000001,
    });
    await assertSemanticFails(badBidAmount.commit());

    const badBidFloatCount = writeBatch(bidderDb);
    badBidFloatCount.set(doc(bidderDb, 'auctions', 'lot_active', 'bids', 'bid_float_cnt'), {
      id: 'bid_float_cnt',
      auctionId: 'lot_active',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 21000,
      createdAt: serverTimestamp(),
    });
    badBidFloatCount.update(doc(bidderDb, 'auctions', 'lot_active'), {
      currentBid: 21000,
      bidCount: 1.5,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_float_cnt',
      reserveMet: false,
      endsAt: activeEndsAt,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(badBidFloatCount, bidderDb, {
      bidId: 'bid_float_cnt',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_active',
      amount: 21000,
    });
    await assertSemanticFails(badBidFloatCount.commit());

    const badBidderName = writeBatch(bidderDb);
    badBidderName.set(doc(bidderDb, 'auctions', 'lot_active', 'bids', 'bid_long_name'), {
      id: 'bid_long_name',
      auctionId: 'lot_active',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 21000,
      createdAt: serverTimestamp(),
    });
    badBidderName.update(doc(bidderDb, 'auctions', 'lot_active'), {
      currentBid: 21000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'N'.repeat(81),
      lastBidId: 'bid_long_name',
      reserveMet: false,
      endsAt: activeEndsAt,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(badBidderName, bidderDb, {
      bidId: 'bid_long_name',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_active',
      amount: 21000,
    });
    await assertSemanticFails(badBidderName.commit());

    const badReserveType = writeBatch(bidderDb);
    badReserveType.set(doc(bidderDb, 'auctions', 'lot_active', 'bids', 'bid_str_res'), {
      id: 'bid_str_res',
      auctionId: 'lot_active',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 21000,
      createdAt: serverTimestamp(),
    });
    badReserveType.update(doc(bidderDb, 'auctions', 'lot_active'), {
      currentBid: 21000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_str_res',
      reserveMet: 'false',
      endsAt: activeEndsAt,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(badReserveType, bidderDb, {
      bidId: 'bid_str_res',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_active',
      amount: 21000,
    });
    await assertSemanticFails(badReserveType.commit());
  });

  it('OPT-06: bloquea operaciones sobre documentos históricos o corruptos en Acciones 1a, 2 y 4b', async () => {
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));
    const baseMs = nowFloorSecMs();
    const endsAt = Timestamp.fromMillis(baseMs + 7 * 86400_000);
    const maxEndsAt = Timestamp.fromMillis(endsAt.toMillis() + 3600_000);

    const corruptPending = makeAuctionDoc('lot_corrupt_pending', 'seller1', {
      status: 'pending_review',
      sellerDeclarationAccepted: false,
      minIncrement: 0,
    });
    const corruptActive = makeAuctionDoc('lot_corrupt_active', 'seller1', {
      status: 'active',
      minIncrement: 0,
      startingPrice: 50,
    });
    const corruptDraft = makeAuctionDoc('lot_corrupt_draft', 'seller1', {
      status: 'draft',
      sellerDeclarationAccepted: false,
      sellerDeclarationUserId: '',
      galleryImages: [SAMPLE_IMAGE_URL, 'http://bad-untrusted-url.example/x.jpg'],
      youtubeVideoId: 'INVALID_YT_ID_TOO_LONG',
    });
    delete corruptDraft.sellerDeclarationAt;

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      await setDoc(doc(db, 'auctions', 'lot_corrupt_pending'), corruptPending);
      await setDoc(
        doc(db, 'auctions', 'lot_corrupt_pending', 'private', 'details'),
        makePrivateDetailsDoc('lot_corrupt_pending', 'seller1', 25000)
      );
      await setDoc(doc(db, 'auctions', 'lot_corrupt_active'), corruptActive);
      await setDoc(
        doc(db, 'auctions', 'lot_corrupt_active', 'private', 'details'),
        makePrivateDetailsDoc('lot_corrupt_active', 'seller1', 25000)
      );
      await setDoc(doc(db, 'auctions', 'lot_corrupt_draft'), corruptDraft);
      await setDoc(
        doc(db, 'auctions', 'lot_corrupt_draft', 'private', 'details'),
        makePrivateDetailsDoc('lot_corrupt_draft', 'seller1', 25000)
      );
    });

    // Acción 1a sobre pending_review corrupto -> DENEGADO semántico
    const approveCorrupt = writeBatch(ownerDb);
    approveCorrupt.update(doc(ownerDb, 'auctions', 'lot_corrupt_pending'), {
      status: 'active',
      startsAt: serverTimestamp(),
      endsAt,
      maxEndsAt,
      updatedAt: serverTimestamp(),
    });
    approveCorrupt.set(
      doc(ownerDb, 'auctions', 'lot_corrupt_pending', 'snapshots', 'approved'),
      makeApprovedSnapshotDoc(corruptPending, 'ownerAdmin', 'Propietario')
    );
    approveCorrupt.set(doc(ownerDb, 'auditLogs', 'log_approve_lot_corrupt_pending'), {
      id: 'log_approve_lot_corrupt_pending',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'auction_approve',
      targetType: 'auction',
      targetId: 'lot_corrupt_pending',
      summary: 'Intento de aprobación sobre documento corrupto',
      createdAt: serverTimestamp(),
    });
    await assertSemanticFails(approveCorrupt.commit());

    // Acción 2 sobre active corrupto (minIncrement: 0, startingPrice: 50) -> DENEGADO semántico
    const bidCorrupt = writeBatch(bidderDb);
    bidCorrupt.set(doc(bidderDb, 'auctions', 'lot_corrupt_active', 'bids', 'bid_corrupt_1'), {
      id: 'bid_corrupt_1',
      auctionId: 'lot_corrupt_active',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 1000,
      createdAt: serverTimestamp(),
    });
    bidCorrupt.update(doc(bidderDb, 'auctions', 'lot_corrupt_active'), {
      currentBid: 1000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_corrupt_1',
      reserveMet: false,
      endsAt: corruptActive.endsAt,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(bidCorrupt, bidderDb, {
      bidId: 'bid_corrupt_1',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_corrupt_active',
      amount: 1000,
    });
    await assertSemanticFails(bidCorrupt.commit());

    // Acción 4b intentando enviar un borrador histórico corrupto SIN tocar galleryImages ni youtubeVideoId -> DENEGADO semántico
    const submitCorruptDraft = writeBatch(sellerDb);
    submitCorruptDraft.update(doc(sellerDb, 'auctions', 'lot_corrupt_draft'), {
      status: 'pending_review',
      sellerDeclarationAccepted: true,
      sellerDeclarationUserId: 'seller1',
      sellerDeclarationAt: serverTimestamp(),
      startsAt: serverTimestamp(),
      endsAt,
      updatedAt: serverTimestamp(),
    });
    submitCorruptDraft.set(doc(sellerDb, 'auditLogs', 'log_sub_lot_corrupt_draft'), {
      id: 'log_sub_lot_corrupt_draft',
      actorId: 'seller1',
      actorName: 'Vendedor Verificado',
      actorRole: 'user',
      action: 'auction_submitted',
      targetType: 'auction',
      targetId: 'lot_corrupt_draft',
      summary: 'Intento de envío de borrador corrupto',
      createdAt: serverTimestamp(),
    });
    await assertSemanticFails(submitCorruptDraft.commit());
  });

  it('OPT-07: confirma paridad 1:1 de /auctions en firestore.dev.rules (cierre de create/moderación + pujas/cierre operativos)', async () => {
    const highlights12 = makeTwelveHighlights();
    const gallery12 = makeTwelveGalleryImages();
    const baseMs = nowFloorSecMs();
    const endsAt = Timestamp.fromMillis(baseMs + 7 * 86400_000);
    const maxEndsAt = Timestamp.fromMillis(endsAt.toMillis() + 3600_000);

    // Sembrar en devTestEnv para verificar paridad real de firestore.dev.rules
    await devTestEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      await setDoc(doc(db, 'platformSettings', 'config'), makePlatformSettings());
      await setDoc(doc(db, 'users', 'ownerAdmin'), makeUserDoc('ownerAdmin', OWNER_EMAIL));
      await setDoc(doc(db, 'users', 'seller1'), makeUserDoc('seller1', 'seller@autosubastas.es'));
      await setDoc(doc(db, 'users', 'bidder1'), makeUserDoc('bidder1', 'bidder1@autosubastas.es'));
      await setDoc(
        doc(db, 'auctions', 'lot_dev_active_12'),
        makeAuctionDoc('lot_dev_active_12', 'seller1', {
          status: 'active',
          highlights: highlights12,
          galleryImages: gallery12,
          coverImage: gallery12[0],
          endsAt,
          maxEndsAt,
        })
      );
      await setDoc(
        doc(db, 'auctions', 'lot_dev_active_12', 'private', 'details'),
        makePrivateDetailsDoc('lot_dev_active_12', 'seller1', 25000)
      );
    });

    const devOwnerDb = dbOf(devAuthCtx('ownerAdmin', OWNER_EMAIL));
    const devBidderDb = dbOf(devAuthCtx('bidder1', 'bidder1@autosubastas.es'));

    // Create directo en /auctions también cerrado en dev
    const devDirectDoc = makeAuctionDoc('lot_dev_stress_12', 'ownerAdmin', {
      status: 'active',
      highlights: highlights12,
      galleryImages: gallery12,
      coverImage: gallery12[0],
      sellerDeclarationAccepted: true,
      sellerDeclarationUserId: 'ownerAdmin',
      sellerDeclarationAt: serverTimestamp(),
      startsAt: serverTimestamp(),
      endsAt,
      maxEndsAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const devBatch = writeBatch(devOwnerDb);
    devBatch.set(doc(devOwnerDb, 'auctions', 'lot_dev_stress_12'), devDirectDoc);
    devBatch.set(
      doc(devOwnerDb, 'auctions', 'lot_dev_stress_12', 'private', 'details'),
      makePrivateDetailsDoc('lot_dev_stress_12', 'ownerAdmin', 25000, {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSemanticFails(devBatch.commit());

    // Acción 1d y Acción 2 siguen operativas en dev con 12+12
    await assertSucceeds(
      updateDoc(doc(devOwnerDb, 'auctions', 'lot_dev_active_12'), {
        featured: true,
        updatedAt: serverTimestamp(),
      })
    );

    const devBid = writeBatch(devBidderDb);
    devBid.set(doc(devBidderDb, 'auctions', 'lot_dev_active_12', 'bids', 'bid_dev_12'), {
      id: 'bid_dev_12',
      auctionId: 'lot_dev_active_12',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 26000,
      createdAt: serverTimestamp(),
    });
    devBid.update(doc(devBidderDb, 'auctions', 'lot_dev_active_12'), {
      currentBid: 26000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_dev_12',
      reserveMet: true,
      endsAt,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(devBid, devBidderDb, {
      bidId: 'bid_dev_12',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_dev_active_12',
      amount: 26000,
    });
    await assertSucceeds(devBid.commit());

    // Equivalente a IMM-02: propietario intentando editar title en pending_review -> DENEGADO semántico
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));
    await assertSemanticFails(
      updateDoc(doc(ownerDb, 'auctions', 'lot_pending'), {
        title: 'Título manipulado en pending',
        updatedAt: serverTimestamp(),
      })
    );
  });
});

describe('11. Bloque 1 — Correcciones de Segunda Auditoría (SEC-01 a SEC-06)', () => {
  it('SEC-01: bloquea create Ruta C y update 4b con 12+12 emojis/§¶§ desde cliente (delegado al backend UTF-16 nativo)', async () => {
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));
    const gallery12 = makeTwelveGalleryImages();
    const baseMs = nowFloorSecMs();
    const endsAt = Timestamp.fromMillis(baseMs + 7 * 86400_000);
    const hl12AllEmoji = Array.from(
      { length: 12 },
      (_, idx) => `🚗 Destacado #${idx + 1} §¶§ 🔥✅`
    );

    const createEmojiDoc = makeAuctionDoc('lot_sec01_create_v2', 'seller1', {
      status: 'pending_review',
      version: 2,
      previousVersionId: 'lot_rejected',
      title: 'Porsche 911 Carrera 🚗 1986 Nacional',
      highlights: hl12AllEmoji,
      coverImage: gallery12[0],
      galleryImages: gallery12,
      sellerDeclarationAccepted: true,
      sellerDeclarationUserId: 'seller1',
      sellerDeclarationAt: serverTimestamp(),
      startsAt: serverTimestamp(),
      endsAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const bCreate = writeBatch(sellerDb);
    bCreate.set(doc(sellerDb, 'auctions', 'lot_sec01_create_v2'), createEmojiDoc);
    bCreate.set(
      doc(sellerDb, 'auctions', 'lot_sec01_create_v2', 'private', 'details'),
      makePrivateDetailsDoc('lot_sec01_create_v2', 'seller1', 25000, {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    bCreate.set(doc(sellerDb, 'auditLogs', 'log_sub_lot_sec01_create_v2'), {
      id: 'log_sub_lot_sec01_create_v2',
      actorId: 'seller1',
      actorName: 'Vendedor Verificado',
      actorRole: 'user',
      action: 'auction_submitted',
      targetType: 'auction',
      targetId: 'lot_sec01_create_v2',
      summary: 'Intento directo Ruta C.',
      createdAt: serverTimestamp(),
    });
    await assertSemanticFails(bCreate.commit());

    const b4b = writeBatch(sellerDb);
    b4b.update(doc(sellerDb, 'auctions', 'lot_draft'), {
      status: 'pending_review',
      sellerDeclarationAccepted: true,
      sellerDeclarationUserId: 'seller1',
      sellerDeclarationAt: serverTimestamp(),
      startsAt: serverTimestamp(),
      endsAt,
      updatedAt: serverTimestamp(),
    });
    b4b.set(doc(sellerDb, 'auditLogs', 'log_sub_lot_draft'), {
      id: 'log_sub_lot_draft',
      actorId: 'seller1',
      actorName: 'Vendedor Verificado',
      actorRole: 'user',
      action: 'auction_submitted',
      targetType: 'auction',
      targetId: 'lot_draft',
      summary: 'Intento directo 4b.',
      createdAt: serverTimestamp(),
    });
    await assertSemanticFails(b4b.commit());
  });

  it('SEC-02: bloquea aprobación directa (Acción 1a) desde cliente tanto para pending_review corruptos como íntegros (Alternativa B)', async () => {
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));
    const gallery12 = makeTwelveGalleryImages();
    const hl12 = Array.from({ length: 12 }, (_, idx) => `🚗 Destacado íntegro ${idx + 1}`);
    const baseMs = nowFloorSecMs();
    const endsAt = Timestamp.fromMillis(baseMs + 7 * 86400_000);
    const maxEndsAt = Timestamp.fromMillis(endsAt.toMillis() + 3600_000);

    const validPending12 = makeAuctionDoc('lot_sec02_valid_12', 'seller1', {
      status: 'pending_review',
      highlights: hl12,
      coverImage: gallery12[0],
      galleryImages: gallery12,
    });

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      await setDoc(doc(db, 'auctions', 'lot_sec02_valid_12'), validPending12);
      await setDoc(
        doc(db, 'auctions', 'lot_sec02_valid_12', 'private', 'details'),
        makePrivateDetailsDoc('lot_sec02_valid_12', 'seller1', 25000)
      );
    });

    const b = writeBatch(ownerDb);
    b.update(doc(ownerDb, 'auctions', 'lot_sec02_valid_12'), {
      status: 'active',
      startsAt: serverTimestamp(),
      endsAt,
      maxEndsAt,
      updatedAt: serverTimestamp(),
    });
    b.set(
      doc(ownerDb, 'auctions', 'lot_sec02_valid_12', 'snapshots', 'approved'),
      makeApprovedSnapshotDoc(validPending12, 'ownerAdmin', 'Propietario')
    );
    b.set(doc(ownerDb, 'auditLogs', 'log_approve_lot_sec02_valid_12'), {
      id: 'log_approve_lot_sec02_valid_12',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'auction_approve',
      targetType: 'auction',
      targetId: 'lot_sec02_valid_12',
      summary: 'Intento directo 1a',
      createdAt: serverTimestamp(),
    });
    await assertSemanticFails(b.commit());
  });

  it('SEC-03: exige coherencia exacta entre highestBidderName y bids.bidderName y bloquea nombres vacíos o cortos en Acción 2', async () => {
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    const lotSnap = await getDoc(doc(bidderDb, 'auctions', 'lot_active'));
    const activeEndsAt = lotSnap.data()!.endsAt as Timestamp;

    const attemptBid = (bidId: string, bidDocName: string, auctionLeaderName: string) => {
      const b = writeBatch(bidderDb);
      b.set(doc(bidderDb, 'auctions', 'lot_active', 'bids', bidId), {
        id: bidId,
        auctionId: 'lot_active',
        bidderId: 'bidder1',
        bidderName: bidDocName,
        amount: 21000,
        createdAt: serverTimestamp(),
      });
      b.update(doc(bidderDb, 'auctions', 'lot_active'), {
        currentBid: 21000,
        bidCount: 1,
        highestBidderId: 'bidder1',
        highestBidderName: auctionLeaderName,
        lastBidId: bidId,
        reserveMet: false,
        endsAt: activeEndsAt,
        updatedAt: serverTimestamp(),
      });
      addBidAuditLog(b, bidderDb, {
        bidId,
        bidderId: 'bidder1',
        bidderName: bidDocName,
        auctionId: 'lot_active',
        amount: 21000,
      });
      return b.commit();
    };

    // 1. highestBidderName vacío -> DENEGADO semántico
    await assertSemanticFails(attemptBid('bid_sec03_empty', 'Pujador 1', ''));

    // 2. highestBidderName de 1 carácter -> DENEGADO semántico
    await assertSemanticFails(attemptBid('bid_sec03_short', 'Pujador 1', 'P'));

    // 3. highestBidderName distinto a bids.bidderName (suplantación visual) -> DENEGADO semántico
    await assertSemanticFails(attemptBid('bid_sec03_mismatch', 'Pujador 1', 'Administrador Oficial'));

    // 4. Coincidencia exacta -> PERMITIDO
    await assertSucceeds(attemptBid('bid_sec03_ok', 'Pujador 1', 'Pujador 1'));
  });

  it('SEC-04: bloquea Acciones 4a y 4b directas desde cliente (incluso para borradores v2 legítimos — Alternativa B)', async () => {
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));
    const baseMs = nowFloorSecMs();
    const endsAt = Timestamp.fromMillis(baseMs + 7 * 86400_000);

    const validV2Draft = makeAuctionDoc('lot_sec04_valid_v2', 'seller1', {
      status: 'draft',
      sellerDeclarationAccepted: false,
      sellerDeclarationUserId: '',
      version: 2,
      previousVersionId: 'lot_rejected',
    });
    delete validV2Draft.sellerDeclarationAt;

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      await setDoc(doc(db, 'auctions', 'lot_sec04_valid_v2'), validV2Draft);
      await setDoc(
        doc(db, 'auctions', 'lot_sec04_valid_v2', 'private', 'details'),
        makePrivateDetailsDoc('lot_sec04_valid_v2', 'seller1', 25000)
      );
    });

    // Acción 4a directa -> DENEGADA
    await assertSemanticFails(
      updateDoc(doc(sellerDb, 'auctions', 'lot_sec04_valid_v2'), {
        title: 'Intento directo 4a',
        updatedAt: serverTimestamp(),
      })
    );

    // Acción 4b directa -> DENEGADA
    const b = writeBatch(sellerDb);
    b.update(doc(sellerDb, 'auctions', 'lot_sec04_valid_v2'), {
      status: 'pending_review',
      sellerDeclarationAccepted: true,
      sellerDeclarationUserId: 'seller1',
      sellerDeclarationAt: serverTimestamp(),
      startsAt: serverTimestamp(),
      endsAt,
      updatedAt: serverTimestamp(),
    });
    b.set(doc(sellerDb, 'auditLogs', 'log_sub_lot_sec04_valid_v2'), {
      id: 'log_sub_lot_sec04_valid_v2',
      actorId: 'seller1',
      actorName: 'Vendedor Verificado',
      actorRole: 'user',
      action: 'auction_submitted',
      targetType: 'auction',
      targetId: 'lot_sec04_valid_v2',
      summary: 'Intento directo 4b v2',
      createdAt: serverTimestamp(),
    });
    await assertSemanticFails(b.commit());
  });

  it('SEC-05: impide cerrar subastas vencidas (Acción 3) a usuarios suspendidos o sin perfil /users, y lo permite a cuentas activas', async () => {
    const suspendedDb = dbOf(authCtx('suspendedUser', 'suspended@autosubastas.es'));
    const noProfileDb = dbOf(authCtx('ghostVerifiedUser', 'ghost@autosubastas.es'));
    const activeBidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));

    const pastEnd = Timestamp.fromMillis(nowFloorSecMs() - 15_000);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      await setDoc(
        doc(db, 'auctions', 'lot_sec05_exp'),
        makeAuctionDoc('lot_sec05_exp', 'seller1', {
          status: 'active',
          endsAt: pastEnd,
          hasReserve: true,
          reserveMet: false,
          currentBid: 21000,
          bidCount: 1,
          highestBidderId: 'bidder1',
          highestBidderName: 'Pujador 1',
          lastBidId: 'bid_sec05_1',
        })
      );
      await setDoc(
        doc(db, 'auctions', 'lot_sec05_exp', 'private', 'details'),
        makePrivateDetailsDoc('lot_sec05_exp', 'seller1', 25000)
      );
    });

    // 1. Usuario suspendido -> DENEGADO semántico
    await assertSemanticFails(
      updateDoc(doc(suspendedDb, 'auctions', 'lot_sec05_exp'), {
        status: 'ended_no_sale',
        reserveMet: false,
        updatedAt: serverTimestamp(),
      })
    );

    // 2. Usuario con email verificado pero sin documento en /users/{uid} -> DENEGADO semántico
    await assertSemanticFails(
      updateDoc(doc(noProfileDb, 'auctions', 'lot_sec05_exp'), {
        status: 'ended_no_sale',
        reserveMet: false,
        updatedAt: serverTimestamp(),
      })
    );

    // 3. Cuenta activa verificada con resultado coherente -> PERMITIDO
    await assertSucceeds(
      updateDoc(doc(activeBidderDb, 'auctions', 'lot_sec05_exp'), {
        status: 'ended_no_sale',
        reserveMet: false,
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('SEC-06: bloquea escritura directa desde cliente en create, 4a, 4b, 1b (rejected) y 1c (cancelled) (Alternativa B)', async () => {
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));

    // Acción 1b (rejected) directa desde cliente -> DENEGADA incluso para propietario
    const bRej = writeBatch(ownerDb);
    bRej.update(doc(ownerDb, 'auctions', 'lot_pending'), {
      status: 'rejected',
      cancelReason: 'Documentación gráfica insuficiente en revisión',
      updatedAt: serverTimestamp(),
    });
    bRej.set(doc(ownerDb, 'auditLogs', 'log_reject_lot_pending'), {
      id: 'log_reject_lot_pending',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'auction_reject',
      targetType: 'auction',
      targetId: 'lot_pending',
      summary: 'Intento directo 1b desde cliente',
      createdAt: serverTimestamp(),
    });
    await assertSemanticFails(bRej.commit());

    // Acción 1c (cancelled) directa desde cliente -> DENEGADA incluso para propietario
    const bCan = writeBatch(ownerDb);
    bCan.update(doc(ownerDb, 'auctions', 'lot_active'), {
      status: 'cancelled',
      cancelReason: 'Cancelación administrativa justificada',
      updatedAt: serverTimestamp(),
    });
    bCan.set(doc(ownerDb, 'auditLogs', 'log_cancel_lot_active'), {
      id: 'log_cancel_lot_active',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'auction_cancel',
      targetType: 'auction',
      targetId: 'lot_active',
      summary: 'Intento directo 1c desde cliente',
      createdAt: serverTimestamp(),
    });
    await assertSemanticFails(bCan.commit());
  });
});

describe('12. Alternativa B — Cierre de bypass directo y endurecimiento ADV-01, ADV-03, ADV-06, isAdmin() y /apiIdempotency', () => {
  it('ALT-B-01: cierra escrituras directas en /private/details, /snapshots/approved, /auditLogs trasladados, notificaciones de moderación y /apiIdempotency (incluso para propietario)', async () => {
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));

    // 1. /private/details: create y update cerrados para todos; lectura sigue permitida a vendedor y admin, denegada a pujador
    await assertSucceeds(getDoc(doc(sellerDb, 'auctions', 'lot_active', 'private', 'details')));
    await assertSucceeds(getDoc(doc(ownerDb, 'auctions', 'lot_active', 'private', 'details')));
    await assertFails(getDoc(doc(bidderDb, 'auctions', 'lot_active', 'private', 'details')));
    await assertFails(
      setDoc(
        doc(ownerDb, 'auctions', 'lot_new_priv', 'private', 'details'),
        makePrivateDetailsDoc('lot_new_priv', 'ownerAdmin', 20000, {
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      )
    );
    await assertFails(
      updateDoc(doc(sellerDb, 'auctions', 'lot_draft', 'private', 'details'), {
        reservePrice: 29000,
        updatedAt: serverTimestamp(),
      })
    );

    // 2. /auditLogs: acciones trasladadas al backend bloqueadas desde cliente incluso para propietario
    for (const [id, action] of [
      ['log_sub_lot_active', 'auction_submitted'],
      ['log_approve_lot_pending', 'auction_approve'],
      ['log_reject_lot_pending', 'auction_reject'],
      ['log_cancel_lot_active', 'auction_cancel'],
    ] as const) {
      await assertFails(
        setDoc(doc(ownerDb, 'auditLogs', id), {
          id,
          actorId: 'ownerAdmin',
          actorName: 'Propietario',
          actorRole: 'admin',
          action,
          targetType: 'auction',
          targetId: 'lot_active',
          summary: 'Intento de bypass de auditoría trasladada',
          createdAt: serverTimestamp(),
        })
      );
    }

    // 3. /users/{uid}/notifications: tipos de moderación cerrados desde cliente; type='system' sigue operativo
    for (const modType of ['auction_approved', 'auction_rejected', 'auction_cancelled'] as const) {
      await assertFails(
        setDoc(doc(ownerDb, 'users', 'seller1', 'notifications', `ntf_${modType}_lot_active`), {
          id: `ntf_${modType}_lot_active`,
          userId: 'seller1',
          type: modType,
          title: 'Moderación directa',
          message: 'Intento directo desde cliente.',
          auctionId: 'lot_active',
          read: false,
          createdAt: serverTimestamp(),
        })
      );
    }
    await assertSucceeds(
      setDoc(doc(ownerDb, 'users', 'seller1', 'notifications', 'ntf_sys_ok_1'), {
        id: 'ntf_sys_ok_1',
        userId: 'seller1',
        type: 'system',
        title: 'Aviso del sistema',
        message: 'Notificación de sistema legítima.',
        read: false,
        createdAt: serverTimestamp(),
      })
    );

    // 4. /apiIdempotency/{keyId}: lectura y escritura DENEGADAS incluso para propietario
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(dbOf(ctx), 'apiIdempotency', 'seller1_hash123'), {
        actorUid: 'seller1',
        status: 'committed',
      });
    });
    await assertFails(getDoc(doc(ownerDb, 'apiIdempotency', 'seller1_hash123')));
    await assertFails(
      setDoc(doc(ownerDb, 'apiIdempotency', 'ownerAdmin_hack'), {
        actorUid: 'ownerAdmin',
        status: 'committed',
      })
    );
  });

  it('ADV-01: conserva excepción isOwnerAdmin() sin /users/{uid} en Acción 3 y bloquea suspendidos, sin perfil y delegados suspendidos', async () => {
    const pastEnd = Timestamp.fromMillis(nowFloorSecMs() - 20_000);

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      // Eliminar perfil /users/ownerAdmin para demostrar la excepción legítima de isOwnerAdmin()
      await deleteDoc(doc(db, 'users', 'ownerAdmin'));
      await setDoc(
        doc(db, 'auctions', 'lot_adv01_exp'),
        makeAuctionDoc('lot_adv01_exp', 'seller1', {
          status: 'active',
          endsAt: pastEnd,
          hasReserve: true,
          reserveMet: true,
          currentBid: 26000,
          bidCount: 1,
          highestBidderId: 'bidder1',
          highestBidderName: 'Pujador 1',
          lastBidId: 'bid_adv01_1',
        })
      );
      await setDoc(
        doc(db, 'auctions', 'lot_adv01_exp', 'private', 'details'),
        makePrivateDetailsDoc('lot_adv01_exp', 'seller1', 25000)
      );
    });

    const suspendedUserDb = dbOf(authCtx('suspendedUser', 'suspended@autosubastas.es'));
    const suspendedAdminDb = dbOf(authCtx('suspendedAdmin', 'suspended_mod@autosubastas.es'));
    const orphanAdminDb = dbOf(authCtx('orphanAdmin', 'orphan_mod@autosubastas.es'));
    const ghostUserDb = dbOf(authCtx('ghostUser', 'ghost@autosubastas.es'));
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));

    for (const blockedDb of [suspendedUserDb, suspendedAdminDb, orphanAdminDb, ghostUserDb]) {
      await assertSemanticFails(
        updateDoc(doc(blockedDb, 'auctions', 'lot_adv01_exp'), {
          status: 'ended_sold',
          reserveMet: true,
          updatedAt: serverTimestamp(),
        })
      );
    }

    // Propietario sin documento /users/ownerAdmin SÍ puede cerrar la subasta vencida
    await assertSucceeds(
      updateDoc(doc(ownerDb, 'auctions', 'lot_adv01_exp'), {
        status: 'ended_sold',
        reserveMet: true,
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('ADV-03: impide reutilizar una puja histórica preexistente (exists(bidPath)) y exige id/auctionId/createdAt == request.time en Acción 2', async () => {
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    const lotSnap = await getDoc(doc(bidderDb, 'auctions', 'lot_active'));
    const endsAt = lotSnap.data()!.endsAt as Timestamp;

    // Sembrar una puja histórica preexistente bajo el mismo ID que el atacante intentará reutilizar
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(dbOf(ctx), 'auctions', 'lot_active', 'bids', 'bid_historical_replay'), {
        id: 'bid_historical_replay',
        auctionId: 'lot_active',
        bidderId: 'bidder1',
        bidderName: 'Pujador 1',
        amount: 21000,
        createdAt: Timestamp.fromMillis(nowFloorSecMs() - 300_000),
      });
    });

    // 1. Intentar actualizar /auctions reutilizando bid_historical_replay sin crear nueva puja -> DENEGADO
    const replayBatch = writeBatch(bidderDb);
    replayBatch.update(doc(bidderDb, 'auctions', 'lot_active'), {
      currentBid: 21000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_historical_replay',
      reserveMet: false,
      endsAt,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(replayBatch, bidderDb, {
      bidId: 'bid_historical_replay',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_active',
      amount: 21000,
    });
    await assertSemanticFails(replayBatch.commit());

    // 2. Intentar sobrescribir/reusar bid_historical_replay en batch -> DENEGADO (update de bid prohibido + !exists)
    const overwriteBatch = writeBatch(bidderDb);
    overwriteBatch.set(doc(bidderDb, 'auctions', 'lot_active', 'bids', 'bid_historical_replay'), {
      id: 'bid_historical_replay',
      auctionId: 'lot_active',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 21000,
      createdAt: serverTimestamp(),
    });
    overwriteBatch.update(doc(bidderDb, 'auctions', 'lot_active'), {
      currentBid: 21000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_historical_replay',
      reserveMet: false,
      endsAt,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(overwriteBatch, bidderDb, {
      bidId: 'bid_historical_replay',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_active',
      amount: 21000,
    });
    await assertSemanticFails(overwriteBatch.commit());

    // 3. Nueva puja legítima con createdAt == request.time -> PERMITIDA
    const freshBatch = writeBatch(bidderDb);
    freshBatch.set(doc(bidderDb, 'auctions', 'lot_active', 'bids', 'bid_fresh_adv03'), {
      id: 'bid_fresh_adv03',
      auctionId: 'lot_active',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 21000,
      createdAt: serverTimestamp(),
    });
    freshBatch.update(doc(bidderDb, 'auctions', 'lot_active'), {
      currentBid: 21000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_fresh_adv03',
      reserveMet: false,
      endsAt,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(freshBatch, bidderDb, {
      bidId: 'bid_fresh_adv03',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      auctionId: 'lot_active',
      amount: 21000,
    });
    await assertSucceeds(freshBatch.commit());
  });

  it('ADV-06: isValidActiveUserDoc aplica hasOnly(14) + 8 obligatorias y bloquea perfiles corruptos o con clave 15ª sin romper los 6 campos opcionales válidos', async () => {
    const pastEnd = Timestamp.fromMillis(nowFloorSecMs() - 15_000);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      // Usuario con clave extra no autorizada (15ª clave / fuera de allowlist)
      await setDoc(
        doc(db, 'users', 'extraKeyUser'),
        makeUserDoc('extraKeyUser', 'extra@autosubastas.es', {
          unauthorizedExtra: 'boom',
        })
      );
      // Usuario con los 8 campos obligatorios + los 6 opcionales legítimos (= 14 claves exactas)
      await setDoc(
        doc(db, 'users', 'fullValidUser'),
        makeUserDoc('fullValidUser', 'full@autosubastas.es', {
          phone: '+34600112233',
          province: 'Madrid',
          city: 'Madrid',
          photoURL: 'https://example.com/avatar.jpg',
          suspendedReason: '',
          lastAdminAuditLogId: 'log_usr_react_1',
        })
      );
      await setDoc(
        doc(db, 'auctions', 'lot_adv06_exp'),
        makeAuctionDoc('lot_adv06_exp', 'seller1', {
          status: 'active',
          endsAt: pastEnd,
          hasReserve: false,
          reserveMet: false,
          currentBid: 0,
          bidCount: 0,
        })
      );
      await setDoc(
        doc(db, 'auctions', 'lot_adv06_exp', 'private', 'details'),
        makePrivateDetailsDoc('lot_adv06_exp', 'seller1', 0)
      );
    });

    const extraKeyDb = dbOf(authCtx('extraKeyUser', 'extra@autosubastas.es'));
    const fullValidDb = dbOf(authCtx('fullValidUser', 'full@autosubastas.es'));

    // Usuario con clave extra -> DENEGADO en Acción 3 y en Acción 2
    await assertSemanticFails(
      updateDoc(doc(extraKeyDb, 'auctions', 'lot_adv06_exp'), {
        status: 'ended_no_sale',
        reserveMet: false,
        updatedAt: serverTimestamp(),
      })
    );

    const lotSnap = await getDoc(doc(extraKeyDb, 'auctions', 'lot_active'));
    const activeEnds = lotSnap.data()!.endsAt as Timestamp;
    const extraBid = writeBatch(extraKeyDb);
    extraBid.set(doc(extraKeyDb, 'auctions', 'lot_active', 'bids', 'bid_extra_usr'), {
      id: 'bid_extra_usr',
      auctionId: 'lot_active',
      bidderId: 'extraKeyUser',
      bidderName: 'Extra Key',
      amount: 21000,
      createdAt: serverTimestamp(),
    });
    extraBid.update(doc(extraKeyDb, 'auctions', 'lot_active'), {
      currentBid: 21000,
      bidCount: 1,
      highestBidderId: 'extraKeyUser',
      highestBidderName: 'Extra Key',
      lastBidId: 'bid_extra_usr',
      reserveMet: false,
      endsAt: activeEnds,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(extraBid, extraKeyDb, {
      bidId: 'bid_extra_usr',
      bidderId: 'extraKeyUser',
      bidderName: 'Extra Key',
      auctionId: 'lot_active',
      amount: 21000,
    });
    await assertSemanticFails(extraBid.commit());

    // Usuario con las 14 claves legítimas completas -> PERMITIDO en Acción 3 y Acción 2 (presupuesto CEL)
    await assertSucceeds(
      updateDoc(doc(fullValidDb, 'auctions', 'lot_adv06_exp'), {
        status: 'ended_no_sale',
        reserveMet: false,
        updatedAt: serverTimestamp(),
      })
    );

    const fullValidBid = writeBatch(fullValidDb);
    fullValidBid.set(doc(fullValidDb, 'auctions', 'lot_active', 'bids', 'bid_full_valid_adv06'), {
      id: 'bid_full_valid_adv06',
      auctionId: 'lot_active',
      bidderId: 'fullValidUser',
      bidderName: 'Usuario Completo',
      amount: 21000,
      createdAt: serverTimestamp(),
    });
    fullValidBid.update(doc(fullValidDb, 'auctions', 'lot_active'), {
      currentBid: 21000,
      bidCount: 1,
      highestBidderId: 'fullValidUser',
      highestBidderName: 'Usuario Completo',
      lastBidId: 'bid_full_valid_adv06',
      reserveMet: false,
      endsAt: activeEnds,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(fullValidBid, fullValidDb, {
      bidId: 'bid_full_valid_adv06',
      bidderId: 'fullValidUser',
      bidderName: 'Usuario Completo',
      auctionId: 'lot_active',
      amount: 21000,
    });
    await assertSucceeds(fullValidBid.commit());

    // Casos negativos ADV-06: campos opcionales corruptos y campos obligatorios corruptos
    const nowPast = Timestamp.fromMillis(nowFloorSecMs() - 60_000);
    const corruptProfiles: Array<{ uid: string; email: string; overrides: Record<string, unknown> }> = [
      { uid: 'corruptPhoneUser', email: 'cphone@autosubastas.es', overrides: { phone: 123456789 } },
      { uid: 'corruptPhotoUser', email: 'cphoto@autosubastas.es', overrides: { photoURL: `https://example.com/${'a'.repeat(500)}` } },
      { uid: 'corruptProvinceUser', email: 'cprov@autosubastas.es', overrides: { province: true } },
      { uid: 'corruptCityUser', email: 'ccity@autosubastas.es', overrides: { city: 'c'.repeat(81) } },
      { uid: 'corruptSuspendedReasonUser', email: 'csusp@autosubastas.es', overrides: { suspendedReason: 42 } },
      { uid: 'corruptAuditRefUser', email: 'caudit@autosubastas.es', overrides: { lastAdminAuditLogId: 'x'.repeat(129) } },
      { uid: 'corruptDisplayNameUser', email: 'cname@autosubastas.es', overrides: { displayName: 'A' } },
      { uid: 'corruptRoleUser', email: 'crole@autosubastas.es', overrides: { role: 'admin' } },
    ];

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      await setDoc(
        doc(db, 'auctions', 'lot_adv06_exp2'),
        makeAuctionDoc('lot_adv06_exp2', 'seller1', {
          status: 'active',
          endsAt: pastEnd,
          hasReserve: false,
          reserveMet: false,
          currentBid: 0,
          bidCount: 0,
        })
      );
      await setDoc(
        doc(db, 'auctions', 'lot_adv06_exp2', 'private', 'details'),
        makePrivateDetailsDoc('lot_adv06_exp2', 'seller1', 0)
      );
      for (const p of corruptProfiles) {
        await setDoc(doc(db, 'users', p.uid), makeUserDoc(p.uid, p.email, p.overrides));
      }
      // Delegado con /admins válido pero campo opcional corrupto en /users
      await setDoc(doc(db, 'admins', 'corruptPhoneUser'), {
        uid: 'corruptPhoneUser',
        email: 'cphone@autosubastas.es',
        grantedBy: 'ownerAdmin',
        auditLogId: 'log_adm_grant_corrupt_phone',
        createdAt: nowPast,
      });
    });

    for (const p of corruptProfiles) {
      const corruptDb = dbOf(authCtx(p.uid, p.email));
      // Acción 3 (cierre vencido) -> DENEGADO
      await assertSemanticFails(
        updateDoc(doc(corruptDb, 'auctions', 'lot_adv06_exp2'), {
          status: 'ended_no_sale',
          reserveMet: false,
          updatedAt: serverTimestamp(),
        })
      );

      // Acción 2 (puja) -> DENEGADO
      const badBidId = `bid_corrupt_${p.uid}`;
      const badBid = writeBatch(corruptDb);
      badBid.set(doc(corruptDb, 'auctions', 'lot_active', 'bids', badBidId), {
        id: badBidId,
        auctionId: 'lot_active',
        bidderId: p.uid,
        bidderName: 'Usuario Corrupto',
        amount: 22000,
        createdAt: serverTimestamp(),
      });
      badBid.update(doc(corruptDb, 'auctions', 'lot_active'), {
        currentBid: 22000,
        bidCount: 2,
        highestBidderId: p.uid,
        highestBidderName: 'Usuario Corrupto',
        lastBidId: badBidId,
        reserveMet: false,
        endsAt: activeEnds,
        updatedAt: serverTimestamp(),
      });
      addBidAuditLog(badBid, corruptDb, {
        bidId: badBidId,
        bidderId: p.uid,
        bidderName: 'Usuario Corrupto',
        auctionId: 'lot_active',
        amount: 22000,
      });
      await assertSemanticFails(badBid.commit());
    }

    // Delegado con /users opcional corrupto (phone numérico) pierde privilegios isAdmin() en Acción 1d
    const corruptDelegatedDb = dbOf(authCtx('corruptPhoneUser', 'cphone@autosubastas.es'));
    await assertSemanticFails(
      updateDoc(doc(corruptDelegatedDb, 'auctions', 'lot_active'), {
        featured: true,
        updatedAt: serverTimestamp(),
      })
    );

    // Peor escenario CEL reproducible en Acción 2:
    // perfil completo de 14 claves + hasReserve: true + maxEndsAt + currentBid > 0 + ventana anti-sniping activa
    // + platformSettings/config + batch atómico completo (6 documentos: bid, auction, userBid, outbid, bid_placed, auditLog)
    const worstEndsMs = nowFloorSecMs() + 60_000;
    const worstExtendedEnds = Timestamp.fromMillis(worstEndsMs + 120_000);
    const worstMaxEnds = Timestamp.fromMillis(worstEndsMs + 3600_000);
    const worstAuctionDoc = makeAuctionDoc('lot_adv06_worst_cel', 'seller1', {
      status: 'active',
      hasReserve: true,
      reserveMet: false,
      currentBid: 29500,
      bidCount: 4,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_prev_4',
      endsAt: Timestamp.fromMillis(worstEndsMs),
      maxEndsAt: worstMaxEnds,
    });
    const worstPrivateDoc = makePrivateDetailsDoc('lot_adv06_worst_cel', 'seller1', 30000);

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      await setDoc(doc(db, 'auctions', 'lot_adv06_worst_cel'), worstAuctionDoc);
      await setDoc(doc(db, 'auctions', 'lot_adv06_worst_cel', 'private', 'details'), worstPrivateDoc);
    });

    const worstCelBid = writeBatch(fullValidDb);
    worstCelBid.set(doc(fullValidDb, 'auctions', 'lot_adv06_worst_cel', 'bids', 'bid_worst_cel_14'), {
      id: 'bid_worst_cel_14',
      auctionId: 'lot_adv06_worst_cel',
      bidderId: 'fullValidUser',
      bidderName: 'Usuario Completo',
      amount: 30000,
      createdAt: serverTimestamp(),
    });
    worstCelBid.update(doc(fullValidDb, 'auctions', 'lot_adv06_worst_cel'), {
      currentBid: 30000,
      bidCount: 5,
      highestBidderId: 'fullValidUser',
      highestBidderName: 'Usuario Completo',
      lastBidId: 'bid_worst_cel_14',
      reserveMet: true,
      endsAt: worstExtendedEnds,
      updatedAt: serverTimestamp(),
    });
    worstCelBid.set(doc(fullValidDb, 'userBids', 'bid_worst_cel_14'), {
      id: 'bid_worst_cel_14',
      userId: 'fullValidUser',
      auctionId: 'lot_adv06_worst_cel',
      auctionSlug: worstAuctionDoc.slug,
      auctionTitle: worstAuctionDoc.title,
      coverImage: worstAuctionDoc.coverImage,
      amount: 30000,
      createdAt: serverTimestamp(),
    });
    worstCelBid.set(doc(fullValidDb, 'users', 'bidder1', 'notifications', 'outbid_bid_worst_cel_14'), {
      id: 'outbid_bid_worst_cel_14',
      userId: 'bidder1',
      type: 'outbid',
      title: 'Tu puja ha sido superada',
      message: 'Alguien ha pujado 30.000 € en Porsche 911 Carrera 3.2 1988.',
      auctionId: 'lot_adv06_worst_cel',
      read: false,
      createdAt: serverTimestamp(),
    });
    worstCelBid.set(doc(fullValidDb, 'users', 'fullValidUser', 'notifications', 'bid_bid_worst_cel_14'), {
      id: 'bid_bid_worst_cel_14',
      userId: 'fullValidUser',
      type: 'bid_placed',
      title: 'Puja registrada',
      message: 'Has registrado una puja de 30.000 € en Porsche 911 Carrera 3.2 1988.',
      auctionId: 'lot_adv06_worst_cel',
      read: false,
      createdAt: serverTimestamp(),
    });
    addBidAuditLog(worstCelBid, fullValidDb, {
      bidId: 'bid_worst_cel_14',
      bidderId: 'fullValidUser',
      bidderName: 'Usuario Completo',
      auctionId: 'lot_adv06_worst_cel',
      amount: 30000,
    });
    await assertSucceeds(worstCelBid.commit());

    // En la misma subasta en peor caso, un usuario con campo opcional corrupto sigue bloqueado atómicamente
    const corruptWorstBid = writeBatch(corruptDelegatedDb);
    corruptWorstBid.set(
      doc(corruptDelegatedDb, 'auctions', 'lot_adv06_worst_cel', 'bids', 'bid_worst_cel_corrupt'),
      {
        id: 'bid_worst_cel_corrupt',
        auctionId: 'lot_adv06_worst_cel',
        bidderId: 'corruptPhoneUser',
        bidderName: 'Usuario Corrupto',
        amount: 30500,
        createdAt: serverTimestamp(),
      }
    );
    corruptWorstBid.update(doc(corruptDelegatedDb, 'auctions', 'lot_adv06_worst_cel'), {
      currentBid: 30500,
      bidCount: 6,
      highestBidderId: 'corruptPhoneUser',
      highestBidderName: 'Usuario Corrupto',
      lastBidId: 'bid_worst_cel_corrupt',
      reserveMet: true,
      endsAt: worstExtendedEnds,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(corruptWorstBid, corruptDelegatedDb, {
      bidId: 'bid_worst_cel_corrupt',
      bidderId: 'corruptPhoneUser',
      bidderName: 'Usuario Corrupto',
      auctionId: 'lot_adv06_worst_cel',
      amount: 30500,
    });
    await assertSemanticFails(corruptWorstBid.commit());

    // Paridad exacta en firestore.dev.rules con el mismo perfil válido de 14 claves en peor escenario CEL
    await devTestEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      await setDoc(doc(db, 'platformSettings', 'config'), makePlatformSettings());
      await setDoc(
        doc(db, 'users', 'fullValidUser'),
        makeUserDoc('fullValidUser', 'full@autosubastas.es', {
          phone: '+34600112233',
          province: 'Madrid',
          city: 'Madrid',
          photoURL: 'https://example.com/avatar.jpg',
          suspendedReason: '',
          lastAdminAuditLogId: 'log_usr_react_1',
        })
      );
      await setDoc(doc(db, 'auctions', 'lot_adv06_worst_cel'), worstAuctionDoc);
      await setDoc(doc(db, 'auctions', 'lot_adv06_worst_cel', 'private', 'details'), worstPrivateDoc);
    });
    const devFullValidDb = dbOf(
      devTestEnv.authenticatedContext('fullValidUser', {
        email: 'full@autosubastas.es',
        email_verified: true,
      })
    );
    const devWorstBid = writeBatch(devFullValidDb);
    devWorstBid.set(doc(devFullValidDb, 'auctions', 'lot_adv06_worst_cel', 'bids', 'bid_worst_dev_14'), {
      id: 'bid_worst_dev_14',
      auctionId: 'lot_adv06_worst_cel',
      bidderId: 'fullValidUser',
      bidderName: 'Usuario Completo',
      amount: 30000,
      createdAt: serverTimestamp(),
    });
    devWorstBid.update(doc(devFullValidDb, 'auctions', 'lot_adv06_worst_cel'), {
      currentBid: 30000,
      bidCount: 5,
      highestBidderId: 'fullValidUser',
      highestBidderName: 'Usuario Completo',
      lastBidId: 'bid_worst_dev_14',
      reserveMet: true,
      endsAt: worstExtendedEnds,
      updatedAt: serverTimestamp(),
    });
    addBidAuditLog(devWorstBid, devFullValidDb, {
      bidId: 'bid_worst_dev_14',
      bidderId: 'fullValidUser',
      bidderName: 'Usuario Completo',
      auctionId: 'lot_adv06_worst_cel',
      amount: 30000,
    });
    await assertSucceeds(devWorstBid.commit());
  });

  it('ADV-ADMIN: isAdmin() rechaza documentos /admins/{uid} vacíos, incompletos, auto-concedidos, con email distinto o con clave extra', async () => {
    const now = Timestamp.fromMillis(nowFloorSecMs() - 60_000);
    const badAdmins: Array<{ uid: string; email: string; adminDoc: Record<string, unknown> }> = [
      { uid: 'admEmpty', email: 'empty@autosubastas.es', adminDoc: {} },
      {
        uid: 'admNoAudit',
        email: 'noaudit@autosubastas.es',
        adminDoc: { uid: 'admNoAudit', email: 'noaudit@autosubastas.es', grantedBy: 'ownerAdmin', createdAt: now },
      },
      {
        uid: 'admSelfGrant',
        email: 'self@autosubastas.es',
        adminDoc: {
          uid: 'admSelfGrant',
          email: 'self@autosubastas.es',
          grantedBy: 'admSelfGrant',
          auditLogId: 'log_adm_self',
          createdAt: now,
        },
      },
      {
        uid: 'admEmailMismatch',
        email: 'real@autosubastas.es',
        adminDoc: {
          uid: 'admEmailMismatch',
          email: 'other@autosubastas.es',
          grantedBy: 'ownerAdmin',
          auditLogId: 'log_adm_mm',
          createdAt: now,
        },
      },
      {
        uid: 'admExtraKey',
        email: 'extrakey@autosubastas.es',
        adminDoc: {
          uid: 'admExtraKey',
          email: 'extrakey@autosubastas.es',
          grantedBy: 'ownerAdmin',
          auditLogId: 'log_adm_ek',
          createdAt: now,
          superPower: true,
        },
      },
    ];

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      for (const a of badAdmins) {
        await setDoc(doc(db, 'users', a.uid), makeUserDoc(a.uid, a.email));
        await setDoc(doc(db, 'admins', a.uid), a.adminDoc);
      }
    });

    for (const a of badAdmins) {
      const badAdminDb = dbOf(authCtx(a.uid, a.email));
      // No tiene privilegios de lectura ni Acción 1d
      await assertFails(getDoc(doc(badAdminDb, 'users', 'seller1')));
      await assertFails(
        updateDoc(doc(badAdminDb, 'auctions', 'lot_active'), {
          featured: true,
          updatedAt: serverTimestamp(),
        })
      );
    }

    // Control positivo: delegado legítimo sí mantiene privilegios en Acción 1d
    const validDelegatedDb = dbOf(authCtx('delegatedAdmin', 'mod@autosubastas.es'));
    await assertSucceeds(
      updateDoc(doc(validDelegatedDb, 'auctions', 'lot_active'), {
        featured: true,
        updatedAt: serverTimestamp(),
      })
    );
  });
});





