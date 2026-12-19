import type { NextFunction, Request, Response } from 'express';
import type { AppCheck } from 'firebase-admin/app-check';
import type { ServerEnvironmentMode } from '../config/firebaseAdmin.ts';
import { HttpError } from '../errors.ts';

export type AppCheckEnforcementMode = 'off' | 'monitor' | 'enforce';

export interface AppCheckVerifier {
  verifyToken(appCheckToken: string): Promise<{ appId: string }>;
}

const VALID_APP_CHECK_MODES = new Set<AppCheckEnforcementMode>(['off', 'monitor', 'enforce']);

function resolveDefaultEnvironment(env: NodeJS.ProcessEnv = process.env): ServerEnvironmentMode {
  const nodeEnv = (env.NODE_ENV || '').trim().toLowerCase();
  if (nodeEnv === 'test' || Boolean(env.VITEST)) return 'test';
  if (nodeEnv === 'production') return 'production';
  return 'development';
}

/**
 * Resuelve el modo efectivo de App Check con política estricta fail-fast:
 * - Cualquier valor desconocido falla inmediatamente en todos los entornos.
 * - En `production`, `APP_CHECK_ENFORCEMENT` es obligatoria y solo admite `'monitor'` o `'enforce'`
 *   (rechaza ausencia, cadena vacía y `'off'` para impedir desactivaciones accidentales).
 * - En `development` y `test`, admite `'off'`, `'monitor'` y `'enforce'`, adoptando `'off'` si falta.
 */
export function resolveAppCheckEnforcementMode(
  raw: string | undefined = process.env.APP_CHECK_ENFORCEMENT,
  environment: ServerEnvironmentMode = resolveDefaultEnvironment()
): AppCheckEnforcementMode {
  const cleaned = typeof raw === 'string' ? raw.trim().toLowerCase() : '';

  if (!cleaned) {
    if (environment === 'production') {
      throw new Error(
        'Configuración de servidor inválida: APP_CHECK_ENFORCEMENT es obligatoria en producción ("monitor" o "enforce") para evitar arranques con protección insuficiente.'
      );
    }
    return 'off';
  }

  if (!VALID_APP_CHECK_MODES.has(cleaned as AppCheckEnforcementMode)) {
    throw new Error(
      `Configuración de servidor inválida: valor desconocido en APP_CHECK_ENFORCEMENT="${raw}". Valores permitidos: off, monitor, enforce.`
    );
  }

  if (environment === 'production' && cleaned === 'off') {
    throw new Error(
      'Configuración de servidor inválida: APP_CHECK_ENFORCEMENT="off" está prohibido en producción. Usa explícitamente "monitor" o "enforce".'
    );
  }

  return cleaned as AppCheckEnforcementMode;
}

export function createFirebaseAppCheckVerifier(appCheck: AppCheck): AppCheckVerifier {
  return {
    async verifyToken(appCheckToken: string) {
      const result = await appCheck.verifyToken(appCheckToken);
      return { appId: result.appId };
    },
  };
}

/**
 * Protección adicional configurable mediante Firebase App Check.
 * Jamás sustituye la autenticación (ID Token) ni la autorización (/users y /admins).
 * - `off`: desactivado (no exige ni verifica cabecera).
 * - `monitor`: verifica y registra advertencias estructuradas sin bloquear la operación.
 * - `enforce`: exige cabecera `X-Firebase-AppCheck` válida (401 APP_CHECK_FAILED si falta o es inválida).
 */
export function createVerifyAppCheckMiddleware(options: {
  mode: AppCheckEnforcementMode;
  verifier?: AppCheckVerifier;
  onMonitorWarning?: (reason: string) => void;
}) {
  const { mode, verifier, onMonitorWarning } = options;
  if (!VALID_APP_CHECK_MODES.has(mode)) {
    throw new Error(`Modo de App Check inválido: "${String(mode)}".`);
  }

  return async function verifyAppCheck(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    if (mode === 'off') {
      next();
      return;
    }

    const headerValue = req.headers['x-firebase-appcheck'];
    const token = typeof headerValue === 'string' ? headerValue.trim() : '';

    if (!token) {
      if (mode === 'monitor') {
        onMonitorWarning?.('missing_app_check_token');
        next();
        return;
      }
      next(
        new HttpError({
          statusCode: 401,
          code: 'APP_CHECK_FAILED',
          message: 'Falta la atestación de aplicación (App Check).',
          retryable: true,
        })
      );
      return;
    }

    if (!verifier) {
      if (mode === 'monitor') {
        onMonitorWarning?.('missing_app_check_verifier');
        next();
        return;
      }
      next(
        new HttpError({
          statusCode: 503,
          code: 'SERVICE_UNAVAILABLE',
          message: 'El verificador de App Check no está configurado en el servidor.',
          retryable: false,
        })
      );
      return;
    }

    try {
      const verified = await verifier.verifyToken(token);
      res.locals.appCheckAppId = verified.appId;
      next();
    } catch {
      if (mode === 'monitor') {
        onMonitorWarning?.('invalid_app_check_token');
        next();
        return;
      }
      next(
        new HttpError({
          statusCode: 401,
          code: 'APP_CHECK_FAILED',
          message: 'Token de App Check inválido o expirado.',
          retryable: true,
        })
      );
    }
  };
}
