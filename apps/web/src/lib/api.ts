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

async function refreshAccessToken(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const response = await fetch(`${API_URL}/api/v1/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
        });
        if (!response.ok) {
          return false;
        }
        const body = (await response.json()) as { accessToken: string };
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
  /** Internal: prevents infinite refresh-retry loops. */
  _retried?: boolean;
}

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await fetch(`${API_URL}/api/v1${path}`, {
    method: options.method ?? 'GET',
    credentials: 'include',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  if (response.status === 401 && !options._retried) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      return apiFetch<T>(path, { ...options, _retried: true });
    }
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const payload = (await response.json().catch(() => null)) as
    (T & object) | ApiErrorResponse | null;

  if (!response.ok) {
    const errorBody = payload as ApiErrorResponse | null;
    throw new ApiError(
      response.status,
      errorBody?.error.code ?? 'INTERNAL_ERROR',
      errorBody?.error.message ?? 'Something went wrong.',
      errorBody?.error.metadata?.fields as Record<string, string> | undefined,
    );
  }

  return payload as T;
}

/** Attempts to establish a session from the refresh cookie on app load. */
export async function bootstrapSession(): Promise<boolean> {
  return refreshAccessToken();
}
