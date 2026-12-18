import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, type Firestore } from 'firebase/firestore';
import defaultProdFirebaseConfig from '../../firebase-applet-config.json';
import {
  FirebaseEnvironmentConfigError,
  tryResolveFirebaseRuntimeSelection,
  type FirebaseEnvSource,
} from './firebaseEnv';
import { isLocalPreviewEnabled, LocalPreviewWriteBlockedError } from './previewMode';

const localPreviewActive = isLocalPreviewEnabled();

const resolution = localPreviewActive
  ? null
  : tryResolveFirebaseRuntimeSelection(
      import.meta.env as unknown as FirebaseEnvSource,
      defaultProdFirebaseConfig
    );

/**
 * Si el entorno de desarrollo carece de credenciales Firebase Spark de desarrollo
 * (o coincide con producción), Firebase NO se inicializa y se expone este error
 * para detener la aplicación de forma segura con un aviso claro en pantalla.
 */
export const FIREBASE_INIT_ERROR: FirebaseEnvironmentConfigError | null =
  resolution && !resolution.ok ? resolution.error : null;

/** Indica si realmente se ha inicializado una instancia del SDK Firebase. */
export const FIREBASE_INITIALIZED = Boolean(!localPreviewActive && resolution && resolution.ok);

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

let dbInstance: Firestore;
let authInstance: Auth;
let googleProviderInstance: GoogleAuthProvider;

if (!localPreviewActive && resolution && resolution.ok) {
  const { config } = resolution.runtime;
  const app = initializeApp(config);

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

export const db: Firestore = dbInstance;
export const auth: Auth = authInstance;
export const googleProvider: GoogleAuthProvider = googleProviderInstance;

export const FIREBASE_RUNTIME_CONFIG =
  !localPreviewActive && resolution && resolution.ok
    ? ({
        projectId: resolution.runtime.config.projectId,
        firestoreDatabaseId: resolution.runtime.config.firestoreDatabaseId || '(default)',
        environment: resolution.runtime.environment,
        isDedicatedDevProject: resolution.runtime.isDedicatedDevProject,
        blockedByConfigError: false,
      } as const)
    : ({
        projectId: '',
        firestoreDatabaseId: '',
        environment: 'development',
        isDedicatedDevProject: false,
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
