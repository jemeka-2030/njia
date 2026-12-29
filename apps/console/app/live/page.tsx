'use client';

import { useEffect, useState } from 'react';
import { getUser } from '../../lib/api';
import { usePoll } from '../../lib/use-poll';
import { clockOf, shortId, timeAgo } from '../../lib/money';

interface LiveTrip {
  id: string;
  status: string;
  trip_class: string;
  payment_state: string;
  pickup: { lat: number; lng: number; name?: string };
  destination: { lat: number; lng: number; name?: string };
  created_at: string;
  updated_at: string;
  passenger_phone: string;
  driver_id: string | null;
  plate: string | null;
  driver_lat: number | null;
  driver_lng: number | null;
  driver_location_at: string | null;
}

export default function LiveWall() {
  const [role, setRole] = useState<string | null>(null);
  useEffect(() => setRole(getUser()?.role ?? null), []);
  const { data, error, loading } = usePoll<{ count: number; trips: LiveTrip[] }>(role === null ? null : '/v1/admin/trips', 5000);

  return (
    <section>
      <h1>
        Live wall <small>{data ? `${data.count} trip${data.count === 1 ? '' : 's'} in flight` : loading ? 'loading…' : '—'}</small>
      </h1>
      <div className="ribbon" aria-hidden="true">
        <i style={{ width: '38%' }} />
      </div>
      {error ? <p className="error">{error}</p> : null}
      {data ? (
        <div className="table">
          <table>
            <thead>
              <tr>
                <th>Trip</th>
                <th>Status</th>
                <th>Passenger</th>
                <th>Driver</th>
                <th>Where</th>
                <th>Driver position</th>
                <th>Payment</th>
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              {data.trips.map((t) => (
                <tr key={t.id}>
                  <td>
                    <code>{shortId(t.id)}</code>
                  </td>
                  <td>
                    <span className={`chip${t.status === 'IN_PROGRESS' || t.status === 'DRIVER_EN_ROUTE' ? ' ok' : ''}`}>{t.status.replace(/_/g, ' ').toLowerCase()}</span>
                  </td>
                  <td>{t.passenger_phone}</td>
                  <td>
                    {t.driver_id ? (
                      <>
                        {shortId(t.driver_id)} {t.plate ? <code>{t.plate}</code> : null}
                      </>
                    ) : (
                      <span className="hint">searching…</span>
                    )}
                  </td>
                  <td className="hint">
                    {(t.pickup.name ?? `${t.pickup.lat.toFixed(3)}, ${t.pickup.lng.toFixed(3)}`)} → {t.destination.name ?? `${t.destination.lat.toFixed(3)}, ${t.destination.lng.toFixed(3)}`}
                  </td>
                  <td className="hint">
                    {t.driver_lat !== null ? `${t.driver_lat.toFixed(3)}, ${t.driver_lng?.toFixed(3)} · ${timeAgo(t.driver_location_at)}` : '—'}
                  </td>
                  <td>
                    <span className={`chip${t.payment_state === 'paid' ? ' ok' : ''}`}>{t.payment_state}</span>
                  </td>
                  <td className="hint" title={t.updated_at}>
                    {timeAgo(t.updated_at)} <span style={{ opacity: 0.6 }}>{clockOf(t.updated_at)}</span>
                  </td>
                </tr>
              ))}
              {data.trips.length === 0 ? (
                <tr>
                  <td colSpan={8} className="hint" style={{ textAlign: 'center', padding: '2rem' }}>
                    A quiet city. No trips in flight.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
