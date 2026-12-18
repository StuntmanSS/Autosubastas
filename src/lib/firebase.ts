import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import defaultProdFirebaseConfig from '../../firebase-applet-config.json';
import { resolveFirebaseRuntimeSelection, type FirebaseEnvSource } from './firebaseEnv';

const resolvedRuntime = resolveFirebaseRuntimeSelection(
  import.meta.env as unknown as FirebaseEnvSource,
  defaultProdFirebaseConfig
);

const app = initializeApp(resolvedRuntime.config);

// CRITICAL: Usar explícitamente firestoreDatabaseId del proyecto seleccionado.
// Firebase Storage NO se inicializa porque actualmente requiere plan de pago Blaze.
export const db =
  resolvedRuntime.config.firestoreDatabaseId &&
  resolvedRuntime.config.firestoreDatabaseId !== '(default)'
    ? getFirestore(app, resolvedRuntime.config.firestoreDatabaseId)
    : getFirestore(app);
export const auth = getAuth(app);

export const FIREBASE_RUNTIME_CONFIG = {
  projectId: resolvedRuntime.config.projectId,
  firestoreDatabaseId: resolvedRuntime.config.firestoreDatabaseId || '(default)',
  environment: resolvedRuntime.environment,
  isDedicatedDevProject: resolvedRuntime.isDedicatedDevProject,
} as const;

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
});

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
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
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
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Error de conexión con Firebase: compruebe la configuración de Firestore.');
    }
  }
}

void testConnection();
