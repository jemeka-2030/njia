import {
  DRIVER_RATING_TAGS,
  MAX_STARS,
  PASSENGER_RATING_TAGS,
  QUALITY_PRIOR,
  RatingError,
  isRatingTag,
  qualityFromRatings,
  validateComment,
  validateStars,
  validateTags,
} from './rating.js';

describe('rating vocabulary', () => {
  it('accepts only whole stars 1–5', () => {
    for (const ok of [1, 3, 5]) expect(validateStars(ok)).toBe(ok);
    for (const bad of [0, 6, 3.5, Number.NaN, -1]) expect(() => validateStars(bad)).toThrow(RatingError);
  });

  it('knows its tags and keeps the two vocabularies apart', () => {
    expect(isRatingTag('safe_driving')).toBe(true);
    expect(isRatingTag('on_time', PASSENGER_RATING_TAGS)).toBe(true);
    expect(isRatingTag('on_time')).toBe(false); // a rider tag is not a driver tag
    expect(isRatingTag('friendly!')).toBe(false);
    expect(DRIVER_RATING_TAGS).not.toContain('on_time');
  });

  it('validates a tag list and refuses unknown or duplicated tags', () => {
    expect(validateTags(['safe_driving', 'polite'])).toEqual(['safe_driving', 'polite']);
    expect(validateTags(undefined)).toEqual([]);
    expect(() => validateTags('safe_driving')).toThrow(RatingError);
    expect(() => validateTags(['safe_driving', 'safe_driving'])).toThrow(/twice/);
    expect(() => validateTags(['safe_driving', 'wink_wink'])).toThrow(/unknown tag/);
  });

  it('trims comments and refuses essays', () => {
    expect(validateComment('  great ride  ')).toBe('great ride');
    expect(validateComment('   ')).toBeNull();
    expect(validateComment(null)).toBeNull();
    expect(() => validateComment('x'.repeat(501))).toThrow(RatingError);
    expect(() => validateComment(42)).toThrow(RatingError);
  });
});

describe('quality from ratings', () => {
  it('is the neutral prior with no history', () => {
    expect(qualityFromRatings(null, 0)).toBe(QUALITY_PRIOR);
    expect(qualityFromRatings(Number.NaN, 3)).toBe(QUALITY_PRIOR);
  });

  it('shrinks small samples toward the prior instead of trusting them', () => {
    // One 5★ ride must not read as a perfect driver.
    expect(qualityFromRatings(5, 1)).toBeLessThan(1);
    expect(qualityFromRatings(5, 1)).toBeGreaterThan(QUALITY_PRIOR);
    // One 1★ ride must not read as a terrible one.
    expect(qualityFromRatings(1, 1)).toBeGreaterThan(0);
    expect(qualityFromRatings(1, 1)).toBeLessThan(QUALITY_PRIOR);
  });

  it('converges to the observed average as history grows', () => {
    const shallow = qualityFromRatings(4.5, 2);
    const deep = qualityFromRatings(4.5, 200);
    expect(deep).toBeGreaterThan(shallow);
    expect(deep).toBeCloseTo(0.9, 2);
    expect(qualityFromRatings(5, 200)).toBeCloseTo(1, 2);
    // The prior never fully vanishes: 1★ across 200 rides reads as 0.21,
    // not 0.2 — a driver is never scored to zero by the blend.
    expect(qualityFromRatings(1, 200)).toBeCloseTo(0.21, 2);
  });

  it('never leaves 0..1 whatever it is fed', () => {
    expect(qualityFromRatings(99, 10)).toBeLessThanOrEqual(1);
    expect(qualityFromRatings(-5, 10)).toBeGreaterThanOrEqual(0);
    expect(qualityFromRatings(4, -7)).toBe(QUALITY_PRIOR);
    expect(MAX_STARS).toBe(5);
  });
});
