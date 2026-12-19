/**
 * Suite adversarial de integración del backend selectivo contra el Emulador local de Firestore.
 * Ejecuta rutas HTTP reales sobre Express + Firebase Admin SDK (emulador 127.0.0.1:8080).
 * Jamás accede a Firebase real.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApiApp } from '../app.ts';
import type { AppCheckEnforcementMode, AppCheckVerifier } from '../auth/verifyAppCheck.ts';
import type { TokenVerifier } from '../auth/verifyRequestAuth.ts';
import { InMemoryRateLimitStore, type RateLimitConfig } from '../middleware/rateLimit.ts';

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const TEST_PROJECT_ID = 'demo-autosubastas-backend-test';
const OWNER_EMAIL = 'stuntmanparts@gmail.com';
const IMG_1 = 'https://res.cloudinary.com/demo/image/upload/v1/car_front.jpg';
const IMG_2 = 'https://res.cloudinary.com/demo/image/upload/v1/car_rear.jpg';

interface MockTokenRecord {
  uid: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  throwCode?: string;
}

const tokenMap = new Map<string, MockTokenRecord>([
  [
    'tok_seller',
    { uid: 'seller_1', email: 'seller1@autosubastas.es', email_verified: true, name: 'Carlos Sainz' },
  ],
  [
    'tok_other',
    { uid: 'other_1', email: 'other1@autosubastas.es', email_verified: true, name: 'Otro Usuario' },
  ],
  [
    'tok_delegated_admin',
    { uid: 'admin_del_1', email: 'delegado@autosubastas.es', email_verified: true, name: 'Ana Moderadora' },
  ],
  [
    'tok_owner_admin',
    { uid: 'owner_uid_1', email: OWNER_EMAIL, email_verified: true, name: 'Propietario Turbo' },
  ],
  [
    'tok_unverified',
    { uid: 'unver_1', email: 'unver@autosubastas.es', email_verified: false, name: 'Sin Verificar' },
  ],
  [
    'tok_revoked',
    { uid: 'rev_1', email: 'rev@autosubastas.es', email_verified: true, throwCode: 'auth/id-token-revoked' },
  ],
  [
    'tok_disabled',
    { uid: 'dis_1', email: 'dis@autosubastas.es', email_verified: true, throwCode: 'auth/user-disabled' },
  ],
]);

const mockAuthVerifier: TokenVerifier = {
  async verifyIdToken(idToken: string, checkRevoked: boolean) {
    expect(checkRevoked).toBe(true);
    const rec = tokenMap.get(idToken);
    if (!rec) {
      const err = new Error('Invalid token') as Error & { code: string };
      err.code = 'auth/argument-error';
      throw err;
    }
    if (rec.throwCode) {
      const err = new Error(rec.throwCode) as Error & { code: string };
      err.code = rec.throwCode;
      throw err;
    }
    return {
      uid: rec.uid,
      email: rec.email,
      email_verified: rec.email_verified,
      name: rec.name,
    };
  },
};

const mockAppCheckVerifier: AppCheckVerifier = {
  async verifyToken(appCheckToken: string) {
    if (appCheckToken !== 'valid_app_check_token') {
      throw new Error('Invalid App Check token');
    }
    return { appId: 'test-app-id' };
  },
};

async function clearEmulatorFirestore(): Promise<void> {
  const res = await fetch(
    `http://${EMULATOR_HOST}/emulator/v1/projects/${TEST_PROJECT_ID}/databases/(default)/documents`,
    { method: 'DELETE' }
  );
  if (!res.ok) {
    throw new Error(`No se pudo limpiar el emulador de Firestore: HTTP ${res.status}`);
  }
}

interface StartedTestServer {
  baseUrl: string;
  close: () => Promise<void>;
  rateLimitStore: InMemoryRateLimitStore;
}

async function startTestServer(options: {
  db: Firestore;
  appCheckMode?: AppCheckEnforcementMode;
  onAppCheckMonitorWarning?: (reason: string) => void;
  rateLimitConfig?: Partial<RateLimitConfig>;
  allowedOrigins?: string[];
  trustProxy?: boolean | number | string;
}): Promise<StartedTestServer> {
  const rateLimitStore = new InMemoryRateLimitStore();
  const app = createApiApp({
    db: options.db,
    authVerifier: mockAuthVerifier,
    appCheckVerifier: mockAppCheckVerifier,
    appCheckMode: options.appCheckMode ?? 'off',
    onAppCheckMonitorWarning: options.onAppCheckMonitorWarning,
    rateLimitStore,
    rateLimitConfig: options.rateLimitConfig,
    allowedOrigins: options.allowedOrigins,
    trustProxy: options.trustProxy ?? false,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    rateLimitStore,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function makeVehiclePayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    auctionId: 'lot_int_001',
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
    highlights: ['Libro completo', 'Matching numbers', 'ITV vigente'],
    galleryImages: [IMG_1, IMG_2],
    youtubeVideoId: '',
    itvStatus: 'en_vigor',
    mechanicalStatus: 'funciona_correctamente',
    engineStartStatus: 'arranca',
    drivableStatus: 'se_desplaza',
    pickupCondition: 'comprador',
    conditionNotes: 'Pintura original comprobada.',
    sellerDeclarationAccepted: true,
    version: 1,
    previousVersionId: '',
    startingPrice: 20000,
    minIncrement: 500,
    durationDays: 7,
    hasReserve: true,
    reservePrice: 32000,
    vin: 'WP0ZZZ91ZJS100001',
    registrationPlate: 'M-1234-KL',
    sellerPhone: '+34600000001',
    publishImmediatelyAsAdmin: false,
    ...overrides,
  };
}

async function seedUser(
  db: Firestore,
  uid: string,
  email: string,
  displayName: string,
  overrides: Record<string, unknown> = {}
): Promise<void> {
  const now = Timestamp.now();
  await db
    .collection('users')
    .doc(uid)
    .set({
      uid,
      email,
      displayName,
      role: 'user',
      accountType: 'standard',
      status: 'active',
      createdAt: now,
      updatedAt: now,
      ...overrides,
    });
}

async function seedDelegatedAdmin(
  db: Firestore,
  uid: string,
  email: string,
  overrides: Record<string, unknown> = {}
): Promise<void> {
  const now = Timestamp.now();
  await db
    .collection('admins')
    .doc(uid)
    .set({
      uid,
      email,
      grantedBy: 'owner_uid_1',
      auditLogId: 'log_adm_grant_seed_1',
      createdAt: now,
      ...overrides,
    });
}

let adminApp: App;
let db: Firestore;
let srv: StartedTestServer;

beforeAll(async () => {
  process.env.FIRESTORE_EMULATOR_HOST = EMULATOR_HOST;
  adminApp = initializeApp({ projectId: TEST_PROJECT_ID }, 'backend-integration-test-app');
  db = getFirestore(adminApp);
  srv = await startTestServer({
    db,
    rateLimitConfig: {
      ipRequestsPerMinute: 1000,
      draftPerMinutePerUid: 500,
      draftCreatesPerHourPerUid: 500,
      submitPer10MinPerUid: 500,
      submitPer10MinOwnerAdmin: 500,
      submitPer24HoursPerUid: 500,
      moderatePerMinutePerUid: 500,
      recoveryPerMinutePerUid: 500,
      maxConcurrentPerUid: 10,
      maxConcurrentGlobal: 50,
    },
  });
});

beforeEach(async () => {
  await clearEmulatorFirestore();
  srv.rateLimitStore.reset();
});

afterAll(async () => {
  await srv.close();
  await deleteApp(adminApp);
});

async function apiJson(
  baseUrl: string,
  path: string,
  options: {
    method?: string;
    token?: string;
    idempotencyKey?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
) {
  const headers: Record<string, string> = {
    ...(options.headers || {}),
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }
  if (options.body !== undefined && !headers['Content-Type'] && !headers['content-type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'POST',
    headers,
    body:
      options.body === undefined
        ? undefined
        : typeof options.body === 'string'
          ? options.body
          : JSON.stringify(options.body),
  });
  let json: Record<string, unknown> = {};
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch {
    json = {};
  }
  return { status: res.status, headers: res.headers, body: json };
}

describe('1. Autenticación, cuentas activas (ADV-06) y validación real de /admins/{uid}', () => {
  it('rechaza peticiones sin token, inválidas, revocadas, deshabilitadas o con email sin verificar', async () => {
    const noAuth = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
      body: makeVehiclePayload(),
      idempotencyKey: 'k_noauth',
    });
    expect(noAuth.status).toBe(401);
    expect(noAuth.body.code).toBe('AUTH_MISSING');

    const badAuth = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
      token: 'tok_unknown',
      body: makeVehiclePayload(),
      idempotencyKey: 'k_bad',
    });
    expect(badAuth.status).toBe(401);
    expect(badAuth.body.code).toBe('AUTH_INVALID');

    const revoked = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
      token: 'tok_revoked',
      body: makeVehiclePayload(),
      idempotencyKey: 'k_rev',
    });
    expect(revoked.status).toBe(401);
    expect(revoked.body.code).toBe('AUTH_REVOKED');

    const disabled = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
      token: 'tok_disabled',
      body: makeVehiclePayload(),
      idempotencyKey: 'k_dis',
    });
    expect(disabled.status).toBe(401);
    expect(disabled.body.code).toBe('AUTH_USER_DISABLED');

    const unverified = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
      token: 'tok_unverified',
      body: makeVehiclePayload(),
      idempotencyKey: 'k_unver',
    });
    expect(unverified.status).toBe(403);
    expect(unverified.body.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('bloquea cuentas ausentes, suspendidas, con clave extra o con campo opcional inválido (ADV-06)', async () => {
    // Ausente
    const missing = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
      token: 'tok_seller',
      idempotencyKey: 'k_u1',
      body: makeVehiclePayload(),
    });
    expect(missing.status).toBe(403);
    expect(missing.body.code).toBe('ACCOUNT_SUSPENDED_OR_INVALID');

    // Suspendida
    await seedUser(db, 'seller_1', 'seller1@autosubastas.es', 'Carlos Sainz', { status: 'suspended' });
    const suspended = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
      token: 'tok_seller',
      idempotencyKey: 'k_u2',
      body: makeVehiclePayload(),
    });
    expect(suspended.status).toBe(403);

    // Clave extra (15.ª clave)
    await seedUser(db, 'seller_1', 'seller1@autosubastas.es', 'Carlos Sainz', { rogueKey: true });
    const extraKey = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
      token: 'tok_seller',
      idempotencyKey: 'k_u3',
      body: makeVehiclePayload(),
    });
    expect(extraKey.status).toBe(403);

    // Campo opcional province > 80 UTF-16
    await seedUser(db, 'seller_1', 'seller1@autosubastas.es', 'Carlos Sainz', {
      province: 'A'.repeat(81),
    });
    const badProvince = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
      token: 'tok_seller',
      idempotencyKey: 'k_u4',
      body: makeVehiclePayload(),
    });
    expect(badProvince.status).toBe(403);

    // Campo opcional province == 80 UTF-16: permitido (paridad con firestore.rules L321)
    await seedUser(db, 'seller_1', 'seller1@autosubastas.es', 'Carlos Sainz', {
      province: 'A'.repeat(80),
    });
    const okProvince = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
      token: 'tok_seller',
      idempotencyKey: 'k_u5',
      body: makeVehiclePayload(),
    });
    expect(okProvince.status).toBe(201);
  });

  it('valida estrictamente /admins/{uid} en moderación (negativos exhaustivos + excepción ownerAdmin)', async () => {
    await seedUser(db, 'seller_1', 'seller1@autosubastas.es', 'Carlos Sainz');
    const created = await apiJson(srv.baseUrl, '/api/auctions/submit', {
      token: 'tok_seller',
      idempotencyKey: 'k_sub_admtest',
      body: makeVehiclePayload({ auctionId: 'lot_adm_test' }),
    });
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('pending_review');

    // 1. Usuario normal -> 403
    const asSeller = await apiJson(srv.baseUrl, '/api/auctions/lot_adm_test/moderate', {
      token: 'tok_seller',
      idempotencyKey: 'k_mod_1',
      body: { action: 'approve', durationDays: 7 },
    });
    expect(asSeller.status).toBe(403);
    expect(asSeller.body.code).toBe('ADMIN_REQUIRED');

    // 2. Delegado con /users activo pero SIN /admins/{uid} -> 403
    await seedUser(db, 'admin_del_1', 'delegado@autosubastas.es', 'Ana Moderadora');
    const noAdminDoc = await apiJson(srv.baseUrl, '/api/auctions/lot_adm_test/moderate', {
      token: 'tok_delegated_admin',
      idempotencyKey: 'k_mod_2',
      body: { action: 'approve', durationDays: 7 },
    });
    expect(noAdminDoc.status).toBe(403);

    // 3. /admins/{uid} vacío {} -> 403
    await db.collection('admins').doc('admin_del_1').set({});
    const emptyAdmin = await apiJson(srv.baseUrl, '/api/auctions/lot_adm_test/moderate', {
      token: 'tok_delegated_admin',
      idempotencyKey: 'k_mod_3',
      body: { action: 'approve', durationDays: 7 },
    });
    expect(emptyAdmin.status).toBe(403);

    // 4. /admins/{uid} con campo adicional -> 403
    await seedDelegatedAdmin(db, 'admin_del_1', 'delegado@autosubastas.es', { extra: true });
    const extraAdmin = await apiJson(srv.baseUrl, '/api/auctions/lot_adm_test/moderate', {
      token: 'tok_delegated_admin',
      idempotencyKey: 'k_mod_4',
      body: { action: 'approve', durationDays: 7 },
    });
    expect(extraAdmin.status).toBe(403);

    // 5. /admins/{uid} auto-concedido (grantedBy === uid) -> 403
    await seedDelegatedAdmin(db, 'admin_del_1', 'delegado@autosubastas.es', {
      grantedBy: 'admin_del_1',
    });
    const selfGranted = await apiJson(srv.baseUrl, '/api/auctions/lot_adm_test/moderate', {
      token: 'tok_delegated_admin',
      idempotencyKey: 'k_mod_5',
      body: { action: 'approve', durationDays: 7 },
    });
    expect(selfGranted.status).toBe(403);

    // 6. /admins/{uid} con auditLogId inválido -> 403
    await seedDelegatedAdmin(db, 'admin_del_1', 'delegado@autosubastas.es', {
      auditLogId: 'log_fake_123',
    });
    const badAudit = await apiJson(srv.baseUrl, '/api/auctions/lot_adm_test/moderate', {
      token: 'tok_delegated_admin',
      idempotencyKey: 'k_mod_6',
      body: { action: 'approve', durationDays: 7 },
    });
    expect(badAudit.status).toBe(403);

    // 7. /admins/{uid} con email manipulado -> 403
    await seedDelegatedAdmin(db, 'admin_del_1', 'otro@autosubastas.es');
    const badEmail = await apiJson(srv.baseUrl, '/api/auctions/lot_adm_test/moderate', {
      token: 'tok_delegated_admin',
      idempotencyKey: 'k_mod_7',
      body: { action: 'approve', durationDays: 7 },
    });
    expect(badEmail.status).toBe(403);

    // 8. /admins/{uid} válido pero /users/{uid} suspendido -> 403
    await seedDelegatedAdmin(db, 'admin_del_1', 'delegado@autosubastas.es');
    await seedUser(db, 'admin_del_1', 'delegado@autosubastas.es', 'Ana Moderadora', {
      status: 'suspended',
    });
    const suspendedAdmin = await apiJson(srv.baseUrl, '/api/auctions/lot_adm_test/moderate', {
      token: 'tok_delegated_admin',
      idempotencyKey: 'k_mod_8',
      body: { action: 'approve', durationDays: 7 },
    });
    expect(suspendedAdmin.status).toBe(403);

    // 9. Propietario (ownerAdmin) SIN documento en /users/{uid} ni /admins/{uid} -> 200 (excepción legítima)
    const asOwner = await apiJson(srv.baseUrl, '/api/auctions/lot_adm_test/moderate', {
      token: 'tok_owner_admin',
      idempotencyKey: 'k_mod_owner_ok',
      body: { action: 'approve', durationDays: 7 },
    });
    expect(asOwner.status).toBe(200);
    expect(asOwner.body).toEqual({ ok: true, auctionId: 'lot_adm_test', status: 'active' });
  });
});

describe('2. Borradores (crear + 4a), 12+12 emojis/control chars, envíos (B/C/4b) y cero confianza', () => {
  it('soporta 12 highlights de 80 emojis + caracteres de control + §¶§ y 12 fotos en draft -> 4a -> 4b', async () => {
    await seedUser(db, 'seller_1', 'seller1@autosubastas.es', 'Carlos Sainz');
    const h12 = [
      '🚗'.repeat(80),
      `Control\u001fSep1\u001eSep2\uE000§¶§👨‍👩‍👧‍👦${'🏁'.repeat(20)}`,
      ...Array.from({ length: 10 }, (_, i) => `Destacado ${i + 3} ${'🔥'.repeat(10)}`),
    ];
    const g12 = Array.from({ length: 12 }, (_, i) => `https://cdn.autosubastas.es/p_${i}.jpg`);

    // 1. Crear borrador
    const draftRes = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
      token: 'tok_seller',
      idempotencyKey: 'k_draft_12x12',
      body: makeVehiclePayload({
        auctionId: 'lot_12x12',
        highlights: h12,
        galleryImages: g12,
        sellerDeclarationAccepted: false,
      }),
    });
    expect(draftRes.status).toBe(201);
    expect(draftRes.body.auctionId).toBe('lot_12x12');

    // 2. Actualizar borrador (4a) con expectedUpdatedAtMs correcto e incorrecto
    const draftSnap = await db.collection('auctions').doc('lot_12x12').get();
    const updatedAtMs = (draftSnap.data()?.updatedAt as Timestamp).toMillis();

    const conflictUpdate = await apiJson(srv.baseUrl, '/api/auctions/lot_12x12/draft', {
      method: 'PUT',
      token: 'tok_seller',
      idempotencyKey: 'k_upd_conflict',
      body: makeVehiclePayload({
        auctionId: 'lot_12x12',
        highlights: h12,
        galleryImages: g12,
        sellerDeclarationAccepted: false,
        expectedUpdatedAtMs: updatedAtMs - 1000,
      }),
    });
    expect(conflictUpdate.status).toBe(409);
    expect(conflictUpdate.body.code).toBe('CONCURRENT_MODIFICATION');

    const okUpdate = await apiJson(srv.baseUrl, '/api/auctions/lot_12x12/draft', {
      method: 'PUT',
      token: 'tok_seller',
      idempotencyKey: 'k_upd_ok',
      body: makeVehiclePayload({
        auctionId: 'lot_12x12',
        title: 'Porsche 911 Carrera 3.2 Editado',
        highlights: h12,
        galleryImages: g12,
        sellerDeclarationAccepted: false,
        expectedUpdatedAtMs: updatedAtMs,
      }),
    });
    expect(okUpdate.status).toBe(200);

    // 3. Enviar borrador (4b) con requireAdminApproval=false -> publicación directa + snapshot de 35 claves
    await db.collection('platformSettings').doc('config').set({
      requireAdminApproval: false,
    });
    const submitRes = await apiJson(srv.baseUrl, '/api/auctions/lot_12x12/submit', {
      token: 'tok_seller',
      idempotencyKey: 'k_sub_4b',
      body: makeVehiclePayload({
        auctionId: 'lot_12x12',
        title: 'Porsche 911 Carrera 3.2 Final',
        highlights: h12,
        galleryImages: g12,
        sellerDeclarationAccepted: true,
      }),
    });
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.status).toBe('active');

    const [finalAuction, snapDoc, logDoc] = await Promise.all([
      db.collection('auctions').doc('lot_12x12').get(),
      db.collection('auctions').doc('lot_12x12').collection('snapshots').doc('approved').get(),
      db.collection('auditLogs').doc('log_sub_lot_12x12').get(),
    ]);
    expect(finalAuction.data()?.status).toBe('active');
    expect(finalAuction.data()?.maxEndsAt).toBeInstanceOf(Timestamp);
    expect(snapDoc.exists).toBe(true);
    expect(Object.keys(snapDoc.data() || {}).length).toBe(35);
    expect(logDoc.exists).toBe(true);
    expect(logDoc.data()?.actorRole).toBe('user');
  });

  it('rechaza 81 emojis en highlights, campos suplantados (zero-trust), y borradores corruptos en 4a (ADV-05)', async () => {
    await seedUser(db, 'seller_1', 'seller1@autosubastas.es', 'Carlos Sainz');

    const emoji81 = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
      token: 'tok_seller',
      idempotencyKey: 'k_e81',
      body: makeVehiclePayload({ highlights: ['🚗'.repeat(81)] }),
    });
    expect(emoji81.status).toBe(400);

    const spoofed = await apiJson(srv.baseUrl, '/api/auctions/submit', {
      token: 'tok_seller',
      idempotencyKey: 'k_spoof',
      body: makeVehiclePayload({ sellerId: 'victim_uid', status: 'active' }),
    });
    expect(spoofed.status).toBe(400);

    // Usuario normal intentando publishImmediatelyAsAdmin con requireAdminApproval=true -> se fuerza pending_review
    const sneaky = await apiJson(srv.baseUrl, '/api/auctions/submit', {
      token: 'tok_seller',
      idempotencyKey: 'k_sneaky',
      body: makeVehiclePayload({ auctionId: 'lot_sneaky', publishImmediatelyAsAdmin: true }),
    });
    expect(sneaky.status).toBe(201);
    expect(sneaky.body.status).toBe('pending_review');

    // Borrador histórico corrupto (bidCount = 1) -> bloqueado en 4a (ADV-05)
    const draftCreate = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
      token: 'tok_seller',
      idempotencyKey: 'k_corrupt_draft',
      body: makeVehiclePayload({ auctionId: 'lot_corrupt_draft', sellerDeclarationAccepted: false }),
    });
    expect(draftCreate.status).toBe(201);
    await db.collection('auctions').doc('lot_corrupt_draft').update({ bidCount: 1 });

    const editCorrupt = await apiJson(srv.baseUrl, '/api/auctions/lot_corrupt_draft/draft', {
      method: 'PUT',
      token: 'tok_seller',
      idempotencyKey: 'k_edit_corrupt',
      body: makeVehiclePayload({ auctionId: 'lot_corrupt_draft', sellerDeclarationAccepted: false }),
    });
    expect(editCorrupt.status).toBe(409);
    expect(editCorrupt.body.code).toBe('INVALID_STATE_TRANSITION');
  });
});

describe('3. Moderación completa (1a approve, 1b reject, 1c cancel), ADV-02 y colisión determinista', () => {
  it('bloquea aprobación de pending_review histórico corrupto (ADV-02) y aprueba/rechaza/cancela íntegros', async () => {
    await seedUser(db, 'seller_1', 'seller1@autosubastas.es', 'Carlos Sainz');
    await seedUser(db, 'admin_del_1', 'delegado@autosubastas.es', 'Ana Moderadora');
    await seedDelegatedAdmin(db, 'admin_del_1', 'delegado@autosubastas.es');

    // Crear 3 anuncios pendientes
    for (const id of ['lot_adv02', 'lot_rej_1', 'lot_can_1']) {
      const res = await apiJson(srv.baseUrl, '/api/auctions/submit', {
        token: 'tok_seller',
        idempotencyKey: `k_sub_${id}`,
        body: makeVehiclePayload({ auctionId: id }),
      });
      expect(res.status).toBe(201);
    }

    // Corromper /private/details de lot_adv02 (hasReserve=true pero reservePrice=0)
    await db.collection('auctions').doc('lot_adv02').collection('private').doc('details').update({
      reservePrice: 0,
    });
    const badApprove = await apiJson(srv.baseUrl, '/api/auctions/lot_adv02/moderate', {
      token: 'tok_delegated_admin',
      idempotencyKey: 'k_app_bad_priv',
      body: { action: 'approve', durationDays: 7 },
    });
    expect(badApprove.status).toBe(409);

    // Corromper eliminando /private/details
    await db.collection('auctions').doc('lot_adv02').collection('private').doc('details').delete();
    const missingPrivApprove = await apiJson(srv.baseUrl, '/api/auctions/lot_adv02/moderate', {
      token: 'tok_delegated_admin',
      idempotencyKey: 'k_app_no_priv',
      body: { action: 'approve', durationDays: 7 },
    });
    expect(missingPrivApprove.status).toBe(409);

    // Rechazo 1b por admin delegado válido + versión v2 posterior
    const rejRes = await apiJson(srv.baseUrl, '/api/auctions/lot_rej_1/moderate', {
      token: 'tok_delegated_admin',
      idempotencyKey: 'k_rej_1',
      body: { action: 'reject', reason: 'Faltan fotos detalladas de los bajos y motor.' },
    });
    expect(rejRes.status).toBe(200);
    expect(rejRes.body.status).toBe('rejected');

    const v2Res = await apiJson(srv.baseUrl, '/api/auctions/submit', {
      token: 'tok_seller',
      idempotencyKey: 'k_v2_sub',
      body: makeVehiclePayload({
        auctionId: 'lot_rej_1_v2',
        version: 2,
        previousVersionId: 'lot_rej_1',
      }),
    });
    expect(v2Res.status).toBe(201);

    // Aprobar lot_can_1 -> simular pujas -> cancelar 1c preservando pujas y tiempos intactos
    const appRes = await apiJson(srv.baseUrl, '/api/auctions/lot_can_1/moderate', {
      token: 'tok_delegated_admin',
      idempotencyKey: 'k_app_can',
      body: { action: 'approve', durationDays: 7 },
    });
    expect(appRes.status).toBe(200);

    const beforeCancelSnap = await db.collection('auctions').doc('lot_can_1').get();
    const origStartsAt = beforeCancelSnap.data()?.startsAt as Timestamp;
    const origEndsAt = beforeCancelSnap.data()?.endsAt as Timestamp;
    const origMaxEndsAt = beforeCancelSnap.data()?.maxEndsAt as Timestamp;

    await db.collection('auctions').doc('lot_can_1').update({
      bidCount: 3,
      currentBid: 25000,
      highestBidderId: 'bidder_99',
      highestBidderName: 'Laura M.',
      lastBidId: 'bid_99',
    });

    const cancelRes = await apiJson(srv.baseUrl, '/api/auctions/lot_can_1/moderate', {
      token: 'tok_delegated_admin',
      idempotencyKey: 'k_can_active',
      body: { action: 'cancel', reason: 'Incidencia documental verificada tras publicación.' },
    });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.status).toBe('cancelled');

    const afterCancel = (await db.collection('auctions').doc('lot_can_1').get()).data();
    expect(afterCancel?.status).toBe('cancelled');
    expect(afterCancel?.bidCount).toBe(3);
    expect(afterCancel?.currentBid).toBe(25000);
    expect(afterCancel?.highestBidderId).toBe('bidder_99');
    expect((afterCancel?.startsAt as Timestamp).toMillis()).toBe(origStartsAt.toMillis());
    expect((afterCancel?.endsAt as Timestamp).toMillis()).toBe(origEndsAt.toMillis());
    expect((afterCancel?.maxEndsAt as Timestamp).toMillis()).toBe(origMaxEndsAt.toMillis());

    const cancelNotif = await db
      .collection('users')
      .doc('seller_1')
      .collection('notifications')
      .doc('ntf_cancel_lot_can_1')
      .get();
    expect(cancelNotif.exists).toBe(true);
    expect(cancelNotif.data()?.type).toBe('auction_cancelled');
  });

  it('aborta atómicamente con 409 NOTIFICATION_ALREADY_EXISTS si colisiona ntf_{action}_{id}', async () => {
    await seedUser(db, 'seller_1', 'seller1@autosubastas.es', 'Carlos Sainz');
    const sub = await apiJson(srv.baseUrl, '/api/auctions/submit', {
      token: 'tok_seller',
      idempotencyKey: 'k_sub_ntfcol',
      body: makeVehiclePayload({ auctionId: 'lot_ntf_col' }),
    });
    expect(sub.status).toBe(201);

    // Pre-sembrar la notificación determinista para forzar colisión
    await db
      .collection('users')
      .doc('seller_1')
      .collection('notifications')
      .doc('ntf_approve_lot_ntf_col')
      .set({ id: 'ntf_approve_lot_ntf_col', existing: true });

    const res = await apiJson(srv.baseUrl, '/api/auctions/lot_ntf_col/moderate', {
      token: 'tok_owner_admin',
      idempotencyKey: 'k_app_ntfcol',
      body: { action: 'approve', durationDays: 7 },
    });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('NOTIFICATION_ALREADY_EXISTS');

    // Verificar atomicidad: la subasta sigue pending_review y no hay snapshot ni auditLog
    const [aucSnap, snapDoc, logDoc] = await Promise.all([
      db.collection('auctions').doc('lot_ntf_col').get(),
      db.collection('auctions').doc('lot_ntf_col').collection('snapshots').doc('approved').get(),
      db.collection('auditLogs').doc('log_approve_lot_ntf_col').get(),
    ]);
    expect(aucSnap.data()?.status).toBe('pending_review');
    expect(snapDoc.exists).toBe(false);
    expect(logDoc.exists).toBe(false);
  });
});

describe('4. Idempotencia, recuperación tras pérdida de clave, concurrencia y 503 TRANSACTION_ABORTED', () => {
  it('reproduce respuesta exacta en reintento idempotente, rechaza 409 con payload distinto y recupera tras perder clave', async () => {
    await seedUser(db, 'seller_1', 'seller1@autosubastas.es', 'Carlos Sainz');
    await seedUser(db, 'other_1', 'other1@autosubastas.es', 'Otro Usuario');

    const payload = makeVehiclePayload({ auctionId: 'lot_idem_1' });
    const first = await apiJson(srv.baseUrl, '/api/auctions/submit', {
      token: 'tok_seller',
      idempotencyKey: 'idem_exact_key_1',
      body: payload,
    });
    expect(first.status).toBe(201);

    // Reintento exacto con la misma Idempotency-Key -> 201 + X-Idempotent-Replay: true
    const replay = await apiJson(srv.baseUrl, '/api/auctions/submit', {
      token: 'tok_seller',
      idempotencyKey: 'idem_exact_key_1',
      body: payload,
    });
    expect(replay.status).toBe(201);
    expect(replay.headers.get('x-idempotent-replay')).toBe('true');
    expect(replay.body).toEqual(first.body);

    // Misma clave con payload distinto -> 409 IDEMPOTENCY_KEY_CONFLICT
    const conflict = await apiJson(srv.baseUrl, '/api/auctions/submit', {
      token: 'tok_seller',
      idempotencyKey: 'idem_exact_key_1',
      body: makeVehiclePayload({ auctionId: 'lot_idem_1', startingPrice: 25000 }),
    });
    expect(conflict.status).toBe(409);
    expect(conflict.body.code).toBe('IDEMPOTENCY_KEY_CONFLICT');

    // Recuperación segura por auctionId estable (si el frontend perdió Idempotency-Key tras recarga)
    const recovered = await apiJson(
      srv.baseUrl,
      '/api/auctions/lot_idem_1/operation-state?op=submit',
      { method: 'GET', token: 'tok_seller' }
    );
    expect(recovered.status).toBe(200);
    expect(recovered.body.recovered).toBe(true);
    expect(recovered.body.auctionId).toBe('lot_idem_1');
    expect(recovered.body.status).toBe('pending_review');

    // Otro usuario no puede consultar operation-state de subasta ajena -> 403
    const forbiddenRec = await apiJson(
      srv.baseUrl,
      '/api/auctions/lot_idem_1/operation-state?op=submit',
      { method: 'GET', token: 'tok_other' }
    );
    expect(forbiddenRec.status).toBe(403);
  });

  it('resuelve peticiones paralelas (Promise.all) sin corrupción y mapea ABORTED a 503 TRANSACTION_ABORTED', async () => {
    await seedUser(db, 'seller_1', 'seller1@autosubastas.es', 'Carlos Sainz');
    await apiJson(srv.baseUrl, '/api/auctions/submit', {
      token: 'tok_seller',
      idempotencyKey: 'k_sub_race',
      body: makeVehiclePayload({ auctionId: 'lot_race_1' }),
    });

    // Dos aprobaciones paralelas con claves distintas
    const [r1, r2] = await Promise.all([
      apiJson(srv.baseUrl, '/api/auctions/lot_race_1/moderate', {
        token: 'tok_owner_admin',
        idempotencyKey: 'k_race_a',
        body: { action: 'approve', durationDays: 7 },
      }),
      apiJson(srv.baseUrl, '/api/auctions/lot_race_1/moderate', {
        token: 'tok_owner_admin',
        idempotencyKey: 'k_race_b',
        body: { action: 'approve', durationDays: 7 },
      }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses[0]).toBe(200);
    expect([409, 503]).toContain(statuses[1]);

    // Simulación determinista de contención agotada gRPC 10 ABORTED -> 503 TRANSACTION_ABORTED + Retry-After: 1
    const fakeAbortedDb = {
      collection: db.collection.bind(db),
      async runTransaction() {
        const err = new Error('10 ABORTED: Too much contention on these documents') as Error & {
          code: number;
        };
        err.code = 10;
        throw err;
      },
    } as unknown as Firestore;

    const abortedServer = await startTestServer({ db: fakeAbortedDb });
    try {
      const res = await apiJson(abortedServer.baseUrl, '/api/auctions/lot_race_1/moderate', {
        token: 'tok_owner_admin',
        idempotencyKey: 'k_aborted_sim',
        body: { action: 'approve', durationDays: 7 },
      });
      expect(res.status).toBe(503);
      expect(res.body.code).toBe('TRANSACTION_ABORTED');
      expect(res.body.retryable).toBe(true);
      expect(res.headers.get('retry-after')).toBe('1');
    } finally {
      await abortedServer.close();
    }
  });
});

describe('5. Rate limiting, Content-Type, 100 KB, concurrencia en vuelo y App Check (off/monitor/enforce)', () => {
  it('rechaza Content-Type inválido (415) y payload > 100 KB (413)', async () => {
    const wrongCt = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
      token: 'tok_seller',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(makeVehiclePayload()),
    });
    expect(wrongCt.status).toBe(415);
    expect(wrongCt.body.code).toBe('UNSUPPORTED_MEDIA_TYPE');

    const huge = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
      token: 'tok_seller',
      body: JSON.stringify({ padding: 'x'.repeat(120_000) }),
    });
    expect(huge.status).toBe(413);
    expect(huge.body.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('aplica rate limits por IP y por UID y devuelve 429 con Retry-After', async () => {
    await seedUser(db, 'seller_1', 'seller1@autosubastas.es', 'Carlos Sainz');
    const strictSrv = await startTestServer({
      db,
      rateLimitConfig: {
        ipRequestsPerMinute: 4,
        draftPerMinutePerUid: 2,
        draftCreatesPerHourPerUid: 2,
      },
    });
    try {
      const r1 = await apiJson(strictSrv.baseUrl, '/api/auctions/drafts', {
        token: 'tok_seller',
        idempotencyKey: 'k_rl_1',
        body: makeVehiclePayload({ auctionId: 'lot_rl_1' }),
      });
      const r2 = await apiJson(strictSrv.baseUrl, '/api/auctions/drafts', {
        token: 'tok_seller',
        idempotencyKey: 'k_rl_2',
        body: makeVehiclePayload({ auctionId: 'lot_rl_2' }),
      });
      const r3 = await apiJson(strictSrv.baseUrl, '/api/auctions/drafts', {
        token: 'tok_seller',
        idempotencyKey: 'k_rl_3',
        body: makeVehiclePayload({ auctionId: 'lot_rl_3' }),
      });
      expect(r1.status).toBe(201);
      expect(r2.status).toBe(201);
      expect(r3.status).toBe(429);
      expect(r3.body.code).toBe('RATE_LIMITED');
      expect(Number(r3.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);
    } finally {
      await strictSrv.close();
    }
  });

  it('verifica App Check en modos monitor y enforce (401 si falta/inválido, 200/201 si válido)', async () => {
    await seedUser(db, 'seller_1', 'seller1@autosubastas.es', 'Carlos Sainz');

    // Modo monitor: registra advertencia pero permite
    const warnings: string[] = [];
    const monitorSrv = await startTestServer({
      db,
      appCheckMode: 'monitor',
      onAppCheckMonitorWarning: (r) => warnings.push(r),
    });
    try {
      const res = await apiJson(monitorSrv.baseUrl, '/api/auctions/drafts', {
        token: 'tok_seller',
        idempotencyKey: 'k_ac_mon',
        body: makeVehiclePayload({ auctionId: 'lot_ac_mon' }),
      });
      expect(res.status).toBe(201);
      expect(warnings).toContain('missing_app_check_token');
    } finally {
      await monitorSrv.close();
    }

    // Modo enforce: bloquea sin cabecera o con cabecera inválida, permite con válida
    const enforceSrv = await startTestServer({
      db,
      appCheckMode: 'enforce',
    });
    try {
      const noHeader = await apiJson(enforceSrv.baseUrl, '/api/auctions/drafts', {
        token: 'tok_seller',
        idempotencyKey: 'k_ac_1',
        body: makeVehiclePayload({ auctionId: 'lot_ac_1' }),
      });
      expect(noHeader.status).toBe(401);
      expect(noHeader.body.code).toBe('APP_CHECK_FAILED');

      const badHeader = await apiJson(enforceSrv.baseUrl, '/api/auctions/drafts', {
        token: 'tok_seller',
        idempotencyKey: 'k_ac_2',
        headers: { 'X-Firebase-AppCheck': 'bad_token' },
        body: makeVehiclePayload({ auctionId: 'lot_ac_2' }),
      });
      expect(badHeader.status).toBe(401);
      expect(badHeader.body.code).toBe('APP_CHECK_FAILED');

      const okHeader = await apiJson(enforceSrv.baseUrl, '/api/auctions/drafts', {
        token: 'tok_seller',
        idempotencyKey: 'k_ac_3',
        headers: { 'X-Firebase-AppCheck': 'valid_app_check_token' },
        body: makeVehiclePayload({ auctionId: 'lot_ac_3' }),
      });
      expect(okHeader.status).toBe(201);
    } finally {
      await enforceSrv.close();
    }
  });

  it('aplica lista blanca CORS estricta (nunca *) y límite de concurrencia en vuelo (429 CONCURRENCY_LIMIT_EXCEEDED)', async () => {
    // 1. CORS allowlist estricta
    const corsSrv = await startTestServer({
      db,
      allowedOrigins: ['https://app.autosubastas.es'],
    });
    try {
      const allowed = await fetch(`${corsSrv.baseUrl}/api/health`, {
        headers: { Origin: 'https://app.autosubastas.es' },
      });
      expect(allowed.status).toBe(200);
      expect(allowed.headers.get('access-control-allow-origin')).toBe('https://app.autosubastas.es');
      expect(allowed.headers.get('access-control-allow-origin')).not.toBe('*');

      const denied = await fetch(`${corsSrv.baseUrl}/api/auctions/drafts`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil.example' },
      });
      expect(denied.status).toBe(403);
      expect(denied.headers.get('access-control-allow-origin')).toBeNull();
    } finally {
      await corsSrv.close();
    }

    // 2. Concurrencia en vuelo por UID (maxConcurrentPerUid: 1)
    let releaseSlowTx!: () => void;
    const slowTxPromise = new Promise<void>((resolve) => {
      releaseSlowTx = resolve;
    });
    let enteredSlowTx!: () => void;
    const slowEntered = new Promise<void>((resolve) => {
      enteredSlowTx = resolve;
    });
    const slowDb = {
      collection: db.collection.bind(db),
      async runTransaction() {
        enteredSlowTx();
        await slowTxPromise;
        return {
          statusCode: 201,
          response: { auctionId: 'lot_conc_1', slug: 'slow', status: 'draft', created: true },
        };
      },
    } as unknown as Firestore;

    await seedUser(db, 'seller_1', 'seller1@autosubastas.es', 'Carlos Sainz');
    const concSrv = await startTestServer({
      db: slowDb,
      rateLimitConfig: { maxConcurrentPerUid: 1 },
    });
    try {
      const firstReq = apiJson(concSrv.baseUrl, '/api/auctions/drafts', {
        token: 'tok_seller',
        idempotencyKey: 'k_conc_1',
        body: makeVehiclePayload({ auctionId: 'lot_conc_1' }),
      });
      await slowEntered;

      const secondReq = await apiJson(concSrv.baseUrl, '/api/auctions/drafts', {
        token: 'tok_seller',
        idempotencyKey: 'k_conc_2',
        body: makeVehiclePayload({ auctionId: 'lot_conc_2' }),
      });
      expect(secondReq.status).toBe(429);
      expect(secondReq.body.code).toBe('CONCURRENCY_LIMIT_EXCEEDED');

      releaseSlowTx();
      const firstRes = await firstReq;
      expect(firstRes.status).toBe(201);
    } finally {
      await concSrv.close();
    }
  });
});

