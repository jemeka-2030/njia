/**
 * Rest guard — the Kenyan transport-network driver rest rule: at least four
 * consecutive hours offline after eight hours of continuous service within any
 * 24-hour period (2022 TNC Regulations; still in force during the transition
 * after [2026] KEHC 13383). Whether a short break resets the clock is a legal
 * question, so it is a policy parameter that counsel must confirm.
 */
export const HOUR_MS = 3_600_000;

export interface RestPolicy {
  maxContinuousServiceMs: number;
  requiredRestMs: number;
  /** Offline gaps shorter than this do NOT reset the continuous-service clock. */
  breakResetsClockMs: number;
}

export const DEFAULT_REST_POLICY: RestPolicy = {
  maxContinuousServiceMs: 8 * HOUR_MS,
  requiredRestMs: 4 * HOUR_MS,
  breakResetsClockMs: 30 * 60_000,
};

/** A period online. `offlineAtMs` null means still online. */
export interface ServiceSession {
  onlineAtMs: number;
  offlineAtMs: number | null;
}

export interface RestStatus {
  /** Continuous service accumulated in the current stretch. */
  continuousServiceMs: number;
  remainingServiceMs: number;
  /** Set when the driver has hit the limit and must rest; epoch ms or null. */
  lockedUntilMs: number | null;
  canGoOnline: boolean;
  /** Online with less than `horizonMs` of service left — "finish this trip, then rest". */
  shouldFinishSoon: boolean;
  /** Sessions that started while locked — a compliance audit flag. */
  violations: number;
  online: boolean;
}

const H = (hours: number) => Math.round(hours * HOUR_MS);

/**
 * Replays the driver's online/offline timeline.
 *
 * - Online time accumulates as "continuous service".
 * - Reaching the limit locks the driver for the required rest, counted from the
 *   later of "limit reached" and "went offline".
 * - A locked driver clears only after a gap of at least the required rest.
 * - An unlocked driver resets only after a gap of at least `breakResetsClockMs`.
 */
export function restStatus(sessions: ServiceSession[], nowMs: number, policy: RestPolicy = DEFAULT_REST_POLICY, horizonMs = 30 * 60_000): RestStatus {
  const sorted = [...sessions].sort((a, b) => a.onlineAtMs - b.onlineAtMs);
  let continuousMs = 0;
  let lockedUntil: number | null = null;
  let violations = 0;

  for (let i = 0; i < sorted.length; i++) {
    const s = sorted[i];
    if (lockedUntil !== null && s.onlineAtMs >= lockedUntil) {
      // The lock expired during the gap: rested, fresh start.
      lockedUntil = null;
      continuousMs = 0;
    }
    if (lockedUntil !== null) violations += 1;
    const end = s.offlineAtMs === null ? nowMs : s.offlineAtMs;
    const before = continuousMs;
    continuousMs += Math.max(0, end - s.onlineAtMs);
    if (lockedUntil === null && continuousMs >= policy.maxContinuousServiceMs) {
      const reachedAt = s.onlineAtMs + (policy.maxContinuousServiceMs - before);
      lockedUntil = Math.max(reachedAt, end) + policy.requiredRestMs;
    }
    if (s.offlineAtMs !== null && lockedUntil === null) {
      const next = sorted[i + 1];
      const gapMs = (next === undefined ? nowMs : next.onlineAtMs) - s.offlineAtMs;
      if (gapMs >= policy.breakResetsClockMs) continuousMs = 0;
    }
  }

  const online = sorted.length > 0 && sorted[sorted.length - 1].offlineAtMs === null;
  if (lockedUntil !== null && !online && nowMs >= lockedUntil) {
    lockedUntil = null;
    continuousMs = 0;
  }
  return {
    continuousServiceMs: continuousMs,
    remainingServiceMs: Math.max(0, policy.maxContinuousServiceMs - continuousMs),
    lockedUntilMs: lockedUntil,
    canGoOnline: lockedUntil === null,
    shouldFinishSoon: online && lockedUntil === null && continuousMs + horizonMs >= policy.maxContinuousServiceMs,
    violations,
    online,
  };
}

export const hours = H;
