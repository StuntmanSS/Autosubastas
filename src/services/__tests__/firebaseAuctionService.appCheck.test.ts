import { describe, expect, it, vi } from 'vitest';
import {
  buildSelectiveBackendHeaders,
  callSelectiveBackendWithIdempotency,
  fetchBackendOperationRecovery,
} from '../firebaseAuctionService';

function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Cliente HTTP backend selectivo — App Check, cabecera y reintento único con Idempotency-Key', () => {
  it('buildSelectiveBackendHeaders adjunta Authorization, Idempotency-Key, Content-Type y X-Firebase-AppCheck solo cuando corresponde', () => {
    const full = buildSelectiveBackendHeaders({
      idToken: 'id-tok-1',
      appCheckToken: 'ac-tok-1',
      idempotencyKey: 'idem_123',
      includeJsonContentType: true,
    });
    expect(full).toEqual({
      Authorization: 'Bearer id-tok-1',
      'Content-Type': 'application/json',
      'Idempotency-Key': 'idem_123',
      'X-Firebase-AppCheck': 'ac-tok-1',
    });

    const withoutAppCheck = buildSelectiveBackendHeaders({
      idToken: 'id-tok-2',
      appCheckToken: null,
    });
    expect(withoutAppCheck).toEqual({
      Authorization: 'Bearer id-tok-2',
    });
    expect('X-Firebase-AppCheck' in withoutAppCheck).toBe(false);
  });

  it('ante 401 APP_CHECK_FAILED reintenta exactamente una vez con forceRefresh=true conservando la misma Idempotency-Key', async () => {
    const seenHeaders: Array<Record<string, string>> = [];
    const getAppCheckToken = vi
      .fn<(forceRefresh?: boolean) => Promise<string | null>>()
      .mockResolvedValueOnce('stale-appcheck-token')
      .mockResolvedValueOnce('fresh-appcheck-token');

    const getIdToken = vi.fn<(forceRefresh?: boolean) => Promise<string>>().mockResolvedValue('id-tok-ok');

    const fetchImpl = vi.fn<typeof fetch>(async (_input, init) => {
      seenHeaders.push({ ...(init?.headers as Record<string, string>) });
      if (seenHeaders.length === 1) {
        return jsonResponse(401, {
          error: 'Token de App Check expirado.',
          code: 'APP_CHECK_FAILED',
          retryable: true,
        });
      }
      return jsonResponse(201, {
        auctionId: 'lot_ac_retry_1',
        slug: 'lot-ac-retry-1',
        status: 'draft',
        created: true,
      });
    });

    const result = await callSelectiveBackendWithIdempotency<{ auctionId: string; created: boolean }>({
      method: 'POST',
      path: '/api/auctions/drafts',
      body: { auctionId: 'lot_ac_retry_1' },
      user: { getIdToken },
      operationFingerprint: `test_ac_retry_${Date.now()}_1`,
      deps: { fetchImpl, getAppCheckToken },
    });

    expect(result).toEqual({
      auctionId: 'lot_ac_retry_1',
      slug: 'lot-ac-retry-1',
      status: 'draft',
      created: true,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(getAppCheckToken).toHaveBeenNthCalledWith(1, false);
    expect(getAppCheckToken).toHaveBeenNthCalledWith(2, true);
    expect(seenHeaders[0]['X-Firebase-AppCheck']).toBe('stale-appcheck-token');
    expect(seenHeaders[1]['X-Firebase-AppCheck']).toBe('fresh-appcheck-token');
    expect(seenHeaders[0]['Idempotency-Key']).toBeTruthy();
    expect(seenHeaders[1]['Idempotency-Key']).toBe(seenHeaders[0]['Idempotency-Key']);
  });

  it('detiene el reintento tras un único forceRefresh si APP_CHECK_FAILED persiste y conserva la Idempotency-Key', async () => {
    const fingerprint = `test_ac_double_fail_${Date.now()}_2`;
    const seenKeys: string[] = [];

    const getAppCheckToken = vi
      .fn<(forceRefresh?: boolean) => Promise<string | null>>()
      .mockResolvedValue('bad-ac-token');
    const getIdToken = vi.fn<(forceRefresh?: boolean) => Promise<string>>().mockResolvedValue('id-tok-ok');

    const fetchImpl = vi.fn<typeof fetch>(async (_input, init) => {
      const headers = init?.headers as Record<string, string>;
      seenKeys.push(headers['Idempotency-Key']);
      return jsonResponse(401, {
        error: 'Token de App Check inválido.',
        code: 'APP_CHECK_FAILED',
        retryable: true,
      });
    });

    await expect(
      callSelectiveBackendWithIdempotency({
        method: 'POST',
        path: '/api/auctions/drafts',
        body: { auctionId: 'lot_ac_fail_2' },
        user: { getIdToken },
        operationFingerprint: fingerprint,
        deps: { fetchImpl, getAppCheckToken },
      })
    ).rejects.toThrow(/Token de App Check inválido/);

    // Solo 2 llamadas: intento inicial + 1 único reintento con forceRefresh=true
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(getAppCheckToken).toHaveBeenCalledTimes(2);
    expect(getAppCheckToken).toHaveBeenNthCalledWith(1, false);
    expect(getAppCheckToken).toHaveBeenNthCalledWith(2, true);
    expect(seenKeys[0]).toBe(seenKeys[1]);

    // Una nueva llamada posterior con el mismo fingerprint reutiliza la misma Idempotency-Key preservada
    const fetchNext = vi.fn<typeof fetch>(async (_input, init) => {
      const headers = init?.headers as Record<string, string>;
      seenKeys.push(headers['Idempotency-Key']);
      return jsonResponse(200, { ok: true });
    });

    await callSelectiveBackendWithIdempotency({
      method: 'POST',
      path: '/api/auctions/drafts',
      body: { auctionId: 'lot_ac_fail_2' },
      user: { getIdToken },
      operationFingerprint: fingerprint,
      deps: { fetchImpl: fetchNext, getAppCheckToken: async () => 'good-ac-token' },
    });

    expect(seenKeys[2]).toBe(seenKeys[0]);
  });

  it('permite refresco independiente de AUTH_INVALID y APP_CHECK_FAILED conservando la misma Idempotency-Key', async () => {
    const seenHeaders: Array<Record<string, string>> = [];
    const getIdToken = vi
      .fn<(forceRefresh?: boolean) => Promise<string>>()
      .mockResolvedValueOnce('expired-id-tok')
      .mockResolvedValue('fresh-id-tok');
    const getAppCheckToken = vi
      .fn<(forceRefresh?: boolean) => Promise<string | null>>()
      .mockResolvedValueOnce('stale-ac-tok')
      .mockResolvedValueOnce('stale-ac-tok')
      .mockResolvedValue('fresh-ac-tok');

    let step = 0;
    const fetchImpl = vi.fn<typeof fetch>(async (_input, init) => {
      step += 1;
      seenHeaders.push({ ...(init?.headers as Record<string, string>) });
      if (step === 1) {
        return jsonResponse(401, { error: 'ID Token expirado', code: 'AUTH_INVALID' });
      }
      if (step === 2) {
        return jsonResponse(401, { error: 'App Check expirado', code: 'APP_CHECK_FAILED' });
      }
      return jsonResponse(200, { recovered: false, ok: true });
    });

    const res = await callSelectiveBackendWithIdempotency<{ ok: boolean }>({
      method: 'POST',
      path: '/api/auctions/submit',
      body: { auctionId: 'lot_dual_refresh' },
      user: { getIdToken },
      operationFingerprint: `test_dual_refresh_${Date.now()}_3`,
      deps: { fetchImpl, getAppCheckToken },
    });

    expect(res.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(seenHeaders[0]['Idempotency-Key']).toBe(seenHeaders[1]['Idempotency-Key']);
    expect(seenHeaders[1]['Idempotency-Key']).toBe(seenHeaders[2]['Idempotency-Key']);
    expect(seenHeaders[2].Authorization).toBe('Bearer fresh-id-tok');
    expect(seenHeaders[2]['X-Firebase-AppCheck']).toBe('fresh-ac-tok');
  });

  it('fetchBackendOperationRecovery envía X-Firebase-AppCheck y reintenta una vez ante 401 APP_CHECK_FAILED', async () => {
    const seenHeaders: Array<Record<string, string>> = [];
    const getAppCheckToken = vi
      .fn<(forceRefresh?: boolean) => Promise<string | null>>()
      .mockResolvedValueOnce('stale-rec-ac')
      .mockResolvedValueOnce('fresh-rec-ac');
    const getIdToken = vi.fn<(forceRefresh?: boolean) => Promise<string>>().mockResolvedValue('id-tok-rec');

    const fetchImpl = vi.fn<typeof fetch>(async (_input, init) => {
      seenHeaders.push({ ...(init?.headers as Record<string, string>) });
      if (seenHeaders.length === 1) {
        return jsonResponse(401, { error: 'App Check expirado', code: 'APP_CHECK_FAILED' });
      }
      return jsonResponse(200, {
        recovered: true,
        operation: 'submit',
        auctionId: 'lot_rec_ac_1',
        slug: 'lot-rec-ac-1',
        status: 'pending_review',
      });
    });

    const recovered = await fetchBackendOperationRecovery({
      user: { getIdToken },
      auctionId: 'lot_rec_ac_1',
      op: 'submit',
      deps: { fetchImpl, getAppCheckToken },
    });

    expect(recovered).toEqual({
      recovered: true,
      operation: 'submit',
      auctionId: 'lot_rec_ac_1',
      slug: 'lot-rec-ac-1',
      status: 'pending_review',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(getAppCheckToken).toHaveBeenNthCalledWith(1, false);
    expect(getAppCheckToken).toHaveBeenNthCalledWith(2, true);
    expect(seenHeaders[0]['X-Firebase-AppCheck']).toBe('stale-rec-ac');
    expect(seenHeaders[1]['X-Firebase-AppCheck']).toBe('fresh-rec-ac');
  });

  it('envía la petición limpiamente sin cabecera X-Firebase-AppCheck cuando getAppCheckToken devuelve null (modos off/monitor)', async () => {
    let sentHeaders: Record<string, string> = {};
    const fetchImpl = vi.fn<typeof fetch>(async (_input, init) => {
      sentHeaders = { ...(init?.headers as Record<string, string>) };
      return jsonResponse(200, { ok: true });
    });

    await callSelectiveBackendWithIdempotency({
      method: 'PUT',
      path: '/api/auctions/drafts/lot_no_ac',
      body: { title: 'Borrador' },
      user: { getIdToken: async () => 'id-tok-no-ac' },
      operationFingerprint: `test_no_ac_${Date.now()}_4`,
      deps: { fetchImpl, getAppCheckToken: async () => null },
    });

    expect(sentHeaders.Authorization).toBe('Bearer id-tok-no-ac');
    expect('X-Firebase-AppCheck' in sentHeaders).toBe(false);
  });
});
