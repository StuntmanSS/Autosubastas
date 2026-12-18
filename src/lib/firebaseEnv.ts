export interface FirebaseProjectConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
}

export interface FirebaseEnvSource {
  DEV?: boolean;
  PROD?: boolean;
  MODE?: string;
  VITE_FIREBASE_PROD_PROJECT_ID?: string;
  VITE_FIREBASE_PROD_APP_ID?: string;
  VITE_FIREBASE_PROD_API_KEY?: string;
  VITE_FIREBASE_PROD_AUTH_DOMAIN?: string;
  VITE_FIREBASE_PROD_DATABASE_ID?: string;
  VITE_FIREBASE_PROD_MESSAGING_SENDER_ID?: string;
  VITE_FIREBASE_DEV_PROJECT_ID?: string;
  VITE_FIREBASE_DEV_APP_ID?: string;
  VITE_FIREBASE_DEV_API_KEY?: string;
  VITE_FIREBASE_DEV_AUTH_DOMAIN?: string;
  VITE_FIREBASE_DEV_DATABASE_ID?: string;
  VITE_FIREBASE_DEV_MESSAGING_SENDER_ID?: string;
}

export interface ResolvedFirebaseRuntime {
  config: FirebaseProjectConfig;
  environment: 'development' | 'production';
  /** True solo cuando estamos en desarrollo Y conectados a un proyecto Firebase distinto al de producción. */
  isDedicatedDevProject: boolean;
}

function clean(value: string | undefined): string {
  return (value || '').trim();
}

function resolveExplicitConfig(
  prefix: 'PROD' | 'DEV',
  env: FirebaseEnvSource
): FirebaseProjectConfig | null {
  const projectId = clean(
    prefix === 'PROD' ? env.VITE_FIREBASE_PROD_PROJECT_ID : env.VITE_FIREBASE_DEV_PROJECT_ID
  );
  const appId = clean(
    prefix === 'PROD' ? env.VITE_FIREBASE_PROD_APP_ID : env.VITE_FIREBASE_DEV_APP_ID
  );
  const apiKey = clean(
    prefix === 'PROD' ? env.VITE_FIREBASE_PROD_API_KEY : env.VITE_FIREBASE_DEV_API_KEY
  );
  const authDomain = clean(
    prefix === 'PROD' ? env.VITE_FIREBASE_PROD_AUTH_DOMAIN : env.VITE_FIREBASE_DEV_AUTH_DOMAIN
  );
  const databaseId = clean(
    prefix === 'PROD' ? env.VITE_FIREBASE_PROD_DATABASE_ID : env.VITE_FIREBASE_DEV_DATABASE_ID
  );
  const messagingSenderId = clean(
    prefix === 'PROD'
      ? env.VITE_FIREBASE_PROD_MESSAGING_SENDER_ID
      : env.VITE_FIREBASE_DEV_MESSAGING_SENDER_ID
  );

  if (!projectId || !appId || !apiKey || !authDomain) {
    return null;
  }

  return {
    projectId,
    appId,
    apiKey,
    authDomain,
    firestoreDatabaseId: databaseId || '(default)',
    messagingSenderId: messagingSenderId || undefined,
  };
}

/**
 * Selecciona el proyecto Firebase Spark de producción o desarrollo.
 *
 * Reglas de aislamiento:
 * - En builds de producción (`env.PROD === true`), ignora siempre cualquier variable DEV
 *   y conecta únicamente al proyecto Firebase de producción (cuyas `firestore.rules`
 *   deniegan incondicionalmente `/demoAuctions`).
 * - En desarrollo (`env.DEV === true`), conecta al proyecto Firebase Spark de desarrollo
 *   únicamente cuando todas sus credenciales están definidas Y su `projectId` es distinto
 *   del `projectId` de producción.
 * - La autoridad de seguridad reside siempre en las reglas de Firestore de cada proyecto
 *   (`firestore.rules` en producción vs `firestore.dev.rules` en desarrollo).
 */
export function resolveFirebaseRuntimeSelection(
  env: FirebaseEnvSource,
  defaultProductionConfig: FirebaseProjectConfig
): ResolvedFirebaseRuntime {
  const prodConfig = resolveExplicitConfig('PROD', env) || defaultProductionConfig;

  if (env.PROD === true || (!env.DEV && env.MODE !== 'test')) {
    return {
      config: prodConfig,
      environment: 'production',
      isDedicatedDevProject: false,
    };
  }

  const devConfig = resolveExplicitConfig('DEV', env);
  if (devConfig && devConfig.projectId !== prodConfig.projectId) {
    return {
      config: devConfig,
      environment: 'development',
      isDedicatedDevProject: true,
    };
  }

  return {
    config: prodConfig,
    environment: 'production',
    isDedicatedDevProject: false,
  };
}
