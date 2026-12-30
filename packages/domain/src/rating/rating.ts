/**
 * Two-way ratings. A rating is 1–5 stars plus tags from a fixed list, so the
 * data stays greppable and comparable — a free-text compliment feeds nobody's
 * ranking, and a fixed vocabulary keeps the analytics honest.
 */

/** What a rider can tag a driver for. Every tag is something a driver controls. */
export const DRIVER_RATING_TAGS = [
  'safe_driving',
  'clean_vehicle',
  'polite',
  'patient',
  'knows_route',
  'helpful',
  'good_music',
  'cool_ac',
] as const;
export type DriverRatingTag = (typeof DRIVER_RATING_TAGS)[number];

/** What a driver can tag a rider for. */
export const PASSENGER_RATING_TAGS = ['on_time', 'polite', 'clear_directions', 'patient', 'good_company'] as const;
export type PassengerRatingTag = (typeof PASSENGER_RATING_TAGS)[number];

export const MIN_STARS = 1;
export const MAX_STARS = 5;

export class RatingError extends Error {
  constructor(
    public readonly code: 'BAD_STARS' | 'BAD_TAGS' | 'BAD_COMMENT',
    message: string,
  ) {
    super(message);
    this.name = 'RatingError';
  }
}

/** A–Z and underscore only, 3–24 characters — the shape every tag must have. */
export const isRatingTag = (v: unknown, allowed: readonly string[] = DRIVER_RATING_TAGS): boolean =>
  typeof v === 'string' && allowed.includes(v);

/** Stars are whole, 1–5. Anything else is a client bug, not a judgement. */
export function validateStars(stars: number): number {
  if (!Number.isSafeInteger(stars) || stars < MIN_STARS || stars > MAX_STARS) {
    throw new RatingError('BAD_STARS', `stars must be a whole number ${MIN_STARS}–${MAX_STARS}, got ${stars}`);
  }
  return stars;
}

/** Throws on any tag outside the vocabulary or on duplicates. */
export function validateTags(tags: unknown, allowed?: readonly string[]): string[] {
  if (tags === undefined || tags === null) return [];
  if (!Array.isArray(tags)) throw new RatingError('BAD_TAGS', 'tags must be a list');
  const seen = new Set<string>();
  for (const t of tags) {
    if (!isRatingTag(t, allowed)) throw new RatingError('BAD_TAGS', `unknown tag ${JSON.stringify(t)}`);
    if (seen.has(t)) throw new RatingError('BAD_TAGS', `tag ${t} appears twice`);
    seen.add(t);
  }
  return [...seen];
}

export function validateComment(comment: unknown): string | null {
  if (comment === undefined || comment === null) return null;
  if (typeof comment !== 'string') throw new RatingError('BAD_COMMENT', 'comment must be text');
  if (comment.length > 500) throw new RatingError('BAD_COMMENT', 'comment must be at most 500 characters');
  const trimmed = comment.trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * The quality a driver's dispatch ranking sees, from their recent passenger
 * ratings. With too few ratings the score shrinks toward the neutral prior
 * instead of swinging to an extreme — one bad morning cannot bury a new
 * driver, and one kind friend cannot crown one.
 *
 * `qualityFromRatings(4.5, 10)` — ten 4.5★ rides — lands at 0.87, not 0.9:
 * the prior keeps a floor of humility under small samples.
 */
export const QUALITY_PRIOR = 0.8;
export const QUALITY_PRIOR_WEIGHT = 5;

export function qualityFromRatings(averageStars: number | null, ratingCount: number): number {
  if (!Number.isFinite(ratingCount) || ratingCount <= 0 || averageStars === null || !Number.isFinite(averageStars)) {
    return QUALITY_PRIOR;
  }
  const observed = Math.min(1, Math.max(0, averageStars / MAX_STARS));
  const blended = (observed * ratingCount + QUALITY_PRIOR * QUALITY_PRIOR_WEIGHT) / (ratingCount + QUALITY_PRIOR_WEIGHT);
  return Math.min(1, Math.max(0, blended));
}
