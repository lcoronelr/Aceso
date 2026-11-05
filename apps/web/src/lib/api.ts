import type { ApiErrorResponse } from '@acceso/types';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fields?: Record<string, string>,
  ) {
    super(message);
  }
}

/**
 * In-memory only, per docs/security.md — never persisted to
 * localStorage/sessionStorage. Lost on a full page reload by design; the
 * AuthProvider silently re-establishes it via the refresh cookie on load.
 */
let accessToken: string | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

let refreshInFlight: Promise<boolean> | null = null;

async function fetchJson(url: string, init: RequestInit, timeoutMs = 20_000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const payload: unknown =
      response.status === 204
        ? null
        : await response.json().catch((error: unknown) => {
            if (controller.signal.aborted) throw error;
            return null;
          });
    return { response, payload };
  } finally {
    clearTimeout(timeout);
  }
}

export const REFRESH_LOCK_NAME = 'acceso:auth-refresh';

/**
 * Refresh tokens rotate on every use and a reused one revokes the whole
 * session, so two tabs refreshing at once with the same cookie (e.g. a
 * restored browser window) would log the user out. A Web Lock serializes
 * refreshes across tabs: the waiting tab sends the cookie the first tab's
 * response just rotated. Without Web Locks (very old browsers) this falls
 * back to the per-tab deduplication below.
 */
function withRefreshLock<T>(task: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  return locks ? (locks.request(REFRESH_LOCK_NAME, task) as Promise<T>) : task();
}

async function refreshAccessToken(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const { response, payload } = await withRefreshLock(() =>
          fetchJson(`${API_URL}/api/v1/auth/refresh`, {
            method: 'POST',
            credentials: 'include',
          }),
        );
        if (!response.ok) {
          return false;
        }
        const body = payload as { accessToken?: string } | null;
        if (!body?.accessToken) return false;
        setAccessToken(body.accessToken);
        return true;
      } catch {
        return false;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  timeoutMs?: number;
  /** Internal: prevents infinite refresh-retry loops. */
  _retried?: boolean;
}

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { response, payload } = await fetchJson(
    `${API_URL}/api/v1${path}`,
    {
      method: options.method ?? 'GET',
      credentials: 'include',
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    },
    options.timeoutMs,
  );

  if (response.status === 401 && !options._retried) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      return apiFetch<T>(path, { ...options, _retried: true });
    }
  }

  if (response.status === 204) {
    return undefined as T;
  }

  if (!response.ok) {
    const errorBody = payload as ApiErrorResponse | null;
    throw new ApiError(
      response.status,
      errorBody?.error?.code ?? 'INTERNAL_ERROR',
      errorBody?.error?.message ?? 'Something went wrong.',
      errorBody?.error?.metadata?.fields as Record<string, string> | undefined,
    );
  }

  if (payload === null)
    throw new ApiError(response.status, 'INTERNAL_ERROR', 'Invalid server response.');

  return payload as T;
}

/** Attempts to establish a session from the refresh cookie on app load. */
export async function bootstrapSession(): Promise<boolean> {
  return refreshAccessToken();
}

/**
 * Pages a visitor opens without an account (invitation and pass links)
 * and the public legal pages. They never read the session, so the
 * AuthProvider defers its refresh call until the user navigates to a
 * page that does — saving one refresh request per visitor page load.
 */
export function isSessionlessPath(pathname: string): boolean {
  return /^\/(i|p)\/[^/]+\/?$/.test(pathname) || /^\/(privacidad|terminos)\/?$/.test(pathname);
}
