import { REQUIRED_DOCUMENTS } from '@njia/domain';
import request from 'supertest';
import { TestApp } from './app.js';
import { newId } from '../src/common/ids.js';
import { TokensService } from '../src/auth/tokens.service.js';

export interface Session {
  userId: string;
  accessToken: string;
  refreshToken: string;
  phone: string;
}

let phoneSeq = 0;
/** Unique Kenyan-looking numbers per test process. */
export const nextPhone = () => `07${String(10000000 + phoneSeq++).slice(0, 8)}`;

/** Signs up through the real OTP endpoints and returns a session. */
export async function signup(t: TestApp, role: 'passenger' | 'driver', phone = nextPhone()): Promise<Session> {
  const req = await t.http().post('/v1/auth/otp/request').send({ phone, role }).expect(202);
  const res = await t.http().post('/v1/auth/otp/verify').send({ phone, code: process.env.OTP_DEV_CODE, deviceId: 'dev-test-1' }).expect(200);
  void req;
  return { userId: res.body.user.id, accessToken: res.body.accessToken, refreshToken: res.body.refreshToken, phone };
}

export const bearer = (s: Session) => ({ Authorization: `Bearer ${s.accessToken}` });

export const auth = (s: Session) => (req: request.Test) => req.set(bearer(s));

/** A verified, online driver with valid documents, standing at lat/lng. */
export async function createDriver(
  t: TestApp,
  opts: { lat: number; lng: number; classes?: string[]; expiredDoc?: string; online?: boolean; phone?: string } = { lat: -1.2921, lng: 36.8219 },
): Promise<Session> {
  const s = await signup(t, 'driver', opts.phone ?? nextPhone());
  for (const type of REQUIRED_DOCUMENTS) {
    await t.http().post('/v1/driver/documents').set(bearer(s)).send({ type, expiresAt: type === opts.expiredDoc ? '2020-01-01T00:00:00.000Z' : '2030-01-01T00:00:00.000Z', storageKey: `docs/${s.userId}/${type}.jpg` }).expect(201);
  }
  if (opts.classes) await t.db.query('update drivers set vehicle_classes = $2 where user_id = $1', [s.userId, opts.classes]);
  const adminId = await ensureAdmin(t);
  await t.http().post(`/v1/admin/drivers/${s.userId}/verify`).set('Authorization', `Bearer ${adminId}`).expect(200);
  await t.drivers.ingestLocations(s.userId, [{ lat: opts.lat, lng: opts.lng, at: new Date().toISOString() }]);
  if (opts.online !== false) {
    await t.http().post('/v1/driver/availability').set(bearer(s)).send({ online: true }).expect(200);
  }
  return s;
}

/** A verified driver with valid documents who is offline and has never sent a location. */
export async function createVerifiedOfflineDriver(t: TestApp): Promise<Session> {
  const s = await signup(t, 'driver');
  for (const type of REQUIRED_DOCUMENTS) {
    await t.http().post('/v1/driver/documents').set(bearer(s)).send({ type, expiresAt: '2030-01-01T00:00:00.000Z', storageKey: `docs/${s.userId}/${type}.jpg` }).expect(201);
  }
  const adminId = await ensureAdmin(t);
  await t.http().post(`/v1/admin/drivers/${s.userId}/verify`).set('Authorization', `Bearer ${adminId}`).expect(200);
  return s;
}

/** There is no public admin sign-up; tests mint an admin directly. */
export async function ensureAdmin(t: TestApp): Promise<string> {
  const existing = await t.db.query<{ id: string }>("select id from users where role = 'admin' limit 1");
  let adminId = existing.rows[0]?.id;
  if (!adminId) {
    adminId = newId('user');
    await t.db.query("insert into users (id, phone, role) values ($1, $2, 'admin')", [adminId, nextPhone()]);
  }
  return t.app.get(TokensService).access(adminId, 'admin', undefined);
}

/** A quote for a passenger: home → a point ~N metres east. */
type Place = { lat: number; lng: number; name?: string };
export async function getQuote(t: TestApp, pax: Session, origin: Place = { lat: -1.2921, lng: 36.8219, name: 'Stage A' }, destination: Place = { lat: -1.2921, lng: 36.8619, name: 'Stage B' }) {
  const res = await t.http().post('/v1/quotes').set(bearer(pax)).send({ origin, destination, tripClass: 'tatu' }).expect(200);
  return res.body;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
