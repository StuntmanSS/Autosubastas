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

function parseServiceAccountJson(raw: string, varName: string): ServiceAccount {
  try {
    const parsed = JSON.parse(raw) as ServiceAccount;
    if (!parsed || typeof parsed !== 'object' || !parsed.projectId && !(parsed as Record<string, unknown>).project_id) {
      throw new Error('JSON de cuenta de servicio incompleto.');
    }
    return parsed;
  } catch {
    throw new Error(
      `Configuración de servidor inválida: la variable ${varName} no contiene un JSON de cuenta de servicio válido.`
    );
  }
}

export function resolveServerEnvironmentMode(env: NodeJS.ProcessEnv = process.env): ServerEnvironmentMode {
  const nodeEnv = clean(env.NODE_ENV).toLowerCase();
  if (nodeEnv === 'test' || Boolean(env.VITEST)) return 'test';
  if (nodeEnv === 'production') return 'production';
  return 'development';
}

/**
 * Inicializa Firebase Admin SDK con aislamiento estricto entre test, desarrollo y producción.
 * - En `test`: EXIGE `FIRESTORE_EMULATOR_HOST` y jamás carga credenciales reales.
 * - En `development`: EXIGE un proyecto distinto del de producción (o emulador local) y jamás hace fallback a producción.
 * - En `production`: ignora todas las variables `*_DEV_*` y usa exclusivamente configuración de producción.
 */
export function initializeServerFirebaseAdmin(
  env: NodeJS.ProcessEnv = process.env,
  appName?: string
): FirebaseAdminContext {
  const environment = resolveServerEnvironmentMode(env);
  const appletProd = readAppletProdConfig();
  const prodProjectId = clean(env.FIREBASE_ADMIN_PROD_PROJECT_ID) || clean(appletProd.projectId);
  const prodDatabaseId =
    clean(env.FIREBASE_ADMIN_PROD_DATABASE_ID) || clean(appletProd.firestoreDatabaseId) || '(default)';
  const emulatorHost = clean(env.FIRESTORE_EMULATOR_HOST);

  let projectId: string;
  let databaseId: string;
  let serviceAccountRaw = '';
  let serviceAccountVarName = '';
  let usingEmulator = Boolean(emulatorHost);

  if (environment === 'test') {
    if (!emulatorHost) {
      throw new Error(
        'Entorno de pruebas bloqueado por seguridad: FIRESTORE_EMULATOR_HOST es obligatorio en NODE_ENV=test. Prohibido conectar con Firebase real.'
      );
    }
    projectId = clean(env.FIREBASE_ADMIN_TEST_PROJECT_ID) || 'demo-autosubastas-test';
    if (prodProjectId && projectId === prodProjectId) {
      throw new Error(
        'Entorno de pruebas bloqueado por seguridad: el projectId de pruebas no puede coincidir con producción.'
      );
    }
    databaseId = '(default)';
    usingEmulator = true;
  } else if (environment === 'development') {
    if (emulatorHost) {
      projectId =
        clean(env.FIREBASE_ADMIN_DEV_PROJECT_ID) ||
        clean(env.VITE_FIREBASE_DEV_PROJECT_ID) ||
        'demo-autosubastas-dev';
      databaseId = '(default)';
      usingEmulator = true;
    } else {
      projectId =
        clean(env.FIREBASE_ADMIN_DEV_PROJECT_ID) || clean(env.VITE_FIREBASE_DEV_PROJECT_ID);
      databaseId =
        clean(env.FIREBASE_ADMIN_DEV_DATABASE_ID) ||
        clean(env.VITE_FIREBASE_DEV_DATABASE_ID) ||
        '(default)';
      serviceAccountRaw = clean(env.FIREBASE_ADMIN_DEV_SERVICE_ACCOUNT_JSON);
      serviceAccountVarName = 'FIREBASE_ADMIN_DEV_SERVICE_ACCOUNT_JSON';
      usingEmulator = false;

      if (!projectId) {
        throw new Error(
          'Entorno de desarrollo bloqueado por seguridad: configura FIRESTORE_EMULATOR_HOST o FIREBASE_ADMIN_DEV_PROJECT_ID. El backend de desarrollo nunca usa producción como alternativa automática.'
        );
      }
    }

    if (prodProjectId && projectId === prodProjectId) {
      throw new Error(
        `Entorno de desarrollo bloqueado por seguridad: el projectId de desarrollo ("${projectId}") coincide con el proyecto de producción.`
      );
    }
  } else {
    // production: ignora siempre variables *_DEV_*
    if (!prodProjectId) {
      throw new Error(
        'Configuración de producción incompleta: define FIREBASE_ADMIN_PROD_PROJECT_ID o firebase-applet-config.json.'
      );
    }
    projectId = prodProjectId;
    databaseId = prodDatabaseId;
    serviceAccountRaw = clean(env.FIREBASE_ADMIN_PROD_SERVICE_ACCOUNT_JSON);
    serviceAccountVarName = 'FIREBASE_ADMIN_PROD_SERVICE_ACCOUNT_JSON';
    usingEmulator = false;
  }

  const resolvedAppName = appName || `turbo-backend-${environment}-${projectId}`;
  const existing = getApps().find((a) => a.name === resolvedAppName);

  const app =
    existing ||
    initializeApp(
      usingEmulator
        ? { projectId }
        : serviceAccountRaw
          ? {
              projectId,
              credential: cert(parseServiceAccountJson(serviceAccountRaw, serviceAccountVarName)),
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
