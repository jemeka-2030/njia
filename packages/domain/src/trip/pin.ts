import { createHash, randomInt } from 'node:crypto';

/** Pickup PIN: 4 digits, stored only as a salted hash, 3 attempts. */
export const PIN_LENGTH = 4;
export const MAX_PIN_ATTEMPTS = 3;

export function generatePin(rng: (max: number) => number = randomInt): string {
  return Array.from({ length: PIN_LENGTH }, () => String(rng(10))).join('');
}

/** Hash is bound to the trip so a PIN can't be replayed on another trip. */
export function hashPin(pin: string, tripId: string): string {
  return createHash('sha256').update(`njia:pin:${tripId}:${pin}`).digest('hex');
}
