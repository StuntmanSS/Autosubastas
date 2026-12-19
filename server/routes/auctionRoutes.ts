import { Router, type NextFunction, type Request, type Response } from 'express';
import type { Firestore } from 'firebase-admin/firestore';
import type { AuthenticatedRequest } from '../auth/verifyRequestAuth.ts';
import { HttpError } from '../errors.ts';
import {
  InFlightConcurrencyTracker,
  createRouteTimeoutMiddleware,
  createUidRateLimitMiddleware,
  isOwnerAdminRequest,
  type RateLimitConfig,
  type RateLimitStore,
} from '../middleware/rateLimit.ts';
import { parseOptionalIdempotencyKeyHeader } from '../services/idempotency.ts';
import { moderateAuctionOnServer } from '../services/moderateAuctionService.ts';
import {
  parseRecoverableOperation,
  recoverCommittedOperation,
} from '../services/operationRecoveryService.ts';
import { createDraftAuction, updateDraftAuction } from '../services/saveDraftAuctionService.ts';
import {
  createAndSubmitAuction,
  submitExistingDraftAuction,
} from '../services/submitVehicleAuctionService.ts';
import {
  validateModerateInputPayload,
  validateVehicleInputPayload,
} from '../validators/auctionPayloadValidator.ts';

function requireJsonContentType(req: Request, _res: Response, next: NextFunction): void {
  const contentType = req.headers['content-type'];
  if (typeof contentType !== 'string' || !/^application\/json\b/i.test(contentType.trim())) {
    next(
      new HttpError({
        statusCode: 415,
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'La cabecera Content-Type debe ser application/json.',
        retryable: false,
      })
    );
    return;
  }
  next();
}

function getAuthenticatedActor(req: AuthenticatedRequest) {
  if (!req.authUser) {
    throw new HttpError({
      statusCode: 401,
      code: 'AUTH_MISSING',
      message: 'Autenticación requerida.',
      retryable: false,
    });
  }
  return req.authUser;
}

export interface AuctionRouterDeps {
  db: Firestore;
  rateLimitStore: RateLimitStore;
  rateLimitConfig: RateLimitConfig;
  concurrencyTracker: InFlightConcurrencyTracker;
  routeTimeoutMs: number;
}

export function createAuctionRouter(deps: AuctionRouterDeps): Router {
  const { db, rateLimitStore, rateLimitConfig, concurrencyTracker, routeTimeoutMs } = deps;
  const router = Router();

  const timeoutGuard = createRouteTimeoutMiddleware(routeTimeoutMs);
  const concurrencyGuard = concurrencyTracker.createMiddleware(
    rateLimitConfig.maxConcurrentPerUid,
    rateLimitConfig.maxConcurrentGlobal
  );

  const createDraftLimiter = createUidRateLimitMiddleware(rateLimitStore, [
    {
      bucketPrefix: 'draft_min',
      limit: rateLimitConfig.draftPerMinutePerUid,
      windowMs: 60_000,
    },
    {
      bucketPrefix: 'draft_create_hour',
      limit: rateLimitConfig.draftCreatesPerHourPerUid,
      windowMs: 3_600_000,
    },
  ]);

  const updateDraftLimiter = createUidRateLimitMiddleware(rateLimitStore, [
    {
      bucketPrefix: 'draft_min',
      limit: rateLimitConfig.draftPerMinutePerUid,
      windowMs: 60_000,
    },
  ]);

  const submitLimiter = createUidRateLimitMiddleware(rateLimitStore, [
    {
      bucketPrefix: 'submit_10m',
      limit: (req) =>
        isOwnerAdminRequest(req)
          ? rateLimitConfig.submitPer10MinOwnerAdmin
          : rateLimitConfig.submitPer10MinPerUid,
      windowMs: 600_000,
    },
    {
      bucketPrefix: 'submit_24h',
      limit: rateLimitConfig.submitPer24HoursPerUid,
      windowMs: 86_400_000,
    },
  ]);

  const moderateLimiter = createUidRateLimitMiddleware(rateLimitStore, [
    {
      bucketPrefix: 'moderate_min',
      limit: rateLimitConfig.moderatePerMinutePerUid,
      windowMs: 60_000,
    },
  ]);

  const recoveryLimiter = createUidRateLimitMiddleware(rateLimitStore, [
    {
      bucketPrefix: 'recovery_min',
      limit: rateLimitConfig.recoveryPerMinutePerUid,
      windowMs: 60_000,
    },
  ]);

  // POST /api/auctions/drafts — Crear borrador
  router.post(
    '/drafts',
    requireJsonContentType,
    createDraftLimiter,
    concurrencyGuard,
    timeoutGuard,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const actor = getAuthenticatedActor(req);
        const idempotencyKey = parseOptionalIdempotencyKeyHeader(req.headers['idempotency-key']);
        const payload = validateVehicleInputPayload(req.body, 'create_draft');
        const result = await createDraftAuction({
          db,
          actor,
          payload,
          idempotencyKey,
        });
        if (res.headersSent) return;
        if (result.replayed) res.setHeader('X-Idempotent-Replay', 'true');
        res.status(result.statusCode).json(result.body);
      } catch (err) {
        next(err);
      }
    }
  );

  // PUT /api/auctions/:auctionId/draft — Actualizar borrador existente (Acción 4a)
  router.put(
    '/:auctionId/draft',
    requireJsonContentType,
    updateDraftLimiter,
    concurrencyGuard,
    timeoutGuard,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const actor = getAuthenticatedActor(req);
        const idempotencyKey = parseOptionalIdempotencyKeyHeader(req.headers['idempotency-key']);
        const payload = validateVehicleInputPayload(req.body, 'update_draft');
        const result = await updateDraftAuction({
          db,
          actor,
          auctionId: String(req.params.auctionId || ''),
          payload,
          idempotencyKey,
        });
        if (res.headersSent) return;
        if (result.replayed) res.setHeader('X-Idempotent-Replay', 'true');
        res.status(result.statusCode).json(result.body);
      } catch (err) {
        next(err);
      }
    }
  );

  // POST /api/auctions/submit — Crear y enviar / publicar directamente (Rutas B y C)
  router.post(
    '/submit',
    requireJsonContentType,
    submitLimiter,
    concurrencyGuard,
    timeoutGuard,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const actor = getAuthenticatedActor(req);
        const idempotencyKey = parseOptionalIdempotencyKeyHeader(req.headers['idempotency-key']);
        const payload = validateVehicleInputPayload(req.body, 'create_submit');
        const result = await createAndSubmitAuction({
          db,
          actor,
          payload,
          idempotencyKey,
        });
        if (res.headersSent) return;
        if (result.replayed) res.setHeader('X-Idempotent-Replay', 'true');
        res.status(result.statusCode).json(result.body);
      } catch (err) {
        next(err);
      }
    }
  );

  // POST /api/auctions/:auctionId/submit — Enviar borrador existente (Acción 4b)
  router.post(
    '/:auctionId/submit',
    requireJsonContentType,
    submitLimiter,
    concurrencyGuard,
    timeoutGuard,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const actor = getAuthenticatedActor(req);
        const idempotencyKey = parseOptionalIdempotencyKeyHeader(req.headers['idempotency-key']);
        const payload = validateVehicleInputPayload(req.body, 'update_submit');
        const result = await submitExistingDraftAuction({
          db,
          actor,
          auctionId: String(req.params.auctionId || ''),
          payload,
          idempotencyKey,
        });
        if (res.headersSent) return;
        if (result.replayed) res.setHeader('X-Idempotent-Replay', 'true');
        res.status(result.statusCode).json(result.body);
      } catch (err) {
        next(err);
      }
    }
  );

  // POST /api/auctions/:auctionId/moderate — Moderación centralizada (1a approve, 1b reject, 1c cancel)
  router.post(
    '/:auctionId/moderate',
    requireJsonContentType,
    moderateLimiter,
    concurrencyGuard,
    timeoutGuard,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const actor = getAuthenticatedActor(req);
        const idempotencyKey = parseOptionalIdempotencyKeyHeader(req.headers['idempotency-key']);
        const payload = validateModerateInputPayload(req.body);
        const result = await moderateAuctionOnServer({
          db,
          actor,
          auctionId: String(req.params.auctionId || ''),
          payload,
          idempotencyKey,
        });
        if (res.headersSent) return;
        if (result.replayed) res.setHeader('X-Idempotent-Replay', 'true');
        res.status(result.statusCode).json(result.body);
      } catch (err) {
        next(err);
      }
    }
  );

  // GET /api/auctions/:auctionId/operation-state?op=draft|submit|approve|reject|cancel
  router.get(
    '/:auctionId/operation-state',
    recoveryLimiter,
    timeoutGuard,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const actor = getAuthenticatedActor(req);
        const op = parseRecoverableOperation(req.query.op);
        const result = await recoverCommittedOperation({
          db,
          actor,
          auctionId: String(req.params.auctionId || ''),
          op,
        });
        if (res.headersSent) return;
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
