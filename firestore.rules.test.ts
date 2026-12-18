/**
 * AutoSubastas — Suite Ejecutable de Pruebas de Seguridad de Firestore Rules
 *
 * Ejecución recomendada (requiere Firebase Emulator Suite y Java 21+):
 *   npm run test:rules
 *
 * Ejecución directa (si el emulador ya está escuchando en 127.0.0.1:8080):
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
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';

const PROJECT_ID = 'autosubastas-rules-test';
const OWNER_EMAIL = 'stuntmanparts@gmail.com';
const SAMPLE_IMAGE_URL = 'https://res.cloudinary.com/demo/image/upload/v1/car_front.jpg';
const SAMPLE_IMAGE_URL_2 = 'https://res.cloudinary.com/demo/image/upload/v1/car_rear.jpg';
const SAMPLE_DATA_URL = 'data:image/jpeg;base64,AAAA1234567890+/==ABCDEFGHIJ';

let testEnv: RulesTestEnvironment;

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

async function seedBaseFixtures(): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = dbOf(ctx);
    const now = Timestamp.fromMillis(nowFloorSecMs() - 60_000);

    await setDoc(doc(db, 'platformSettings', 'config'), makePlatformSettings());

    await setDoc(doc(db, 'users', 'ownerAdmin'), makeUserDoc('ownerAdmin', OWNER_EMAIL));
    await setDoc(doc(db, 'users', 'delegatedAdmin'), makeUserDoc('delegatedAdmin', 'mod@autosubastas.es'));
    await setDoc(doc(db, 'admins', 'delegatedAdmin'), {
      uid: 'delegatedAdmin',
      email: 'mod@autosubastas.es',
      grantedBy: 'ownerAdmin',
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

    // Subasta pendiente de moderación
    await setDoc(
      doc(db, 'auctions', 'lot_pending'),
      makeAuctionDoc('lot_pending', 'seller1', { status: 'pending_review' })
    );
    await setDoc(
      doc(db, 'auctions', 'lot_pending', 'private', 'details'),
      makePrivateDetailsDoc('lot_pending', 'seller1', 30000)
    );
  });
}

function authCtx(uid: string, email: string, emailVerified = true): RulesTestContext {
  return testEnv.authenticatedContext(uid, {
    email,
    email_verified: emailVerified,
  });
}

beforeAll(async () => {
  const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: '127.0.0.1',
      port: 8080,
    },
  });
});

afterAll(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await seedBaseFixtures();
});

describe('1. Dirty Dozen — Ataques Críticos (deben ser DENEGADOS)', () => {
  it('DD-01: impide auto-elevación a role=admin en el registro de usuario', async () => {
    const attackerDb = dbOf(authCtx('attacker1', 'attacker@evil.com'));
    await assertFails(
      setDoc(doc(attackerDb, 'users', 'attacker1'), {
        uid: 'attacker1',
        email: 'attacker@evil.com',
        displayName: 'Atacante',
        role: 'admin',
        accountType: 'standard',
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('DD-02: impide auto-creación en /admins/{uid} desde una cuenta normal', async () => {
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    await assertFails(
      setDoc(doc(bidderDb, 'admins', 'bidder1'), {
        uid: 'bidder1',
        email: 'bidder1@autosubastas.es',
        grantedBy: 'bidder1',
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

    // Importe inferior a startingPrice (20000)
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
    await assertFails(lowBatch.commit());

    // Subasta vencida (endsAt en el pasado)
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

  it('DD-11: rechaza IDs inválidos y payloads que superan los límites de tamaño', async () => {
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

describe('2. Correcciones de Auditoría — Reserva, Anti-Sniping, Índices y Notificaciones', () => {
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
    await assertFails(spoofFalse.commit());

    // 3. Admin intentando alterar manualmente reserveMet: true -> DENEGADO
    await assertFails(
      updateDoc(doc(ownerDb, 'auctions', 'lot_active'), {
        reserveMet: true,
        updatedAt: serverTimestamp(),
      })
    );

    // 4. Puja legítima de 26.000 € con reserveMet: true -> PERMITIDO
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
    await assertSucceeds(validReserveBid.commit());
  });

  it('AUD-02: aplica anti-sniping solo dentro de la ventana y por los segundos exactos configurados', async () => {
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    const lotSnap = await getDoc(doc(bidderDb, 'auctions', 'lot_active'));
    const farEndsAt = lotSnap.data()!.endsAt as Timestamp;

    // 1. Fuera de ventana (falta 1 hora): intentar ampliar 120s -> DENEGADO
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
    await assertFails(badEarlyExtend.commit());

    // 2. Subasta dentro de ventana (quedan 60s, ventana 120s, extensión 120s)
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

    // 2a. Extensión arbitraria (+60s en lugar de +120s) -> DENEGADO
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
    await assertFails(wrongExt.commit());

    // 2b. Extensión exacta (+120s) -> PERMITIDO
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
    await assertSucceeds(exactExt.commit());
  });

  it('AUD-03: impide falsificar entradas en /userBids con importe o subasta alterados', async () => {
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    const lotSnap = await getDoc(doc(bidderDb, 'auctions', 'lot_active'));
    const lot = lotSnap.data()!;

    // Importe manipulado en userBids (99999 vs 20500 real) -> DENEGADO
    const forgedIndex = writeBatch(bidderDb);
    forgedIndex.set(doc(bidderDb, 'auctions', 'lot_active', 'bids', 'bid_idx_bad'), {
      id: 'bid_idx_bad',
      auctionId: 'lot_active',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 20500,
      createdAt: serverTimestamp(),
    });
    forgedIndex.update(doc(bidderDb, 'auctions', 'lot_active'), {
      currentBid: 20500,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_idx_bad',
      reserveMet: false,
      endsAt: lot.endsAt,
      updatedAt: serverTimestamp(),
    });
    forgedIndex.set(doc(bidderDb, 'userBids', 'bid_idx_bad'), {
      id: 'bid_idx_bad',
      userId: 'bidder1',
      auctionId: 'lot_active',
      auctionSlug: lot.slug,
      auctionTitle: lot.title,
      coverImage: lot.coverImage,
      amount: 99999,
      createdAt: serverTimestamp(),
    });
    await assertFails(forgedIndex.commit());

    // Entrada fiel al documento original de puja -> PERMITIDO
    const validIndex = writeBatch(bidderDb);
    validIndex.set(doc(bidderDb, 'auctions', 'lot_active', 'bids', 'bid_idx_ok'), {
      id: 'bid_idx_ok',
      auctionId: 'lot_active',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 20500,
      createdAt: serverTimestamp(),
    });
    validIndex.update(doc(bidderDb, 'auctions', 'lot_active'), {
      currentBid: 20500,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_idx_ok',
      reserveMet: false,
      endsAt: lot.endsAt,
      updatedAt: serverTimestamp(),
    });
    validIndex.set(doc(bidderDb, 'userBids', 'bid_idx_ok'), {
      id: 'bid_idx_ok',
      userId: 'bidder1',
      auctionId: 'lot_active',
      auctionSlug: lot.slug,
      auctionTitle: lot.title,
      coverImage: lot.coverImage,
      amount: 20500,
      createdAt: serverTimestamp(),
    });
    await assertSucceeds(validIndex.commit());
  });

  it('AUD-04: permite notificación outbid solo al anterior highestBidderId real con ID determinista', async () => {
    // Preparar subasta donde bidder1 es el máximo pujador actual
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
    const endsAt = lotSnap.data()!.endsAt as Timestamp;

    // 1. Notificación outbid dirigida a seller1 (NO era highestBidderId) -> DENEGADO
    const wrongRecipient = writeBatch(bidder2Db);
    wrongRecipient.set(doc(bidder2Db, 'auctions', 'lot_active', 'bids', 'bid_outbid_bad'), {
      id: 'bid_outbid_bad',
      auctionId: 'lot_active',
      bidderId: 'bidder2',
      bidderName: 'Pujador 2',
      amount: 22000,
      createdAt: serverTimestamp(),
    });
    wrongRecipient.update(doc(bidder2Db, 'auctions', 'lot_active'), {
      currentBid: 22000,
      bidCount: 2,
      highestBidderId: 'bidder2',
      highestBidderName: 'Pujador 2',
      lastBidId: 'bid_outbid_bad',
      reserveMet: false,
      endsAt,
      updatedAt: serverTimestamp(),
    });
    wrongRecipient.set(doc(bidder2Db, 'users', 'seller1', 'notifications', 'outbid_bid_outbid_bad'), {
      id: 'outbid_bid_outbid_bad',
      userId: 'seller1',
      type: 'outbid',
      title: 'Spam',
      message: 'Notificación falsa a un tercero',
      auctionId: 'lot_active',
      read: false,
      createdAt: serverTimestamp(),
    });
    await assertFails(wrongRecipient.commit());

    // 2. Spam suelto sin nueva puja -> DENEGADO
    await assertFails(
      setDoc(doc(bidder2Db, 'users', 'bidder1', 'notifications', 'spam_1'), {
        id: 'spam_1',
        userId: 'bidder1',
        type: 'outbid',
        title: 'Spam',
        message: 'Sin puja real',
        auctionId: 'lot_active',
        read: false,
        createdAt: serverTimestamp(),
      })
    );

    // 3. Notificación legítima outbid_${bidId} al anterior highestBidderId (bidder1) -> PERMITIDO
    const validOutbid = writeBatch(bidder2Db);
    validOutbid.set(doc(bidder2Db, 'auctions', 'lot_active', 'bids', 'bid_outbid_ok'), {
      id: 'bid_outbid_ok',
      auctionId: 'lot_active',
      bidderId: 'bidder2',
      bidderName: 'Pujador 2',
      amount: 22000,
      createdAt: serverTimestamp(),
    });
    validOutbid.update(doc(bidder2Db, 'auctions', 'lot_active'), {
      currentBid: 22000,
      bidCount: 2,
      highestBidderId: 'bidder2',
      highestBidderName: 'Pujador 2',
      lastBidId: 'bid_outbid_ok',
      reserveMet: false,
      endsAt,
      updatedAt: serverTimestamp(),
    });
    validOutbid.set(doc(bidder2Db, 'users', 'bidder1', 'notifications', 'outbid_bid_outbid_ok'), {
      id: 'outbid_bid_outbid_ok',
      userId: 'bidder1',
      type: 'outbid',
      title: 'Han superado tu puja',
      message: 'Nueva puja máxima de 22.000 €.',
      auctionId: 'lot_active',
      read: false,
      createdAt: serverTimestamp(),
    });
    await assertSucceeds(validOutbid.commit());
  });
});

describe('3. Correcciones de Auditoría — Arrays, RBAC Admin, Auditoría, Cierre y Media', () => {
  it('AUD-05: valida todos los elementos de highlights y galleryImages (no solo el índice 0)', async () => {
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));
    const endsAt = Timestamp.fromMillis(nowFloorSecMs() + 7 * 86400_000);

    // 1. Segundo elemento de galleryImages con protocolo javascript: -> DENEGADO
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
    await assertFails(badGalleryBatch.commit());

    // 2. Segundo elemento de highlights con objeto en vez de string -> DENEGADO
    const badHighlightBatch = writeBatch(sellerDb);
    badHighlightBatch.set(
      doc(sellerDb, 'auctions', 'lot_bad_hl'),
      makeAuctionDoc('lot_bad_hl', 'seller1', {
        status: 'pending_review',
        hasReserve: false,
        highlights: ['Correcto', { malicioso: true }],
        startsAt: serverTimestamp(),
        endsAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    badHighlightBatch.set(
      doc(sellerDb, 'auctions', 'lot_bad_hl', 'private', 'details'),
      makePrivateDetailsDoc('lot_bad_hl', 'seller1', 0, {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(badHighlightBatch.commit());
  });

  it('AUD-06: solo el administrador propietario puede conceder/revocar admins; el delegado modera subastas', async () => {
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));
    const delegatedDb = dbOf(authCtx('delegatedAdmin', 'mod@autosubastas.es'));

    // 1. Delegado intenta conceder admin a bidder1 -> DENEGADO
    await assertFails(
      setDoc(doc(delegatedDb, 'admins', 'bidder1'), {
        uid: 'bidder1',
        email: 'bidder1@autosubastas.es',
        grantedBy: 'delegatedAdmin',
        createdAt: serverTimestamp(),
      })
    );

    // 2. Delegado intenta suspender al propietario -> DENEGADO
    await assertFails(
      updateDoc(doc(delegatedDb, 'users', 'ownerAdmin'), {
        status: 'suspended',
        suspendedReason: 'Intento hostil',
        updatedAt: serverTimestamp(),
      })
    );

    // 3. Delegado SÍ puede aprobar una subasta pendiente -> PERMITIDO
    await assertSucceeds(
      updateDoc(doc(delegatedDb, 'auctions', 'lot_pending'), {
        status: 'active',
        startsAt: serverTimestamp(),
        endsAt: Timestamp.fromMillis(nowFloorSecMs() + 7 * 86400_000),
        updatedAt: serverTimestamp(),
      })
    );

    // 4. Propietario SÍ puede conceder y revocar rol de administrador -> PERMITIDO
    await assertSucceeds(
      setDoc(doc(ownerDb, 'admins', 'bidder1'), {
        uid: 'bidder1',
        email: 'bidder1@autosubastas.es',
        grantedBy: 'ownerAdmin',
        createdAt: serverTimestamp(),
      })
    );
    await assertSucceeds(deleteDoc(doc(ownerDb, 'admins', 'bidder1')));
  });

  it('AUD-07: vincula auditLogs de usuarios a operaciones reales e impide fabricar acciones admin', async () => {
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));

    // 1. Usuario normal fabrica acción administrativa -> DENEGADO
    await assertFails(
      setDoc(doc(bidderDb, 'auditLogs', 'fake_admin_log'), {
        id: 'fake_admin_log',
        actorId: 'bidder1',
        actorName: 'Pujador 1',
        actorRole: 'admin',
        action: 'auction_approve',
        targetType: 'auction',
        targetId: 'lot_active',
        summary: 'Aprobación falsa',
        createdAt: serverTimestamp(),
      })
    );

    // 2. Usuario normal intenta crear log de puja sin transacción de puja -> DENEGADO
    await assertFails(
      setDoc(doc(bidderDb, 'auditLogs', 'log_bid_fake123'), {
        id: 'log_bid_fake123',
        actorId: 'bidder1',
        actorName: 'Pujador 1',
        actorRole: 'user',
        action: 'bid_placed',
        targetType: 'auction',
        targetId: 'lot_active',
        summary: 'Puja inexistente',
        createdAt: serverTimestamp(),
      })
    );

    // 3. Usuario normal crea log de puja en el mismo batch atómico que su puja real -> PERMITIDO
    const lotSnap = await getDoc(doc(bidderDb, 'auctions', 'lot_active'));
    const endsAt = lotSnap.data()!.endsAt as Timestamp;
    const batch = writeBatch(bidderDb);
    batch.set(doc(bidderDb, 'auctions', 'lot_active', 'bids', 'bid_with_log'), {
      id: 'bid_with_log',
      auctionId: 'lot_active',
      bidderId: 'bidder1',
      bidderName: 'Pujador 1',
      amount: 21000,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(bidderDb, 'auctions', 'lot_active'), {
      currentBid: 21000,
      bidCount: 1,
      highestBidderId: 'bidder1',
      highestBidderName: 'Pujador 1',
      lastBidId: 'bid_with_log',
      reserveMet: false,
      endsAt,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(bidderDb, 'auditLogs', 'log_bid_bid_with_log'), {
      id: 'log_bid_bid_with_log',
      actorId: 'bidder1',
      actorName: 'Pujador 1',
      actorRole: 'user',
      action: 'bid_placed',
      targetType: 'auction',
      targetId: 'lot_active',
      summary: 'Puja registrada por 21.000 €.',
      createdAt: serverTimestamp(),
    });
    await assertSucceeds(batch.commit());
  });

  it('AUD-08: bloquea reactivación de estados terminales y respeta la reserva al finalizar', async () => {
    const pastEnd = Timestamp.fromMillis(nowFloorSecMs() - 10_000);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      // Subasta vencida con puja de 22.000 € pero reserva de 25.000 € -> debe cerrar como ended_no_sale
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

      // Subasta vencida con puja de 27.000 € >= reserva 25.000 € -> debe cerrar como ended_sold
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

    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));

    // Intentar cerrar como ended_sold sin haber alcanzado reserva -> DENEGADO
    await assertFails(
      updateDoc(doc(bidderDb, 'auctions', 'lot_exp_no_res'), {
        status: 'ended_sold',
        reserveMet: false,
        updatedAt: serverTimestamp(),
      })
    );

    // Cerrar correctamente como ended_no_sale -> PERMITIDO
    await assertSucceeds(
      updateDoc(doc(bidderDb, 'auctions', 'lot_exp_no_res'), {
        status: 'ended_no_sale',
        reserveMet: false,
        updatedAt: serverTimestamp(),
      })
    );

    // Cerrar correctamente como ended_sold cuando la reserva se superó -> PERMITIDO
    await assertSucceeds(
      updateDoc(doc(bidderDb, 'auctions', 'lot_exp_sold'), {
        status: 'ended_sold',
        reserveMet: true,
        updatedAt: serverTimestamp(),
      })
    );

    // Intentar reactivar una subasta ya cerrada (incluso siendo admin) -> DENEGADO
    await assertFails(
      updateDoc(doc(ownerDb, 'auctions', 'lot_exp_sold'), {
        status: 'active',
        startsAt: serverTimestamp(),
        endsAt: Timestamp.fromMillis(nowFloorSecMs() + 86400_000),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('AUD-09: protege privacidad, inmutabilidad y borrado seguro de fotografías (/auctionMedia)', async () => {
    const sellerDb = dbOf(authCtx('seller1', 'seller@autosubastas.es'));
    const bidderDb = dbOf(authCtx('bidder1', 'bidder1@autosubastas.es'));
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    const ownerDb = dbOf(authCtx('ownerAdmin', OWNER_EMAIL));

    // 1. Subir fotografía vinculada a subasta pendiente -> PERMITIDO
    await assertSucceeds(
      setDoc(doc(sellerDb, 'auctionMedia', 'media_pending_1'), {
        id: 'media_pending_1',
        ownerId: 'seller1',
        auctionId: 'lot_pending',
        dataUrl: SAMPLE_DATA_URL,
        mimeType: 'image/jpeg',
        createdAt: serverTimestamp(),
      })
    );

    // 2. Visitante o pujador intenta leer foto de subasta pendiente (no publicada) -> DENEGADO
    await assertFails(getDoc(doc(anonDb, 'auctionMedia', 'media_pending_1')));
    await assertFails(getDoc(doc(bidderDb, 'auctionMedia', 'media_pending_1')));

    // 3. Propietario y administrador SÍ pueden leer la foto pendiente -> PERMITIDO
    await assertSucceeds(getDoc(doc(sellerDb, 'auctionMedia', 'media_pending_1')));
    await assertSucceeds(getDoc(doc(ownerDb, 'auctionMedia', 'media_pending_1')));

    // 4. Modificar una fotografía ya creada -> DENEGADO (inmutable)
    await assertFails(
      updateDoc(doc(sellerDb, 'auctionMedia', 'media_pending_1'), {
        dataUrl: SAMPLE_DATA_URL,
      })
    );

    // 5. Subir foto para subasta ya activa: lectura pública PERMITIDA, pero borrado por vendedor DENEGADO
    await assertSucceeds(
      setDoc(doc(sellerDb, 'auctionMedia', 'media_active_1'), {
        id: 'media_active_1',
        ownerId: 'seller1',
        auctionId: 'lot_active',
        dataUrl: SAMPLE_DATA_URL,
        mimeType: 'image/jpeg',
        createdAt: serverTimestamp(),
      })
    );
    await assertSucceeds(getDoc(doc(anonDb, 'auctionMedia', 'media_active_1')));
    await assertFails(deleteDoc(doc(sellerDb, 'auctionMedia', 'media_active_1')));

    // 6. Borrar foto propia mientras el anuncio sigue en pending_review -> PERMITIDO
    await assertSucceeds(deleteDoc(doc(sellerDb, 'auctionMedia', 'media_pending_1')));
  });
});
