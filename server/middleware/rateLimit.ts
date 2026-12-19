import type { NextFunction, Request, Response } from 'express';
import type { AuthenticatedRequest } from '../auth/verifyRequestAuth.ts';
import { HttpError } from '../errors.ts';
import { BOOTSTRAPPED_OWNER_ADMIN_EMAIL } from '../validators/utf16Validators.ts';

export interface RateLimitConsumeResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Interfaz intercambiable para almacén de rate limiting.
 * La implementación por defecto (`InMemoryRateLimitStore`) es POR INSTANCIA (adecuada para
 * 1 réplica en Cloud Run o VPS Node.js). Si se escala a múltiples réplicas, sustituir por
 * un almacén compartido (p. ej. Redis/Memorystore) manteniendo exactamente esta interfaz.
 */
export interface RateLimitStore {
  consume(key: string, limit: number, windowMs: number, nowMs?: number): RateLimitConsumeResult;
  reset(): void;
}

interface BucketEntry {
  timestamps: number[];
  expiresAtMs: number;
}

const MAX_STORE_ENTRIES = 10_000;

export class InMemoryRateLimitStore implements RateLimitStore {
  private readonly buckets = new Map<string, BucketEntry>();

  consume(
    key: string,
    limit: number,
    windowMs: number,
    nowMs: number = Date.now()
  ): RateLimitConsumeResult {
    if (this.buckets.size > MAX_STORE_ENTRIES) {
      this.pruneExpired(nowMs);
    }

    const cutoff = nowMs - windowMs;
    const entry = this.buckets.get(key);
    const active = entry ? entry.timestamps.filter((ts) => ts > cutoff) : [];

    if (active.length >= limit) {
      const oldest = active[0] ?? nowMs;
      const retryAfterMs = Math.max(1000, oldest + windowMs - nowMs);
      this.buckets.set(key, {
        timestamps: active,
        expiresAtMs: nowMs + windowMs,
      });
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }

    active.push(nowMs);
    this.buckets.set(key, {
      timestamps: active,
      expiresAtMs: nowMs + windowMs,
    });

    return {
      allowed: true,
      remaining: Math.max(0, limit - active.length),
      retryAfterSeconds: 0,
    };
  }

  reset(): void {
    this.buckets.clear();
  }

  private pruneExpired(nowMs: number): void {
    for (const [key, entry] of this.buckets.entries()) {
      if (entry.expiresAtMs <= nowMs) {
        this.buckets.delete(key);
      }
    }
    if (this.buckets.size > MAX_STORE_ENTRIES) {
      const excess = this.buckets.size - Math.floor(MAX_STORE_ENTRIES * 0.75);
      let removed = 0;
      for (const key of this.buckets.keys()) {
        this.buckets.delete(key);
        removed += 1;
        if (removed >= excess) break;
      }
    }
  }
}

export interface RateLimitConfig {
  ipRequestsPerMinute: number;
  draftPerMinutePerUid: number;
  draftCreatesPerHourPerUid: number;
  submitPer10MinPerUid: number;
  submitPer10MinOwnerAdmin: number;
  submitPer24HoursPerUid: number;
  moderatePerMinutePerUid: number;
  recoveryPerMinutePerUid: number;
  maxConcurrentPerUid: number;
  maxConcurrentGlobal: number;
}

export const DEFAULT_RATE_LIMIT_CONFIG: RateLimitConfig = {
  ipRequestsPerMinute: 60,
  draftPerMinutePerUid: 20,
  draftCreatesPerHourPerUid: 100,
  submitPer10MinPerUid: 10,
  submitPer10MinOwnerAdmin: 30,
  submitPer24HoursPerUid: 30,
  moderatePerMinutePerUid: 60,
  recoveryPerMinutePerUid: 30,
  maxConcurrentPerUid: 4,
  maxConcurrentGlobal: 50,
};

export interface RateLimitRule {
  bucketPrefix: string;
  limit: number | ((req: AuthenticatedRequest) => number);
  windowMs: number;
}

function resolveClientIp(req: Request): string {
  return (req.ip || req.socket?.remoteAddress || 'unknown').trim();
}

export function createIpRateLimitMiddleware(
  store: RateLimitStore,
  limitPerMinute: number
) {
  return function ipRateLimit(req: Request, res: Response, next: NextFunction): void {
    const ip = resolveClientIp(req);
    const result = store.consume(`ip:${ip}`, limitPerMinute, 60_000);
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
      next(
        new HttpError({
          statusCode: 429,
          code: 'RATE_LIMITED',
          message: 'Demasiadas peticiones desde tu dirección IP. Espera unos segundos y reintenta.',
          retryable: true,
          retryAfterSeconds: result.retryAfterSeconds,
        })
      );
      return;
    }
    next();
  };
}

export function createUidRateLimitMiddleware(store: RateLimitStore, rules: RateLimitRule[]) {
  return function uidRateLimit(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
    const uid = req.authUser?.uid;
    if (!uid) {
      next(
        new HttpError({
          statusCode: 401,
          code: 'AUTH_MISSING',
          message: 'Identidad autenticada requerida.',
          retryable: false,
        })
      );
      return;
    }

    for (const rule of rules) {
      const resolvedLimit =
        typeof rule.limit === 'function' ? rule.limit(req) : rule.limit;
      const result = store.consume(`uid:${rule.bucketPrefix}:${uid}`, resolvedLimit, rule.windowMs);
      if (!result.allowed) {
        res.setHeader('Retry-After', String(result.retryAfterSeconds));
        next(
          new HttpError({
            statusCode: 429,
            code: 'RATE_LIMITED',
            message: 'Has superado el límite temporal de operaciones para tu cuenta. Espera antes de reintentar.',
            retryable: true,
            retryAfterSeconds: result.retryAfterSeconds,
          })
        );
        return;
      }
    }

    next();
  };
}

export function isOwnerAdminRequest(req: AuthenticatedRequest): boolean {
  return (
    req.authUser?.emailVerified === true &&
    req.authUser.email === BOOTSTRAPPED_OWNER_ADMIN_EMAIL
  );
}

/**
 * Control de concurrencia en vuelo por instancia (por UID y global).
 */
export class InFlightConcurrencyTracker {
  private globalActive = 0;
  private readonly perUidActive = new Map<string, number>();

  createMiddleware(maxPerUid: number, maxGlobal: number) {
    return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
      const uid = req.authUser?.uid || 'anonymous';
      const currentUidCount = this.perUidActive.get(uid) || 0;

      if (this.globalActive >= maxGlobal) {
        res.setHeader('Retry-After', '1');
        next(
          new HttpError({
            statusCode: 503,
            code: 'CONCURRENCY_LIMIT_EXCEEDED',
            message: 'El servidor está atendiendo el máximo de operaciones simultáneas. Reintenta en breve.',
            retryable: true,
            retryAfterSeconds: 1,
          })
        );
        return;
      }

      if (currentUidCount >= maxPerUid) {
        res.setHeader('Retry-After', '1');
        next(
          new HttpError({
            statusCode: 429,
            code: 'CONCURRENCY_LIMIT_EXCEEDED',
            message: 'Ya tienes varias operaciones en curso. Espera a que finalicen antes de enviar otra.',
            retryable: true,
            retryAfterSeconds: 1,
          })
        );
        return;
      }

      this.globalActive += 1;
      this.perUidActive.set(uid, currentUidCount + 1);

      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        this.globalActive = Math.max(0, this.globalActive - 1);
        const remaining = (this.perUidActive.get(uid) || 1) - 1;
        if (remaining <= 0) {
          this.perUidActive.delete(uid);
        } else {
          this.perUidActive.set(uid, remaining);
        }
      };

      res.on('finish', release);
      res.on('close', release);
      next();
    };
  }
}

export function createRouteTimeoutMiddleware(timeoutMs: number = 15_000) {
  return function routeTimeout(_req: Request, res: Response, next: NextFunction): void {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled || res.headersSent) return;
      settled = true;
      res.setHeader('Retry-After', '2');
      next(
        new HttpError({
          statusCode: 504,
          code: 'GATEWAY_TIMEOUT',
          message: 'La operación superó el tiempo máximo de respuesta del servidor.',
          retryable: true,
          retryAfterSeconds: 2,
        })
      );
    }, timeoutMs);

    const cleanup = () => {
      settled = true;
      clearTimeout(timer);
    };

    res.on('finish', cleanup);
    res.on('close', cleanup);
    next();
  };
}
