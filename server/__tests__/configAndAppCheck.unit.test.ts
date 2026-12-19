import type { Request, Response } from 'express';
import {
  Timestamp,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import { describe, expect, it, vi } from 'vitest';
import {
  createVerifyAppCheckMiddleware,
  resolveAppCheckEnforcementMode,
} from '../auth/verifyAppCheck.ts';
import type { VerifiedAuthIdentity } from '../auth/verifyRequestAuth.ts';
import {
  parseServiceAccountFromEnv,
  resolveAdminRuntimeConfig,
} from '../config/firebaseAdmin.ts';
import { HttpError } from '../errors.ts';
import {
  IDEMPOTENCY_TTL_MS,
  computeRequestHash,
  resolveIdempotencyReplay,
  writeIdempotencyRecord,
} from '../services/idempotency.ts';
import { recoverCommittedOperation } from '../services/operationRecoveryService.ts';
import { validateStoredDraftIntegrity } from '../validators/storedDocumentValidators.ts';

function createMockReqRes(headers: Record<string, string | undefined> = {}) {
  const req = { headers } as unknown as Request;
  const res = { locals: {} } as unknown as Response;
  let nextErr: unknown = undefined;
  let nextCalled = false;
  const next = (err?: unknown) => {
    nextCalled = true;
    nextErr = err;
  };
  return {
    req,
    res,
    next,
    getNextCalled: () => nextCalled,
    getNextErr: () => nextErr,
  };
}

function makeFakeSnap(data: unknown | undefined): DocumentSnapshot {
  return {
    exists: data !== undefined,
    data: () => data as Record<string, unknown>,
  } as unknown as DocumentSnapshot;
}

function createInMemoryFirestore(initialDocs: Record<string, Record<string, unknown>>): Firestore {
  const store = new Map<string, Record<string, unknown>>(Object.entries(initialDocs));

  const makeDocRef = (fullPath: string): DocumentReference =>
    ({
      path: fullPath,
      async get() {
        const data = store.get(fullPath);
        return makeFakeSnap(data);
      },
      collection(subName: string) {
        return {
          doc(subId: string) {
            return makeDocRef(`${fullPath}/${subName}/${subId}`);
          },
        };
      },
    }) as unknown as DocumentReference;

  return {
    collection(colName: string) {
      return {
        doc(docId: string) {
          return makeDocRef(`${colName}/${docId}`);
        },
      };
    },
  } as unknown as Firestore;
}

function makeValidStoredDraft(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = Timestamp.fromMillis(1_700_000_000_000);
  const later = Timestamp.fromMillis(1_700_000_000_000 + 7 * 24 * 60 * 60 * 1000);
  return {
    id: 'lot_draft_1',
    slug: 'porsche-911-carrera-1988-lot1',
    sellerId: 'seller_1',
    sellerName: 'Nombre Original Vendedor',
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
    description: 'Unidad nacional con historial completo de mantenimiento y factura original.',
    highlights: ['Libro sellado'],
    galleryImages: ['https://res.cloudinary.com/demo/image/upload/v1/car_front.jpg'],
    coverImage: 'https://res.cloudinary.com/demo/image/upload/v1/car_front.jpg',
    youtubeVideoId: '',
    itvStatus: 'en_vigor',
    mechanicalStatus: 'funciona_correctamente',
    engineStartStatus: 'arranca',
    drivableStatus: 'se_desplaza',
    pickupCondition: 'comprador',
    conditionNotes: '',
    sellerDeclarationAccepted: false,
    sellerDeclarationUserId: '',
    version: 1,
    previousVersionId: '',
    startingPrice: 20000,
    minIncrement: 500,
    currentBid: 0,
    bidCount: 0,
    highestBidderId: '',
    highestBidderName: '',
    lastBidId: '',
    hasReserve: true,
    reserveMet: false,
    status: 'draft',
    featured: false,
    promoted: false,
    startsAt: now,
    endsAt: later,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('App Check en servidor: resolveAppCheckEnforcementMode y middleware (off / monitor / enforce)', () => {
  it('acepta explícitamente monitor y enforce en producción, y off/monitor/enforce en desarrollo y pruebas', () => {
    expect(resolveAppCheckEnforcementMode(' MONITOR ', 'production')).toBe('monitor');
    expect(resolveAppCheckEnforcementMode('Enforce', 'production')).toBe('enforce');
    expect(resolveAppCheckEnforcementMode('off', 'development')).toBe('off');
    expect(resolveAppCheckEnforcementMode('off', 'test')).toBe('off');
    expect(resolveAppCheckEnforcementMode('monitor', 'development')).toBe('monitor');
    expect(resolveAppCheckEnforcementMode('enforce', 'test')).toBe('enforce');
    expect(resolveAppCheckEnforcementMode(undefined, 'development')).toBe('off');
    expect(resolveAppCheckEnforcementMode('', 'test')).toBe('off');
  });

  it('falla de forma inmediata (fail-fast) ante valores desconocidos en cualquier entorno y ante ausencia, vacío u "off" en producción', () => {
    expect(() => resolveAppCheckEnforcementMode('strict', 'development')).toThrow(
      /APP_CHECK_ENFORCEMENT/
    );
    expect(() => resolveAppCheckEnforcementMode('true', 'test')).toThrow(/APP_CHECK_ENFORCEMENT/);
    expect(() => resolveAppCheckEnforcementMode('enabled', 'production')).toThrow(
      /APP_CHECK_ENFORCEMENT/
    );
    expect(() => resolveAppCheckEnforcementMode(undefined, 'production')).toThrow(
      /obligatoria en producción/
    );
    expect(() => resolveAppCheckEnforcementMode('   ', 'production')).toThrow(
      /obligatoria en producción/
    );
    expect(() => resolveAppCheckEnforcementMode('off', 'production')).toThrow(
      /prohibido en producción/
    );
    expect(() => resolveAppCheckEnforcementMode(' OFF ', 'production')).toThrow(
      /prohibido en producción/
    );
  });

  it('en modo off no exige cabecera ni invoca al verificador', async () => {
    const verifyToken = vi.fn();
    const mw = createVerifyAppCheckMiddleware({
      mode: 'off',
      verifier: { verifyToken },
    });
    const ctx = createMockReqRes({});
    await mw(ctx.req, ctx.res, ctx.next);
    expect(ctx.getNextCalled()).toBe(true);
    expect(ctx.getNextErr()).toBeUndefined();
    expect(verifyToken).not.toHaveBeenCalled();
  });

  it('en modo monitor registra advertencia y permite continuar ante cabecera ausente o inválida, y guarda appCheckAppId si es válida', async () => {
    const warnings: string[] = [];
    const mw = createVerifyAppCheckMiddleware({
      mode: 'monitor',
      verifier: {
        async verifyToken(tok: string) {
          if (tok !== 'good-tok') throw new Error('bad');
          return { appId: 'app-123' };
        },
      },
      onMonitorWarning: (r) => warnings.push(r),
    });

    const missing = createMockReqRes({});
    await mw(missing.req, missing.res, missing.next);
    expect(missing.getNextErr()).toBeUndefined();
    expect(warnings).toContain('missing_app_check_token');

    const invalid = createMockReqRes({ 'x-firebase-appcheck': 'bad-tok' });
    await mw(invalid.req, invalid.res, invalid.next);
    expect(invalid.getNextErr()).toBeUndefined();
    expect(warnings).toContain('invalid_app_check_token');

    const valid = createMockReqRes({ 'x-firebase-appcheck': 'good-tok' });
    await mw(valid.req, valid.res, valid.next);
    expect(valid.getNextErr()).toBeUndefined();
    expect(valid.res.locals.appCheckAppId).toBe('app-123');
  });

  it('en modo enforce rechaza con 401 APP_CHECK_FAILED (retryable=true) si falta o es inválido, y 503 si falta verificador', async () => {
    const mw = createVerifyAppCheckMiddleware({
      mode: 'enforce',
      verifier: {
        async verifyToken(tok: string) {
          if (tok !== 'good-tok') throw new Error('invalid');
          return { appId: 'app-prod-1' };
        },
      },
    });

    const missing = createMockReqRes({});
    await mw(missing.req, missing.res, missing.next);
    expect(missing.getNextErr()).toBeInstanceOf(HttpError);
    expect((missing.getNextErr() as HttpError).statusCode).toBe(401);
    expect((missing.getNextErr() as HttpError).code).toBe('APP_CHECK_FAILED');
    expect((missing.getNextErr() as HttpError).retryable).toBe(true);

    const invalid = createMockReqRes({ 'x-firebase-appcheck': 'expired-tok' });
    await mw(invalid.req, invalid.res, invalid.next);
    expect(invalid.getNextErr()).toBeInstanceOf(HttpError);
    expect((invalid.getNextErr() as HttpError).statusCode).toBe(401);
    expect((invalid.getNextErr() as HttpError).code).toBe('APP_CHECK_FAILED');

    const valid = createMockReqRes({ 'x-firebase-appcheck': 'good-tok' });
    await mw(valid.req, valid.res, valid.next);
    expect(valid.getNextErr()).toBeUndefined();
    expect(valid.res.locals.appCheckAppId).toBe('app-prod-1');

    const noVerifierMw = createVerifyAppCheckMiddleware({ mode: 'enforce' });
    const noVerCtx = createMockReqRes({ 'x-firebase-appcheck': 'good-tok' });
    await noVerifierMw(noVerCtx.req, noVerCtx.res, noVerCtx.next);
    expect((noVerCtx.getNextErr() as HttpError).statusCode).toBe(503);
    expect((noVerCtx.getNextErr() as HttpError).code).toBe('SERVICE_UNAVAILABLE');
  });
});

describe('Fail-fast de Firebase Admin SDK en producción (resolveAdminRuntimeConfig)', () => {
  const validServiceAccountJson = JSON.stringify({
    project_id: 'turbo-prod-real',
    client_email: 'backend@turbo-prod-real.iam.gserviceaccount.com',
    private_key: '-----BEGIN PRIVATE KEY-----\nTEST\n-----END PRIVATE KEY-----\n',
  });

  it('falla en producción si falta FIREBASE_ADMIN_PROD_PROJECT_ID o FIREBASE_ADMIN_PROD_DATABASE_ID incluso cuando existe configuración de applet', () => {
    expect(() =>
      resolveAdminRuntimeConfig(
        {
          NODE_ENV: 'production',
          FIREBASE_ADMIN_DEV_PROJECT_ID: 'turbo-dev',
          FIREBASE_ADMIN_PROD_DATABASE_ID: 'prod-db',
          FIREBASE_ADMIN_PROD_SERVICE_ACCOUNT_JSON: validServiceAccountJson,
        },
        { projectId: 'centered-splice-f4cnq', firestoreDatabaseId: 'ai-studio-db-id' }
      )
    ).toThrow(/FIREBASE_ADMIN_PROD_PROJECT_ID/);

    expect(() =>
      resolveAdminRuntimeConfig(
        {
          NODE_ENV: 'production',
          FIREBASE_ADMIN_PROD_PROJECT_ID: 'turbo-prod-real',
          FIREBASE_ADMIN_PROD_SERVICE_ACCOUNT_JSON: validServiceAccountJson,
        },
        { projectId: 'turbo-prod-real', firestoreDatabaseId: 'ai-studio-db-id' }
      )
    ).toThrow(/FIREBASE_ADMIN_PROD_DATABASE_ID/);

    expect(() =>
      resolveAdminRuntimeConfig(
        {
          NODE_ENV: 'production',
          K_SERVICE: 'turbo-cloud-run',
        },
        { projectId: 'centered-splice-f4cnq', firestoreDatabaseId: 'ai-studio-db-id' }
      )
    ).toThrow(/FIREBASE_ADMIN_PROD_PROJECT_ID/);
  });

  it('falla en producción si faltan credenciales explícitas o si service_account.project_id no coincide con projectId', () => {
    expect(() =>
      resolveAdminRuntimeConfig(
        {
          NODE_ENV: 'production',
          FIREBASE_ADMIN_PROD_PROJECT_ID: 'turbo-prod-real',
          FIREBASE_ADMIN_PROD_DATABASE_ID: 'prod-db',
        },
        {}
      )
    ).toThrow(/faltan credenciales explícitas/i);

    const mismatchedSa = JSON.stringify({
      project_id: 'other-project',
      client_email: 'sa@other-project.iam.gserviceaccount.com',
      private_key: '-----BEGIN PRIVATE KEY-----\nTEST\n-----END PRIVATE KEY-----\n',
    });

    expect(() =>
      resolveAdminRuntimeConfig(
        {
          NODE_ENV: 'production',
          FIREBASE_ADMIN_PROD_PROJECT_ID: 'turbo-prod-real',
          FIREBASE_ADMIN_PROD_DATABASE_ID: 'prod-db',
          FIREBASE_ADMIN_PROD_SERVICE_ACCOUNT_JSON: mismatchedSa,
        },
        {}
      )
    ).toThrow(/service_account\.project_id/);

    expect(() =>
      parseServiceAccountFromEnv('{not-json', 'FIREBASE_ADMIN_PROD_SERVICE_ACCOUNT_JSON', 'p')
    ).toThrow(/JSON de cuenta de servicio válido/);
  });

  it('acepta configuración de producción completa con JSON de cuenta de servicio o ADC explícito (K_SERVICE / FIREBASE_ADMIN_USE_ADC=true)', () => {
    const withSa = resolveAdminRuntimeConfig(
      {
        NODE_ENV: 'production',
        FIREBASE_ADMIN_PROD_PROJECT_ID: 'turbo-prod-real',
        FIREBASE_ADMIN_PROD_DATABASE_ID: 'prod-db',
        FIREBASE_ADMIN_PROD_SERVICE_ACCOUNT_JSON: validServiceAccountJson,
      },
      {}
    );
    expect(withSa.environment).toBe('production');
    expect(withSa.projectId).toBe('turbo-prod-real');
    expect(withSa.databaseId).toBe('prod-db');
    expect(withSa.credentialSource).toBe('service_account_json');
    expect(withSa.serviceAccount).not.toBeNull();

    const withCloudRunAdc = resolveAdminRuntimeConfig(
      {
        NODE_ENV: 'production',
        FIREBASE_ADMIN_PROD_PROJECT_ID: 'turbo-prod-real',
        FIREBASE_ADMIN_PROD_DATABASE_ID: '(default)',
        K_SERVICE: 'turbo-api-prod',
      },
      {}
    );
    expect(withCloudRunAdc.credentialSource).toBe('adc');
    expect(withCloudRunAdc.databaseId).toBe('(default)');
  });
});

describe('Idempotencia transaccional: caducidad lógica, registros legacy, corruptos y tx.create vs tx.set', () => {
  const nowMs = 1_700_100_000_000;
  const now = Timestamp.fromMillis(nowMs);
  const reqHash = computeRequestHash('create_draft', { auctionId: 'lot_1', title: 'Test' });

  it('devuelve create_new si no existe registro y usa tx.create()', () => {
    const res = resolveIdempotencyReplay(makeFakeSnap(undefined), {
      actorUid: 'u1',
      operation: 'create_draft',
      requestHash: reqHash,
      now,
    });
    expect(res).toEqual({ kind: 'create_new' });

    const createSpy = vi.fn();
    const setSpy = vi.fn();
    const tx = { create: createSpy, set: setSpy } as unknown as Transaction;
    const ref = { path: 'apiIdempotency/u1_abc' } as unknown as DocumentReference;
    writeIdempotencyRecord(tx, ref, {
      keyHash: 'abc',
      actorUid: 'u1',
      operation: 'create_draft',
      requestHash: reqHash,
      statusCode: 201,
      responseBody: { auctionId: 'lot_1' },
      auctionId: 'lot_1',
      serverNow: now,
      writeMode: 'create_new',
    });
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(setSpy).not.toHaveBeenCalled();
  });

  it('devuelve replay si está vigente con mismo actor/operación/payload, y 409 si cambia el payload', () => {
    const activeSnap = makeFakeSnap({
      keyHash: 'abc',
      actorUid: 'u1',
      operation: 'create_draft',
      requestHash: reqHash,
      statusCode: 201,
      responseBody: { auctionId: 'lot_1', created: true },
      auctionId: 'lot_1',
      createdAt: Timestamp.fromMillis(nowMs - 10_000),
      expiresAt: Timestamp.fromMillis(nowMs + 10_000),
    });

    const replay = resolveIdempotencyReplay<{ auctionId: string; created: boolean }>(activeSnap, {
      actorUid: 'u1',
      operation: 'create_draft',
      requestHash: reqHash,
      now,
    });
    expect(replay).toEqual({
      kind: 'replay',
      replayed: true,
      statusCode: 201,
      body: { auctionId: 'lot_1', created: true },
    });

    expect(() =>
      resolveIdempotencyReplay(activeSnap, {
        actorUid: 'u1',
        operation: 'create_draft',
        requestHash: computeRequestHash('create_draft', { auctionId: 'lot_1', title: 'Otro' }),
        now,
      })
    ).toThrow(HttpError);
  });

  it('permite reutilizar claves caducadas (expiresAt <= now) con overwrite_expired y tx.set()', () => {
    const expiredSnap = makeFakeSnap({
      keyHash: 'abc',
      actorUid: 'u1',
      operation: 'create_draft',
      requestHash: 'old-hash',
      statusCode: 201,
      responseBody: { auctionId: 'lot_old' },
      auctionId: 'lot_old',
      createdAt: Timestamp.fromMillis(nowMs - IDEMPOTENCY_TTL_MS - 1000),
      expiresAt: Timestamp.fromMillis(nowMs),
    });

    const resolved = resolveIdempotencyReplay(expiredSnap, {
      actorUid: 'u1',
      operation: 'create_draft',
      requestHash: reqHash,
      now,
    });
    expect(resolved).toEqual({ kind: 'overwrite_expired' });

    const createSpy = vi.fn();
    const setSpy = vi.fn();
    const tx = { create: createSpy, set: setSpy } as unknown as Transaction;
    const ref = { path: 'apiIdempotency/u1_abc' } as unknown as DocumentReference;
    writeIdempotencyRecord(tx, ref, {
      keyHash: 'abc',
      actorUid: 'u1',
      operation: 'create_draft',
      requestHash: reqHash,
      statusCode: 201,
      responseBody: { auctionId: 'lot_1' },
      auctionId: 'lot_1',
      serverNow: now,
      writeMode: 'overwrite_expired',
    });
    expect(setSpy).toHaveBeenCalledTimes(1);
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('soporta registros legacy sin expiresAt (createdAt + 24h) y falla cerrado (409) ante registros corruptos', () => {
    const legacyActive = makeFakeSnap({
      actorUid: 'u1',
      operation: 'create_draft',
      requestHash: reqHash,
      statusCode: 201,
      responseBody: { auctionId: 'lot_leg' },
      createdAt: Timestamp.fromMillis(nowMs - 60_000),
    });
    expect(
      resolveIdempotencyReplay(legacyActive, {
        actorUid: 'u1',
        operation: 'create_draft',
        requestHash: reqHash,
        now,
      }).kind
    ).toBe('replay');

    const legacyExpired = makeFakeSnap({
      actorUid: 'u1',
      operation: 'create_draft',
      requestHash: 'different',
      statusCode: 201,
      responseBody: { auctionId: 'lot_leg_old' },
      createdAt: Timestamp.fromMillis(nowMs - IDEMPOTENCY_TTL_MS - 1),
    });
    expect(
      resolveIdempotencyReplay(legacyExpired, {
        actorUid: 'u1',
        operation: 'create_draft',
        requestHash: reqHash,
        now,
      })
    ).toEqual({ kind: 'overwrite_expired' });

    const corruptNoTimestamps = makeFakeSnap({
      actorUid: 'u1',
      operation: 'create_draft',
      requestHash: reqHash,
      statusCode: 201,
      responseBody: { auctionId: 'lot_corrupt' },
    });
    expect(() =>
      resolveIdempotencyReplay(corruptNoTimestamps, {
        actorUid: 'u1',
        operation: 'create_draft',
        requestHash: reqHash,
        now,
      })
    ).toThrow(/marcas temporales válidas/i);

    const corruptExpiresAtType = makeFakeSnap({
      actorUid: 'u1',
      operation: 'create_draft',
      requestHash: reqHash,
      statusCode: 201,
      responseBody: { auctionId: 'lot_corrupt_2' },
      createdAt: Timestamp.fromMillis(nowMs - 1000),
      expiresAt: '2020-01-01T00:00:00Z',
    });
    expect(() =>
      resolveIdempotencyReplay(corruptExpiresAtType, {
        actorUid: 'u1',
        operation: 'create_draft',
        requestHash: reqHash,
        now,
      })
    ).toThrow(/caducidad corrupta/i);
  });
});

describe('Integridad de borradores almacenados (validateStoredDraftIntegrity)', () => {
  it('acepta un borrador íntegro conservando sellerName y rechaza borradores corruptos', () => {
    const valid = makeValidStoredDraft();
    expect(validateStoredDraftIntegrity(valid, 'lot_draft_1', 'seller_1', null).ok).toBe(true);

    expect(
      validateStoredDraftIntegrity(makeValidStoredDraft({ sellerName: '' }), 'lot_draft_1', 'seller_1', null)
        .ok
    ).toBe(false);
    expect(
      validateStoredDraftIntegrity(
        makeValidStoredDraft({ sellerName: 'A' }),
        'lot_draft_1',
        'seller_1',
        null
      ).ok
    ).toBe(false);
    expect(
      validateStoredDraftIntegrity(
        makeValidStoredDraft({ sellerId: 'house_autosubastas' }),
        'lot_draft_1',
        'house_autosubastas',
        null
      ).ok
    ).toBe(false);
    expect(
      validateStoredDraftIntegrity(
        makeValidStoredDraft({ hasReserve: 'yes' }),
        'lot_draft_1',
        'seller_1',
        null
      ).ok
    ).toBe(false);
    expect(
      validateStoredDraftIntegrity(
        makeValidStoredDraft({ updatedAt: 'not-a-timestamp' }),
        'lot_draft_1',
        'seller_1',
        null
      ).ok
    ).toBe(false);
    const sameTs = Timestamp.fromMillis(1_700_000_000_000);
    expect(
      validateStoredDraftIntegrity(
        makeValidStoredDraft({ startsAt: sameTs, endsAt: sameTs }),
        'lot_draft_1',
        'seller_1',
        null
      ).ok
    ).toBe(false);
  });
});

describe('Recuperación de operaciones confirmadas (contratos de auditoría y revocación administrativa)', () => {
  const now = Timestamp.fromMillis(1_700_000_000_000);

  const makeUserDoc = (uid: string, email: string, displayName: string) => ({
    uid,
    email,
    displayName,
    role: 'user',
    accountType: 'standard',
    status: 'active',
    createdAt: now,
    updatedAt: now,
  });

  const makePrivateDoc = (auctionId: string, sellerId: string, hasReserve: boolean) => ({
    auctionId,
    sellerId,
    reservePrice: hasReserve ? 30000 : 0,
    sellerEmail: `${sellerId}@autosubastas.es`,
    createdAt: now,
    updatedAt: now,
  });

  it('permite recuperar submit -> active tras revocar permisos de administrador al mismo UID sin otorgar privilegios de moderación', async () => {
    const actor: VerifiedAuthIdentity = {
      uid: 'former_admin_1',
      email: 'former_admin_1@autosubastas.es',
      emailVerified: true,
      tokenName: 'Ex Moderador',
    };

    // Sin documento /admins/former_admin_1 (administrador ya revocado), pero con auditLog de submit actorRole='admin'
    const db = createInMemoryFirestore({
      'users/former_admin_1': makeUserDoc(
        'former_admin_1',
        'former_admin_1@autosubastas.es',
        'Ex Moderador'
      ),
      'auctions/lot_rev_1': {
        id: 'lot_rev_1',
        slug: 'bmw-m3-e30-lotrev1',
        sellerId: 'former_admin_1',
        status: 'active',
        hasReserve: true,
      },
      'auctions/lot_rev_1/private/details': makePrivateDoc('lot_rev_1', 'former_admin_1', true),
      'auctions/lot_rev_1/snapshots/approved': {
        auctionId: 'lot_rev_1',
        approvedBy: 'former_admin_1',
      },
      'auditLogs/log_sub_lot_rev_1': {
        id: 'log_sub_lot_rev_1',
        actorId: 'former_admin_1',
        actorRole: 'admin',
        action: 'auction_submitted',
        targetType: 'auction',
        targetId: 'lot_rev_1',
      },
    });

    const submitRecovery = await recoverCommittedOperation({
      db,
      actor,
      auctionId: 'lot_rev_1',
      op: 'submit',
    });
    expect(submitRecovery).toEqual({
      recovered: true,
      operation: 'submit',
      auctionId: 'lot_rev_1',
      slug: 'bmw-m3-e30-lotrev1',
      status: 'active',
    });

    // El mismo usuario revocado NO puede recuperar operaciones administrativas
    await expect(
      recoverCommittedOperation({
        db,
        actor,
        auctionId: 'lot_rev_1',
        op: 'approve',
      })
    ).rejects.toMatchObject({ statusCode: 403, code: 'ADMIN_REQUIRED' });
  });

  it('distingue submit -> pending_review (sin snapshot) vs submit -> active (exige snapshot atribuido)', async () => {
    const seller: VerifiedAuthIdentity = {
      uid: 'seller_1',
      email: 'seller_1@autosubastas.es',
      emailVerified: true,
      tokenName: 'Vendedor 1',
    };

    const pendingDb = createInMemoryFirestore({
      'users/seller_1': makeUserDoc('seller_1', 'seller_1@autosubastas.es', 'Vendedor 1'),
      'auctions/lot_pend_1': {
        id: 'lot_pend_1',
        slug: 'audi-quattro-1985-pend1',
        sellerId: 'seller_1',
        status: 'pending_review',
        hasReserve: false,
      },
      'auctions/lot_pend_1/private/details': makePrivateDoc('lot_pend_1', 'seller_1', false),
      'auditLogs/log_sub_lot_pend_1': {
        id: 'log_sub_lot_pend_1',
        actorId: 'seller_1',
        actorRole: 'user',
        action: 'auction_submitted',
        targetType: 'auction',
        targetId: 'lot_pend_1',
      },
    });

    const pendingRes = await recoverCommittedOperation({
      db: pendingDb,
      actor: seller,
      auctionId: 'lot_pend_1',
      op: 'submit',
    });
    expect(pendingRes.recovered).toBe(true);
    expect(pendingRes.status).toBe('pending_review');

    // Si el lote está active pero falta snapshot o approvedBy no coincide -> recovered: false
    const activeBadSnapDb = createInMemoryFirestore({
      'users/seller_1': makeUserDoc('seller_1', 'seller_1@autosubastas.es', 'Vendedor 1'),
      'auctions/lot_act_1': {
        id: 'lot_act_1',
        slug: 'audi-quattro-1985-act1',
        sellerId: 'seller_1',
        status: 'active',
        hasReserve: false,
      },
      'auctions/lot_act_1/private/details': makePrivateDoc('lot_act_1', 'seller_1', false),
      'auctions/lot_act_1/snapshots/approved': {
        auctionId: 'lot_act_1',
        approvedBy: 'other_admin',
      },
      'auditLogs/log_sub_lot_act_1': {
        id: 'log_sub_lot_act_1',
        actorId: 'seller_1',
        actorRole: 'user',
        action: 'auction_submitted',
        targetType: 'auction',
        targetId: 'lot_act_1',
      },
    });

    const activeRes = await recoverCommittedOperation({
      db: activeBadSnapDb,
      actor: seller,
      auctionId: 'lot_act_1',
      op: 'submit',
    });
    expect(activeRes.recovered).toBe(false);
  });

  it('valida atribución completa en moderación (approve/reject/cancel): bloquea a Admin B y auditLogs manipulados', async () => {
    const adminA: VerifiedAuthIdentity = {
      uid: 'admin_a',
      email: 'admin_a@autosubastas.es',
      emailVerified: true,
      tokenName: 'Admin A',
    };
    const adminB: VerifiedAuthIdentity = {
      uid: 'admin_b',
      email: 'admin_b@autosubastas.es',
      emailVerified: true,
      tokenName: 'Admin B',
    };

    const baseUsersAndAdmins = {
      'users/admin_a': makeUserDoc('admin_a', 'admin_a@autosubastas.es', 'Admin A'),
      'users/admin_b': makeUserDoc('admin_b', 'admin_b@autosubastas.es', 'Admin B'),
      'admins/admin_a': {
        uid: 'admin_a',
        email: 'admin_a@autosubastas.es',
        grantedBy: 'owner_1',
        auditLogId: 'log_adm_grant_a',
        createdAt: now,
      },
      'admins/admin_b': {
        uid: 'admin_b',
        email: 'admin_b@autosubastas.es',
        grantedBy: 'owner_1',
        auditLogId: 'log_adm_grant_b',
        createdAt: now,
      },
    };

    // Approve atribuido a admin_a
    const approveDb = createInMemoryFirestore({
      ...baseUsersAndAdmins,
      'auctions/lot_app_1': { id: 'lot_app_1', status: 'active' },
      'auctions/lot_app_1/snapshots/approved': { auctionId: 'lot_app_1', approvedBy: 'admin_a' },
      'auditLogs/log_approve_lot_app_1': {
        id: 'log_approve_lot_app_1',
        actorId: 'admin_a',
        actorRole: 'admin',
        action: 'auction_approve',
        targetType: 'auction',
        targetId: 'lot_app_1',
      },
    });

    expect(
      (await recoverCommittedOperation({ db: approveDb, actor: adminA, auctionId: 'lot_app_1', op: 'approve' }))
        .recovered
    ).toBe(true);
    expect(
      (await recoverCommittedOperation({ db: approveDb, actor: adminB, auctionId: 'lot_app_1', op: 'approve' }))
        .recovered
    ).toBe(false);

    // Reject sin snapshot: solo recupera admin_a si todos los campos literales del auditLog coinciden
    const rejectDb = createInMemoryFirestore({
      ...baseUsersAndAdmins,
      'auctions/lot_rej_1': { id: 'lot_rej_1', status: 'rejected' },
      'auditLogs/log_reject_lot_rej_1': {
        id: 'log_reject_lot_rej_1',
        actorId: 'admin_a',
        actorRole: 'admin',
        action: 'auction_reject',
        targetType: 'auction',
        targetId: 'lot_rej_1',
      },
    });
    expect(
      (await recoverCommittedOperation({ db: rejectDb, actor: adminA, auctionId: 'lot_rej_1', op: 'reject' }))
        .recovered
    ).toBe(true);
    expect(
      (await recoverCommittedOperation({ db: rejectDb, actor: adminB, auctionId: 'lot_rej_1', op: 'reject' }))
        .recovered
    ).toBe(false);

    // AuditLog manipulado (action incorrecta en cancel) -> recovered: false
    const tamperedCancelDb = createInMemoryFirestore({
      ...baseUsersAndAdmins,
      'auctions/lot_can_1': { id: 'lot_can_1', status: 'cancelled' },
      'auditLogs/log_cancel_lot_can_1': {
        id: 'log_cancel_lot_can_1',
        actorId: 'admin_a',
        actorRole: 'admin',
        action: 'auction_reject',
        targetType: 'auction',
        targetId: 'lot_can_1',
      },
    });
    expect(
      (
        await recoverCommittedOperation({
          db: tamperedCancelDb,
          actor: adminA,
          auctionId: 'lot_can_1',
          op: 'cancel',
        })
      ).recovered
    ).toBe(false);
  });
});
