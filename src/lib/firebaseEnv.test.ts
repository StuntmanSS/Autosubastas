import { describe, expect, it } from 'vitest';
import {
  FirebaseEnvironmentConfigError,
  resolveFirebaseRuntimeSelection,
  tryResolveFirebaseRuntimeSelection,
  type FirebaseProjectConfig,
} from './firebaseEnv';

const DEFAULT_PROD: FirebaseProjectConfig = {
  projectId: 'autosubastas-prod',
  appId: '1:100:web:prod',
  apiKey: 'prod-api-key',
  authDomain: 'autosubastas-prod.firebaseapp.com',
  firestoreDatabaseId: 'prod-db',
};

describe('Aislamiento estricto de proyectos Firebase (desarrollo vs producción)', () => {
  it('en producción ignora las variables DEV y utiliza exclusivamente la configuración de producción por defecto', () => {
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
    expect(resolved.config.firestoreDatabaseId).toBe('prod-db');
  });

  it('en producción usa las variables explícitas VITE_FIREBASE_PROD_* cuando están definidas', () => {
    const resolved = resolveFirebaseRuntimeSelection(
      {
        PROD: true,
        DEV: false,
        MODE: 'production',
        VITE_FIREBASE_PROD_PROJECT_ID: 'autosubastas-prod-override',
        VITE_FIREBASE_PROD_APP_ID: '1:999:web:prod',
        VITE_FIREBASE_PROD_API_KEY: 'prod-override-key',
        VITE_FIREBASE_PROD_AUTH_DOMAIN: 'autosubastas-prod-override.firebaseapp.com',
        VITE_FIREBASE_PROD_DATABASE_ID: 'prod-custom-db',
        VITE_FIREBASE_DEV_PROJECT_ID: 'autosubastas-dev',
      },
      DEFAULT_PROD
    );

    expect(resolved.environment).toBe('production');
    expect(resolved.isDedicatedDevProject).toBe(false);
    expect(resolved.config.projectId).toBe('autosubastas-prod-override');
    expect(resolved.config.firestoreDatabaseId).toBe('prod-custom-db');
  });

  it('en desarrollo selecciona el proyecto Firebase Spark independiente cuando todas sus credenciales están definidas', () => {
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

  it('en desarrollo SIN variables DEV falla de forma segura y NUNCA selecciona producción por defecto', () => {
    expect(() =>
      resolveFirebaseRuntimeSelection(
        {
          DEV: true,
          PROD: false,
          MODE: 'development',
        },
        DEFAULT_PROD
      )
    ).toThrow(FirebaseEnvironmentConfigError);

    expect(() =>
      resolveFirebaseRuntimeSelection(
        {
          DEV: true,
          PROD: false,
          MODE: 'development',
        },
        DEFAULT_PROD
      )
    ).toThrow(/VITE_FIREBASE_DEV_PROJECT_ID/);
  });

  it('en desarrollo con configuración parcial/incompleta falla de forma segura indicando la variable que falta', () => {
    expect(() =>
      resolveFirebaseRuntimeSelection(
        {
          DEV: true,
          PROD: false,
          MODE: 'development',
          VITE_FIREBASE_DEV_PROJECT_ID: 'autosubastas-dev',
          VITE_FIREBASE_DEV_APP_ID: '1:200:web:dev',
          VITE_FIREBASE_DEV_API_KEY: 'dev-api-key',
          // Falta VITE_FIREBASE_DEV_AUTH_DOMAIN
        },
        DEFAULT_PROD
      )
    ).toThrow(/VITE_FIREBASE_DEV_AUTH_DOMAIN/);
  });

  it('en desarrollo rechaza con error cualquier configuración cuyo projectId coincida con el proyecto de producción', () => {
    expect(() =>
      resolveFirebaseRuntimeSelection(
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
      )
    ).toThrow(FirebaseEnvironmentConfigError);

    expect(() =>
      resolveFirebaseRuntimeSelection(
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
      )
    ).toThrow(/coincide con el proyecto de producción/i);
  });

  it('tryResolveFirebaseRuntimeSelection devuelve error bloqueado sin inicializar producción en desarrollo', () => {
    const res = tryResolveFirebaseRuntimeSelection(
      {
        DEV: true,
        PROD: false,
        MODE: 'development',
      },
      DEFAULT_PROD
    );

    expect(res.ok).toBe(false);
    expect(res.runtime).toBeNull();
    expect(res.error).toBeInstanceOf(FirebaseEnvironmentConfigError);
  });
});
