import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './src/index';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('push cron worker', () => {
  it('reports healthy on fetch', async () => {
    const res = await worker.fetch();
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ service: 'ngwesaryin-push-cron', status: 'ok' });
  });

  it('skips the scheduled post when the cron secret is missing', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await worker.scheduled(
      { scheduledTime: 1_700_000_000_000, cron: '0 * * * *' },
      {},
      { waitUntil: () => {} },
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalled();
  });

  it('posts the schedule to the cron endpoint with the bearer secret', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response('ok', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await worker.scheduled(
      { scheduledTime: 1_700_000_000_000, cron: '15 * * * *' },
      { PUSH_CRON_SECRET: 'cron-secret', PUSH_CRON_ENDPOINT: 'https://example.test/api/push/cron' },
      { waitUntil: () => {} },
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const call = fetchMock.mock.calls[0];
    expect(call?.[0]).toBe('https://example.test/api/push/cron');
    const init = call?.[1];
    expect(init?.method).toBe('POST');
    expect((init?.headers as { Authorization?: string } | undefined)?.Authorization).toBe('Bearer cron-secret');
    expect(JSON.parse(String(init?.body))).toEqual({ scheduledTime: 1_700_000_000_000, cron: '15 * * * *' });
  });
});
