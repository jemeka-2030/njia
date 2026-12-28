/**
 * "Line-up" — the fair queue. The ranking is deliberately simple, published to
 * drivers in plain words, and configurable. A driver can always see why they
 * were offered a trip.
 */
export interface Candidate {
  driverId: string;
  /** Road ETA to the pickup, seconds. */
  pickupEtaSeconds: number;
  /** Seconds since the driver's last completed trip or since going online, whichever is shorter. */
  idleSeconds: number;
  /** Offers accepted over the trailing window, 0..1. */
  acceptanceRate01: number;
  /** Quality from passenger tags over the trailing window, 0..1. */
  quality01: number;
  distanceMeters: number;
}

export interface RankingWeights {
  eta: number;
  idle: number;
  acceptance: number;
  quality: number;
}

export const DEFAULT_WEIGHTS: RankingWeights = { eta: 0.5, idle: 0.2, acceptance: 0.15, quality: 0.15 };

/** Idle time saturates at 30 minutes; beyond that waiting longer earns nothing extra. */
export const IDLE_SATURATION_SECONDS = 1800;

export type RankReason = 'closest' | 'waited_longest' | 'high_acceptance' | 'quality_tags';

export interface RankedCandidate extends Candidate {
  score: number;
  /** Human-readable reasons, strongest first — shown on the driver's offer card. */
  reasons: RankReason[];
  parts: { eta: number; idle: number; acceptance: number; quality: number };
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export function validateWeights(w: RankingWeights): RankingWeights {
  if (Object.values(w).some((v) => !Number.isFinite(v) || v < 0)) throw new Error('weights must be finite and non-negative');
  const sum = w.eta + w.idle + w.acceptance + w.quality;
  if (Math.abs(sum - 1) > 1e-6) throw new Error(`weights must sum to 1, got ${sum}`);
  return w;
}

/**
 * Scores and orders candidates. ETA is relative to the best candidate among
 * the batch, so score means "how much worse than the closest driver".
 */
export function rankCandidates(candidates: Candidate[], weights: RankingWeights = DEFAULT_WEIGHTS): RankedCandidate[] {
  validateWeights(weights);
  const bestEta = candidates.length ? Math.min(...candidates.map((c) => c.pickupEtaSeconds)) : 0;
  const worstEta = candidates.length ? Math.max(...candidates.map((c) => c.pickupEtaSeconds)) : 0;
  const spread = worstEta - bestEta;
  const ranked = candidates.map((c) => {
    const eta = spread === 0 ? 1 : clamp01(1 - (c.pickupEtaSeconds - bestEta) / spread);
    const idle = clamp01(c.idleSeconds / IDLE_SATURATION_SECONDS);
    const acceptance = clamp01(c.acceptanceRate01);
    const quality = clamp01(c.quality01);
    const parts = { eta, idle, acceptance, quality };
    const score = weights.eta * eta + weights.idle * idle + weights.acceptance * acceptance + weights.quality * quality;
    const reasons: RankReason[] = ([
      ['closest', eta] as const,
      ['waited_longest', idle] as const,
      ['high_acceptance', acceptance] as const,
      ['quality_tags', quality] as const,
    ])
      .filter(([, v]) => v >= 0.6)
      .sort((a, b) => b[1] - a[1])
      .map(([r]) => r);
    return { ...c, score, reasons, parts };
  });
  // Deterministic order: score, then longest wait, then id.
  return ranked.sort((a, b) => b.score - a.score || b.idleSeconds - a.idleSeconds || (a.driverId < b.driverId ? -1 : 1));
}
