import type { NextFunction, Request, Response } from 'express';
import type { AppCheck } from 'firebase-admin/app-check';
import { HttpError } from '../errors.ts';

export type AppCheckEnforcementMode = 'off' | 'monitor' | 'enforce';

export interface AppCheckVerifier {
  verifyToken(appCheckToken: string): Promise<{ appId: string }>;
}

export function resolveAppCheckEnforcementMode(
  raw: string | undefined = process.env.APP_CHECK_ENFORCEMENT
): AppCheckEnforcementMode {
  const normalized = (raw || 'off').trim().toLowerCase();
  if (normalized === 'enforce') return 'enforce';
  if (normalized === 'monitor') return 'monitor';
  return 'off';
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
 * - `off`: desactivado (por defecto en emulador/local).
 * - `monitor`: verifica y registra advertencias sin bloquear peticiones legítimas.
 * - `enforce`: exige cabecera `X-Firebase-AppCheck` válida (401 si falta o es inválida).
 */
export function createVerifyAppCheckMiddleware(options: {
  mode: AppCheckEnforcementMode;
  verifier?: AppCheckVerifier;
  onMonitorWarning?: (reason: string) => void;
}) {
  const { mode, verifier, onMonitorWarning } = options;

  return async function verifyAppCheck(
    req: Request,
    _res: Response,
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
          retryable: false,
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
      await verifier.verifyToken(token);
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
          retryable: false,
        })
      );
    }
  };
}
