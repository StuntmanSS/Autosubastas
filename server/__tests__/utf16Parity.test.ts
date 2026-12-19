/**
 * Prueba directa de paridad UTF-16 entre Firestore Rules (emulador local) y los validadores TypeScript del servidor.
 * Requiere Firestore Emulator en 127.0.0.1:8080 (`npm run test:backend`).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { Timestamp, doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { Timestamp as AdminTimestamp } from 'firebase-admin/firestore';
import { isValidActiveUserDocServer } from '../validators/storedDocumentValidators.ts';
import { SERVER_LIMITS, isUtf16StringInRange } from '../validators/utf16Validators.ts';

const PROJECT_ID = 'autosubastas-utf16-parity';

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  const [emuHost, emuPortRaw] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');
  const emuPort = Number(emuPortRaw) || 8080;
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host: emuHost || '127.0.0.1',
      port: emuPort,
      rules: readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8'),
    },
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

afterAll(async () => {
  await testEnv.cleanup();
});

async function seedBaseUser(uid: string, email: string): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = Timestamp.now();
    await setDoc(doc(db, 'users', uid), {
      uid,
      email,
      displayName: 'Usuario Base',
      role: 'user',
      accountType: 'standard',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });
  });
}

async function rulesAcceptsUserField(
  uid: string,
  email: string,
  field: 'displayName' | 'province',
  value: string
): Promise<boolean> {
  const ctx = testEnv.authenticatedContext(uid, { email, email_verified: true });
  const db = ctx.firestore();
  try {
    await updateDoc(doc(db, 'users', uid), {
      [field]: value,
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch {
    return false;
  }
}

describe('Paridad exacta UTF-16: Firestore Rules (Emulador) === Validadores TypeScript del servidor', () => {
  const cases: Array<{ label: string; value: string; expectedValidFor80: boolean }> = [
    { label: 'ASCII exacto 80', value: 'A'.repeat(80), expectedValidFor80: true },
    { label: 'ASCII 81 (excede)', value: 'A'.repeat(81), expectedValidFor80: false },
    { label: '40 emojis no-BMP (80 unidades UTF-16)', value: '🚗'.repeat(40), expectedValidFor80: true },
    { label: '41 emojis no-BMP (82 unidades UTF-16)', value: '🚗'.repeat(41), expectedValidFor80: false },
    {
      label: 'Familia ZWJ (11 UTF-16) + relleno hasta 80 exactas',
      value: `👨‍👩‍👧‍👦${'x'.repeat(69)}`,
      expectedValidFor80: true,
    },
    {
      label: 'Familia ZWJ (11 UTF-16) + relleno hasta 81 (excede)',
      value: `👨‍👩‍👧‍👦${'x'.repeat(70)}`,
      expectedValidFor80: false,
    },
    {
      label: 'NFD acentos combinados (e + U+0301 = 2 UTF-16) exacto 80',
      value: 'e\u0301'.repeat(40),
      expectedValidFor80: true,
    },
    {
      label: 'NFD acentos combinados 82 (excede)',
      value: 'e\u0301'.repeat(41),
      expectedValidFor80: false,
    },
    {
      label: 'Separadores de control \\u001f + \\u001e + \\uE000 + §¶§ dentro de 80',
      value: 'A\u001fB\u001eC\uE000§¶§🚗',
      expectedValidFor80: true,
    },
  ];

  it('produce decisiones idénticas en /users/{uid}.displayName y /users/{uid}.province', async () => {
    const uid = 'parity_user';
    const email = 'parity@autosubastas.es';

    for (const c of cases) {
      await testEnv.clearFirestore();
      await seedBaseUser(uid, email);

      const rulesAcceptedDisplayName = await rulesAcceptsUserField(uid, email, 'displayName', c.value);
      const tsAcceptedDisplayName = isUtf16StringInRange(
        c.value,
        SERVER_LIMITS.USER_DISPLAY_NAME_MIN,
        SERVER_LIMITS.USER_DISPLAY_NAME_MAX
      );
      expect(rulesAcceptedDisplayName, `displayName rules: ${c.label}`).toBe(c.expectedValidFor80);
      expect(tsAcceptedDisplayName, `displayName TS: ${c.label}`).toBe(rulesAcceptedDisplayName);

      await testEnv.clearFirestore();
      await seedBaseUser(uid, email);

      const rulesAcceptedProvince = await rulesAcceptsUserField(uid, email, 'province', c.value);
      const tsUserDocResult = isValidActiveUserDocServer(
        {
          uid,
          email,
          displayName: 'Usuario Base',
          province: c.value,
          role: 'user',
          accountType: 'standard',
          status: 'active',
          createdAt: AdminTimestamp.now(),
          updatedAt: AdminTimestamp.now(),
        },
        uid
      );
      expect(rulesAcceptedProvince, `province rules: ${c.label}`).toBe(c.expectedValidFor80);
      expect(tsUserDocResult.ok, `province TS: ${c.label}`).toBe(rulesAcceptedProvince);
    }
  });

  it('mantiene paridad en creación de usuario con registro atómico', async () => {
    const uid = 'parity_reg_user';
    const email = 'reg@autosubastas.es';
    const ctx = testEnv.authenticatedContext(uid, { email, email_verified: true });
    const db = ctx.firestore();
    const displayName80 = '🏁'.repeat(40); // exactamente 80 UTF-16

    const batch = writeBatch(db);
    batch.set(doc(db, 'users', uid), {
      uid,
      email,
      displayName: displayName80,
      role: 'user',
      accountType: 'standard',
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'auditLogs', `log_reg_${uid}`), {
      id: `log_reg_${uid}`,
      actorId: uid,
      actorName: displayName80,
      actorRole: 'user',
      action: 'user_registered',
      targetType: 'user',
      targetId: uid,
      summary: 'Alta verificada con 40 emojis.',
      createdAt: serverTimestamp(),
    });
    await expect(batch.commit()).resolves.toBeUndefined();
    expect(
      isUtf16StringInRange(
        displayName80,
        SERVER_LIMITS.USER_DISPLAY_NAME_MIN,
        SERVER_LIMITS.USER_DISPLAY_NAME_MAX
      )
    ).toBe(true);
  });
});
