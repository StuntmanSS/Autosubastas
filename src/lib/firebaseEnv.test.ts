import { describe, expect, it } from 'vitest';
import {
  resolveFirebaseRuntimeSelection,
  type FirebaseProjectConfig,
} from './firebaseEnv';

const DEFAULT_PROD: FirebaseProjectConfig = {
  projectId: 'autosubastas-prod',
  appId: '1:100:web:prod',
  apiKey: 'prod-api-key',
  authDomain: 'autosubastas-prod.firebaseapp.com',
  firestoreDatabaseId: 'prod-db',
};

describe('Separación de proyectos Firebase (desarrollo vs producción)', () => {
  it('en producción ignora siempre las variables de desarrollo y usa el proyecto de producción', () => {
    const resolved = resolveFirebaseRuntimeSelection(
      {
        PROD: true,
        DEV: false,
        MODE: 'production',
        VITE_FIREBASE_DEV_PROJECT_ID: 'autosubastas-dev',
        VITE_FIREBASE_DEV_APP_ID: '1:200:web:dev',
        VITE_FIREBASE_DEV_API_KEY: 'dev-api-key',
        VITE_FIREBASE_DEV_AUTH_DOMAIN: 'autosubastas-dev.firebaseapp.com',
      },
      DEFAULT_PROD
    );

    expect(resolved.environment).toBe('production');
    expect(resolved.isDedicatedDevProject).toBe(false);
    expect(resolved.config.projectId).toBe('autosubastas-prod');
  });

  it('en desarrollo selecciona el proyecto Firebase de desarrollo cuando está configurado con un projectId distinto', () => {
    const resolved = resolveFirebaseRuntimeSelection(
      {
        DEV: true,
        PROD: false,
        MODE: 'development',
        VITE_FIREBASE_DEV_PROJECT_ID: 'autosubastas-dev',
        VITE_FIREBASE_DEV_APP_ID: '1:200:web:dev',
        VITE_FIREBASE_DEV_API_KEY: 'dev-api-key',
        VITE_FIREBASE_DEV_AUTH_DOMAIN: 'autosubastas-dev.firebaseapp.com',
        VITE_FIREBASE_DEV_DATABASE_ID: '(default)',
      },
      DEFAULT_PROD
    );

    expect(resolved.environment).toBe('development');
    expect(resolved.isDedicatedDevProject).toBe(true);
    expect(resolved.config.projectId).toBe('autosubastas-dev');
    expect(resolved.config.firestoreDatabaseId).toBe('(default)');
  });

  it('rechaza marcar entorno de desarrollo dedicado si VITE_FIREBASE_DEV_PROJECT_ID coincide con el proyecto de producción', () => {
    const resolved = resolveFirebaseRuntimeSelection(
      {
        DEV: true,
        PROD: false,
        MODE: 'development',
        VITE_FIREBASE_DEV_PROJECT_ID: 'autosubastas-prod',
        VITE_FIREBASE_DEV_APP_ID: '1:200:web:dev',
        VITE_FIREBASE_DEV_API_KEY: 'dev-api-key',
        VITE_FIREBASE_DEV_AUTH_DOMAIN: 'autosubastas-prod.firebaseapp.com',
      },
      DEFAULT_PROD
    );

    expect(resolved.environment).toBe('production');
    expect(resolved.isDedicatedDevProject).toBe(false);
    expect(resolved.config.projectId).toBe('autosubastas-prod');
  });

  it('en desarrollo sin proyecto dev configurado no habilita isDedicatedDevProject', () => {
    const resolved = resolveFirebaseRuntimeSelection(
      {
        DEV: true,
        PROD: false,
        MODE: 'development',
      },
      DEFAULT_PROD
    );

    expect(resolved.environment).toBe('production');
    expect(resolved.isDedicatedDevProject).toBe(false);
    expect(resolved.config.projectId).toBe('autosubastas-prod');
  });
});
