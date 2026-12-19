import { describe, expect, it } from 'vitest';
import {
  buildBidRetryCandidates,
  computeBoundedBidEndsAtMs,
  computeBoundedBidEndsAtTimestamp,
  computeInitialAuctionEndsMs,
  computeMaxEndsAtMs,
  hasReachedAntiSnipingCap,
  resolveAntiSnipingCapMs,
  type TimestampParts,
} from './format';
import { VALIDATION_LIMITS } from '../types/models';

const DAY_MS = 24 * 3600 * 1000;
const BASE_MS = Date.UTC(2026, 5, 1, 12, 0, 0);

describe('Bloque 1 — Temporalidad inicial, margen de 30 días y anti-sniping acotado', () => {
  describe('computeInitialAuctionEndsMs', () => {
    it('calcula duraciones estándar (1..29 días) sin restar margen defensivo', () => {
      expect(computeInitialAuctionEndsMs(BASE_MS, 7)).toBe(BASE_MS + 7 * DAY_MS);
      expect(computeInitialAuctionEndsMs(BASE_MS, 1)).toBe(BASE_MS + 1 * DAY_MS);
      expect(computeInitialAuctionEndsMs(BASE_MS, 29)).toBe(BASE_MS + 29 * DAY_MS);
    });

    it('aplica exactamente el margen defensivo de 120s cuando durationDays === 30', () => {
      const expected =
        BASE_MS +
        VALIDATION_LIMITS.MAX_AUCTION_DURATION_DAYS * DAY_MS -
        VALIDATION_LIMITS.MAX_DURATION_CLIENT_MARGIN_SECONDS * 1000;
      expect(computeInitialAuctionEndsMs(BASE_MS, 30)).toBe(expected);
      expect(expected - BASE_MS).toBe(30 * DAY_MS - 120_000);
    });

    it('acota duraciones fuera de rango (<1 o >30) y trunca a precisión de segundo', () => {
      const withMs = BASE_MS + 789;
      expect(computeInitialAuctionEndsMs(withMs, 0)).toBe(BASE_MS + 7 * DAY_MS);
      expect(computeInitialAuctionEndsMs(withMs, -5)).toBe(BASE_MS + 1 * DAY_MS);
      expect(computeInitialAuctionEndsMs(withMs, 45)).toBe(
        BASE_MS + 30 * DAY_MS - 120_000
      );
    });
  });

  describe('computeMaxEndsAtMs y resolveAntiSnipingCapMs', () => {
    it('suma exactamente 3600 segundos (+60 min) sobre el vencimiento inicial', () => {
      const endsMs = BASE_MS + 7 * DAY_MS;
      expect(computeMaxEndsAtMs(endsMs)).toBe(endsMs + 3600 * 1000);
    });

    it('usa maxEndsAt explícito cuando existe en el documento', () => {
      const startsAt = new Date(BASE_MS);
      const maxEndsAt = new Date(BASE_MS + 7 * DAY_MS + 3600 * 1000);
      expect(resolveAntiSnipingCapMs({ startsAt, maxEndsAt })).toBe(maxEndsAt.getTime());
    });

    it('aplica fallback legado startsAt + 31 días cuando no existe maxEndsAt', () => {
      const startsAt = new Date(BASE_MS);
      expect(resolveAntiSnipingCapMs({ startsAt })).toBe(
        BASE_MS + VALIDATION_LIMITS.LEGACY_ANTI_SNIPING_CAP_DAYS * DAY_MS
      );
    });
  });

  describe('computeBoundedBidEndsAtMs', () => {
    const startsAtMs = BASE_MS;
    const initialEndsMs = BASE_MS + 7 * DAY_MS;
    const maxEndsAtMs = computeMaxEndsAtMs(initialEndsMs);

    it('no extiende endsAt fuera de la ventana anti-sniping', () => {
      const res = computeBoundedBidEndsAtMs({
        startsAtMs,
        endsAtMs: initialEndsMs,
        maxEndsAtMs,
        nowMs: initialEndsMs - 600_000, // faltan 10 min (> 120s)
        windowSec: 120,
        extSec: 120,
      });
      expect(res.extended).toBe(false);
      expect(res.extensionSeconds).toBe(0);
      expect(res.nextEndsAtMs).toBe(initialEndsMs);
      expect(res.reachedCap).toBe(false);
    });

    it('extiende exactamente extSec dentro de la ventana mientras quede margen bajo maxEndsAt', () => {
      const res = computeBoundedBidEndsAtMs({
        startsAtMs,
        endsAtMs: initialEndsMs,
        maxEndsAtMs,
        nowMs: initialEndsMs - 45_000,
        windowSec: 120,
        extSec: 120,
      });
      expect(res.extended).toBe(true);
      expect(res.extensionSeconds).toBe(120);
      expect(res.nextEndsAtMs).toBe(initialEndsMs + 120_000);
      expect(res.reachedCap).toBe(false);
    });

    it('recorta parcialmente la última extensión para no superar maxEndsAt', () => {
      const nearCapEndsMs = maxEndsAtMs - 50_000;
      const res = computeBoundedBidEndsAtMs({
        startsAtMs,
        endsAtMs: nearCapEndsMs,
        maxEndsAtMs,
        nowMs: nearCapEndsMs - 30_000,
        windowSec: 120,
        extSec: 120,
      });
      expect(res.extended).toBe(true);
      expect(res.extensionSeconds).toBe(50);
      expect(res.nextEndsAtMs).toBe(maxEndsAtMs);
      expect(res.reachedCap).toBe(true);
    });

    it('no extiende ni retrocede cuando endsAt ya alcanzó maxEndsAt', () => {
      const res = computeBoundedBidEndsAtMs({
        startsAtMs,
        endsAtMs: maxEndsAtMs,
        maxEndsAtMs,
        nowMs: maxEndsAtMs - 15_000,
        windowSec: 120,
        extSec: 120,
      });
      expect(res.extended).toBe(false);
      expect(res.extensionSeconds).toBe(0);
      expect(res.nextEndsAtMs).toBe(maxEndsAtMs);
      expect(res.reachedCap).toBe(true);
    });

    it('en subastas legadas sin maxEndsAt, usa startsAt + 31d y nunca retrocede si ya superó el techo', () => {
      const legacyCapMs = startsAtMs + 31 * DAY_MS;
      const legacyPastCapEndsMs = legacyCapMs + 300_000;
      const res = computeBoundedBidEndsAtMs({
        startsAtMs,
        endsAtMs: legacyPastCapEndsMs,
        maxEndsAtMs: null,
        nowMs: legacyPastCapEndsMs - 20_000,
        windowSec: 120,
        extSec: 120,
      });
      expect(res.capMs).toBe(legacyCapMs);
      expect(res.extended).toBe(false);
      expect(res.nextEndsAtMs).toBe(legacyPastCapEndsMs);
      expect(res.reachedCap).toBe(true);
    });

    it('respeta forceSnipingOverride para reintentos en frontera de ventana', () => {
      const forcedTrue = computeBoundedBidEndsAtMs({
        startsAtMs,
        endsAtMs: initialEndsMs,
        maxEndsAtMs,
        nowMs: initialEndsMs - 500_000,
        windowSec: 120,
        extSec: 120,
        forceSnipingOverride: true,
      });
      expect(forcedTrue.extended).toBe(true);
      expect(forcedTrue.nextEndsAtMs).toBe(initialEndsMs + 120_000);

      const forcedFalse = computeBoundedBidEndsAtMs({
        startsAtMs,
        endsAtMs: initialEndsMs,
        maxEndsAtMs,
        nowMs: initialEndsMs - 10_000,
        windowSec: 120,
        extSec: 120,
        forceSnipingOverride: false,
      });
      expect(forcedFalse.extended).toBe(false);
      expect(forcedFalse.nextEndsAtMs).toBe(initialEndsMs);
    });
  });

  describe('hasReachedAntiSnipingCap', () => {
    it('detecta correctamente si una subasta alcanzó su tope de extensión', () => {
      const startsAt = new Date(BASE_MS);
      const initialEnds = new Date(BASE_MS + 7 * DAY_MS);
      const maxEndsAt = new Date(computeMaxEndsAtMs(initialEnds.getTime()));

      expect(
        hasReachedAntiSnipingCap({ startsAt, endsAt: initialEnds, maxEndsAt })
      ).toBe(false);
      expect(
        hasReachedAntiSnipingCap({ startsAt, endsAt: maxEndsAt, maxEndsAt })
      ).toBe(true);
    });

    it('distingue comparaciones sub-milisegundo usando nanosegundos exactos', () => {
      const startsAt = { seconds: Math.floor(BASE_MS / 1000), nanoseconds: 123_456_789 } as never;
      const capSec = Math.floor(BASE_MS / 1000) + 7 * 86400 + 3600;
      const maxEndsAt = { seconds: capSec, nanoseconds: 123_456_789 } as never;
      const endsOneNanoBefore = { seconds: capSec, nanoseconds: 123_456_788 } as never;

      expect(
        hasReachedAntiSnipingCap({ startsAt, endsAt: endsOneNanoBefore, maxEndsAt })
      ).toBe(false);
      expect(
        hasReachedAntiSnipingCap({ startsAt, endsAt: maxEndsAt, maxEndsAt })
      ).toBe(true);
    });
  });

  describe('computeBoundedBidEndsAtTimestamp (precisión exacta de nanosegundos)', () => {
    const baseSec = Math.floor(BASE_MS / 1000);
    const startsAt: TimestampParts = { seconds: baseSec, nanoseconds: 345_678_901 };
    const initialEndsAt: TimestampParts = {
      seconds: baseSec + 7 * 86400,
      nanoseconds: 123_456_789,
    };
    const explicitMaxEndsAt: TimestampParts = {
      seconds: initialEndsAt.seconds + 3600,
      nanoseconds: 123_456_789,
    };

    it('preserva los nanosegundos exactos de endsAt en una extensión normal', () => {
      const res = computeBoundedBidEndsAtTimestamp({
        startsAt,
        endsAt: initialEndsAt,
        maxEndsAt: explicitMaxEndsAt,
        nowMs: (initialEndsAt.seconds - 40) * 1000,
        windowSec: 120,
        extSec: 120,
      });

      expect(res.inSnipingWindow).toBe(true);
      expect(res.extended).toBe(true);
      expect(res.clampedToCap).toBe(false);
      expect(res.extensionSeconds).toBe(120);
      expect(res.nextEndsAtParts).toEqual({
        seconds: initialEndsAt.seconds + 120,
        nanoseconds: 123_456_789,
      });
    });

    it('devuelve exactamente los segundos y nanosegundos de maxEndsAt cuando la extensión toca el tope explícito', () => {
      const nearCapEndsAt: TimestampParts = {
        seconds: explicitMaxEndsAt.seconds - 45,
        nanoseconds: 987_654_321,
      };
      const res = computeBoundedBidEndsAtTimestamp({
        startsAt,
        endsAt: nearCapEndsAt,
        maxEndsAt: explicitMaxEndsAt,
        nowMs: (nearCapEndsAt.seconds - 20) * 1000,
        windowSec: 120,
        extSec: 120,
      });

      expect(res.extended).toBe(true);
      expect(res.clampedToCap).toBe(true);
      expect(res.reachedCap).toBe(true);
      expect(res.nextEndsAtParts).toEqual(explicitMaxEndsAt);
    });

    it('en subastas históricas sin maxEndsAt preserva los nanosegundos exactos de startsAt al recortar a startsAt + 31 días', () => {
      const legacyCapSec = startsAt.seconds + 31 * 86400;
      const legacyNearCapEndsAt: TimestampParts = {
        seconds: legacyCapSec - 30,
        nanoseconds: 999_888_777,
      };
      const res = computeBoundedBidEndsAtTimestamp({
        startsAt,
        endsAt: legacyNearCapEndsAt,
        maxEndsAt: null,
        nowMs: (legacyNearCapEndsAt.seconds - 15) * 1000,
        windowSec: 120,
        extSec: 120,
      });

      expect(res.extended).toBe(true);
      expect(res.clampedToCap).toBe(true);
      expect(res.reachedCap).toBe(true);
      expect(res.capParts).toEqual({
        seconds: legacyCapSec,
        nanoseconds: 345_678_901,
      });
      expect(res.nextEndsAtParts).toEqual({
        seconds: legacyCapSec,
        nanoseconds: 345_678_901,
      });
    });

    it('en subastas históricas que ya superaron startsAt + 31 días conserva endsAt intacto con sus nanosegundos y nunca retrocede', () => {
      const legacyPastCapEndsAt: TimestampParts = {
        seconds: startsAt.seconds + 31 * 86400 + 600,
        nanoseconds: 555_444_333,
      };
      const res = computeBoundedBidEndsAtTimestamp({
        startsAt,
        endsAt: legacyPastCapEndsAt,
        maxEndsAt: null,
        nowMs: (legacyPastCapEndsAt.seconds - 10) * 1000,
        windowSec: 120,
        extSec: 120,
      });

      expect(res.inSnipingWindow).toBe(true);
      expect(res.extended).toBe(false);
      expect(res.clampedToCap).toBe(false);
      expect(res.reachedCap).toBe(true);
      expect(res.nextEndsAtParts).toEqual(legacyPastCapEndsAt);
    });

    it('aplica comparación sub-milisegundo cuando endsAt está 1 nanosegundo por debajo del techo', () => {
      const oneNanoBeforeCap: TimestampParts = {
        seconds: explicitMaxEndsAt.seconds,
        nanoseconds: explicitMaxEndsAt.nanoseconds - 1,
      };
      const res = computeBoundedBidEndsAtTimestamp({
        startsAt,
        endsAt: oneNanoBeforeCap,
        maxEndsAt: explicitMaxEndsAt,
        nowMs: (oneNanoBeforeCap.seconds - 10) * 1000,
        windowSec: 120,
        extSec: 120,
      });

      expect(res.extended).toBe(true);
      expect(res.clampedToCap).toBe(true);
      expect(res.reachedCap).toBe(true);
      expect(res.nextEndsAtParts).toEqual(explicitMaxEndsAt);
    });
  });

  describe('buildBidRetryCandidates (reintento determinista en frontera anti-sniping)', () => {
    it('invierte la decisión original fuera->dentro sin repetir el primer intento aunque el reloj local haya cruzado la frontera', () => {
      const candidates = buildBidRetryCandidates({
        hasReserve: false,
        reserveMet: false,
        firstAttemptInSnipingWindow: false,
        firstAttemptNearBoundary: true,
        canStillExtend: true,
      });

      expect(candidates).toEqual([
        { forceReserveMet: false, forceSnipingOverride: true },
      ]);
    });

    it('invierte la decisión original dentro->fuera cuando el reloj del cliente iba adelantado respecto al servidor', () => {
      const candidates = buildBidRetryCandidates({
        hasReserve: false,
        reserveMet: false,
        firstAttemptInSnipingWindow: true,
        firstAttemptNearBoundary: true,
        canStillExtend: true,
      });

      expect(candidates).toEqual([
        { forceReserveMet: false, forceSnipingOverride: false },
      ]);
    });

    it('con reserva no alcanzada y frontera anti-sniping genera exactamente las 3 combinaciones restantes sin repetir el primer intento', () => {
      const candidates = buildBidRetryCandidates({
        hasReserve: true,
        reserveMet: false,
        firstAttemptInSnipingWindow: false,
        firstAttemptNearBoundary: true,
        canStillExtend: true,
      });

      expect(candidates).toEqual([
        { forceReserveMet: true, forceSnipingOverride: false },
        { forceReserveMet: false, forceSnipingOverride: true },
        { forceReserveMet: true, forceSnipingOverride: true },
      ]);
    });

    it('con reserva ya alcanzada mantiene forceReserveMet en true al reintentar la frontera anti-sniping', () => {
      const candidates = buildBidRetryCandidates({
        hasReserve: true,
        reserveMet: true,
        firstAttemptInSnipingWindow: true,
        firstAttemptNearBoundary: true,
        canStillExtend: true,
      });

      expect(candidates).toEqual([
        { forceReserveMet: true, forceSnipingOverride: false },
      ]);
    });

    it('no genera reintentos anti-sniping si el techo de extensión ya se alcanzó o no estaba en frontera', () => {
      expect(
        buildBidRetryCandidates({
          hasReserve: false,
          reserveMet: false,
          firstAttemptInSnipingWindow: true,
          firstAttemptNearBoundary: true,
          canStillExtend: false,
        })
      ).toEqual([]);

      expect(
        buildBidRetryCandidates({
          hasReserve: true,
          reserveMet: false,
          firstAttemptInSnipingWindow: false,
          firstAttemptNearBoundary: false,
          canStillExtend: true,
        })
      ).toEqual([{ forceReserveMet: true }]);
    });
  });
});
