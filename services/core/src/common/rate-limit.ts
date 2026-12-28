import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { ConfigService } from '../config/env.js';
import { RequestWithUser } from './auth.guards.js';
import { AppError } from './errors.js';

export type RateBucket = 'general' | 'auth' | 'webhook';

interface BucketState {
  /** Window start, in epoch milliseconds. */
  windowMs: number;
  count: number;
}

/**
 * Fixed-window counters, in memory. One process protects one process: for a
 * multi-instance deployment the counts are per instance (documented in
 * STATUS.md — Redis-backed limiting is the Phase 11 hardening item). The
 * window is aligned to the epoch, so limits are predictable and `Retry-After`
 * is exact.
 */
@Injectable()
export class RateLimiter {
  private readonly buckets = new Map<string, BucketState>();

  constructor(private readonly config: ConfigService) {}

  /** Records one hit and reports whether it was allowed. */
  check(bucket: RateBucket, identity: string, nowMs = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
    const windowMs = this.config.get('RATE_LIMIT_WINDOW_SECONDS') * 1000;
    const max = this.maxFor(bucket);
    const window = Math.floor(nowMs / windowMs) * windowMs;
    const key = `${bucket}:${identity}`;
    const state = this.buckets.get(key);
    if (!state || state.windowMs !== window) {
      if (this.buckets.size > 100_000) this.sweep(nowMs);
      this.buckets.set(key, { windowMs: window, count: 1 });
      return { allowed: true, retryAfterSeconds: Math.ceil((window + windowMs - nowMs) / 1000) };
    }
    state.count += 1;
    return { allowed: state.count <= max, retryAfterSeconds: Math.ceil((window + windowMs - nowMs) / 1000) };
  }

  private maxFor(bucket: RateBucket): number {
    if (bucket === 'auth') return this.config.get('RATE_LIMIT_AUTH_MAX');
    if (bucket === 'webhook') return this.config.get('RATE_LIMIT_WEBHOOK_MAX');
    return this.config.get('RATE_LIMIT_MAX');
  }

  /** Drops finished windows when the map grows past a sane ceiling. */
  private sweep(nowMs: number): void {
    const windowMs = this.config.get('RATE_LIMIT_WINDOW_SECONDS') * 1000;
    for (const [key, state] of this.buckets) {
      if (state.windowMs + windowMs <= nowMs) this.buckets.delete(key);
    }
  }
}

const bucketFor = (path: string): RateBucket | null => {
  // Probes must never be throttled by their own monitor.
  if (path === '/healthz' || path === '/readyz') return null;
  if (path.startsWith('/v1/auth/')) return 'auth';
  if (path.startsWith('/v1/webhooks/')) return 'webhook';
  return 'general';
};

/**
 * Global guard, after the JWT guard: authenticated requests are counted per
 * user, public ones per client address (the app trusts one proxy hop). A
 * refused request gets 429 and a Retry-After, in the same envelope as every
 * other error.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(private readonly limiter: RateLimiter) {}

  canActivate(ctx: ExecutionContext): boolean {
    if (ctx.getType() !== 'http') return true;
    const req = ctx.switchToHttp().getRequest<RequestWithUser>();
    const bucket = bucketFor((req as Request).path);
    if (!bucket) return true;
    const identity = req.user?.userId ?? req.ip ?? 'unknown';
    const { allowed, retryAfterSeconds } = this.limiter.check(bucket, identity);
    if (allowed) return true;
    throw new AppError(429, 'RATE_LIMITED', 'Too many requests. Wait a moment and try again.', { retryAfterSeconds }, { 'Retry-After': String(Math.max(1, retryAfterSeconds)) });
  }
}
