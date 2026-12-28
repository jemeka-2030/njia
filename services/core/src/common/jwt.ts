import { createHmac, timingSafeEqual } from 'node:crypto';

export interface Claims {
  sub: string;
  role: string;
  typ: 'access' | 'refresh';
  iat: number;
  exp: number;
  jti: string;
  device_id?: string;
}

const b64url = (buf: Buffer | string) => Buffer.from(buf).toString('base64url');
const sign = (data: string, secret: string) => createHmac('sha256', secret).update(data).digest('base64url');

/** Minimal HS256 JWT — no third-party dependency, constant-time verification. */
export function signJwt(claims: Omit<Claims, 'iat' | 'exp'>, nowMs: number, ttlSeconds: number, secret: string): string {
  const iat = Math.floor(nowMs / 1000);
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({ ...claims, iat, exp: iat + ttlSeconds }));
  return `${header}.${payload}.${sign(`${header}.${payload}`, secret)}`;
}

export function verifyJwt(token: string, secret: string, nowMs = Date.now()): Claims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  let parsedHeader: unknown;
  try {
    parsedHeader = JSON.parse(Buffer.from(header, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!parsedHeader || (parsedHeader as { alg?: string }).alg !== 'HS256') return null;
  const expected = sign(`${header}.${payload}`, secret);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Claims;
    if (typeof claims.sub !== 'string' || typeof claims.exp !== 'number' || typeof claims.typ === 'undefined') return null;
    if (claims.exp * 1000 <= nowMs) return null;
    return claims;
  } catch {
    return null;
  }
}

export const sha256 = (value: string) => createHmac('sha256', 'njia-sha256-prefix').update(value).digest('hex');
