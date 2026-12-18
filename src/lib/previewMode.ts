/**
 * Núcleo de detección y aislamiento del Modo Previsualización Local.
 *
 * IMPORTANTE:
 * - Este módulo NO importa ningún SDK de Firebase ni servicios de red.
 * - En compilaciones de producción (`PROD === true && DEV !== true`), devuelve
 *   SIEMPRE `false` de forma incondicional, ignorando variables y storage.
 * - Solo puede activarse en desarrollo local (`DEV === true`) de forma explícita:
 *   mediante `VITE_LOCAL_PREVIEW=true` o activación voluntaria en `sessionStorage`.
 */

export const LOCAL_PREVIEW_BANNER_TEXT =
  'MODO PREVISUALIZACIÓN — DATOS FICTICIOS — SIN CONEXIÓN A FIREBASE';

export const LOCAL_PREVIEW_ACTION_DISABLED_MESSAGE =
  'Esta función no está disponible en el modo de previsualización. Estás explorando una demostración con datos ficticios.';

export const LOCAL_PREVIEW_SESSION_KEY = 'turbo_local_preview_session';
export const LOCAL_PREVIEW_PERSONA_KEY = 'turbo_local_preview_persona';

export type PreviewPersona = 'visitor' | 'user' | 'admin';

export interface PreviewEnvSource {
  DEV?: boolean;
  PROD?: boolean;
  MODE?: string;
  VITE_LOCAL_PREVIEW?: string;
}

export interface PreviewStorageLike {
  getItem(key: string): string | null;
  setItem?(key: string, value: string): void;
  removeItem?(key: string): void;
}

export class LocalPreviewWriteBlockedError extends Error {
  readonly action: string;

  constructor(action: string) {
    super(
      `Acción bloqueada en modo previsualización local (${action}): solo lectura con datos ficticios y sin conexión a Firebase.`
    );
    this.name = 'LocalPreviewWriteBlockedError';
    this.action = action;
  }
}

export function isLocalPreviewWriteBlockedError(err: unknown): err is LocalPreviewWriteBlockedError {
  return (
    err instanceof LocalPreviewWriteBlockedError ||
    (err instanceof Error && err.name === 'LocalPreviewWriteBlockedError')
  );
}

function getDefaultEnv(): PreviewEnvSource {
  return (import.meta.env || {}) as unknown as PreviewEnvSource;
}

function getDefaultStorage(): PreviewStorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    // sessionStorage no disponible
  }
  return null;
}

/**
 * En producción jamás está permitido el modo previsualización local.
 */
export function isLocalPreviewAllowedInEnv(env: PreviewEnvSource = getDefaultEnv()): boolean {
  if (env.PROD === true && env.DEV !== true) return false;
  if (env.MODE === 'production' && env.DEV !== true) return false;
  return env.DEV === true || env.MODE === 'development' || env.MODE === 'test';
}

export function isLocalPreviewForcedByEnv(env: PreviewEnvSource = getDefaultEnv()): boolean {
  if (!isLocalPreviewAllowedInEnv(env)) return false;
  return (env.VITE_LOCAL_PREVIEW || '').trim().toLowerCase() === 'true';
}

export function resolveLocalPreviewEnabled(
  env: PreviewEnvSource = getDefaultEnv(),
  storage: PreviewStorageLike | null = getDefaultStorage()
): boolean {
  if (!isLocalPreviewAllowedInEnv(env)) return false;
  if (isLocalPreviewForcedByEnv(env)) return true;
  try {
    return storage?.getItem(LOCAL_PREVIEW_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

export function isLocalPreviewEnabled(): boolean {
  return resolveLocalPreviewEnabled(getDefaultEnv(), getDefaultStorage());
}

export function enableLocalPreviewSession(
  persona: PreviewPersona = 'admin',
  storage: PreviewStorageLike | null = getDefaultStorage()
): boolean {
  if (!isLocalPreviewAllowedInEnv()) return false;
  try {
    storage?.setItem?.(LOCAL_PREVIEW_SESSION_KEY, '1');
    storage?.setItem?.(LOCAL_PREVIEW_PERSONA_KEY, persona);
    return true;
  } catch {
    return false;
  }
}

export function disableLocalPreviewSession(
  storage: PreviewStorageLike | null = getDefaultStorage()
): void {
  try {
    storage?.removeItem?.(LOCAL_PREVIEW_SESSION_KEY);
    storage?.removeItem?.(LOCAL_PREVIEW_PERSONA_KEY);
  } catch {
    // ignorar
  }
}

export function getSavedPreviewPersona(
  storage: PreviewStorageLike | null = getDefaultStorage()
): PreviewPersona {
  try {
    const raw = storage?.getItem(LOCAL_PREVIEW_PERSONA_KEY);
    if (raw === 'visitor' || raw === 'user' || raw === 'admin') {
      return raw;
    }
  } catch {
    // ignorar
  }
  return 'admin';
}

export function savePreviewPersona(
  persona: PreviewPersona,
  storage: PreviewStorageLike | null = getDefaultStorage()
): void {
  try {
    storage?.setItem?.(LOCAL_PREVIEW_PERSONA_KEY, persona);
  } catch {
    // ignorar
  }
}

export function assertNotLocalPreview(action: string): void {
  if (isLocalPreviewEnabled()) {
    throw new LocalPreviewWriteBlockedError(action);
  }
}
