import { DEFAULT_WEIGHTS, Candidate, RankedCandidate, rankCandidates, validateWeights } from './ranking.js';

const c = (over: Partial<Candidate>): Candidate => ({ driverId: 'd', pickupEtaSeconds: 300, idleSeconds: 120, acceptanceRate01: 0.9, quality01: 0.8, distanceMeters: 2000, ...over });

describe('rankCandidates — the fair queue', () => {
  it('prefers the closest driver by default', () => {
    const r = rankCandidates([c({ driverId: 'far', pickupEtaSeconds: 900 }), c({ driverId: 'near', pickupEtaSeconds: 120 })]);
    expect(r.map((x) => x.driverId)).toEqual(['near', 'far']);
    expect(r[0].reasons[0]).toBe('closest');
    expect(r[0].parts.eta).toBe(1);
    expect(r[1].parts.eta).toBe(0); // the slowest driver in the batch scores 0 on ETA
  });

  it('lets a long wait overtake a slightly closer driver', () => {
    const weights = { eta: 0.3, idle: 0.5, acceptance: 0.1, quality: 0.1 };
    const r = rankCandidates(
      [c({ driverId: 'fresh', pickupEtaSeconds: 240, idleSeconds: 60 }), c({ driverId: 'waiting', pickupEtaSeconds: 420, idleSeconds: 1800 })],
      weights,
    );
    expect(r[0].driverId).toBe('waiting');
    expect(r[0].reasons[0]).toBe('waited_longest');
  });

  it('rewards acceptance history and quality tags', () => {
    const r = rankCandidates([
      c({ driverId: 'reliable', acceptanceRate01: 1, quality01: 1 }),
      c({ driverId: 'chaotic', acceptanceRate01: 0.2, quality01: 0.5 }),
    ]);
    expect(r[0].driverId).toBe('reliable');
    expect(r[0].reasons).toEqual(expect.arrayContaining(['closest', 'high_acceptance', 'quality_tags']));
    expect(r[0].score).toBeGreaterThan(r[1].score);
  });

  it('is deterministic: ties break on longest wait then id', () => {
    const a = c({ driverId: 'b', idleSeconds: 600 });
    const b = c({ driverId: 'a', idleSeconds: 600 });
    const first = rankCandidates([a, b]).map((x) => x.driverId);
    const again = rankCandidates([b, a]).map((x) => x.driverId);
    expect(first).toEqual(['a', 'b']);
    expect(again).toEqual(first);
    const waited = rankCandidates([c({ driverId: 'x', idleSeconds: 100 }), c({ driverId: 'y', idleSeconds: 3000 })]);
    expect(waited[0].driverId).toBe('y');
  });

  it('gives everyone a perfect ETA score when all are equally close', () => {
    const r = rankCandidates([c({ driverId: 'a' }), c({ driverId: 'b' })]);
    expect(r.every((x) => x.parts.eta === 1)).toBe(true);
    expect(new Set(r.map((x) => x.score)).size).toBe(1);
  });

  it('handles an empty batch', () => {
    expect(rankCandidates([])).toEqual([]);
  });

  it('clamps out-of-range inputs instead of producing nonsense scores', () => {
    const r: RankedCandidate = rankCandidates([c({ acceptanceRate01: 7, quality01: -3, idleSeconds: -50 })])[0];
    expect(r.parts.acceptance).toBe(1);
    expect(r.parts.quality).toBe(0);
    expect(r.parts.idle).toBe(0);
    expect(r.score).toBeGreaterThanOrEqual(0);
    expect(r.score).toBeLessThanOrEqual(1);
  });

  it('rejects weights that do not sum to one or are negative', () => {
    expect(() => validateWeights({ eta: 0.6, idle: 0.2, acceptance: 0.15, quality: 0.15 })).toThrow(/sum to 1/);
    expect(() => validateWeights({ eta: -0.5, idle: 1.2, acceptance: 0.15, quality: 0.15 })).toThrow(/non-negative/);
    expect(validateWeights(DEFAULT_WEIGHTS)).toBe(DEFAULT_WEIGHTS);
  });
});
