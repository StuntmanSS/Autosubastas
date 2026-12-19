import type { NextFunction, Request, Response } from 'express';
import type { Auth } from 'firebase-admin/auth';
import { HttpError } from '../errors.ts';

export interface VerifiedAuthIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
  tokenName: string;
}

export interface TokenVerifier {
  verifyIdToken(idToken: string, checkRevoked: boolean): Promise<{
    uid: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
  }>;
}

export interface AuthenticatedRequest extends Request {
  authUser?: VerifiedAuthIdentity;
}

export function createFirebaseAuthTokenVerifier(auth: Auth): TokenVerifier {
  return {
    async verifyIdToken(idToken: string, checkRevoked: boolean) {
      const decoded = await auth.verifyIdToken(idToken, checkRevoked);
      return {
        uid: decoded.uid,
        email: decoded.email,
        email_verified: decoded.email_verified,
        name: typeof decoded.name === 'string' ? decoded.name : undefined,
      };
    },
  };
}

function mapTokenVerificationError(err: unknown): HttpError {
  if (err instanceof HttpError) return err;
  const code =
    err && typeof err === 'object' && typeof (err as Record<string, unknown>).code === 'string'
      ? ((err as Record<string, unknown>).code as string)
      : '';

  if (code === 'auth/id-token-revoked') {
    return new HttpError({
      statusCode: 401,
      code: 'AUTH_REVOKED',
      message: 'Tu sesión ha sido revocada. Vuelve a iniciar sesión.',
      retryable: false,
    });
  }
  if (code === 'auth/user-disabled') {
    return new HttpError({
      statusCode: 401,
      code: 'AUTH_USER_DISABLED',
      message: 'La cuenta de usuario se encuentra deshabilitada.',
      retryable: false,
    });
  }
  return new HttpError({
    statusCode: 401,
    code: 'AUTH_INVALID',
    message: 'Token de autenticación inválido o expirado.',
    retryable: false,
  });
}

/**
 * Middleware obligatorio de autenticación:
 * - Exige cabecera `Authorization: Bearer <Firebase ID Token>`
 * - Verifica firma, expiración, revocación y estado habilitado (`checkRevoked: true`)
 * - Exige `email_verified === true`
 */
export function createVerifyRequestAuthMiddleware(verifier: TokenVerifier) {
  return async function verifyRequestAuth(
    req: AuthenticatedRequest,
    _res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const authHeader = req.headers.authorization;
      if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
        throw new HttpError({
          statusCode: 401,
          code: 'AUTH_MISSING',
          message: 'Se requiere autenticación mediante Bearer ID Token.',
          retryable: false,
        });
      }

      const rawToken = authHeader.slice('Bearer '.length).trim();
      if (!rawToken || rawToken.length > 16_384) {
        throw new HttpError({
          statusCode: 401,
          code: 'AUTH_INVALID',
          message: 'El token de autenticación está vacío o tiene un formato no válido.',
          retryable: false,
        });
      }

      let decoded;
      try {
        decoded = await verifier.verifyIdToken(rawToken, true);
      } catch (err) {
        throw mapTokenVerificationError(err);
      }

      if (!decoded || typeof decoded.uid !== 'string' || !decoded.uid) {
        throw new HttpError({
          statusCode: 401,
          code: 'AUTH_INVALID',
          message: 'No se pudo verificar la identidad del usuario.',
          retryable: false,
        });
      }

      if (decoded.email_verified !== true) {
        throw new HttpError({
          statusCode: 403,
          code: 'EMAIL_NOT_VERIFIED',
          message: 'Debes verificar tu correo electrónico antes de operar en la plataforma.',
          retryable: false,
        });
      }

      req.authUser = {
        uid: decoded.uid,
        email: typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '',
        emailVerified: true,
        tokenName: typeof decoded.name === 'string' ? decoded.name.trim() : '',
      };

      next();
    } catch (err) {
      next(err);
    }
  };
}
