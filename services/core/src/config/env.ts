import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /** 0 = ephemeral port (tests). */
  PORT: z.coerce.number().int().min(0).default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(30 * 86400),
  OTP_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  /** Fixed code accepted outside production only. Never set in production. */
  OTP_DEV_CODE: z.string().regex(/^\d{4}$/).optional(),
  SMS_PROVIDER: z.enum(['console']).default('console'),
  PAYMENT_PROVIDER: z.enum(['mock']).default('mock'),
  PAYMENT_WEBHOOK_SECRET: z.string().min(16, 'PAYMENT_WEBHOOK_SECRET must be at least 16 characters'),
  MAP_PROVIDER: z.enum(['mock']).default('mock'),
  DISPATCH_TICK_MS: z.coerce.number().int().positive().default(500),
  DISPATCH_TTL_MS: z.coerce.number().int().positive().default(12_000),
  DISPATCH_RADIUS_METERS: z.coerce.number().int().positive().default(6000),
  DISPATCH_MAX_CANDIDATES: z.coerce.number().int().positive().default(20),
  LOCATION_STALE_MS: z.coerce.number().int().positive().default(60_000),
  /** In-process request rate limiting. One window for all buckets. */
  RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(600),
  RATE_LIMIT_AUTH_MAX: z.coerce.number().int().positive().default(30),
  RATE_LIMIT_WEBHOOK_MAX: z.coerce.number().int().positive().default(600),
  /** First-response target for a safety incident, in seconds. */
  INCIDENT_SLA_SECONDS: z.coerce.number().int().positive().default(60),
  /** The controlled pilot's scope. 'off' serves all of Nairobi; 'zones'
   *  geofences quotes — origin AND destination must sit inside a seeded zone. */
  SERVICE_AREA_MODE: z.enum(['off', 'zones']).default('off'),
  /** 'open' lets any phone register; 'code' means invite-only passengers. */
  PILOT_INVITE_MODE: z.enum(['open', 'code']).default('open'),
  PILOT_INVITE_CODES: z.string().default(''),
  MIGRATE_ON_START: z.enum(['true', 'false']).default('false'),
  LOG_LEVEL: z.string().default('log'),
});

export type Env = z.infer<typeof schema>;
export type EnvKey = keyof Env;

/** Reads and validates the environment once. Fails fast with a clear message. */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Invalid configuration:\n${parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`);
  }
  return parsed.data;
}

export class ConfigService {
  private readonly env: Env;
  constructor(source?: Record<string, string | undefined>) {
    this.env = loadEnv(source ?? process.env);
  }
  get<K extends EnvKey>(key: K): Env[K] {
    return this.env[key];
  }
  get isProduction(): boolean {
    return this.env.NODE_ENV === 'production';
  }
}
