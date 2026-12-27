import { afterEach, describe, expect, it, vi } from 'vitest';
import { onRequest } from '../api/v2/[[path]]';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('first-party /api/v2 proxy', () => {
  it('sends production hosts to the production API and forwards auth headers', async () => {
    const calls: Array<{ url: string; headers: Headers }> = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), headers: new Headers(init.headers) });
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json', 'set-cookie': 'ngwe_rt=abc; HttpOnly' },
      });
    });

    const res = await onRequest({
      request: new Request('https://www.ngwesaryin.cc.cd/api/v2/ledger/state?full=1', {
        headers: {
          authorization: 'Bearer token-a',
          cookie: 'ngwe_rt=abc',
          'x-idempotency-key': 'idem-1',
          'x-stepup-token': 'step-1',
        },
      }),
      env: {},
      params: { path: ['ledger', 'state'] },
    });

    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://db4me.cc.cd/ngwe-prod-api/ledger/state?full=1');
    expect(calls[0].headers.get('authorization')).toBe('Bearer token-a');
    expect(calls[0].headers.get('cookie')).toBe('ngwe_rt=abc');
    expect(calls[0].headers.get('x-idempotency-key')).toBe('idem-1');
    expect(calls[0].headers.get('x-stepup-token')).toBe('step-1');
    expect(res.headers.get('set-cookie')).toContain('ngwe_rt=abc');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('sends non-production hosts to the non-production API', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(String(url));
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    });

    await onRequest({
      request: new Request('https://dev.ngwesaryin.cc.cd/api/v2/auth/me'),
      env: {},
      params: { path: ['auth', 'me'] },
    });

    expect(calls[0]).toBe('https://db4me.cc.cd/ngwe-api/auth/me');
  });

  it('returns 502 when the upstream API cannot be reached', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new Error('connect failed');
    });
    const res = await onRequest({
      request: new Request('https://www.ngwesaryin.cc.cd/api/v2/health'),
      env: {},
      params: { path: 'health' },
    });
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toBe('UPSTREAM_UNREACHABLE');
  });
});
