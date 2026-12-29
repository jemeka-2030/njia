'use client';

import { useEffect, useState } from 'react';
import { ApiError, getUser, post } from '../../lib/api';
import { usePoll } from '../../lib/use-poll';
import { timeAgo } from '../../lib/money';

interface DriverRow {
  user_id: string;
  phone: string;
  status: string;
  online: boolean;
  active_trip_id: string | null;
  plate: string | null;
  vehicle_model: string | null;
  vehicle_classes: string[];
  lat: number | null;
  lng: number | null;
  location_at: string | null;
  rest_locked_until: string | null;
  updated_at: string;
  pending_documents: number;
}

export default function DriverDesk() {
  const [role, setRole] = useState<string | null>(null);
  useEffect(() => setRole(getUser()?.role ?? null), []);
  const maySee = role === 'support' || role === 'admin';
  const mayVerify = role === 'admin';
  const { data, error, reload } = usePoll<{ count: number; drivers: DriverRow[] }>(maySee ? '/v1/admin/drivers' : null, 5000);

  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const verify = async (driverId: string) => {
    setBusy(driverId);
    setActionError(null);
    try {
      await post(`/v1/admin/drivers/${driverId}/verify`, {});
      reload();
    } catch (e) {
      setActionError(e instanceof ApiError ? `${e.code}: ${e.message}` : 'The core is not answering.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <section>
      <h1>
        Driver desk <small>{data ? `${data.count} driver${data.count === 1 ? '' : 's'}, pending verification on top` : 'loading…'}</small>
      </h1>
      <div className="ribbon" aria-hidden="true">
        <i style={{ width: '62%' }} />
      </div>
      {error ? <p className="error">{error}</p> : null}
      {actionError ? <p className="error">{actionError}</p> : null}
      {data ? (
        <div className="table">
          <table>
            <thead>
              <tr>
                <th>Driver</th>
                <th>Status</th>
                <th>Online</th>
                <th>Vehicle</th>
                <th>Classes</th>
                <th>Position</th>
                <th>Documents</th>
                <th>Updated</th>
                {mayVerify ? <th /> : null}
              </tr>
            </thead>
            <tbody>
              {data.drivers.map((d) => (
                <tr key={d.user_id}>
                  <td>
                    <code>{d.user_id.slice(5, 15)}…</code>
                    <div className="hint">{d.phone}</div>
                  </td>
                  <td>
                    <span className={`chip${d.status === 'verified' ? ' ok' : d.status === 'pending' ? ' warn' : ' alarm'}`}>{d.status}</span>
                    {d.rest_locked_until ? <div className="hint">rest until {timeAgo(d.rest_locked_until)}</div> : null}
                  </td>
                  <td>{d.online ? 'yes' : 'no'}</td>
                  <td>
                    {d.plate ? <code>{d.plate}</code> : <span className="hint">—</span>}
                    {d.vehicle_model ? <div className="hint">{d.vehicle_model}</div> : null}
                  </td>
                  <td className="hint">{d.vehicle_classes.join(', ')}</td>
                  <td className="hint">{d.lat !== null ? `${d.lat.toFixed(3)}, ${d.lng?.toFixed(3)} · ${timeAgo(d.location_at)}` : 'never seen'}</td>
                  <td>
                    {d.pending_documents > 0 ? <span className="chip warn">{d.pending_documents} pending</span> : <span className="hint">all in</span>}
                  </td>
                  <td className="hint">{timeAgo(d.updated_at)}</td>
                  {mayVerify ? (
                    <td>
                      {d.status !== 'verified' && d.status !== 'deactivated' ? (
                        <button className="primary" disabled={busy !== null} onClick={() => void verify(d.user_id)}>
                          {busy === d.user_id ? 'Verifying…' : 'Verify'}
                        </button>
                      ) : null}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
