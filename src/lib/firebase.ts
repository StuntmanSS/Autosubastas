import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getToken as getFirebaseAppCheckToken,
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  ReCaptchaV3Provider,
  type AppCheck,
} from 'firebase/app-check';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, type Firestore } from 'firebase/firestore';
import defaultProdFirebaseConfig from '../../firebase-applet-config.json';
import {
  FirebaseEnvironmentConfigError,
  tryResolveFirebaseRuntimeSelection,
  type FirebaseEnvSource,
  type ResolvedFirebaseRuntime,
} from './firebaseEnv';
import { isLocalPreviewEnabled, LocalPreviewWriteBlockedError } from './previewMode';

const localPreviewActive = isLocalPreviewEnabled();

const resolution = localPreviewActive
  ? null
  : tryResolveFirebaseRuntimeSelection(
      import.meta.env as unknown as FirebaseEnvSource,
      defaultProdFirebaseConfig
    );

function createBlockedFirebaseProxy<T extends object>(error: Error): T {
  return new Proxy({} as T, {
    get() {
      throw error;
    },
    apply() {
      throw error;
    },
  });
}

let appCheckInstance: AppCheck | null = null;
let appCheckInitError: FirebaseEnvironmentConfigError | null = null;
let appCheckRequiredAtRuntime = false;

/**
 * Inicialización única (singleton) de Firebase App Check en el cliente.
 * Se ejecuta inmediatamente después de `initializeApp()` y antes de `getFirestore()` / `getAuth()`.
 * El token de depuración (`FIREBASE_APPCHECK_DEBUG_TOKEN`) solo puede aplicarse en `development`.
 */
function initializeFirebaseAppCheckSingleton(
  app: FirebaseApp,
  runtime: ResolvedFirebaseRuntime
): AppCheck | null {
  if (appCheckInstance) {
    return appCheckInstance;
  }

  appCheckRequiredAtRuntime = runtime.appCheck.required;

  if (
    runtime.environment === 'development' &&
    import.meta.env.DEV === true &&
    runtime.appCheck.debugToken !== null
  ) {
    (globalThis as Record<string, unknown>).FIREBASE_APPCHECK_DEBUG_TOKEN =
      runtime.appCheck.debugToken;
  }

  if (!runtime.appCheck.siteKey) {
    if (runtime.appCheck.required) {
      throw new FirebaseEnvironmentConfigError(
        'App Check es obligatorio en este entorno pero no se ha configurado la clave reCAPTCHA.'
      );
    }
    return null;
  }

  try {
    const provider =
      runtime.appCheck.provider === 'enterprise'
        ? new ReCaptchaEnterpriseProvider(runtime.appCheck.siteKey)
        : new ReCaptchaV3Provider(runtime.appCheck.siteKey);

    appCheckInstance = initializeAppCheck(app, {
      provider,
      isTokenAutoRefreshEnabled: true,
    });
    return appCheckInstance;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    if (runtime.appCheck.required) {
      throw new FirebaseEnvironmentConfigError(
        `No se pudo inicializar Firebase App Check obligatorio: ${reason}`
      );
    }
    console.warn(`[app-check] Inicialización no bloqueante omitida: ${reason}`);
    return null;
  }
}

let dbInstance: Firestore;
let authInstance: Auth;
let googleProviderInstance: GoogleAuthProvider;

if (!localPreviewActive && resolution && resolution.ok) {
  const { config } = resolution.runtime;
  const app = initializeApp(config);

  try {
    // 1. Inicialización única de App Check ANTES de Firestore y Auth
    initializeFirebaseAppCheckSingleton(app, resolution.runtime);

    // 2. Firestore y Auth sobre la app ya protegida por App Check
    // CRITICAL: Usar explícitamente firestoreDatabaseId del proyecto seleccionado.
    // Firebase Storage NO se inicializa porque actualmente requiere plan de pago Blaze.
    dbInstance =
      config.firestoreDatabaseId && config.firestoreDatabaseId !== '(default)'
        ? getFirestore(app, config.firestoreDatabaseId)
        : getFirestore(app);
    authInstance = getAuth(app);
    googleProviderInstance = new GoogleAuthProvider();
    googleProviderInstance.setCustomParameters({
      prompt: 'select_account',
    });
  } catch (err) {
    appCheckInitError =
      err instanceof FirebaseEnvironmentConfigError
        ? err
        : new FirebaseEnvironmentConfigError(
            err instanceof Error ? err.message : 'Error al inicializar Firebase App Check.'
          );
    dbInstance = createBlockedFirebaseProxy<Firestore>(appCheckInitError);
    authInstance = createBlockedFirebaseProxy<Auth>(appCheckInitError);
    googleProviderInstance = createBlockedFirebaseProxy<GoogleAuthProvider>(appCheckInitError);
  }
} else {
  const blockError = localPreviewActive
    ? new LocalPreviewWriteBlockedError('acceso directo al SDK de Firebase')
    : resolution && !resolution.ok
      ? resolution.error
      : new FirebaseEnvironmentConfigError('Firebase no inicializado.');
  dbInstance = createBlockedFirebaseProxy<Firestore>(blockError);
  authInstance = createBlockedFirebaseProxy<Auth>(blockError);
  googleProviderInstance = createBlockedFirebaseProxy<GoogleAuthProvider>(blockError);
}

/**
 * Si el entorno de desarrollo carece de credenciales Firebase Spark de desarrollo
 * (o coincide con producción), o si App Check obligatorio falla al inicializarse,
 * Firebase NO se expone y se muestra este error explícito en pantalla.
 */
export const FIREBASE_INIT_ERROR: FirebaseEnvironmentConfigError | null =
  appCheckInitError || (resolution && !resolution.ok ? resolution.error : null);

/** Indica si realmente se ha inicializado una instancia operativa del SDK Firebase. */
export const FIREBASE_INITIALIZED = Boolean(
  !localPreviewActive && resolution && resolution.ok && !appCheckInitError
);

export const db: Firestore = dbInstance;
export const auth: Auth = authInstance;
export const googleProvider: GoogleAuthProvider = googleProviderInstance;

export async function getOptionalAppCheckToken(forceRefresh = false): Promise<string | null> {
  if (!FIREBASE_INITIALIZED || !appCheckInstance) {
    return null;
  }
  try {
    const result = await getFirebaseAppCheckToken(appCheckInstance, forceRefresh);
    return result.token || null;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    if (appCheckRequiredAtRuntime) {
      console.warn(`[app-check] Error al obtener token obligatorio: ${reason}`);
    }
    return null;
  }
}

export const FIREBASE_RUNTIME_CONFIG =
  FIREBASE_INITIALIZED && resolution && resolution.ok
    ? ({
        projectId: resolution.runtime.config.projectId,
        firestoreDatabaseId: resolution.runtime.config.firestoreDatabaseId || '(default)',
        environment: resolution.runtime.environment,
        isDedicatedDevProject: resolution.runtime.isDedicatedDevProject,
        appCheckEnabled: Boolean(appCheckInstance),
        appCheckRequired: resolution.runtime.appCheck.required,
        blockedByConfigError: false,
      } as const)
    : ({
        projectId: '',
        firestoreDatabaseId: '',
        environment: 'development',
        isDedicatedDevProject: false,
        appCheckEnabled: false,
        appCheckRequired: false,
        blockedByConfigError: !localPreviewActive,
      } as const);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const currentUser = FIREBASE_INITIALIZED ? auth.currentUser : null;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  if (!FIREBASE_INITIALIZED) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Error de conexión con Firebase: compruebe la configuración de Firestore.');
    }
  }
}

if (FIREBASE_INITIALIZED) {
  void testConnection();
}
