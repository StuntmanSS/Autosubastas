import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import {
  createApiApp,
  parseAllowedOrigins,
  parseTrustProxySetting,
} from './server/app.ts';
import {
  createFirebaseAppCheckVerifier,
  resolveAppCheckEnforcementMode,
} from './server/auth/verifyAppCheck.ts';
import { createFirebaseAuthTokenVerifier } from './server/auth/verifyRequestAuth.ts';
import {
  initializeServerFirebaseAdmin,
  resolveServerEnvironmentMode,
  shutdownServerFirebaseAdmin,
  type FirebaseAdminContext,
} from './server/config/firebaseAdmin.ts';

function resolvePort(): number {
  const raw = (process.env.PORT || '3000').trim();
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`Puerto inválido en PORT="${raw}".`);
  }
  return parsed;
}

async function startServer(): Promise<void> {
  const environment = resolveServerEnvironmentMode(process.env);
  const port = resolvePort();
  const trustProxy = parseTrustProxySetting(
    process.env.TRUST_PROXY !== undefined
      ? process.env.TRUST_PROXY
      : process.env.K_SERVICE
        ? '1'
        : undefined
  );
  const allowedOrigins = parseAllowedOrigins(process.env.API_ALLOWED_ORIGINS);
  const appCheckMode = resolveAppCheckEnforcementMode(
    process.env.APP_CHECK_ENFORCEMENT,
    environment
  );
  const serveStaticFrontend = (process.env.SERVE_STATIC_FRONTEND || 'true').trim().toLowerCase() !== 'false';

  let adminCtx: FirebaseAdminContext | null = null;
  let unavailableReason: string | undefined;

  try {
    adminCtx = initializeServerFirebaseAdmin(process.env);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // En producción o si el entorno de desarrollo intenta apuntar al proyecto de producción, fallo inmediato (fail-fast).
    const isDevMissingLocalConfig =
      environment === 'development' &&
      message.includes('configura FIRESTORE_EMULATOR_HOST o FIREBASE_ADMIN_DEV_PROJECT_ID');

    if (!isDevMissingLocalConfig) {
      console.error(`[server] Error fatal de inicialización (${environment}): ${message}`);
      process.exit(1);
    }

    unavailableReason = message;
    console.warn(`[server] Aviso en desarrollo: ${message}`);
  }

  let draining = false;

  const app = createApiApp({
    db: adminCtx?.db ?? null,
    authVerifier: adminCtx ? createFirebaseAuthTokenVerifier(adminCtx.auth) : null,
    appCheckVerifier: adminCtx ? createFirebaseAppCheckVerifier(adminCtx.appCheck) : undefined,
    appCheckMode,
    onAppCheckMonitorWarning: (reason) => {
      console.warn(`[app-check:monitor] ${reason}`);
    },
    trustProxy,
    allowedOrigins,
    isDraining: () => draining,
    unavailableReason,
  });

  if (environment === 'production') {
    if (serveStaticFrontend) {
      const distDir = path.resolve(process.cwd(), 'dist');
      const indexHtmlPath = path.join(distDir, 'index.html');
      if (fs.existsSync(distDir) && fs.existsSync(indexHtmlPath)) {
        app.use(express.static(distDir, { index: false }));
        app.get(/^(?!\/api(?:\/|$)).*/, (_req: Request, res: Response) => {
          res.sendFile(indexHtmlPath);
        });
      }
    }
  } else {
    // Importación dinámica exclusiva de desarrollo; jamás se empaqueta ni carga en producción.
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  server.headersTimeout = 15_000;
  server.requestTimeout = 30_000;
  server.keepAliveTimeout = 65_000;

  server.listen(port, '0.0.0.0', () => {
    console.log(
      `[server] Escuchando en http://0.0.0.0:${port} (env=${environment}, api=${
        adminCtx ? (adminCtx.usingEmulator ? 'emulator' : 'configured') : 'fail-closed'
      }, appCheck=${appCheckMode})`
    );
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    draining = true;
    console.log(`[server] Señal ${signal} recibida. Iniciando apagado ordenado...`);

    const forceTimer = setTimeout(() => {
      console.error('[server] Tiempo máximo de apagado agotado; forzando salida.');
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    server.close(async () => {
      await shutdownServerFirebaseAdmin(adminCtx);
      clearTimeout(forceTimer);
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('[server] Error fatal al arrancar:', err instanceof Error ? err.message : err);
  process.exit(1);
});
