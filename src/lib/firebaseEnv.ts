export type FirebaseAppCheckProviderType = 'v3' | 'enterprise';

export interface FirebaseAppCheckClientConfig {
  siteKey: string;
  provider: FirebaseAppCheckProviderType;
  required: boolean;
  /** Exclusivo de desarrollo; en producción es siempre `null`. */
  debugToken: string | boolean | null;
}

export interface FirebaseProjectConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
  recaptchaSiteKey?: string;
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
  VITE_FIREBASE_PROD_RECAPTCHA_SITE_KEY?: string;
  VITE_FIREBASE_DEV_PROJECT_ID?: string;
  VITE_FIREBASE_DEV_APP_ID?: string;
  VITE_FIREBASE_DEV_API_KEY?: string;
  VITE_FIREBASE_DEV_AUTH_DOMAIN?: string;
  VITE_FIREBASE_DEV_DATABASE_ID?: string;
  VITE_FIREBASE_DEV_MESSAGING_SENDER_ID?: string;
  VITE_FIREBASE_DEV_RECAPTCHA_SITE_KEY?: string;
  VITE_FIREBASE_DEV_APPCHECK_DEBUG_TOKEN?: string;
  VITE_FIREBASE_APPCHECK_PROVIDER?: string;
  VITE_FIREBASE_APPCHECK_REQUIRED?: string;
}

export interface ResolvedFirebaseRuntime {
  config: FirebaseProjectConfig;
  environment: 'development' | 'production';
  /** True únicamente cuando estamos en desarrollo conectados a un proyecto Firebase Spark de desarrollo explícito. */
  isDedicatedDevProject: boolean;
  appCheck: FirebaseAppCheckClientConfig;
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

const RECAPTCHA_SITE_KEY_REGEX = /^[a-zA-Z0-9_-]{10,128}$/;

function clean(value: string | undefined): string {
  return (value || '').trim();
}

function isValidRecaptchaSiteKey(siteKey: string): boolean {
  return RECAPTCHA_SITE_KEY_REGEX.test(siteKey);
}

function resolveAppCheckProvider(raw: string | undefined): FirebaseAppCheckProviderType {
  const normalized = clean(raw).toLowerCase();
  if (!normalized || normalized === 'v3') return 'v3';
  if (normalized === 'enterprise') return 'enterprise';
  throw new FirebaseEnvironmentConfigError(
    `Proveedor de App Check inválido en VITE_FIREBASE_APPCHECK_PROVIDER="${raw}". Valores permitidos: v3, enterprise.`
  );
}

function resolveAppCheckRequiredFlag(raw: string | undefined): boolean {
  const normalized = clean(raw).toLowerCase();
  if (!normalized || normalized === 'false') return false;
  if (normalized === 'true') return true;
  throw new FirebaseEnvironmentConfigError(
    `Valor inválido en VITE_FIREBASE_APPCHECK_REQUIRED="${raw}". Valores permitidos: true, false.`
  );
}

function resolveDevAppCheckDebugToken(raw: string | undefined): string | boolean | null {
  const cleaned = clean(raw);
  if (!cleaned) return null;
  const lowered = cleaned.toLowerCase();
  if (lowered === 'false') return null;
  if (lowered === 'true') return true;
  return cleaned;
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
  const recaptchaSiteKey = clean(
    prefix === 'PROD'
      ? env.VITE_FIREBASE_PROD_RECAPTCHA_SITE_KEY
      : env.VITE_FIREBASE_DEV_RECAPTCHA_SITE_KEY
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
    recaptchaSiteKey: recaptchaSiteKey || undefined,
  };
}

function isProductionRuntime(env: FirebaseEnvSource): boolean {
  if (env.PROD === true && env.DEV !== true) return true;
  if (env.DEV === true || env.MODE === 'development' || env.MODE === 'test') return false;
  return env.MODE === 'production';
}

/**
 * Selecciona estrictamente el proyecto Firebase Spark de producción o de desarrollo
 * junto con su configuración aislada de Firebase App Check.
 *
 * Garantías de aislamiento:
 * - En compilaciones de producción (`PROD === true`), utiliza EXCLUSIVAMENTE la
 *   configuración de producción (`VITE_FIREBASE_PROD_*` o `defaultProductionConfig`),
 *   ignora siempre las variables `VITE_FIREBASE_DEV_*` y jamás habilita debug tokens.
 * - Si `VITE_FIREBASE_APPCHECK_REQUIRED="true"` en producción (requerido para `enforce`),
 *   exige una clave reCAPTCHA válida para producción.
 * - En desarrollo (`DEV === true` / `npm run dev`), EXIGE proyecto DEV independiente y
 *   prohíbe compartir la clave reCAPTCHA de producción.
 */
export function resolveFirebaseRuntimeSelection(
  env: FirebaseEnvSource,
  defaultProductionConfig: FirebaseProjectConfig
): ResolvedFirebaseRuntime {
  const prodConfig = resolveExplicitConfig('PROD', env) || defaultProductionConfig;
  const prodSiteKey =
    clean(env.VITE_FIREBASE_PROD_RECAPTCHA_SITE_KEY) || clean(defaultProductionConfig.recaptchaSiteKey);
  const devSiteKey = clean(env.VITE_FIREBASE_DEV_RECAPTCHA_SITE_KEY);
  const appCheckProvider = resolveAppCheckProvider(env.VITE_FIREBASE_APPCHECK_PROVIDER);
  const appCheckRequired = resolveAppCheckRequiredFlag(env.VITE_FIREBASE_APPCHECK_REQUIRED);

  if (isProductionRuntime(env)) {
    if (!prodConfig.projectId || !prodConfig.appId || !prodConfig.apiKey || !prodConfig.authDomain) {
      throw new FirebaseEnvironmentConfigError(
        'Configuración Firebase de producción incompleta. Revisa firebase-applet-config.json o las variables VITE_FIREBASE_PROD_*.'
      );
    }

    if (prodSiteKey && !isValidRecaptchaSiteKey(prodSiteKey)) {
      throw new FirebaseEnvironmentConfigError(
        'La clave reCAPTCHA de producción (VITE_FIREBASE_PROD_RECAPTCHA_SITE_KEY) no tiene un formato válido.'
      );
    }

    if (appCheckRequired && !prodSiteKey) {
      throw new FirebaseEnvironmentConfigError(
        'Configuración de producción incompleta: App Check es obligatorio (VITE_FIREBASE_APPCHECK_REQUIRED=true), pero falta VITE_FIREBASE_PROD_RECAPTCHA_SITE_KEY.'
      );
    }

    return {
      config: {
        ...prodConfig,
        recaptchaSiteKey: prodSiteKey || undefined,
      },
      environment: 'production',
      isDedicatedDevProject: false,
      appCheck: {
        siteKey: prodSiteKey,
        provider: appCheckProvider,
        required: appCheckRequired,
        // Prohibido habilitar tokens de depuración de App Check en producción
        debugToken: null,
      },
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

  if (devSiteKey && !isValidRecaptchaSiteKey(devSiteKey)) {
    throw new FirebaseEnvironmentConfigError(
      'La clave reCAPTCHA de desarrollo (VITE_FIREBASE_DEV_RECAPTCHA_SITE_KEY) no tiene un formato válido.'
    );
  }

  if (prodSiteKey && devSiteKey && devSiteKey === prodSiteKey) {
    throw new FirebaseEnvironmentConfigError(
      'Entorno de desarrollo bloqueado por seguridad: VITE_FIREBASE_DEV_RECAPTCHA_SITE_KEY coincide con la clave reCAPTCHA de producción. Configura claves separadas para DEV y PROD.'
    );
  }

  if (appCheckRequired && !devSiteKey) {
    throw new FirebaseEnvironmentConfigError(
      'Configuración de desarrollo incompleta: VITE_FIREBASE_APPCHECK_REQUIRED=true exige configurar VITE_FIREBASE_DEV_RECAPTCHA_SITE_KEY.'
    );
  }

  return {
    config: {
      ...devConfig,
      recaptchaSiteKey: devSiteKey || undefined,
    },
    environment: 'development',
    isDedicatedDevProject: true,
    appCheck: {
      siteKey: devSiteKey,
      provider: appCheckProvider,
      required: appCheckRequired,
      debugToken: resolveDevAppCheckDebugToken(env.VITE_FIREBASE_DEV_APPCHECK_DEBUG_TOKEN),
    },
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

