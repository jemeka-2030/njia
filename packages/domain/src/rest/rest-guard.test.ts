import { restStatus, ServiceSession, DEFAULT_REST_POLICY, HOUR_MS as H } from './rest-guard.js';

const h = (n: number) => Math.round(n * H);
const on = (from: number, to: number | null = null): ServiceSession => ({ onlineAtMs: h(from), offlineAtMs: to === null ? null : h(to) });

describe('rest guard — 8 hours on, 4 hours off', () => {
  it('allows a full shift under the limit', () => {
    const s = restStatus([on(0)], h(7));
    expect(s.continuousServiceMs).toBe(h(7));
    expect(s.remainingServiceMs).toBe(h(1));
    expect(s.canGoOnline).toBe(true);
    expect(s.lockedUntilMs).toBeNull();
    expect(s.shouldFinishSoon).toBe(false);
  });

  it('locks a driver who reaches eight continuous hours and keeps them locked while they stay online', () => {
    const atLimit = restStatus([on(0)], h(8));
    expect(atLimit.lockedUntilMs).toBe(h(12));
    expect(atLimit.canGoOnline).toBe(false);
    expect(atLimit.remainingServiceMs).toBe(0);
    // Overrunning does not shorten the rest: it is four hours from now.
    expect(restStatus([on(0)], h(8.5)).lockedUntilMs).toBe(h(12.5));
  });

  it('counts the rest from the moment the driver goes offline', () => {
    const s = restStatus([on(0, 8.2)], h(9));
    expect(s.lockedUntilMs).toBe(h(12.2));
    expect(s.canGoOnline).toBe(false);
    expect(restStatus([on(0, 8.2)], h(12.2)).canGoOnline).toBe(true);
    expect(restStatus([on(0, 8.2)], h(12.1)).lockedUntilMs).toBe(h(12.2));
  });

  it('clears the lock and starts fresh after the full rest', () => {
    const s = restStatus([on(0, 8.2), on(12.5, 13)], h(13));
    expect(s.canGoOnline).toBe(true);
    expect(s.violations).toBe(0);
    expect(s.continuousServiceMs).toBe(h(0.5));
  });

  it('warns to finish the current trip when the limit is near', () => {
    expect(restStatus([on(0)], h(7.5)).shouldFinishSoon).toBe(true);
    expect(restStatus([on(0)], h(7.4)).shouldFinishSoon).toBe(false);
    expect(restStatus([on(0, 7.8)], h(8)).shouldFinishSoon).toBe(false);
  });
});

describe('rest guard — breaks', () => {
  it('a short break does not reset the clock', () => {
    const s = restStatus([on(0, 5), on(5.2)], h(8));
    // 5 h + 2.8 h = 7.8 h continuous: not yet at 8 h.
    expect(s.continuousServiceMs).toBe(h(7.8));
    expect(s.canGoOnline).toBe(true);
    const later = restStatus([on(0, 5), on(5.2)], h(9));
    expect(later.canGoOnline).toBe(false);
    // Limit reached at 8 h of service: 5 h + 3 h into the second session = 8.2 h.
    expect(later.lockedUntilMs).toBe(h(13));
  });

  it('a break of the threshold length or more resets the clock', () => {
    const s = restStatus([on(0, 5), on(5.5, 12)], h(12));
    expect(s.continuousServiceMs).toBe(h(6.5));
    expect(s.canGoOnline).toBe(true);
  });

  it('a long break after hitting the limit clears the lock', () => {
    const s = restStatus([on(0, 8.5), on(13, 14)], h(14));
    expect(s.canGoOnline).toBe(true);
    expect(s.continuousServiceMs).toBe(H);
    expect(s.violations).toBe(0);
  });

  it('a long break shorter than the required rest does not clear the lock', () => {
    // Locked until 12.5 h; came back at 11 h after a 2.5 h break.
    const s = restStatus([on(0, 8.5), on(11, 11.5)], h(11.5));
    expect(s.canGoOnline).toBe(false);
    expect(s.violations).toBe(1);
  });

  it('resets after going offline for the threshold while unlocked', () => {
    // 24 minutes offline: not yet a reset. 36 minutes: reset.
    expect(restStatus([on(0, 4)], h(4.4)).continuousServiceMs).toBe(h(4));
    expect(restStatus([on(0, 4)], h(4.6)).continuousServiceMs).toBe(0);
  });
});

describe('rest guard — policy and input handling', () => {
  const custom = { maxContinuousServiceMs: h(4), requiredRestMs: h(2), breakResetsClockMs: h(0.25) };

  it('honours a different policy', () => {
    expect(restStatus([on(0)], h(4), custom).lockedUntilMs).toBe(h(6));
    expect(restStatus([on(0, 3), on(3.2, 5)], h(5), custom).canGoOnline).toBe(false);
    expect(restStatus([on(0, 3), on(3.3, 6)], h(6), custom).continuousServiceMs).toBe(h(2.7));
  });

  it('treats an empty timeline as rested and offline', () => {
    const s = restStatus([], h(0));
    expect(s).toMatchObject({ canGoOnline: true, continuousServiceMs: 0, online: false, violations: 0 });
  });

  it('sorts unsorted timelines and ignores time travelling', () => {
    // Two sessions separated by a four-hour gap: the clock reset, so only the second counts.
    const s = restStatus([on(5, 6), on(0, 1)], h(6));
    expect(s.continuousServiceMs).toBe(h(1));
    expect(s.violations).toBe(0);
  });

  it('the default policy is 8 h / 4 h / 30 min', () => {
    expect(DEFAULT_REST_POLICY).toEqual({ maxContinuousServiceMs: 8 * H, requiredRestMs: 4 * H, breakResetsClockMs: 30 * 60_000 });
  });
});
