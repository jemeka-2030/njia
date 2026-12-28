import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { ConfigService } from '../config/env.js';
import { DB } from '../db/db.js';
import type { Db } from '../db/db.js';

import { badRequest, unauthorized } from '../common/errors.js';
import { sha256 } from '../common/jwt.js';
import { Role } from '../common/auth.decorators.js';
import { newId } from '../common/ids.js';

interface UserRow {
  id: string;
  phone: string;
  role: Role;
  status: string;
}

export interface AuthenticatedUser {
  id: string;
  phone: string;
  role: Role;
}

const OTP_RATE_LIMIT_PER_MINUTE = 5;

/** Phone OTP sign-in. Codes are stored hashed, expire, and have an attempt limit. */
@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly config: ConfigService,
  ) {}

  async request(phone: string, role: Role): Promise<{ expiresInSeconds: number; retryAfterSeconds: number }> {
    const recent = await this.db.query<{ n: string }>('select count(*)::text as n from otp_codes c join users u on u.id = c.user_id where u.phone = $1 and c.created_at > now() - interval \'1 minute\'', [phone]);
    if (Number(recent.rows[0]?.n ?? 0) >= OTP_RATE_LIMIT_PER_MINUTE) throw badRequest('OTP_RATE_LIMITED', 'Too many codes requested. Wait a minute and try again.');
    const user = await this.findOrCreateUser(phone, role);
    const devCode = this.config.isProduction ? undefined : this.config.get('OTP_DEV_CODE');
    const code = devCode ?? Array.from({ length: 4 }, () => String(randomInt(10))).join('');
    await this.db.query('insert into otp_codes (id, user_id, code_hash, expires_at) values ($1, $2, $3, now() + $4 * interval \'1 second\')', [
      newId('otp'),
      user.id,
      sha256(`${user.id}:${code}`),
      this.config.get('OTP_TTL_SECONDS'),
    ]);
    this.sendSms(phone, `Njia: your code is ${code}. Never share it.`);
    return { expiresInSeconds: this.config.get('OTP_TTL_SECONDS'), retryAfterSeconds: 30 };
  }

  async verify(phone: string, code: string): Promise<AuthenticatedUser> {
    const user = await this.findUser(phone);
    if (!user) throw unauthorized('BAD_CODE', 'That code is not right.');
    return this.db.tx(async (q) => {
      const res = await q<{ id: string; code_hash: string; attempts: number; consumed_at: Date | null; expires_at: Date }>(
        'select id, code_hash, attempts, consumed_at, expires_at from otp_codes where user_id = $1 and consumed_at is null order by created_at desc limit 1 for update',
        [user.id],
      );
      const row = res.rows[0];
      const maxAttempts = this.config.get('OTP_MAX_ATTEMPTS');
      if (!row || new Date(row.expires_at).getTime() <= Date.now()) throw unauthorized('CODE_EXPIRED', 'That code has expired. Request a new one.');
      if (row.attempts >= maxAttempts) throw unauthorized('TOO_MANY_ATTEMPTS', 'Too many wrong codes. Request a new one.');
      if (row.code_hash !== sha256(`${user.id}:${code}`)) {
        await q('update otp_codes set attempts = attempts + 1 where id = $1', [row.id]);
        throw unauthorized('BAD_CODE', 'That code is not right.');
      }
      await q('update otp_codes set consumed_at = now() where id = $1', [row.id]);
      return { id: user.id, phone: user.phone, role: user.role };
    });
  }

  private async findUser(phone: string): Promise<UserRow | null> {
    const res = await this.db.query<UserRow>('select id, phone, role, status from users where phone = $1', [phone]);
    const user = res.rows[0];
    if (user && user.status !== 'active') throw unauthorized('ACCOUNT_UNAVAILABLE', 'This account is not available. Contact support.');
    return user ?? null;
  }

  private async findOrCreateUser(phone: string, role: Role): Promise<UserRow> {
    const id = newId('user');
    await this.db.query("insert into users (id, phone, role) values ($1, $2, $3) on conflict (phone) do nothing", [id, phone, role]);
    const user = (await this.findUser(phone))!;
    if (role === 'driver') {
      await this.db.query("insert into drivers (user_id) values ($1) on conflict (user_id) do nothing", [user.id]);
    }
    return user;
  }

  /** The only SMS transport at this phase is the console; a real provider is a Phase 4 adapter. */
  private sendSms(phone: string, text: string): void {
    this.logger.log(`[console-sms] to ${phone}: ${text}`);
  }
}
