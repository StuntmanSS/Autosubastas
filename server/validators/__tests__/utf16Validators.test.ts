import { Timestamp } from 'firebase-admin/firestore';
import { describe, expect, it } from 'vitest';
import { initializeServerFirebaseAdmin } from '../../config/firebaseAdmin.ts';
import {
  validateModerateInputPayload,
  validateVehicleInputPayload,
} from '../auctionPayloadValidator.ts';
import {
  isValidActiveUserDocServer,
  isValidAdminDocServer,
  validateStoredPrivateDetails,
} from '../storedDocumentValidators.ts';
import {
  SERVER_LIMITS,
  formatPublicSellerNameSafe,
  isUtf16StringInRange,
  isWellFormedString,
  sliceUtf16Safe,
  validateGalleryImagesList,
  validateHighlightsList,
} from '../utf16Validators.ts';

function makeValidVehicleBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    auctionId: 'lot_unit_001',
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
      'Unidad nacional con libro sellado en concesionario oficial y mantenimiento reciente documentado.',
    highlights: ['Libro completo', 'Matching numbers'],
    galleryImages: ['https://res.cloudinary.com/demo/image/upload/v1/car_1.jpg'],
    youtubeVideoId: '',
    itvStatus: 'en_vigor',
    mechanicalStatus: 'funciona_correctamente',
    engineStartStatus: 'arranca',
    drivableStatus: 'se_desplaza',
    pickupCondition: 'comprador',
    conditionNotes: '',
    sellerDeclarationAccepted: true,
    version: 1,
    previousVersionId: '',
    startingPrice: 20000,
    minIncrement: 500,
    durationDays: 7,
    hasReserve: true,
    reservePrice: 35000,
    vin: 'WP0ZZZ91ZJS100001',
    registrationPlate: 'M-1234-KL',
    sellerPhone: '+34600000001',
    publishImmediatelyAsAdmin: false,
    ...overrides,
  };
}

function makeValidActiveUser(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = Timestamp.now();
  return {
    uid: 'user_123',
    email: 'user123@autosubastas.es',
    displayName: 'Carlos Sainz',
    role: 'user',
    accountType: 'standard',
    status: 'active',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('UTF-16 Validators & Exact Boundaries', () => {
  it('mide exactamente 160 unidades UTF-16 con 80 emojis y rechaza 81 emojis en highlights', () => {
    const emoji80 = '🚗'.repeat(80);
    const emoji81 = '🚗'.repeat(81);
    expect(emoji80.length).toBe(160);
    expect(emoji81.length).toBe(162);

    expect(validateHighlightsList(Array.from({ length: 12 }, () => emoji80))).toBeNull();
    expect(validateHighlightsList([emoji81])).not.toBeNull();
  });

  it('admite ZWJ, NFD, caracteres de control \\u001f, \\u001e, \\uE000 y secuencia literal §¶§ sin falsos positivos', () => {
    const zwj = '👨‍👩‍👧‍👦'; // 11 unidades UTF-16
    expect(zwj.length).toBe(11);
    const nfd = 'Cafe\u0301'; // 5 unidades UTF-16
    expect(nfd.length).toBe(5);
    const tricky = `Inicio\u001fMedio\u001ePriv\uE000Literal§¶§${zwj}${nfd}🚗`;
    expect(isWellFormedString(tricky)).toBe(true);
    expect(validateHighlightsList(Array.from({ length: 12 }, () => tricky))).toBeNull();
  });

  it('rechaza sustitutos UTF-16 huérfanos (cadenas mal formadas)', () => {
    const loneHigh = 'hola\uD800mundo';
    const loneLow = 'hola\uDC00mundo';
    expect(isWellFormedString(loneHigh)).toBe(false);
    expect(isWellFormedString(loneLow)).toBe(false);
    expect(isUtf16StringInRange(loneHigh, 1, 100)).toBe(false);
    expect(validateHighlightsList([loneHigh])).not.toBeNull();
  });

  it('respeta exactamente 12 highlights y 12 galleryImages, rechazando 13 o 0 fotos', () => {
    const twelveUrls = Array.from(
      { length: 12 },
      (_, i) => `https://cdn.autosubastas.es/photo_${i}.jpg`
    );
    expect(validateGalleryImagesList(twelveUrls)).toBeNull();
    expect(validateGalleryImagesList([...twelveUrls, 'https://cdn.autosubastas.es/13.jpg'])).not.toBeNull();
    expect(validateGalleryImagesList([])).not.toBeNull();
    expect(validateHighlightsList(Array.from({ length: 13 }, (_, i) => `Item ${i}`))).not.toBeNull();
  });

  it('distingue users.province (máx. 80 UTF-16) frente a auctions.province (2..60 UTF-16)', () => {
    expect(SERVER_LIMITS.USER_PROVINCE_MAX).toBe(80);
    expect(SERVER_LIMITS.AUCTION_PROVINCE_MAX).toBe(60);

    const prov80 = 'A'.repeat(80);
    const prov81 = 'A'.repeat(81);
    expect(isValidActiveUserDocServer(makeValidActiveUser({ province: prov80 }), 'user_123').ok).toBe(true);
    expect(isValidActiveUserDocServer(makeValidActiveUser({ province: prov81 }), 'user_123').ok).toBe(false);

    expect(() => validateVehicleInputPayload(makeValidVehicleBody({ province: 'A'.repeat(60) }), 'create_draft')).not.toThrow();
    expect(() => validateVehicleInputPayload(makeValidVehicleBody({ province: 'A'.repeat(61) }), 'create_draft')).toThrow();
  });

  it('sliceUtf16Safe y formatPublicSellerNameSafe jamás parten pares sustitutos', () => {
    const emojis = '🏁'.repeat(15); // 30 UTF-16
    const slicedOdd = sliceUtf16Safe(emojis, 7);
    expect(slicedOdd.isWellFormed()).toBe(true);
    expect(slicedOdd.length).toBe(6);

    const formatted = formatPublicSellerNameSafe(`${'🚗'.repeat(12)} ${'🏁'.repeat(5)}`);
    expect(formatted.isWellFormed()).toBe(true);
    expect(formatted.length).toBeLessThanOrEqual(SERVER_LIMITS.AUCTION_SELLER_NAME_MAX);
  });
});

describe('isValidActiveUserDocServer (ADV-06 + 6 opcionales)', () => {
  it('acepta cuenta activa mínima (8 claves) y con los 6 opcionales dentro de límite', () => {
    expect(isValidActiveUserDocServer(makeValidActiveUser(), 'user_123').ok).toBe(true);
    expect(
      isValidActiveUserDocServer(
        makeValidActiveUser({
          photoURL: 'https://cdn.autosubastas.es/avatar.png',
          phone: '+34600111222',
          city: 'Valencia',
          province: 'Valencia',
          suspendedReason: '',
          lastAdminAuditLogId: 'log_usr_001',
        }),
        'user_123'
      ).ok
    ).toBe(true);
  });

  it('rechaza clave extra (15.ª clave), cuenta suspendida, rol manipulado o cualquier opcional inválido', () => {
    expect(isValidActiveUserDocServer(makeValidActiveUser({ extraKey: true }), 'user_123').ok).toBe(false);
    expect(isValidActiveUserDocServer(makeValidActiveUser({ status: 'suspended' }), 'user_123').ok).toBe(false);
    expect(isValidActiveUserDocServer(makeValidActiveUser({ role: 'admin' }), 'user_123').ok).toBe(false);
    expect(isValidActiveUserDocServer(makeValidActiveUser({ accountType: 'vip' }), 'user_123').ok).toBe(false);
    expect(isValidActiveUserDocServer(makeValidActiveUser({ phone: '1'.repeat(31) }), 'user_123').ok).toBe(false);
    expect(isValidActiveUserDocServer(makeValidActiveUser({ city: 12345 }), 'user_123').ok).toBe(false);
    expect(isValidActiveUserDocServer(makeValidActiveUser({ photoURL: 'x'.repeat(501) }), 'user_123').ok).toBe(false);
    expect(isValidActiveUserDocServer(makeValidActiveUser({ suspendedReason: 'x'.repeat(301) }), 'user_123').ok).toBe(false);
    expect(isValidActiveUserDocServer(makeValidActiveUser({ lastAdminAuditLogId: 'x'.repeat(129) }), 'user_123').ok).toBe(false);
  });
});

describe('isValidAdminDocServer — Validación real de /admins/{uid}', () => {
  const validUser = isValidActiveUserDocServer(
    makeValidActiveUser({ uid: 'adm_1', email: 'delegado@autosubastas.es' }),
    'adm_1'
  ).value!;

  const validAdmin = {
    uid: 'adm_1',
    email: 'delegado@autosubastas.es',
    grantedBy: 'owner_uid',
    auditLogId: 'log_adm_grant_001',
    createdAt: Timestamp.now(),
  };

  it('acepta documento de administrador delegado íntegro', () => {
    expect(isValidAdminDocServer(validAdmin, 'adm_1', validUser, 'delegado@autosubastas.es').ok).toBe(true);
  });

  it('rechaza documentos ausentes, vacíos, incompletos, auto-concedidos, manipulados o con campos adicionales', () => {
    expect(isValidAdminDocServer(null, 'adm_1', validUser, 'delegado@autosubastas.es').ok).toBe(false);
    expect(isValidAdminDocServer({}, 'adm_1', validUser, 'delegado@autosubastas.es').ok).toBe(false);
    expect(
      isValidAdminDocServer({ ...validAdmin, extraField: 'hack' }, 'adm_1', validUser, 'delegado@autosubastas.es').ok
    ).toBe(false);
    const { auditLogId: _removed, ...missingAudit } = validAdmin;
    expect(isValidAdminDocServer(missingAudit, 'adm_1', validUser, 'delegado@autosubastas.es').ok).toBe(false);
    expect(
      isValidAdminDocServer({ ...validAdmin, uid: 'other_uid' }, 'adm_1', validUser, 'delegado@autosubastas.es').ok
    ).toBe(false);
    expect(
      isValidAdminDocServer({ ...validAdmin, grantedBy: 'adm_1' }, 'adm_1', validUser, 'delegado@autosubastas.es').ok
    ).toBe(false);
    expect(
      isValidAdminDocServer({ ...validAdmin, email: 'otro@autosubastas.es' }, 'adm_1', validUser, 'delegado@autosubastas.es').ok
    ).toBe(false);
    expect(
      isValidAdminDocServer({ ...validAdmin, auditLogId: 'log_fake_001' }, 'adm_1', validUser, 'delegado@autosubastas.es').ok
    ).toBe(false);
    expect(
      isValidAdminDocServer({ ...validAdmin, createdAt: '2026-01-01' }, 'adm_1', validUser, 'delegado@autosubastas.es').ok
    ).toBe(false);
  });
});

describe('Payload & Private Details Validators (sin truncado silencioso)', () => {
  it('rechaza campos no permitidos (zero-trust) y longitudes fuera de rango sin truncar', () => {
    expect(() =>
      validateVehicleInputPayload(makeValidVehicleBody({ sellerId: 'spoofed' }), 'create_draft')
    ).toThrow(/no permitidos/);
    expect(() =>
      validateVehicleInputPayload(makeValidVehicleBody({ status: 'active' }), 'create_submit')
    ).toThrow(/no permitidos/);
    expect(() =>
      validateVehicleInputPayload(makeValidVehicleBody({ title: 'A'.repeat(121) }), 'create_draft')
    ).toThrow();
    expect(() =>
      validateVehicleInputPayload(
        makeValidVehicleBody({ hasReserve: true, reservePrice: 0 }),
        'create_draft'
      )
    ).toThrow();
    expect(() =>
      validateVehicleInputPayload(
        makeValidVehicleBody({ hasReserve: false, reservePrice: 1000 }),
        'create_draft'
      )
    ).toThrow();
    expect(() =>
      validateVehicleInputPayload(
        makeValidVehicleBody({ sellerDeclarationAccepted: false }),
        'create_submit'
      )
    ).toThrow();
  });

  it('valida payload de moderación (approve, reject, cancel) estrictamente', () => {
    expect(validateModerateInputPayload({ action: 'approve', durationDays: 7 })).toEqual({
      action: 'approve',
      reason: '',
      durationDays: 7,
    });
    expect(() => validateModerateInputPayload({ action: 'reject', reason: '1234' })).toThrow();
    expect(() => validateModerateInputPayload({ action: 'cancel', reason: 'A'.repeat(501) })).toThrow();
    expect(() => validateModerateInputPayload({ action: 'approve', sellerId: 'x' })).toThrow();
  });

  it('valida esquema completo de /private/details y coherencia de reserva', () => {
    const now = Timestamp.now();
    const validPriv = {
      auctionId: 'lot_1',
      sellerId: 'seller_1',
      reservePrice: 15000,
      vin: 'WP0ZZZ91ZJS100001',
      registrationPlate: 'M-1234-KL',
      sellerPhone: '+34600000001',
      sellerEmail: 'seller@autosubastas.es',
      moderationNotes: '',
      createdAt: now,
      updatedAt: now,
    };
    expect(validateStoredPrivateDetails(validPriv, 'lot_1', 'seller_1', true).ok).toBe(true);
    expect(validateStoredPrivateDetails(validPriv, 'lot_1', 'seller_1', false).ok).toBe(false);
    expect(validateStoredPrivateDetails({ ...validPriv, extra: 1 }, 'lot_1', 'seller_1', true).ok).toBe(false);
  });
});

describe('Aislamiento estricto de entornos Firebase Admin', () => {
  it('bloquea test sin FIRESTORE_EMULATOR_HOST y desarrollo apuntando al proyecto de producción', () => {
    expect(() =>
      initializeServerFirebaseAdmin({ NODE_ENV: 'test' } as NodeJS.ProcessEnv, 'test-no-emu')
    ).toThrow(/FIRESTORE_EMULATOR_HOST/);

    expect(() =>
      initializeServerFirebaseAdmin(
        {
          NODE_ENV: 'development',
          FIREBASE_ADMIN_DEV_PROJECT_ID: 'prod-proj-id',
          FIREBASE_ADMIN_PROD_PROJECT_ID: 'prod-proj-id',
        } as NodeJS.ProcessEnv,
        'dev-same-as-prod'
      )
    ).toThrow(/coincide con el proyecto de producción/);

    expect(() =>
      initializeServerFirebaseAdmin({ NODE_ENV: 'development' } as NodeJS.ProcessEnv, 'dev-empty')
    ).toThrow(/FIREBASE_ADMIN_DEV_PROJECT_ID/);
  });
});
