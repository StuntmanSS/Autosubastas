import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toDate } from './format';
import {
  LOCAL_PREVIEW_BANNER_TEXT,
  LOCAL_PREVIEW_SESSION_KEY,
  isLocalPreviewAllowedInEnv,
  resolveLocalPreviewEnabled,
  type PreviewStorageLike,
} from './previewMode';

const firebaseSpies = vi.hoisted(() => ({
  initializeApp: vi.fn(),
  getApps: vi.fn(() => []),
  getFirestore: vi.fn(),
  initializeFirestore: vi.fn(),
  getAuth: vi.fn(),
  GoogleAuthProvider: vi.fn(),
  onAuthStateChanged: vi.fn(),
  signInWithPopup: vi.fn(),
  signOut: vi.fn(),
  collection: vi.fn(),
  doc: vi.fn(),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  runTransaction: vi.fn(),
  writeBatch: vi.fn(),
}));

vi.mock('firebase/app', () => ({
  initializeApp: firebaseSpies.initializeApp,
  getApps: firebaseSpies.getApps,
}));

vi.mock('firebase/firestore', () => ({
  getFirestore: firebaseSpies.getFirestore,
  initializeFirestore: firebaseSpies.initializeFirestore,
  collection: firebaseSpies.collection,
  doc: firebaseSpies.doc,
  getDoc: firebaseSpies.getDoc,
  getDocs: firebaseSpies.getDocs,
  setDoc: firebaseSpies.setDoc,
  updateDoc: firebaseSpies.updateDoc,
  runTransaction: firebaseSpies.runTransaction,
  writeBatch: firebaseSpies.writeBatch,
}));

vi.mock('firebase/auth', () => ({
  getAuth: firebaseSpies.getAuth,
  GoogleAuthProvider: firebaseSpies.GoogleAuthProvider,
  onAuthStateChanged: firebaseSpies.onAuthStateChanged,
  signInWithPopup: firebaseSpies.signInWithPopup,
  signOut: firebaseSpies.signOut,
}));

function resetAllFirebaseSpies() {
  Object.values(firebaseSpies).forEach((spy) => spy.mockClear());
}

function createMemoryStorage(sessionEnabled: boolean): PreviewStorageLike {
  const map = new Map<string, string>();
  if (sessionEnabled) {
    map.set(LOCAL_PREVIEW_SESSION_KEY, '1');
  }
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

describe('previewMode — reglas de activación y blindaje de producción', () => {
  it('bloquea incondicionalmente el modo previsualización en producción aunque VITE_LOCAL_PREVIEW o storage estén activos', () => {
    const prodEnv = {
      DEV: false,
      PROD: true,
      MODE: 'production',
      VITE_LOCAL_PREVIEW: 'true',
    };

    expect(isLocalPreviewAllowedInEnv(prodEnv)).toBe(false);
    expect(resolveLocalPreviewEnabled(prodEnv, createMemoryStorage(true))).toBe(false);
    expect(resolveLocalPreviewEnabled(prodEnv, createMemoryStorage(false))).toBe(false);
  });

  it('se mantiene desactivado por defecto en desarrollo si no se activa explícitamente', () => {
    const devEnv = {
      DEV: true,
      PROD: false,
      MODE: 'development',
      VITE_LOCAL_PREVIEW: 'false',
    };

    expect(isLocalPreviewAllowedInEnv(devEnv)).toBe(true);
    expect(resolveLocalPreviewEnabled(devEnv, createMemoryStorage(false))).toBe(false);
  });

  it('se activa explícitamente en desarrollo mediante VITE_LOCAL_PREVIEW=true o activación de sesión', () => {
    expect(
      resolveLocalPreviewEnabled(
        { DEV: true, PROD: false, MODE: 'development', VITE_LOCAL_PREVIEW: 'true' },
        createMemoryStorage(false)
      )
    ).toBe(true);

    expect(
      resolveLocalPreviewEnabled(
        { DEV: true, PROD: false, MODE: 'development', VITE_LOCAL_PREVIEW: 'false' },
        createMemoryStorage(true)
      )
    ).toBe(true);
  });
});

describe('previewMode — aislamiento total sin credenciales Firebase, sin SDK y sin tráfico de red', () => {
  const originalFetch = globalThis.fetch;
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetModules();
    resetAllFirebaseSpies();
    fetchSpy = vi.fn(() => {
      throw new Error('No debe realizarse tráfico de red en modo previsualización local');
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    vi.stubEnv('DEV', true);
    vi.stubEnv('PROD', false);
    vi.stubEnv('VITE_LOCAL_PREVIEW', 'true');
    vi.stubEnv('VITE_FIREBASE_DEV_PROJECT_ID', '');
    vi.stubEnv('VITE_FIREBASE_DEV_APP_ID', '');
    vi.stubEnv('VITE_FIREBASE_DEV_API_KEY', '');
    vi.stubEnv('VITE_FIREBASE_DEV_AUTH_DOMAIN', '');
    vi.stubEnv('VITE_FIREBASE_DEV_FIRESTORE_DATABASE_ID', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    globalThis.fetch = originalFetch;
  });

  it('funciona sin credenciales Firebase, sin inicializar ninguna app Firebase y con 0 peticiones de red', async () => {
    const auctionService = await import('../services/auctionService');
    const mediaService = await import('../services/mediaService');
    const previewAdapter = await import('../services/localPreviewAdapter');

    // 1. Catálogo público: activas, próximas, finalizadas y cobertura de condiciones de transporte
    const publicAuctions = await auctionService.listPublicAuctions(36);
    expect(publicAuctions.length).toBeGreaterThanOrEqual(7);

    const nowMs = Date.now();
    const liveActive = publicAuctions.filter((a) => {
      const start = toDate(a.startsAt).getTime();
      return a.status === 'active' && start <= nowMs;
    });
    const upcoming = publicAuctions.filter((a) => {
      const start = toDate(a.startsAt).getTime();
      return a.status === 'active' && start > nowMs;
    });
    const ended = publicAuctions.filter(
      (a) => a.status === 'ended_sold' || a.status === 'ended_no_sale'
    );

    expect(liveActive.length).toBeGreaterThanOrEqual(3);
    expect(upcoming.length).toBeGreaterThanOrEqual(2);
    expect(ended.length).toBeGreaterThanOrEqual(2);

    // Verifica que existen las 3 modalidades de recogida y al menos un histórico sin pickupCondition
    const pickupValues = new Set(publicAuctions.map((a) => a.pickupCondition));
    expect(pickupValues.has('comprador')).toBe(true);
    expect(pickupValues.has('entrega_vendedor')).toBe(true);
    expect(pickupValues.has('acordar')).toBe(true);
    expect(pickupValues.has(undefined)).toBe(true);
    expect(publicAuctions.some((a) => a.drivableStatus === 'no_se_desplaza')).toBe(true);

    // 2. Ficha completa, pujas, instantánea inmutable, datos privados y seguimiento
    const firstActive = liveActive[0];
    const found = await auctionService.findAuctionBySlugOrId(firstActive.slug);
    expect(found?.id).toBe(firstActive.id);

    let receivedAuctionId = '';
    const unsubAuction = auctionService.subscribeToAuction(firstActive.id, (item) => {
      if (item) receivedAuctionId = item.id;
    });
    expect(receivedAuctionId).toBe(firstActive.id);
    unsubAuction();

    let receivedBidsCount = 0;
    const unsubBids = auctionService.subscribeToAuctionBids(firstActive.id, (list) => {
      receivedBidsCount = list.length;
    });
    expect(receivedBidsCount).toBeGreaterThan(0);
    unsubBids();

    const snapshot = await auctionService.getAuctionApprovedSnapshot(firstActive.id);
    expect(snapshot?.auctionId).toBe(firstActive.id);

    const priv = await auctionService.getAuctionPrivateDetails(firstActive.id);
    expect(priv?.auctionId).toBe(firstActive.id);

    // 3. Sesiones ficticias y apartados de usuario
    const userSession = previewAdapter.previewGetSessionForPersona('user');
    expect(userSession.firebaseUser).not.toBeNull();
    expect(userSession.isAdmin).toBe(false);

    const userDashboard = await auctionService.loadUserDashboardData(userSession.firebaseUser!.uid);
    expect(userDashboard.myBids.length).toBeGreaterThan(0);
    expect(userDashboard.watchlist.length).toBeGreaterThan(0);
    expect(userDashboard.myAuctions.length).toBeGreaterThan(0);
    expect(userDashboard.notifications.length).toBeGreaterThan(0);

    // 4. Panel administrativo completo (todas las secciones)
    const adminSession = previewAdapter.previewGetSessionForPersona('admin');
    expect(adminSession.isAdmin).toBe(true);
    expect(adminSession.isOwnerAdmin).toBe(true);

    const adminDashboard = await auctionService.loadAdminDashboardData();
    expect(adminDashboard.auctions.some((a) => a.status === 'pending_review')).toBe(true);
    expect(adminDashboard.auctions.some((a) => a.status === 'active')).toBe(true);
    expect(adminDashboard.auctions.some((a) => a.status === 'draft')).toBe(true);
    expect(adminDashboard.auctions.some((a) => a.status === 'rejected')).toBe(true);
    expect(adminDashboard.users.length).toBeGreaterThanOrEqual(4);
    expect(adminDashboard.admins.length).toBeGreaterThanOrEqual(1);
    expect(adminDashboard.auditLogs.length).toBeGreaterThanOrEqual(3);
    expect(adminDashboard.settings.platformName).toContain('TURBO');

    const runtimeSummary = await auctionService.getRuntimeEnvironmentSummary();
    expect(runtimeSummary.environment).toBe('local_preview');

    // 5. Resolución de fotografías locales
    const resolvedPhoto = await mediaService.resolveMediaUrl(firstActive.coverImage);
    expect(resolvedPhoto).toBe(firstActive.coverImage);

    // 6. Aislamiento estricto: incluso si alguien importa src/lib/firebase.ts en previsualización,
    // no inicializa Firebase ni permite acceder a db/auth.
    const { LocalPreviewWriteBlockedError } = await import('./previewMode');
    const firebaseMod = await import('./firebase');
    expect(firebaseMod.FIREBASE_INITIALIZED).toBe(false);
    expect(() => (firebaseMod.db as unknown as { type: string }).type).toThrow(
      LocalPreviewWriteBlockedError
    );
    expect(() => (firebaseMod.auth as unknown as { currentUser: unknown }).currentUser).toThrow(
      LocalPreviewWriteBlockedError
    );

    // Aserciones finales de aislamiento absoluto:
    expect(firebaseSpies.initializeApp).not.toHaveBeenCalled();
    expect(firebaseSpies.getApps()).toHaveLength(0);
    expect(firebaseSpies.getFirestore).not.toHaveBeenCalled();
    expect(firebaseSpies.initializeFirestore).not.toHaveBeenCalled();
    expect(firebaseSpies.getAuth).not.toHaveBeenCalled();
    expect(firebaseSpies.onAuthStateChanged).not.toHaveBeenCalled();
    expect(firebaseSpies.getDocs).not.toHaveBeenCalled();
    expect(firebaseSpies.getDoc).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('bloquea todas las operaciones de escritura en servicios con LocalPreviewWriteBlockedError', async () => {
    const { LocalPreviewWriteBlockedError } = await import('./previewMode');
    const auctionService = await import('../services/auctionService');
    const mediaService = await import('../services/mediaService');
    const dummy = {} as never;

    const blockedOps: Array<() => Promise<unknown>> = [
      () => auctionService.ensureUserDocuments(dummy),
      () =>
        auctionService.updateUserProfile('u1', {
          displayName: 'Test',
          phone: '',
          city: '',
          province: '',
        }),
      () => auctionService.saveDraftAuction(dummy, dummy, dummy),
      () => auctionService.submitVehicleAuction(dummy, dummy, dummy, false, dummy),
      () => auctionService.placeAtomicBid(dummy),
      () => auctionService.finalizeExpiredAuction('preview-porsche-911-997'),
      () => auctionService.toggleWatchlist('u1', dummy, false),
      () => auctionService.markNotificationAsRead('u1', 'n1'),
      () => auctionService.moderateAuction({ action: 'approve' } as never),
      () =>
        auctionService.updateAuctionAdminFlags({
          auctionId: 'preview-porsche-911-997',
          featured: true,
        }),
      () => auctionService.updateUserByAdmin(dummy),
      () => auctionService.grantAdminRole(dummy),
      () => auctionService.revokeAdminRole(dummy),
      () => auctionService.savePlatformSettings(dummy, dummy, 'Admin'),
      () => auctionService.seedInitialShowcaseCatalog(dummy, 'Admin'),
      () => mediaService.uploadVehiclePhoto(dummy, 'u1', 'lot1'),
      () =>
        mediaService.deleteUploadedVehiclePhoto({
          url: 'local',
          provider: 'firestore_free',
          auctionId: 'lot1',
        }),
      () => mediaService.cloneMediaPhotoForNewAuction('local', 'u1', 'lot2'),
    ];

    for (const runOp of blockedOps) {
      await expect(runOp()).rejects.toBeInstanceOf(LocalPreviewWriteBlockedError);
    }

    expect(firebaseSpies.initializeApp).not.toHaveBeenCalled();
    expect(firebaseSpies.setDoc).not.toHaveBeenCalled();
    expect(firebaseSpies.updateDoc).not.toHaveBeenCalled();
    expect(firebaseSpies.runTransaction).not.toHaveBeenCalled();
    expect(firebaseSpies.writeBatch).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('renderiza el aviso permanente obligatorio exacto en la interfaz de previsualización', async () => {
    const { AuthProvider } = await import('../context/AuthContext');
    const { LocalPreviewBanner } = await import('../components/LocalPreviewBanner');

    const html = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(AuthProvider, null, React.createElement(LocalPreviewBanner))
      )
    );

    expect(html).toContain(LOCAL_PREVIEW_BANNER_TEXT);
    expect(html).toContain('MODO PREVISUALIZACIÓN — DATOS FICTICIOS — SIN CONEXIÓN A FIREBASE');
    expect(firebaseSpies.initializeApp).not.toHaveBeenCalled();
    expect(firebaseSpies.getAuth).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('diferencia errores reales de programación frente a operaciones bloqueadas en previsualización', async () => {
    const { LocalPreviewWriteBlockedError, isLocalPreviewWriteBlockedError } = await import(
      './previewMode'
    );

    const blockedErr = new LocalPreviewWriteBlockedError('pujar');
    const genuineTypeError = new TypeError('Cannot read properties of undefined');
    const genuineRuntimeError = new Error('Fallo inesperado de aplicación');

    expect(isLocalPreviewWriteBlockedError(blockedErr)).toBe(true);
    expect(isLocalPreviewWriteBlockedError(genuineTypeError)).toBe(false);
    expect(isLocalPreviewWriteBlockedError(genuineRuntimeError)).toBe(false);
    expect(isLocalPreviewWriteBlockedError(null)).toBe(false);
    expect(isLocalPreviewWriteBlockedError('texto')).toBe(false);
  });

  it('proporciona los tres perfiles demostrativos coherentes (visitante, usuario y administrador) y fotos locales para publicar', async () => {
    const previewAdapter = await import('../services/localPreviewAdapter');
    const { PREVIEW_PUBLISH_DEMO_PHOTOS } = await import('../data/localPreviewData');

    const visitor = previewAdapter.previewGetSessionForPersona('visitor');
    expect(visitor.firebaseUser).toBeNull();
    expect(visitor.userAccount).toBeNull();
    expect(visitor.isAdmin).toBe(false);
    expect(visitor.isOwnerAdmin).toBe(false);

    const user = previewAdapter.previewGetSessionForPersona('user');
    expect(user.firebaseUser).not.toBeNull();
    expect(user.userAccount).not.toBeNull();
    expect(user.isAdmin).toBe(false);
    expect(user.isOwnerAdmin).toBe(false);

    const admin = previewAdapter.previewGetSessionForPersona('admin');
    expect(admin.firebaseUser).not.toBeNull();
    expect(admin.userAccount).not.toBeNull();
    expect(admin.isAdmin).toBe(true);
    expect(admin.isOwnerAdmin).toBe(true);

    expect(PREVIEW_PUBLISH_DEMO_PHOTOS.length).toBeGreaterThanOrEqual(2);
    for (const photoUrl of PREVIEW_PUBLISH_DEMO_PHOTOS) {
      expect(photoUrl).toBeTruthy();
      expect(photoUrl.startsWith('media://')).toBe(false);
      expect(photoUrl.startsWith('https://firebasestorage')).toBe(false);
    }

    expect(firebaseSpies.initializeApp).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('renderiza PublishPage y AdminPage en previsualización sin errores rojos ni mensajes de almacenamiento en Firestore/Cloudinary', async () => {
    const { AuthProvider } = await import('../context/AuthContext');
    const { PublishPage } = await import('../pages/PublishPage');
    const { AdminPage } = await import('../pages/AdminPage');

    const publishHtml = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/publicar'] },
        React.createElement(AuthProvider, null, React.createElement(PublishPage))
      )
    );

    expect(publishHtml).toContain('Asistente en modo previsualización');
    expect(publishHtml).not.toContain('bg-[#FEF2F2]');
    expect(publishHtml).not.toContain('Almacenamiento activo: Cloudinary');
    expect(publishHtml).not.toContain('compresión automática en Firestore');

    const adminHtml = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/admin'] },
        React.createElement(AuthProvider, null, React.createElement(AdminPage))
      )
    );

    expect(adminHtml).toContain('Panel administrativo en modo previsualización');
    expect(adminHtml).toContain('datos ficticios locales');
    expect(adminHtml).toContain('sin conexión a Firebase');
    expect(adminHtml).not.toContain('bg-[#FEF2F2]');
    expect(adminHtml).not.toContain('Cloudinary Free');
    expect(adminHtml).not.toContain('Firestore gratuito (/auctionMedia)');
    expect(firebaseSpies.initializeApp).not.toHaveBeenCalled();
    expect(firebaseSpies.getFirestore).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('auditoría estática de importaciones Firebase en rutas de previsualización', () => {
  const rootDir = path.resolve(process.cwd(), 'src');

  const previewReachableFiles = [
    'App.tsx',
    'lib/previewMode.ts',
    'data/localPreviewData.ts',
    'services/localPreviewAdapter.ts',
    'services/auctionService.ts',
    'services/mediaService.ts',
    'context/AuthContext.tsx',
    'components/LocalPreviewBanner.tsx',
    'components/Header.tsx',
    'components/AuthModal.tsx',
    'components/AuctionCard.tsx',
    'pages/HomePage.tsx',
    'pages/AuctionDetailPage.tsx',
    'pages/AccountPage.tsx',
    'pages/AdminPage.tsx',
    'pages/PublishPage.tsx',
  ];

  it('ningún módulo alcanzable al arrancar en previsualización importa estáticamente Firebase ni src/lib/firebase', () => {
    const staticFirebaseImportPattern =
      /^\s*import\s+(?!type\b).*from\s+['"](?:firebase\/|\.\.?\/lib\/firebase)['"]/m;

    for (const relPath of previewReachableFiles) {
      const fullPath = path.join(rootDir, relPath);
      const source = fs.readFileSync(fullPath, 'utf8');
      expect(
        staticFirebaseImportPattern.test(source),
        `Importación estática de Firebase detectada en ${relPath}`
      ).toBe(false);
    }
  });
});
