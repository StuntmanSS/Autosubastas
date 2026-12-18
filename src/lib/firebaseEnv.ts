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
  /** True únicamente cuando estamos en desarrollo conectados a un proyecto Firebase Spark de desarrollo explícito. */
  isDedicatedDevProject: boolean;
}

export class FirebaseEnvironmentConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FirebaseEnvironmentConfigError';
  }
}

const REQUIRED_DEV_KEYS = [
  'VITE_FIREBASE_DEV_PROJECT_ID',
  'VITE_FIREBASE_DEV_APP_ID',
  'VITE_FIREBASE_DEV_API_KEY',
  'VITE_FIREBASE_DEV_AUTH_DOMAIN',
] as const;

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

function isProductionRuntime(env: FirebaseEnvSource): boolean {
  if (env.PROD === true && env.DEV !== true) return true;
  if (env.DEV === true || env.MODE === 'development' || env.MODE === 'test') return false;
  return env.MODE === 'production';
}

/**
 * Selecciona estrictamente el proyecto Firebase Spark de producción o de desarrollo.
 *
 * Garantías de aislamiento:
 * - En compilaciones de producción (`PROD === true`), utiliza EXCLUSIVAMENTE la
 *   configuración de producción (`VITE_FIREBASE_PROD_*` o `defaultProductionConfig`)
 *   e ignora siempre las variables `VITE_FIREBASE_DEV_*`.
 * - En desarrollo (`DEV === true` / `npm run dev`), EXIGE que las credenciales de un
 *   proyecto Firebase Spark de desarrollo independiente (`VITE_FIREBASE_DEV_*`) estén
 *   explícitamente configuradas y que su `projectId` sea distinto del de producción.
 * - Si falta cualquier credencial de desarrollo o coincide con producción, detiene la
 *   inicialización lanzando `FirebaseEnvironmentConfigError`. Jamás usa producción como
 *   alternativa automática de desarrollo.
 */
export function resolveFirebaseRuntimeSelection(
  env: FirebaseEnvSource,
  defaultProductionConfig: FirebaseProjectConfig
): ResolvedFirebaseRuntime {
  const prodConfig = resolveExplicitConfig('PROD', env) || defaultProductionConfig;

  if (isProductionRuntime(env)) {
    if (!prodConfig.projectId || !prodConfig.appId || !prodConfig.apiKey || !prodConfig.authDomain) {
      throw new FirebaseEnvironmentConfigError(
        'Configuración Firebase de producción incompleta. Revisa firebase-applet-config.json o las variables VITE_FIREBASE_PROD_*.'
      );
    }
    return {
      config: prodConfig,
      environment: 'production',
      isDedicatedDevProject: false,
    };
  }

  const missingDevKeys = REQUIRED_DEV_KEYS.filter((key) => !clean(env[key]));
  if (missingDevKeys.length > 0) {
    throw new FirebaseEnvironmentConfigError(
      `Entorno de desarrollo bloqueado por seguridad: faltan las variables obligatorias de Firebase Spark de desarrollo (${missingDevKeys.join(', ')}). Configura un proyecto Firebase de desarrollo independiente en .env.local (consulta .env.example). El entorno local nunca utiliza producción como alternativa automática.`
    );
  }

  const devConfig = resolveExplicitConfig('DEV', env)!;
  if (prodConfig.projectId && devConfig.projectId === prodConfig.projectId) {
    throw new FirebaseEnvironmentConfigError(
      `Entorno de desarrollo bloqueado por seguridad: VITE_FIREBASE_DEV_PROJECT_ID ("${devConfig.projectId}") coincide con el proyecto de producción. Configura un proyecto Firebase Spark independiente para desarrollo.`
    );
  }

  return {
    config: devConfig,
    environment: 'development',
    isDedicatedDevProject: true,
  };
}

export type FirebaseRuntimeResolutionResult =
  | { ok: true; runtime: ResolvedFirebaseRuntime; error: null }
  | { ok: false; runtime: null; error: FirebaseEnvironmentConfigError };

/**
 * Variante segura para arranque de interfaz: captura exclusivamente `FirebaseEnvironmentConfigError`
 * sin inicializar Firebase ni recurrir jamás a producción, permitiendo detener el arranque con
 * un aviso claro en pantalla en lugar de una excepción no capturada.
 */
export function tryResolveFirebaseRuntimeSelection(
  env: FirebaseEnvSource,
  defaultProductionConfig: FirebaseProjectConfig
): FirebaseRuntimeResolutionResult {
  try {
    return {
      ok: true,
      runtime: resolveFirebaseRuntimeSelection(env, defaultProductionConfig),
      error: null,
    };
  } catch (err) {
    if (err instanceof FirebaseEnvironmentConfigError) {
      return { ok: false, runtime: null, error: err };
    }
    throw err;
  }
}

