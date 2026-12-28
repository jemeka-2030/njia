import { Inject, Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { ConfigService } from '../config/env.js';
import { DB } from '../db/db.js';
import type { Db, Tx } from '../db/db.js';

import { unauthorized } from '../common/errors.js';
import { sha256, signJwt } from '../common/jwt.js';
import { Role } from '../common/auth.decorators.js';
import { newId } from '../common/ids.js';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
}

type Redeemed = { ok: true; userId: string; role: Role; deviceId: string | null; family: string } | { ok: false; code: string; message: string };

interface RefreshRow {
  id: string;
  family: string;
  user_id: string;
  revoked_at: Date | null;
}

/** Issues access tokens and rotating refresh tokens with reuse detection. */
@Injectable()
export class TokensService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly config: ConfigService,
  ) {}

  access(userId: string, role: Role, deviceId: string | undefined, nowMs = Date.now()): string {
    return signJwt({ sub: userId, role, typ: 'access', jti: newId('j'), device_id: deviceId }, nowMs, this.config.get('ACCESS_TOKEN_TTL_SECONDS'), this.config.get('JWT_SECRET'));
  }

  async issue(userId: string, role: Role, deviceId: string | undefined, family?: string): Promise<TokenPair> {
    const refreshToken = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + this.config.get('REFRESH_TOKEN_TTL_SECONDS') * 1000);
    await this.db.query('insert into refresh_tokens (id, user_id, family, token_hash, device_id, expires_at) values ($1, $2, $3, $4, $5, $6)', [
      newId('rt'),
      userId,
      family ?? newId('fam'),
      sha256(refreshToken),
      deviceId,
      expiresAt,
    ]);
    return { accessToken: this.access(userId, role, deviceId), refreshToken, expiresInSeconds: this.config.get('ACCESS_TOKEN_TTL_SECONDS') };
  }

  /** Refresh-token rotation. Presenting a revoked token means theft: the whole family is revoked. */
  async rotate(refreshToken: string): Promise<TokenPair> {
    const outcome = await this.db.tx(async (q) => this.redeem(q, refreshToken));
    if ('code' in outcome) throw unauthorized(outcome.code, outcome.message);
    return this.issue(outcome.userId, outcome.role, outcome.deviceId ?? undefined, outcome.family);
  }

  /**
   * Redeems a refresh token inside a transaction. Revocation writes must
   * commit, so failures are returned (and thrown by the caller after commit)
   * rather than thrown through the transaction.
   */
  async redeem(q: Tx, refreshToken: string): Promise<Redeemed> {
    const hash = sha256(refreshToken);
    const res = await q<RefreshRow & { role: string; device_id: string | null; expires_at: Date }>(
      'select r.id, r.family, r.user_id, r.revoked_at, r.device_id, r.expires_at, u.role from refresh_tokens r join users u on u.id = r.user_id where r.token_hash = $1 for update of r',
      [hash],
    );
    const row = res.rows[0];
    if (!row || new Date(row.expires_at).getTime() <= Date.now()) return { ok: false, code: 'INVALID_REFRESH', message: 'Please sign in again.' };
    if (row.revoked_at !== null) {
      // Reuse of a rotated token: assume theft and revoke everything in the family.
      await q('update refresh_tokens set revoked_at = now() where family = $1 and revoked_at is null', [row.family]);
      return { ok: false, code: 'REFRESH_REUSE', message: 'This session was revoked for security reasons. Please sign in again.' };
    }
    await q('update refresh_tokens set revoked_at = now() where id = $1', [row.id]);
    return { ok: true, userId: row.user_id, role: row.role as Role, deviceId: row.device_id, family: row.family };
  }

  async logout(refreshToken: string): Promise<void> {
    await this.db.query('update refresh_tokens set revoked_at = now() where token_hash = $1 and revoked_at is null', [sha256(refreshToken)]);
  }
}
