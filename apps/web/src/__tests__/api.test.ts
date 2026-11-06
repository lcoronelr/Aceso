import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  apiFetch,
  bootstrapSession,
  isSessionlessPath,
  REFRESH_LOCK_NAME,
  setAccessToken,
} from '@/lib/api';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setAccessToken(null);
});

describe('API request recovery', () => {
  it('aborts a stalled confirmation without automatically repeating the mutation', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(
      (_url: string, options: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          options.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const request = apiFetch('/security/gates/gate/entries', {
      method: 'POST',
      body: { idempotencyKey: 'original' },
      timeoutMs: 15000,
    });
    const rejection = expect(request).rejects.toThrow('Aborted');
    await vi.advanceTimersByTimeAsync(15000);
    await rejection;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1].signal?.aborted).toBe(true);
  });

  it('treats an unreadable successful response as a failure rather than a confirmation', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('<html>proxy error</html>', { status: 200 })),
    );
    await expect(apiFetch('/security/gates/gate/entries', { method: 'POST' })).rejects.toThrow(
      'Invalid server response',
    );
  });

  it('handles a non-API error body without crashing while reading nested properties', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ message: 'Unavailable' }), { status: 503 }),
        ),
    );
    await expect(apiFetch('/me/units')).rejects.toMatchObject({
      status: 503,
      code: 'INTERNAL_ERROR',
    });
  });

  it('preserves the original mutation body during an authentication refresh', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ accessToken: 'renewed-token' })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ decision: 'AUTHORIZED' })));
    vi.stubGlobal('fetch', fetchMock);
    await apiFetch('/security/gates/gate/entries', {
      method: 'POST',
      body: { idempotencyKey: 'original' },
    });
    expect(fetchMock.mock.calls[2]?.[1].body).toBe(fetchMock.mock.calls[0]?.[1].body);
    expect(fetchMock.mock.calls[2]?.[1].headers.Authorization).toBe('Bearer renewed-token');
  });
});

describe('refresh coordination', () => {
  it('serializes refreshes across tabs with a Web Lock so a rotated cookie is never replayed', async () => {
    const events: string[] = [];
    let held: Promise<unknown> = Promise.resolve();
    const request = vi.fn((name: string, task: () => Promise<unknown>) => {
      // Minimal exclusive lock: each holder waits for the previous one.
      const run = held.then(async () => {
        events.push(`acquire:${name}`);
        try {
          return await task();
        } finally {
          events.push('release');
        }
      });
      held = run.catch(() => undefined);
      return run;
    });
    vi.stubGlobal('navigator', { locks: { request } });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        events.push('fetch');
        return new Response(JSON.stringify({ accessToken: 'renewed-token' }));
      }),
    );

    await expect(bootstrapSession()).resolves.toBe(true);
    await expect(bootstrapSession()).resolves.toBe(true);

    expect(request).toHaveBeenCalledWith(REFRESH_LOCK_NAME, expect.any(Function));
    expect(events).toEqual([
      `acquire:${REFRESH_LOCK_NAME}`,
      'fetch',
      'release',
      `acquire:${REFRESH_LOCK_NAME}`,
      'fetch',
      'release',
    ]);
  });

  it('still refreshes in browsers without Web Locks', async () => {
    vi.stubGlobal('navigator', {});
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ accessToken: 'renewed-token' })));
    vi.stubGlobal('fetch', fetchMock);

    await expect(bootstrapSession()).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('treats only visitor links and legal pages as not needing a session', () => {
    for (const path of ['/i/abc123', '/p/abc123', '/p/abc123/', '/privacidad', '/terminos']) {
      expect(isSessionlessPath(path)).toBe(true);
    }
    for (const path of [
      '/',
      '/login',
      '/activate',
      '/resident',
      '/admin/settings',
      '/i',
      '/p/a/b',
    ]) {
      expect(isSessionlessPath(path)).toBe(false);
    }
  });
});
