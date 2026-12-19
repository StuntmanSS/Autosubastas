import fs from 'node:fs';
import path from 'node:path';
import {
  applicationDefault,
  cert,
  deleteApp,
  getApps,
  initializeApp,
  type App,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getAppCheck, type AppCheck } from 'firebase-admin/app-check';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

export type ServerEnvironmentMode = 'test' | 'development' | 'production';

export interface FirebaseAdminContext {
  app: App;
  db: Firestore;
  auth: Auth;
  appCheck: AppCheck;
  projectId: string;
  databaseId: string;
  environment: ServerEnvironmentMode;
  usingEmulator: boolean;
}

interface AppletProdConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

export interface ResolvedAdminRuntimeConfig {
  environment: ServerEnvironmentMode;
  projectId: string;
  databaseId: string;
  usingEmulator: boolean;
  credentialSource: 'emulator' | 'service_account_json' | 'google_application_credentials' | 'adc';
  serviceAccount: ServiceAccount | null;
}

function readAppletProdConfig(): AppletProdConfig {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (!fs.existsSync(configPath)) return {};
  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    return JSON.parse(raw) as AppletProdConfig;
  } catch {
    return {};
  }
}

function clean(value: string | undefined): string {
  return (value || '').trim();
}

function extractServiceAccountProjectId(parsed: Record<string, unknown>): string {
  const snake = typeof parsed.project_id === 'string' ? parsed.project_id.trim() : '';
  const camel = typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '';
  return snake || camel;
}

export function parseServiceAccountFromEnv(
  raw: string,
  varName: string,
  expectedProjectId?: string
): ServiceAccount {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(
      `Configuración de servidor inválida: la variable ${varName} no contiene un JSON de cuenta de servicio válido.`
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(
      `Configuración de servidor inválida: la variable ${varName} debe ser un objeto JSON de cuenta de servicio.`
    );
  }

  const record = parsed as Record<string, unknown>;
  const saProjectId = extractServiceAccountProjectId(record);
  const clientEmail =
    typeof record.client_email === 'string'
      ? record.client_email.trim()
      : typeof record.clientEmail === 'string'
        ? record.clientEmail.trim()
        : '';
  const privateKey =
    typeof record.private_key === 'string'
      ? record.private_key.trim()
      : typeof record.privateKey === 'string'
        ? record.privateKey.trim()
        : '';

  if (!saProjectId || !clientEmail || !privateKey) {
    throw new Error(
      `Configuración de servidor inválida: la cuenta de servicio en ${varName} está incompleta (requiere project_id, client_email y private_key).`
    );
  }

  if (expectedProjectId && saProjectId !== expectedProjectId) {
    throw new Error(
      `Configuración de servidor inválida: service_account.project_id ("${saProjectId}") en ${varName} no coincide con el projectId configurado ("${expectedProjectId}").`
    );
  }

  return record as ServiceAccount;
}

export function resolveServerEnvironmentMode(env: NodeJS.ProcessEnv = process.env): ServerEnvironmentMode {
  const nodeEnv = clean(env.NODE_ENV).toLowerCase();
  if (nodeEnv === 'test' || Boolean(env.VITEST)) return 'test';
  if (nodeEnv === 'production') return 'production';
  return 'development';
}

function isExplicitProductionAdcEnabled(env: NodeJS.ProcessEnv): boolean {
  return (
    Boolean(clean(env.K_SERVICE)) ||
    clean(env.FIREBASE_ADMIN_USE_ADC).toLowerCase() === 'true'
  );
}

/**
 * Resuelve y valida en modo fail-fast la configuración de Firebase Admin SDK.
 * - En `test`: EXIGE `FIRESTORE_EMULATOR_HOST` y jamás carga credenciales reales.
 * - En `development`: EXIGE proyecto distinto del de producción (o emulador local).
 * - En `production`:
 *   - Ignora siempre variables `*_DEV_*`.
 *   - Exige `FIREBASE_ADMIN_PROD_PROJECT_ID` y `FIREBASE_ADMIN_PROD_DATABASE_ID` explícitos (sin fallback silencioso a `(default)`).
 *   - Exige credenciales explícitas (`FIREBASE_ADMIN_PROD_SERVICE_ACCOUNT_JSON`, `GOOGLE_APPLICATION_CREDENTIALS` o ADC explícito en GCP mediante `K_SERVICE` / `FIREBASE_ADMIN_USE_ADC=true`).
 *   - Exige `service_account.project_id === projectId` cuando se suministra cuenta de servicio JSON.
 */
export function resolveAdminRuntimeConfig(
  env: NodeJS.ProcessEnv = process.env,
  appletProdOverride?: AppletProdConfig
): ResolvedAdminRuntimeConfig {
  const environment = resolveServerEnvironmentMode(env);
  const appletProd = appletProdOverride ?? readAppletProdConfig();
  const knownProdProjectId = clean(env.FIREBASE_ADMIN_PROD_PROJECT_ID) || clean(appletProd.projectId);
  const emulatorHost = clean(env.FIRESTORE_EMULATOR_HOST);

  if (environment === 'test') {
    if (!emulatorHost) {
      throw new Error(
        'Entorno de pruebas bloqueado por seguridad: FIRESTORE_EMULATOR_HOST es obligatorio en NODE_ENV=test. Prohibido conectar con Firebase real.'
      );
    }
    const projectId = clean(env.FIREBASE_ADMIN_TEST_PROJECT_ID) || 'demo-autosubastas-test';
    if (knownProdProjectId && projectId === knownProdProjectId) {
      throw new Error(
        'Entorno de pruebas bloqueado por seguridad: el projectId de pruebas no puede coincidir con producción.'
      );
    }
    return {
      environment,
      projectId,
      databaseId: '(default)',
      usingEmulator: true,
      credentialSource: 'emulator',
      serviceAccount: null,
    };
  }

  if (environment === 'development') {
    if (emulatorHost) {
      const projectId =
        clean(env.FIREBASE_ADMIN_DEV_PROJECT_ID) ||
        clean(env.VITE_FIREBASE_DEV_PROJECT_ID) ||
        'demo-autosubastas-dev';
      if (knownProdProjectId && projectId === knownProdProjectId) {
        throw new Error(
          `Entorno de desarrollo bloqueado por seguridad: el projectId de desarrollo ("${projectId}") coincide con el proyecto de producción.`
        );
      }
      return {
        environment,
        projectId,
        databaseId: '(default)',
        usingEmulator: true,
        credentialSource: 'emulator',
        serviceAccount: null,
      };
    }

    const projectId =
      clean(env.FIREBASE_ADMIN_DEV_PROJECT_ID) || clean(env.VITE_FIREBASE_DEV_PROJECT_ID);
    if (!projectId) {
      throw new Error(
        'Entorno de desarrollo bloqueado por seguridad: configura FIRESTORE_EMULATOR_HOST o FIREBASE_ADMIN_DEV_PROJECT_ID. El backend de desarrollo nunca usa producción como alternativa automática.'
      );
    }
    if (knownProdProjectId && projectId === knownProdProjectId) {
      throw new Error(
        `Entorno de desarrollo bloqueado por seguridad: el projectId de desarrollo ("${projectId}") coincide con el proyecto de producción.`
      );
    }

    const databaseId =
      clean(env.FIREBASE_ADMIN_DEV_DATABASE_ID) ||
      clean(env.VITE_FIREBASE_DEV_DATABASE_ID) ||
      '(default)';
    const serviceAccountRaw = clean(env.FIREBASE_ADMIN_DEV_SERVICE_ACCOUNT_JSON);
    if (serviceAccountRaw) {
      const serviceAccount = parseServiceAccountFromEnv(
        serviceAccountRaw,
        'FIREBASE_ADMIN_DEV_SERVICE_ACCOUNT_JSON',
        projectId
      );
      return {
        environment,
        projectId,
        databaseId,
        usingEmulator: false,
        credentialSource: 'service_account_json',
        serviceAccount,
      };
    }

    const gacPath = clean(env.GOOGLE_APPLICATION_CREDENTIALS);
    if (gacPath) {
      return {
        environment,
        projectId,
        databaseId,
        usingEmulator: false,
        credentialSource: 'google_application_credentials',
        serviceAccount: null,
      };
    }

    return {
      environment,
      projectId,
      databaseId,
      usingEmulator: false,
      credentialSource: 'adc',
      serviceAccount: null,
    };
  }

  // production: ignora siempre variables *_DEV_* y firebase-applet-config.json; exige configuración explícita completa
  const projectId = clean(env.FIREBASE_ADMIN_PROD_PROJECT_ID);
  if (!projectId) {
    throw new Error(
      'Configuración de producción incompleta: FIREBASE_ADMIN_PROD_PROJECT_ID es obligatoria.'
    );
  }

  const databaseId = clean(env.FIREBASE_ADMIN_PROD_DATABASE_ID);
  if (!databaseId) {
    throw new Error(
      'Configuración de producción incompleta: FIREBASE_ADMIN_PROD_DATABASE_ID es obligatoria (no se permite fallback silencioso a "(default)").'
    );
  }

  const serviceAccountRaw = clean(env.FIREBASE_ADMIN_PROD_SERVICE_ACCOUNT_JSON);
  if (serviceAccountRaw) {
    const serviceAccount = parseServiceAccountFromEnv(
      serviceAccountRaw,
      'FIREBASE_ADMIN_PROD_SERVICE_ACCOUNT_JSON',
      projectId
    );
    return {
      environment,
      projectId,
      databaseId,
      usingEmulator: false,
      credentialSource: 'service_account_json',
      serviceAccount,
    };
  }

  const gacPath = clean(env.GOOGLE_APPLICATION_CREDENTIALS);
  if (gacPath) {
    if (!fs.existsSync(gacPath)) {
      throw new Error(
        `Configuración de producción incompleta: el archivo indicado en GOOGLE_APPLICATION_CREDENTIALS no existe ("${gacPath}").`
      );
    }
    const rawFile = fs.readFileSync(gacPath, 'utf8');
    const serviceAccount = parseServiceAccountFromEnv(
      rawFile,
      'GOOGLE_APPLICATION_CREDENTIALS',
      projectId
    );
    return {
      environment,
      projectId,
      databaseId,
      usingEmulator: false,
      credentialSource: 'google_application_credentials',
      serviceAccount,
    };
  }

  if (isExplicitProductionAdcEnabled(env)) {
    return {
      environment,
      projectId,
      databaseId,
      usingEmulator: false,
      credentialSource: 'adc',
      serviceAccount: null,
    };
  }

  throw new Error(
    'Configuración de producción incompleta: faltan credenciales explícitas de Firebase Admin (define FIREBASE_ADMIN_PROD_SERVICE_ACCOUNT_JSON, GOOGLE_APPLICATION_CREDENTIALS o habilita ADC explícito en GCP con K_SERVICE / FIREBASE_ADMIN_USE_ADC=true).'
  );
}

/**
 * Inicializa Firebase Admin SDK con aislamiento estricto entre test, desarrollo y producción.
 */
export function initializeServerFirebaseAdmin(
  env: NodeJS.ProcessEnv = process.env,
  appName?: string
): FirebaseAdminContext {
  const resolved = resolveAdminRuntimeConfig(env);
  const { environment, projectId, databaseId, usingEmulator, serviceAccount } = resolved;

  const resolvedAppName = appName || `turbo-backend-${environment}-${projectId}`;
  const existing = getApps().find((a) => a.name === resolvedAppName);

  const app =
    existing ||
    initializeApp(
      usingEmulator
        ? { projectId }
        : serviceAccount
          ? {
              projectId,
              credential: cert(serviceAccount),
            }
          : {
              projectId,
              credential: applicationDefault(),
            },
      resolvedAppName
    );

  const db =
    databaseId && databaseId !== '(default)' ? getFirestore(app, databaseId) : getFirestore(app);
  const auth = getAuth(app);
  const appCheck = getAppCheck(app);

  return {
    app,
    db,
    auth,
    appCheck,
    projectId,
    databaseId,
    environment,
    usingEmulator,
  };
}

export async function shutdownServerFirebaseAdmin(ctx: Pick<FirebaseAdminContext, 'app'> | null): Promise<void> {
  if (!ctx?.app) return;
  try {
    await deleteApp(ctx.app);
  } catch {
    // La app ya pudo haberse cerrado durante el apagado ordenado
  }
}
