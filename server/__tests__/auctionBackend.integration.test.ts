/**
 * Suite adversarial de integración del backend selectivo contra el Emulador local de Firestore.
 * Ejecuta rutas HTTP reales sobre Express + Firebase Admin SDK (emulador 127.0.0.1:8080).
 * Jamás accede a Firebase real.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { FieldValue, getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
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

describe('Segunda auditoría — Recuperación con atribución estricta, revocación admin, idempotencia y borradores corruptos', () => {
  it('permite recuperar submit tras revocar /admins/{uid} al mismo actor sin conceder permisos administrativos residuales', async () => {
    await seedUser(db, 'admin_del_1', 'delegado@autosubastas.es', 'Ana Moderadora');
    await seedDelegatedAdmin(db, 'admin_del_1', 'delegado@autosubastas.es');

    // Admin delegado envía y publica directamente en active (auditLog.actorRole === 'admin')
    const submitted = await apiJson(srv.baseUrl, '/api/auctions/submit', {
      token: 'tok_delegated_admin',
      idempotencyKey: 'k_rev_sub_1',
      body: makeVehiclePayload({
        auctionId: 'lot_rev_sub_1',
        publishImmediatelyAsAdmin: true,
      }),
    });
    expect(submitted.status).toBe(201);
    expect(submitted.body.status).toBe('active');

    // Se revoca el rol de administrador delegado eliminando /admins/admin_del_1
    await db.collection('admins').doc('admin_del_1').delete();

    // 1. El mismo UID sigue pudiendo recuperar el submit ya confirmado (solo lectura)
    const recovered = await apiJson(
      srv.baseUrl,
      '/api/auctions/lot_rev_sub_1/operation-state?op=submit',
      {
        method: 'GET',
        token: 'tok_delegated_admin',
      }
    );
    expect(recovered.status).toBe(200);
    expect(recovered.body.recovered).toBe(true);
    expect(recovered.body.status).toBe('active');

    // 2. El mismo UID revocado ya NO puede moderar ni recuperar moderación (contrato real: { action, reason })
    const modAttempt = await apiJson(srv.baseUrl, '/api/auctions/lot_rev_sub_1/moderate', {
      token: 'tok_delegated_admin',
      idempotencyKey: 'k_rev_mod_1',
      body: { action: 'cancel', reason: 'Intento tras revocación' },
    });
    expect(modAttempt.status).toBe(403);
    expect(modAttempt.body.code).toBe('ADMIN_REQUIRED');

    const modRecoveryApprove = await apiJson(
      srv.baseUrl,
      '/api/auctions/lot_rev_sub_1/operation-state?op=approve',
      {
        method: 'GET',
        token: 'tok_delegated_admin',
      }
    );
    expect(modRecoveryApprove.status).toBe(403);
    expect(modRecoveryApprove.body.code).toBe('ADMIN_REQUIRED');

    const modRecoveryCancel = await apiJson(
      srv.baseUrl,
      '/api/auctions/lot_rev_sub_1/operation-state?op=cancel',
      {
        method: 'GET',
        token: 'tok_delegated_admin',
      }
    );
    expect(modRecoveryCancel.status).toBe(403);
    expect(modRecoveryCancel.body.code).toBe('ADMIN_REQUIRED');

    // Estado intacto: la subasta sigue activa y no se generó ningún auditLog de cancelación
    const afterRevSnap = await db.collection('auctions').doc('lot_rev_sub_1').get();
    expect(afterRevSnap.data()?.status).toBe('active');
    const cancelLogSnap = await db.collection('auditLogs').doc('log_cancel_lot_rev_sub_1').get();
    expect(cancelLogSnap.exists).toBe(false);

    // 3. Un nuevo submit del mismo UID revocado con publishImmediatelyAsAdmin: true cae a pending_review como 'user'
    const postRevSubmit = await apiJson(srv.baseUrl, '/api/auctions/submit', {
      token: 'tok_delegated_admin',
      idempotencyKey: 'k_rev_sub_2',
      body: makeVehiclePayload({
        auctionId: 'lot_rev_sub_2',
        publishImmediatelyAsAdmin: true,
      }),
    });
    expect(postRevSubmit.status).toBe(201);
    expect(postRevSubmit.body.status).toBe('pending_review');
    const postRevAudit = await db.collection('auditLogs').doc('log_sub_lot_rev_sub_2').get();
    expect(postRevAudit.exists).toBe(true);
    expect(postRevAudit.data()?.actorRole).toBe('user');
  });

  it('impide que Admin B recupere la moderación de Admin A y rechaza auditLogs o snapshots manipulados', async () => {
    await seedUser(db, 'seller_1', 'seller1@autosubastas.es', 'Carlos Sainz');
    await seedUser(db, 'admin_del_1', 'delegado@autosubastas.es', 'Ana Moderadora');
    await seedDelegatedAdmin(db, 'admin_del_1', 'delegado@autosubastas.es');
    await seedUser(db, 'owner_uid_1', OWNER_EMAIL, 'Propietario Turbo');

    const sub = await apiJson(srv.baseUrl, '/api/auctions/submit', {
      token: 'tok_seller',
      idempotencyKey: 'k_mod_attr_sub',
      body: makeVehiclePayload({ auctionId: 'lot_mod_attr_1' }),
    });
    expect(sub.status).toBe(201);

    const approved = await apiJson(srv.baseUrl, '/api/auctions/lot_mod_attr_1/moderate', {
      token: 'tok_delegated_admin',
      idempotencyKey: 'k_mod_attr_app',
      body: { action: 'approve' },
    });
    expect(approved.status).toBe(200);

    // Admin A (quien aprobó) recupera con éxito
    const recA = await apiJson(
      srv.baseUrl,
      '/api/auctions/lot_mod_attr_1/operation-state?op=approve',
      { method: 'GET', token: 'tok_delegated_admin' }
    );
    expect(recA.status).toBe(200);
    expect(recA.body.recovered).toBe(true);

    // Admin B (owner_admin) NO puede atribuirse la aprobación de Admin A
    const recB = await apiJson(
      srv.baseUrl,
      '/api/auctions/lot_mod_attr_1/operation-state?op=approve',
      { method: 'GET', token: 'tok_owner_admin' }
    );
    expect(recB.status).toBe(200);
    expect(recB.body.recovered).toBe(false);

    // Si el snapshot tiene approvedBy manipulado -> recovered: false incluso para Admin A
    await db
      .collection('auctions')
      .doc('lot_mod_attr_1')
      .collection('snapshots')
      .doc('approved')
      .update({ approvedBy: 'owner_uid_1' });

    const recTampered = await apiJson(
      srv.baseUrl,
      '/api/auctions/lot_mod_attr_1/operation-state?op=approve',
      { method: 'GET', token: 'tok_delegated_admin' }
    );
    expect(recTampered.status).toBe(200);
    expect(recTampered.body.recovered).toBe(false);
  });

  it(
    'idempotencia en Firestore real: replay, conflicto, caducidad lógica, registros legacy sin expiresAt y corruptos',
    async () => {
      await seedUser(db, 'seller_1', 'seller1@autosubastas.es', 'Carlos Sainz');
      const crypto = await import('node:crypto');
      const hashKey = (k: string) => crypto.createHash('sha256').update(k, 'utf8').digest('hex');

      // 1. Replay con misma clave y mismo payload -> 201 con X-Idempotent-Replay: true
      const seqPayload = makeVehiclePayload({ auctionId: 'lot_idem_seq_1' });
      const first = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
        token: 'tok_seller',
        idempotencyKey: 'k_idem_seq_1',
        body: seqPayload,
      });
      expect(first.status).toBe(201);
      expect(first.headers.get('x-idempotent-replay')).toBeNull();

      const replay = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
        token: 'tok_seller',
        idempotencyKey: 'k_idem_seq_1',
        body: seqPayload,
      });
      expect(replay.status).toBe(201);
      expect(replay.headers.get('x-idempotent-replay')).toBe('true');
      expect(replay.body.auctionId).toBe('lot_idem_seq_1');
      expect(replay.body.slug).toBe(first.body.slug);

      // 2. Conflicto con misma clave y payload diferente -> 409 sin crear segundo borrador
      const conflict = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
        token: 'tok_seller',
        idempotencyKey: 'k_idem_seq_1',
        body: makeVehiclePayload({ auctionId: 'lot_idem_seq_conflict', title: 'Audi Quattro 1984' }),
      });
      expect(conflict.status).toBe(409);
      expect(conflict.body.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
      expect((await db.collection('auctions').doc('lot_idem_seq_conflict').get()).exists).toBe(false);

      // 3. Reutilización de clave caducada (expiresAt en pasado) -> 201 vía tx.set() con nuevo expiresAt
      const expKey = 'k_idem_expired_1';
      const expHash = hashKey(expKey);
      await db
        .collection('apiIdempotency')
        .doc(`seller_1_${expHash}`)
        .set({
          keyHash: expHash,
          actorUid: 'seller_1',
          operation: 'create_draft',
          requestHash: 'old_request_hash',
          statusCode: 201,
          responseBody: { auctionId: 'lot_old_expired', slug: 'old-expired' },
          auctionId: 'lot_old_expired',
          createdAt: Timestamp.fromMillis(Date.now() - 48 * 60 * 60 * 1000),
          expiresAt: Timestamp.fromMillis(Date.now() - 1000),
        });

      const reused = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
        token: 'tok_seller',
        idempotencyKey: expKey,
        body: makeVehiclePayload({ auctionId: 'lot_reused_after_exp' }),
      });
      expect(reused.status).toBe(201);
      expect(reused.headers.get('x-idempotent-replay')).toBeNull();
      expect(reused.body.auctionId).toBe('lot_reused_after_exp');
      const refreshedIdem = (await db.collection('apiIdempotency').doc(`seller_1_${expHash}`).get()).data();
      expect((refreshedIdem?.expiresAt as Timestamp).toMillis()).toBeGreaterThan(Date.now());

      // 4. Registro legacy sin campo expiresAt (vigente < 24h -> replay/conflicto; caducado > 24h -> reutilizable)
      const legacyKey = 'k_idem_legacy_1';
      const legacyHash = hashKey(legacyKey);
      const legacyPayload = makeVehiclePayload({ auctionId: 'lot_idem_legacy_1' });
      const legacyInit = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
        token: 'tok_seller',
        idempotencyKey: legacyKey,
        body: legacyPayload,
      });
      expect(legacyInit.status).toBe(201);

      const legacyRef = db.collection('apiIdempotency').doc(`seller_1_${legacyHash}`);
      await legacyRef.update({ expiresAt: FieldValue.delete() });

      // Legacy vigente (< 24h desde createdAt): mismo payload -> replay 201; distinto -> 409
      const legacyReplay = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
        token: 'tok_seller',
        idempotencyKey: legacyKey,
        body: legacyPayload,
      });
      expect(legacyReplay.status).toBe(201);
      expect(legacyReplay.headers.get('x-idempotent-replay')).toBe('true');
      expect(legacyReplay.body.auctionId).toBe('lot_idem_legacy_1');

      const legacyConflict = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
        token: 'tok_seller',
        idempotencyKey: legacyKey,
        body: makeVehiclePayload({ auctionId: 'lot_idem_legacy_diff', title: 'BMW E30 M3 1989' }),
      });
      expect(legacyConflict.status).toBe(409);
      expect(legacyConflict.body.code).toBe('IDEMPOTENCY_KEY_CONFLICT');

      // Legacy caducado (sin expiresAt y createdAt > 24h atrás) -> reutilizable y escribe expiresAt nuevo
      await legacyRef.update({
        createdAt: Timestamp.fromMillis(Date.now() - 25 * 60 * 60 * 1000),
      });
      const legacyReused = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
        token: 'tok_seller',
        idempotencyKey: legacyKey,
        body: makeVehiclePayload({ auctionId: 'lot_idem_legacy_reused' }),
      });
      expect(legacyReused.status).toBe(201);
      expect(legacyReused.headers.get('x-idempotent-replay')).toBeNull();
      expect(legacyReused.body.auctionId).toBe('lot_idem_legacy_reused');
      const legacyUpdatedDoc = (await legacyRef.get()).data();
      expect(legacyUpdatedDoc?.expiresAt).toBeInstanceOf(Timestamp);

      // 5. Registros corruptos (sin timestamps y con expiresAt no-Timestamp) -> 409 fail-closed
      const corruptKey = 'k_idem_corrupt_1';
      const corruptHash = hashKey(corruptKey);
      await db
        .collection('apiIdempotency')
        .doc(`seller_1_${corruptHash}`)
        .set({
          keyHash: corruptHash,
          actorUid: 'seller_1',
          operation: 'create_draft',
          requestHash: 'anything',
          statusCode: 201,
          responseBody: { auctionId: 'lot_corrupt' },
        });

      const corruptRes = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
        token: 'tok_seller',
        idempotencyKey: corruptKey,
        body: makeVehiclePayload({ auctionId: 'lot_after_corrupt' }),
      });
      expect(corruptRes.status).toBe(409);
      expect(corruptRes.body.code).toBe('IDEMPOTENCY_KEY_CONFLICT');

      const badExpKey = 'k_idem_bad_exp_1';
      const badExpHash = hashKey(badExpKey);
      await db
        .collection('apiIdempotency')
        .doc(`seller_1_${badExpHash}`)
        .set({
          keyHash: badExpHash,
          actorUid: 'seller_1',
          operation: 'create_draft',
          requestHash: 'anything',
          statusCode: 201,
          responseBody: { auctionId: 'lot_bad_exp' },
          createdAt: Timestamp.now(),
          expiresAt: 'not-a-timestamp',
        });

      const badExpRes = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
        token: 'tok_seller',
        idempotencyKey: badExpKey,
        body: makeVehiclePayload({ auctionId: 'lot_after_bad_exp' }),
      });
      expect(badExpRes.status).toBe(409);
      expect(badExpRes.body.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
    },
    15_000
  );

  it(
    'idempotencia concurrente real y atomicidad negocio/idempotencia en transacciones Firestore',
    async () => {
      await seedUser(db, 'seller_1', 'seller1@autosubastas.es', 'Carlos Sainz');
      const crypto = await import('node:crypto');
      const hashKey = (k: string) => crypto.createHash('sha256').update(k, 'utf8').digest('hex');

      // 6. Dos peticiones concurrentes con misma clave y mismo payload -> ambas 201, exactamente un replay
      const payloadA = makeVehiclePayload({ auctionId: 'lot_idem_conc_1' });
      const [c1, c2] = await Promise.all([
        apiJson(srv.baseUrl, '/api/auctions/drafts', {
          token: 'tok_seller',
          idempotencyKey: 'k_idem_conc_same',
          body: payloadA,
        }),
        apiJson(srv.baseUrl, '/api/auctions/drafts', {
          token: 'tok_seller',
          idempotencyKey: 'k_idem_conc_same',
          body: payloadA,
        }),
      ]);
      expect([c1.status, c2.status]).toEqual([201, 201]);
      expect(c1.body.auctionId).toBe('lot_idem_conc_1');
      expect(c2.body.auctionId).toBe('lot_idem_conc_1');
      expect(c1.body.slug).toBe(c2.body.slug);
      const replayHeaders = [
        c1.headers.get('x-idempotent-replay'),
        c2.headers.get('x-idempotent-replay'),
      ];
      expect(replayHeaders.filter((h) => h === 'true')).toHaveLength(1);
      expect(replayHeaders.filter((h) => h === null)).toHaveLength(1);
      expect((await db.collection('auctions').doc('lot_idem_conc_1').get()).exists).toBe(true);
      expect(
        (await db.collection('apiIdempotency').doc(`seller_1_${hashKey('k_idem_conc_same')}`).get())
          .exists
      ).toBe(true);

      // 7. Dos peticiones concurrentes con misma clave y payloads distintos -> una 201 y otra 409, solo existe la ganadora
      const [d1, d2] = await Promise.all([
        apiJson(srv.baseUrl, '/api/auctions/drafts', {
          token: 'tok_seller',
          idempotencyKey: 'k_idem_conc_diff',
          body: makeVehiclePayload({ auctionId: 'lot_idem_diff_a', title: 'Ferrari 308 GTB 1980' }),
        }),
        apiJson(srv.baseUrl, '/api/auctions/drafts', {
          token: 'tok_seller',
          idempotencyKey: 'k_idem_conc_diff',
          body: makeVehiclePayload({ auctionId: 'lot_idem_diff_b', title: 'Lancia Delta Integrale 1991' }),
        }),
      ]);
      const sortedStatuses = [d1.status, d2.status].sort((a, b) => a - b);
      expect(sortedStatuses).toEqual([201, 409]);
      const winner = d1.status === 201 ? d1 : d2;
      const loser = d1.status === 409 ? d1 : d2;
      expect(loser.body.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
      const winnerId = winner.body.auctionId as string;
      const loserId = winnerId === 'lot_idem_diff_a' ? 'lot_idem_diff_b' : 'lot_idem_diff_a';
      expect((await db.collection('auctions').doc(winnerId).get()).exists).toBe(true);
      expect((await db.collection('auctions').doc(loserId).get()).exists).toBe(false);
      expect(
        (await db.collection('auctions').doc(loserId).collection('private').doc('details').get())
          .exists
      ).toBe(false);

      // 8. Atomicidad entre mutación de negocio y registro de idempotencia ante rollback transaccional
      const rbKey = 'k_idem_rollback_1';
      const rbDocRef = db.collection('apiIdempotency').doc(`seller_1_${hashKey(rbKey)}`);
      const failedCreate = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
        token: 'tok_seller',
        idempotencyKey: rbKey,
        body: makeVehiclePayload({ auctionId: 'lot_idem_conc_1' }), // ya existe -> 409 AUCTION_ALREADY_EXISTS
      });
      expect(failedCreate.status).toBe(409);
      expect(failedCreate.body.code).toBe('AUCTION_ALREADY_EXISTS');
      expect((await rbDocRef.get()).exists).toBe(false);

      // Como la transacción fallida no escribió apiIdempotency, la clave sigue intacta y usable en una operación válida
      const okAfterRb = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
        token: 'tok_seller',
        idempotencyKey: rbKey,
        body: makeVehiclePayload({ auctionId: 'lot_idem_after_rb' }),
      });
      expect(okAfterRb.status).toBe(201);
      expect((await db.collection('auctions').doc('lot_idem_after_rb').get()).exists).toBe(true);
      expect((await rbDocRef.get()).exists).toBe(true);
    },
    25_000
  );

  it('valida integridad de borradores en 4a/4b, rechaza borradores corruptos y preserva sellerName original', async () => {
    await seedUser(db, 'seller_1', 'seller1@autosubastas.es', 'Nombre Inicial Vendedor');

    const created = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
      token: 'tok_seller',
      idempotencyKey: 'k_draft_preserve_1',
      body: makeVehiclePayload({ auctionId: 'lot_draft_pres_1' }),
    });
    expect(created.status).toBe(201);
    const createdSnap = await db.collection('auctions').doc('lot_draft_pres_1').get();
    // formatPublicSellerNameSafe('Nombre Inicial Vendedor') === 'Nombre I.'
    expect(createdSnap.data()?.sellerName).toBe('Nombre I.');

    // El usuario cambia su displayName en /users/seller_1 después de crear el borrador
    // (si el backend lo regenerase desde el perfil actual produciría 'Nombre N.')
    await db.collection('users').doc('seller_1').update({ displayName: 'Nombre Nuevo Perfil' });

    // Editar borrador (Acción 4a: PUT /api/auctions/:auctionId/draft) debe preservar el sellerName original
    const edited = await apiJson(srv.baseUrl, '/api/auctions/lot_draft_pres_1/draft', {
      method: 'PUT',
      token: 'tok_seller',
      idempotencyKey: 'k_draft_preserve_2',
      body: makeVehiclePayload({
        auctionId: 'lot_draft_pres_1',
        title: 'Porsche 911 Carrera 3.2 Editado',
      }),
    });
    expect(edited.status).toBe(200);
    const afterEditSnap = await db.collection('auctions').doc('lot_draft_pres_1').get();
    expect(afterEditSnap.data()?.title).toBe('Porsche 911 Carrera 3.2 Editado');
    expect(afterEditSnap.data()?.sellerName).toBe('Nombre I.');

    // Enviar borrador (Acción 4b: POST /api/auctions/:auctionId/submit) también debe preservar sellerName original
    const submitted = await apiJson(srv.baseUrl, '/api/auctions/lot_draft_pres_1/submit', {
      method: 'POST',
      token: 'tok_seller',
      idempotencyKey: 'k_draft_preserve_3',
      body: makeVehiclePayload({
        auctionId: 'lot_draft_pres_1',
        title: 'Porsche 911 Carrera 3.2 Enviado',
      }),
    });
    expect(submitted.status).toBe(200);
    expect(submitted.body.status).toBe('pending_review');
    const afterSubmitSnap = await db.collection('auctions').doc('lot_draft_pres_1').get();
    expect(afterSubmitSnap.data()?.status).toBe('pending_review');
    expect(afterSubmitSnap.data()?.sellerName).toBe('Nombre I.');

    // Segundo borrador para verificar rechazo por integridad en 4a y 4b antes de modificar o publicar
    const createdCorrupt = await apiJson(srv.baseUrl, '/api/auctions/drafts', {
      token: 'tok_seller',
      idempotencyKey: 'k_draft_corrupt_init',
      body: makeVehiclePayload({ auctionId: 'lot_draft_corrupt_1' }),
    });
    expect(createdCorrupt.status).toBe(201);

    // Caso corrupto A: sellerName vacío -> 4a y 4b devuelven 409 sin escrituras parciales ni auditLog
    await db.collection('auctions').doc('lot_draft_corrupt_1').update({ sellerName: '' });
    const beforeCorruptA = (await db.collection('auctions').doc('lot_draft_corrupt_1').get()).data();

    const corruptEditA = await apiJson(srv.baseUrl, '/api/auctions/lot_draft_corrupt_1/draft', {
      method: 'PUT',
      token: 'tok_seller',
      idempotencyKey: 'k_draft_corrupt_edit_a',
      body: makeVehiclePayload({
        auctionId: 'lot_draft_corrupt_1',
        title: 'Intento Sobrescribir Corrupto A',
      }),
    });
    expect(corruptEditA.status).toBe(409);

    const corruptSubmitA = await apiJson(srv.baseUrl, '/api/auctions/lot_draft_corrupt_1/submit', {
      method: 'POST',
      token: 'tok_seller',
      idempotencyKey: 'k_draft_corrupt_submit_a',
      body: makeVehiclePayload({
        auctionId: 'lot_draft_corrupt_1',
        title: 'Intento Publicar Corrupto A',
      }),
    });
    expect(corruptSubmitA.status).toBe(409);

    const afterCorruptA = (await db.collection('auctions').doc('lot_draft_corrupt_1').get()).data();
    expect(afterCorruptA?.title).toBe(beforeCorruptA?.title);
    expect(afterCorruptA?.status).toBe('draft');
    expect((await db.collection('auditLogs').doc('log_sub_lot_draft_corrupt_1').get()).exists).toBe(
      false
    );

    // Caso corrupto B: clave extra no autorizada en el borrador -> 4a y 4b devuelven 409
    await db.collection('auctions').doc('lot_draft_corrupt_1').update({
      sellerName: 'Nombre I.',
      rogueExtraKey: 'tampered',
    });
    const corruptEditB = await apiJson(srv.baseUrl, '/api/auctions/lot_draft_corrupt_1/draft', {
      method: 'PUT',
      token: 'tok_seller',
      idempotencyKey: 'k_draft_corrupt_edit_b',
      body: makeVehiclePayload({ auctionId: 'lot_draft_corrupt_1' }),
    });
    expect(corruptEditB.status).toBe(409);
    const corruptSubmitB = await apiJson(srv.baseUrl, '/api/auctions/lot_draft_corrupt_1/submit', {
      method: 'POST',
      token: 'tok_seller',
      idempotencyKey: 'k_draft_corrupt_submit_b',
      body: makeVehiclePayload({ auctionId: 'lot_draft_corrupt_1' }),
    });
    expect(corruptSubmitB.status).toBe(409);

    // Caso corrupto C: incoherencia entre hasReserve: true y /private/details.reservePrice === 0 -> 4a y 4b devuelven 409
    await db.collection('auctions').doc('lot_draft_corrupt_1').update({
      rogueExtraKey: FieldValue.delete(),
    });
    await db
      .collection('auctions')
      .doc('lot_draft_corrupt_1')
      .collection('private')
      .doc('details')
      .update({ reservePrice: 0 });
    const corruptEditC = await apiJson(srv.baseUrl, '/api/auctions/lot_draft_corrupt_1/draft', {
      method: 'PUT',
      token: 'tok_seller',
      idempotencyKey: 'k_draft_corrupt_edit_c',
      body: makeVehiclePayload({ auctionId: 'lot_draft_corrupt_1' }),
    });
    expect(corruptEditC.status).toBe(409);
    const corruptSubmitC = await apiJson(srv.baseUrl, '/api/auctions/lot_draft_corrupt_1/submit', {
      method: 'POST',
      token: 'tok_seller',
      idempotencyKey: 'k_draft_corrupt_submit_c',
      body: makeVehiclePayload({ auctionId: 'lot_draft_corrupt_1' }),
    });
    expect(corruptSubmitC.status).toBe(409);
    expect((await db.collection('auditLogs').doc('log_sub_lot_draft_corrupt_1').get()).exists).toBe(
      false
    );
  });
});


