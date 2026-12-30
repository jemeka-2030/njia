import { testDbInfo, testDbUrl } from './db.js';

/** Sets a complete, safe-for-test environment before the app is created. */
export function applyTestEnv(over: Partial<Record<string, string>> = {}): Record<string, string> {
  const env: Record<string, string> = {
    NODE_ENV: 'test',
    DATABASE_URL: testDbUrl(),
    JWT_SECRET: 'test-secret-test-secret-test-secret-0123',
    ACCESS_TOKEN_TTL_SECONDS: '900',
    REFRESH_TOKEN_TTL_SECONDS: '2592000',
    OTP_TTL_SECONDS: '300',
    OTP_MAX_ATTEMPTS: '5',
    OTP_DEV_CODE: '4747',
    PAYMENT_WEBHOOK_SECRET: 'wh-test-secret-wh-test-secret',
    PAYMENT_PROVIDER: 'mock',
    MAP_PROVIDER: 'mock',
    DISPATCH_TICK_MS: '1000000',
    DISPATCH_TTL_MS: '12000',
    RATE_LIMIT_WINDOW_SECONDS: '60',
    RATE_LIMIT_MAX: '100000',
    RATE_LIMIT_AUTH_MAX: '100000',
    RATE_LIMIT_WEBHOOK_MAX: '100000',
    MIGRATE_ON_START: 'true',
    SERVICE_AREA_MODE: 'off',
    PILOT_INVITE_MODE: 'open',
    PILOT_INVITE_CODES: '',
    PORT: '0',
    ...over,
  };
  for (const [k, v] of Object.entries(env)) process.env[k] = v;
  void testDbInfo();
  return env;
}
