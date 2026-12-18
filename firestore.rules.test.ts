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
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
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
    slug: `porsche-911-${auctionId}`,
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

    // Borrador editable del vendedor
    await setDoc(
      doc(db, 'auctions', 'lot_draft'),
      makeAuctionDoc('lot_draft', 'seller1', {
        status: 'draft',
        sellerDeclarationAccepted: false,
        sellerDeclarationUserId: '',
      })
    );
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

  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: prodRules,
      host: '127.0.0.1',
      port: 8080,
    },
  });

  devTestEnv = await initializeTestEnvironment({
    projectId: DEV_PROJECT_ID,
    firestore: {
      rules: devRules,
      host: '127.0.0.1',
      port: 8080,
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
    await assertFails(
      updateDoc(doc(fakeOwnerDb, 'auctions', 'lot_pending'), {
        status: 'active',
        startsAt: serverTimestamp(),
        endsAt: Timestamp.fromMillis(nowFloorSecMs() + 86400_000),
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
    const approveBatch = writeBatch(suspAdminDb);
    approveBatch.update(doc(suspAdminDb, 'auctions', 'lot_pending'), {
      status: 'active',
      startsAt: serverTimestamp(),
      endsAt: Timestamp.fromMillis(nowFloorSecMs() + 7 * 86400_000),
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

  it('S2-04: administrador delegado activo puede moderar subastas y cuentas estándar, pero no suspender a otro admin ni gestionar /admins', async () => {
    const delegatedDb = dbOf(authCtx('delegatedAdmin', 'mod@autosubastas.es'));

    // 1. Aprobación de subasta pendiente con instantánea inmutable + auditoría -> PERMITIDO
    const pendingSnap = await getDoc(doc(delegatedDb, 'auctions', 'lot_pending'));
    const pendingData = pendingSnap.data() as Record<string, unknown>;
    const approveBatch = writeBatch(delegatedDb);
    approveBatch.update(doc(delegatedDb, 'auctions', 'lot_pending'), {
      status: 'active',
      startsAt: serverTimestamp(),
      endsAt: Timestamp.fromMillis(nowFloorSecMs() + 7 * 86400_000),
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
      summary: 'Aprobado por administrador delegado',
      createdAt: serverTimestamp(),
    });
    await assertSucceeds(approveBatch.commit());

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

  it('S2-07: publicación de subasta exige /auditLogs/log_sub_{auctionId} atómico', async () => {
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

    // Con auditoría vinculada -> PERMITIDO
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
      summary: 'Publicación enviada a revisión',
      createdAt: serverTimestamp(),
    });
    await assertSucceeds(okBatch.commit());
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
    await assertFails(
      updateDoc(doc(ownerDb, 'auctions', 'lot_pending'), {
        status: 'active',
        startsAt: serverTimestamp(),
        endsAt: Timestamp.fromMillis(nowFloorSecMs() + 7 * 86400_000),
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

    // 4. Cancelación CON registro vinculado -> PERMITIDO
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
      summary: 'Cancelación justificada',
      createdAt: serverTimestamp(),
    });
    await assertSucceeds(cancelBatch.commit());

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
    for (const terminalId of ['lot_exp_sold', 'lot_exp_no_res', 'lot_rejected', 'lot_cancelled']) {
      await assertFails(
        updateDoc(doc(ownerDb, 'auctions', terminalId), {
          status: 'active',
          startsAt: serverTimestamp(),
          endsAt: Timestamp.fromMillis(nowFloorSecMs() + 86400_000),
          updatedAt: serverTimestamp(),
        })
      );
    }
  });
});

describe('7. Inmutabilidad Completa, Estado del Vehículo, Instantáneas, Versiones y YouTube', () => {
  it('IMM-01: permite editar borrador libremente y exige declaración de veracidad + auditoría al enviar a revisión', async () => {
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));
    const endsAt = Timestamp.fromMillis(nowFloorSecMs() + 7 * 86400_000);

    // 1. Edición en borrador (ITV, mecánica, vídeo YouTube, reserva privada) -> PERMITIDO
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
    await assertSucceeds(editDraft.commit());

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

    // 3. Enviar borrador CON declaración de veracidad + auditoría -> PERMITIDO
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
      summary: 'Borrador enviado a revisión',
      createdAt: serverTimestamp(),
    });
    await assertSucceeds(submitOk.commit());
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

  it('IMM-03: aprobación exige instantánea /snapshots/approved coincidente y la instantánea es totalmente inmutable', async () => {
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));
    const pendingSnap = await getDoc(doc(ownerDb, 'auctions', 'lot_pending'));
    const pendingData = pendingSnap.data() as Record<string, unknown>;

    // 1. Aprobación SIN instantánea -> DENEGADO
    const noSnapBatch = writeBatch(ownerDb);
    noSnapBatch.update(doc(ownerDb, 'auctions', 'lot_pending'), {
      status: 'active',
      startsAt: serverTimestamp(),
      endsAt: Timestamp.fromMillis(nowFloorSecMs() + 7 * 86400_000),
      updatedAt: serverTimestamp(),
    });
    noSnapBatch.set(doc(ownerDb, 'auditLogs', 'log_approve_lot_pending'), {
      id: 'log_approve_lot_pending',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'auction_approve',
      targetType: 'auction',
      targetId: 'lot_pending',
      summary: 'Aprobación sin instantánea',
      createdAt: serverTimestamp(),
    });
    await assertFails(noSnapBatch.commit());

    // 2. Aprobación con instantánea manipulada (distinto título) -> DENEGADO
    const badSnapBatch = writeBatch(ownerDb);
    badSnapBatch.update(doc(ownerDb, 'auctions', 'lot_pending'), {
      status: 'active',
      startsAt: serverTimestamp(),
      endsAt: Timestamp.fromMillis(nowFloorSecMs() + 7 * 86400_000),
      updatedAt: serverTimestamp(),
    });
    badSnapBatch.set(
      doc(ownerDb, 'auctions', 'lot_pending', 'snapshots', 'approved'),
      makeApprovedSnapshotDoc(
        { ...pendingData, title: 'Título manipulado en instantánea' },
        'ownerAdmin',
        'Propietario'
      )
    );
    badSnapBatch.set(doc(ownerDb, 'auditLogs', 'log_approve_lot_pending'), {
      id: 'log_approve_lot_pending',
      actorId: 'ownerAdmin',
      actorName: 'Propietario',
      actorRole: 'admin',
      action: 'auction_approve',
      targetType: 'auction',
      targetId: 'lot_pending',
      summary: 'Aprobación con instantánea manipulada',
      createdAt: serverTimestamp(),
    });
    await assertFails(badSnapBatch.commit());

    // 3. Aprobación con instantánea fiel + auditoría -> PERMITIDO; después la instantánea no se puede editar ni borrar
    const okSnapBatch = writeBatch(ownerDb);
    okSnapBatch.update(doc(ownerDb, 'auctions', 'lot_pending'), {
      status: 'active',
      startsAt: serverTimestamp(),
      endsAt: Timestamp.fromMillis(nowFloorSecMs() + 7 * 86400_000),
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
      summary: 'Aprobación completa con instantánea inmutable',
      createdAt: serverTimestamp(),
    });
    await assertSucceeds(okSnapBatch.commit());

    await assertFails(
      updateDoc(doc(ownerDb, 'auctions', 'lot_pending', 'snapshots', 'approved'), {
        title: 'Intento de alteración posterior',
      })
    );
    await assertFails(deleteDoc(doc(ownerDb, 'auctions', 'lot_pending', 'snapshots', 'approved')));
  });

  it('IMM-04 y IMM-05: permite nueva versión (v2) a partir de subasta rechazada y bloquea YouTube IDs maliciosos', async () => {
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

    // 2. Nueva versión v2 basada en lot_rejected (con ID de YouTube válido) -> PERMITIDO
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
      summary: 'Reenvío v2 tras rechazo de lot_rejected',
      createdAt: serverTimestamp(),
    });
    await assertSucceeds(resubmitBatch.commit());
  });
});

describe('8. Separación Real de Entornos y Bloqueo Absoluto de /demoAuctions en Producción (Cuarta Auditoría)', () => {
  function makeValidDemoDoc(demoId: string): Record<string, unknown> {
    const now = Timestamp.fromMillis(nowFloorSecMs());
    const endsAt = Timestamp.fromMillis(nowFloorSecMs() + 3 * 86400_000);
    return {
      id: demoId,
      slug: `demo-porsche-911-${demoId}`,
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


