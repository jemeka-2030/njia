'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ApiError, post, setTokens, setUser, type SessionUser } from '../../lib/api';

/**
 * Staff sign-in. Staff accounts are provisioned (there is no public staff
 * sign-up, by design); in development the fixed OTP code on the core's status
 * page works with any provisioned phone.
 */
export default function SignIn() {
  const router = useRouter();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [stage, setStage] = useState<'phone' | 'code'>('phone');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const request = async () => {
    setBusy(true);
    setError(null);
    try {
      await post('/v1/auth/otp/request', { phone, role: 'passenger' });
      setStage('code');
    } catch (e) {
      setError(e instanceof ApiError ? `${e.code}: ${e.message}` : 'The core is not answering.');
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await post<{ user: SessionUser; accessToken: string; refreshToken: string }>('/v1/auth/otp/verify', {
        phone,
        code,
        deviceId: 'njia-console',
        platform: 'web',
      });
      const role = res.user.role;
      if (role !== 'support' && role !== 'safety' && role !== 'admin' && role !== 'finance') {
        setError('This console is for staff accounts only.');
        return;
      }
      setTokens({ accessToken: res.accessToken, refreshToken: res.refreshToken });
      setUser(res.user);
      router.replace('/live');
    } catch (e) {
      setError(e instanceof ApiError ? `${e.code}: ${e.message}` : 'The core is not answering.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section style={{ maxWidth: '26rem', margin: '3rem auto 0' }}>
      <h1>
        Njia console
        <small>Operations: the live wall, the incident room, the desks.</small>
      </h1>
      <div className="ribbon" aria-hidden="true">
        <i />
      </div>
      <form className="panel" onSubmit={(e) => { e.preventDefault(); void (stage === 'phone' ? request() : verify()); }}>
        <label>
          Staff phone
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+254 700 000 001" inputMode="tel" required />
        </label>
        {stage === 'code' ? (
          <label>
            The 4-digit code
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="4747" inputMode="numeric" maxLength={4} required />
          </label>
        ) : null}
        {error ? <p className="error">{error}</p> : null}
        <div className="row">
          <button className="primary" type="submit" disabled={busy || (stage === 'phone' ? !phone : code.length !== 4)}>
            {busy ? 'Working…' : stage === 'phone' ? 'Send the code' : 'Sign in'}
          </button>
          {stage === 'code' ? (
            <button className="quiet" type="button" onClick={() => setStage('phone')} disabled={busy}>
              Use a different phone
            </button>
          ) : null}
        </div>
      </form>
      <p className="hint" style={{ marginTop: '1rem' }}>
        Staff accounts are provisioned, not registered. In development, <code>npm run seed</code> creates an admin at <code>+254700000001</code> and the fixed
        code is on the core&rsquo;s status page.
      </p>
    </section>
  );
}
