'use client';

/**
 * The console's client for the platform core. Tokens live in this tab's
 * session; a 401 triggers one silent refresh-and-retry before the operator is
 * asked to sign in again. Every error leaves the core's standard envelope:
 * { error: { code, message } }.
 *
 * Calls are same-origin by default (`/v1/...`), proxied to the core by this
 * app's server. Set NEXT_PUBLIC_CORE_URL only when the console is served from
 * an origin that does not proxy the core.
 */

export const CORE_URL = process.env.NEXT_PUBLIC_CORE_URL ?? '';

export interface Tokens {
  accessToken: string;
  refreshToken: string;
}

const TOKEN_KEY = 'njia.console.tokens';
const USER_KEY = 'njia.console.user';

export interface SessionUser {
  id: string;
  phone: string;
  role: string;
}

export function getTokens(): Tokens | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(TOKEN_KEY);
    return raw ? (JSON.parse(raw) as Tokens) : null;
  } catch {
    return null;
  }
}

export function setTokens(tokens: Tokens): void {
  sessionStorage.setItem(TOKEN_KEY, JSON.stringify(tokens));
}

export function getUser(): SessionUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as SessionUser) : null;
  } catch {
    return null;
  }
}

export function setUser(user: SessionUser): void {
  sessionStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession(): void {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function rawPost(path: string, body: unknown, token?: string): Promise<Response> {
  return fetch(`${CORE_URL}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
}

async function refresh(tokens: Tokens): Promise<Tokens> {
  const res = await rawPost('/v1/auth/refresh', { refreshToken: tokens.refreshToken });
  if (!res.ok) throw new ApiError(res.status, 'REFRESH_FAILED', 'Your session has ended. Sign in again.');
  const next = (await res.json()) as Tokens;
  setTokens(next);
  return next;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const tokens = getTokens();
  const call = async (token: string | undefined): Promise<Response> =>
    fetch(`${CORE_URL}${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {}),
      },
      cache: 'no-store',
    });
  let res = await call(tokens?.accessToken);
  if (res.status === 401 && tokens) {
    try {
      const refreshed = await refresh(tokens);
      res = await call(refreshed.accessToken);
    } catch {
      clearSession();
      if (typeof window !== 'undefined') window.location.assign('/sign-in');
      throw new ApiError(401, 'SESSION_ENDED', 'Your session has ended. Sign in again.');
    }
  }
  if (!res.ok) {
    let code = 'REQUEST_FAILED';
    let message = 'The core did not accept the request.';
    let details: unknown;
    try {
      const body = (await res.json()) as { error?: { code?: string; message?: string; details?: unknown } };
      code = body.error?.code ?? code;
      message = body.error?.message ?? message;
      details = body.error?.details;
    } catch {
      /* not JSON: keep the defaults */
    }
    throw new ApiError(res.status, code, message, details);
  }
  return (res.status === 204 ? (undefined as unknown as T) : ((await res.json()) as T));
}

export async function post<T>(path: string, body: unknown): Promise<T> {
  return api<T>(path, { method: 'POST', body: JSON.stringify(body) });
}

export async function get<T>(path: string): Promise<T> {
  return api<T>(path, { method: 'GET' });
}
