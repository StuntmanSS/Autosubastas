import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { Firestore } from 'firebase-admin/firestore';
import {
  createVerifyAppCheckMiddleware,
  resolveAppCheckEnforcementMode,
  type AppCheckEnforcementMode,
  type AppCheckVerifier,
} from './auth/verifyAppCheck.ts';
import {
  createVerifyRequestAuthMiddleware,
  type TokenVerifier,
} from './auth/verifyRequestAuth.ts';
import { HttpError, mapUnknownErrorToHttpError } from './errors.ts';
import {
  DEFAULT_RATE_LIMIT_CONFIG,
  InFlightConcurrencyTracker,
  InMemoryRateLimitStore,
  createIpRateLimitMiddleware,
  type RateLimitConfig,
  type RateLimitStore,
} from './middleware/rateLimit.ts';
import { createAuctionRouter } from './routes/auctionRoutes.ts';

export interface CreateApiAppOptions {
  db: Firestore | null;
  authVerifier: TokenVerifier | null;
  appCheckVerifier?: AppCheckVerifier;
  appCheckMode?: AppCheckEnforcementMode;
  onAppCheckMonitorWarning?: (reason: string) => void;
  trustProxy?: boolean | number | string;
  allowedOrigins?: string[];
  rateLimitStore?: RateLimitStore;
  rateLimitConfig?: Partial<RateLimitConfig>;
  routeTimeoutMs?: number;
  isDraining?: () => boolean;
  unavailableReason?: string;
}

export function parseTrustProxySetting(raw: string | undefined): boolean | number | string {
  const cleaned = (raw || '').trim();
  if (!cleaned || cleaned === 'false' || cleaned === '0') return false;
  if (cleaned === 'true') return true;
  if (/^\d+$/.test(cleaned)) return Number(cleaned);
  return cleaned;
}

export function parseAllowedOrigins(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter((origin) => /^https?:\/\/[^/\s]+$/i.test(origin));
}

function isSameOriginRequest(req: Request, origin: string): boolean {
  const host = req.get('host');
  if (!host) return false;
  const proto = req.protocol || 'http';
  return origin.toLowerCase() === `${proto}://${host}`.toLowerCase();
}

export function createApiApp(options: CreateApiAppOptions): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', options.trustProxy ?? false);

  const allowedOriginsSet = new Set(
    (options.allowedOrigins || []).map((o) => o.trim().replace(/\/+$/, '').toLowerCase())
  );
  const rateLimitStore = options.rateLimitStore ?? new InMemoryRateLimitStore();
  const rateLimitConfig: RateLimitConfig = {
    ...DEFAULT_RATE_LIMIT_CONFIG,
    ...options.rateLimitConfig,
  };
  const concurrencyTracker = new InFlightConcurrencyTracker();
  const routeTimeoutMs = options.routeTimeoutMs ?? 15_000;
  const appCheckMode =
    options.appCheckMode !== undefined
      ? resolveAppCheckEnforcementMode(options.appCheckMode, 'test')
      : resolveAppCheckEnforcementMode();
  const onAppCheckMonitorWarning =
    options.onAppCheckMonitorWarning ??
    ((reason: string) => {
      console.warn(`[app-check:monitor] ${reason}`);
    });

  // Cabeceras de endurecimiento y CORS estricto exclusivamente sobre /api/*
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cache-Control', 'no-store');

    const rawOrigin = req.headers.origin;
    if (typeof rawOrigin === 'string' && rawOrigin.trim()) {
      const normalizedOrigin = rawOrigin.trim().replace(/\/+$/, '');
      const isAllowed =
        allowedOriginsSet.has(normalizedOrigin.toLowerCase()) ||
        isSameOriginRequest(req, normalizedOrigin);

      if (!isAllowed) {
        if (req.method === 'OPTIONS') {
          res.status(403).json({
            error: 'Origen CORS no autorizado.',
            code: 'FORBIDDEN',
            retryable: false,
          });
          return;
        }
        next();
        return;
      }

      res.setHeader('Access-Control-Allow-Origin', normalizedOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Authorization, Content-Type, Idempotency-Key, X-Firebase-AppCheck'
      );
      res.setHeader('Access-Control-Max-Age', '600');

      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }

    next();
  });

  // Healthcheck ligero sin exponer secretos ni configuración sensible
  app.get('/api/health', (_req: Request, res: Response) => {
    if (options.isDraining?.()) {
      res.status(503).json({ ok: false, status: 'draining' });
      return;
    }
    res.status(200).json({
      ok: true,
      status: 'ready',
      apiConfigured: Boolean(options.db && options.authVerifier),
    });
  });

  // Límite estricto de cuerpo JSON (100 KB) solo en /api
  app.use('/api', express.json({ limit: '100kb', strict: true }));

  // Protección pre-auth por IP sobre /api/auctions
  app.use('/api/auctions', createIpRateLimitMiddleware(rateLimitStore, rateLimitConfig.ipRequestsPerMinute));

  if (options.db && options.authVerifier) {
    app.use(
      '/api/auctions',
      createVerifyAppCheckMiddleware({
        mode: appCheckMode,
        verifier: options.appCheckVerifier,
        onMonitorWarning: onAppCheckMonitorWarning,
      }),
      createVerifyRequestAuthMiddleware(options.authVerifier),
      createAuctionRouter({
        db: options.db,
        rateLimitStore,
        rateLimitConfig,
        concurrencyTracker,
        routeTimeoutMs,
      })
    );
  } else {
    // Fail-closed: nunca permite acceso ni redirige a producción si el backend de desarrollo no tiene emulador/DEV
    app.use('/api/auctions', (_req: Request, _res: Response, next: NextFunction) => {
      next(
        new HttpError({
          statusCode: 503,
          code: 'SERVICE_UNAVAILABLE',
          message:
            options.unavailableReason ||
            'Backend API no inicializado en entorno local. Inicia el emulador de Firestore o configura FIREBASE_ADMIN_DEV_PROJECT_ID.',
          retryable: false,
        })
      );
    });
  }

  // 404 JSON explícito para cualquier ruta desconocida bajo /api/*
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({
      error: 'Ruta de API no encontrada.',
      code: 'NOT_FOUND',
      retryable: false,
    });
  });

  // Manejador centralizado de errores para /api/*
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    const mapped = mapUnknownErrorToHttpError(err);
    if (mapped.statusCode >= 500 && mapped.code === 'INTERNAL_ERROR') {
      console.error('[api:error]', err instanceof Error ? err.message : 'Unexpected server error');
    }
    if (mapped.retryAfterSeconds && mapped.retryAfterSeconds > 0) {
      res.setHeader('Retry-After', String(mapped.retryAfterSeconds));
    }
    res.status(mapped.statusCode).json(mapped.toResponseBody());
  });

  return app;
}
