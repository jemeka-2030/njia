'use client';

import { useEffect, useMemo, useState } from 'react';
import { ApiError, get, getUser, post, type SessionUser } from '../../lib/api';
import { usePoll } from '../../lib/use-poll';
import { clockOf, timeAgo } from '../../lib/money';

interface Snapshot {
  trip: { id: string; status: string; tripClass: string; pickup: { lat: number; lng: number; name?: string }; destination: { lat: number; lng: number; name?: string }; paymentMethod: string };
  passenger: { id: string; phone: string | null };
  driver: { id: string; phone: string | null; plate: string | null; vehicleModel: string | null; lastLocation: { lat: number; lng: number; at: string } | null } | null;
}

interface Incident {
  incidentId: string;
  tripId: string;
  status: 'open' | 'acknowledged' | 'resolved';
  trigger: string;
  snapshot: Snapshot;
  openedAt: string;
  firstResponseAt: string | null;
  acknowledgedBy: string | null;
  resolvedAt: string | null;
  resolutionCode: string | null;
  notes: string | null;
  slaSeconds: number;
  slaBreached: boolean;
  escalatedAt: string | null;
  escalationLevel: number | null;
  escalationTo: string | null;
  ntsaReportable: boolean;
  ntsaExportedAt: string | null;
}

const RESOLUTION_CODES = ['RESOLVED_SAFELY', 'FALSE_ALARM', 'ESCALATED_EMERGENCY', 'PASSENGER_UNREACHABLE', 'DRIVER_UNREACHABLE'] as const;

/** A clock that ticks every second, so the SLA ages in front of the operator. */
function useTickerHz1(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function SlaClock({ incident, now }: { incident: Incident; now: number }) {
  const secondsOpen = Math.max(0, Math.floor((now - Date.parse(incident.openedAt)) / 1000));
  const left = incident.slaSeconds - secondsOpen;
  if (incident.status !== 'open') return <span className="chip ok">first response {timeAgo(incident.firstResponseAt)}</span>;
  return (
    <span className={`sla${left <= 0 ? ' breached' : left <= Math.ceil(incident.slaSeconds / 3) ? ' close' : ''}`}>
      {left <= 0 ? `${-left}s over` : `${left}s left`}
    </span>
  );
}

export default function IncidentRoom() {
  const [user, setUser] = useState<SessionUser | null>(null);
  useEffect(() => setUser(getUser()), []);
  const mayWork = user !== null && ['support', 'safety', 'admin'].includes(user.role);
  const { data, error, reload } = usePoll<{ slaSeconds: number; liveCount: number; incidents: Incident[] }>(mayWork ? '/v1/incidents' : null, 3000);
  const now = useTickerHz1();

  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [resolving, setResolving] = useState<string | null>(null);
  const [code, setCode] = useState<string>(RESOLUTION_CODES[0]);
  const [notes, setNotes] = useState('');

  const run = async (fn: () => Promise<unknown>, key: string) => {
    setBusy(key);
    setActionError(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setActionError(e instanceof ApiError ? `${e.code}: ${e.message}` : 'The core is not answering.');
    } finally {
      setBusy(null);
    }
  };

  const [ntsaReport, setNtsaReport] = useState<{ reportId: string; reportingDeadline24h: string; exportedWithinDeadline: boolean } | null>(null);

  const exportNtsa = async (incidentId: string) => {
    setBusy(incidentId);
    setActionError(null);
    try {
      const report = await get<{ reportId: string; reportingDeadline24h: string; exportedWithinDeadline: boolean }>(`/v1/incidents/${incidentId}/ntsa-report`);
      setNtsaReport(report);
      reload();
    } catch (e) {
      setActionError(e instanceof ApiError ? `${e.code}: ${e.message}` : 'The core is not answering.');
    } finally {
      setBusy(null);
    }
  };

  const live = useMemo(() => (data?.incidents ?? []).filter((i) => i.status !== 'resolved'), [data]);

  return (
    <section>
      <h1>
        Incident room <small>{data ? `${data.liveCount} live alert${data.liveCount === 1 ? '' : 's'} · first response target ${data.slaSeconds}s` : 'loading…'}</small>
      </h1>
      <div className="ribbon" aria-hidden="true">
        <i style={{ width: live.length ? '12%' : '100%' }} />
      </div>
      {error ? <p className="error">{error}</p> : null}
      {actionError ? <p className="error">{actionError}</p> : null}
      {ntsaReport ? (
        <p className="ok-note">
          NTSA report {ntsaReport.reportId} generated — 24-hour deadline {clockOf(ntsaReport.reportingDeadline24h)}
          {ntsaReport.exportedWithinDeadline ? ', within the deadline.' : ', PAST the deadline: escalate now.'} The full document is in the audit trail.
        </p>
      ) : null}
      <div className="cards">
        {live.map((incident) => (
          <article key={incident.incidentId} className="card">
            <div className="head">
              <span className={`chip${incident.status === 'open' ? ' alarm' : ' warn'}`}>{incident.status}</span>
              <span className="chip">{incident.trigger === 'driver_unsafe' ? 'driver: feel unsafe' : incident.trigger.replace(/_/g, ' ')}</span>
              <SlaClock incident={incident} now={now} />
              <span className="hint" style={{ marginLeft: 'auto' }}>
                {clockOf(incident.openedAt)}
              </span>
            </div>
            <dl>
              <dt>Passenger</dt>
              <dd>{incident.snapshot.passenger.phone ?? incident.snapshot.passenger.id}</dd>
              <dt>Driver</dt>
              <dd>
                {incident.snapshot.driver ? (
                  <>
                    {incident.snapshot.driver.phone} {incident.snapshot.driver.plate ? <code>{incident.snapshot.driver.plate}</code> : null}
                  </>
                ) : (
                  'no driver yet'
                )}
              </dd>
              <dt>Vehicle</dt>
              <dd>{incident.snapshot.driver?.vehicleModel ?? '—'}</dd>
              <dt>Trip</dt>
              <dd className="hint">
                {incident.snapshot.trip.status} · {(incident.snapshot.trip.pickup.name ?? `${incident.snapshot.trip.pickup.lat.toFixed(3)}, ${incident.snapshot.trip.pickup.lng.toFixed(3)}`)} →{' '}
                {incident.snapshot.trip.destination.name ?? `${incident.snapshot.trip.destination.lat.toFixed(3)}, ${incident.snapshot.trip.destination.lng.toFixed(3)}`}
              </dd>
              <dt>Last known</dt>
              <dd className="hint">
                {incident.snapshot.driver?.lastLocation
                  ? `${incident.snapshot.driver.lastLocation.lat.toFixed(4)}, ${incident.snapshot.driver.lastLocation.lng.toFixed(4)} · ${timeAgo(incident.snapshot.driver.lastLocation.at)}`
                  : '—'}
              </dd>
              {incident.acknowledgedBy ? (
                <>
                  <dt>Picked up</dt>
                  <dd>{timeAgo(incident.firstResponseAt)}</dd>
                </>
              ) : null}
            </dl>
            {incident.status === 'open' && incident.escalatedAt ? (
              <p className="error" style={{ marginTop: '.6rem' }}>
                Escalated {timeAgo(incident.escalatedAt)} — now calling: {incident.escalationTo}.
              </p>
            ) : incident.status === 'open' && incident.slaBreached ? (
              <p className="error" style={{ marginTop: '.6rem' }}>
                SLA breached — the ladder escalates the moment the queue refreshes.
              </p>
            ) : null}
            {incident.status === 'open' ? (
              <div className="row" style={{ marginTop: '.6rem' }}>
                <button className="primary" disabled={busy !== null} onClick={() => void run(() => post(`/v1/incidents/${incident.incidentId}/acknowledge`, {}), incident.incidentId)}>
                  Pick up
                </button>
                <button className="quiet" disabled={busy !== null} onClick={() => { setResolving(incident.incidentId); setCode(RESOLUTION_CODES[0]); setNotes(''); }}>
                  Resolve
                </button>
              </div>
            ) : incident.status === 'acknowledged' ? (
              <div className="row" style={{ marginTop: '.6rem' }}>
                <button className="quiet" disabled={busy !== null} onClick={() => setResolving(incident.incidentId)}>
                  Resolve
                </button>
              </div>
            ) : null}
            {resolving === incident.incidentId ? (
              <form
                className="panel"
                style={{ marginTop: '.6rem' }}
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(async () => {
                    await post(`/v1/incidents/${incident.incidentId}/resolve`, { code, notes: notes || undefined });
                    setResolving(null);
                  }, incident.incidentId);
                }}
              >
                <label>
                  Resolution
                  <select value={code} onChange={(e) => setCode(e.target.value)}>
                    {RESOLUTION_CODES.map((c) => (
                      <option key={c} value={c}>
                        {c.replace(/_/g, ' ').toLowerCase()}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Notes
                  <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What happened, who was called, what follows" maxLength={2000} />
                </label>
                <div className="row">
                  <button className="primary" type="submit" disabled={busy !== null}>
                    Close the alert
                  </button>
                  <button className="quiet" type="button" onClick={() => setResolving(null)}>
                    Keep it open
                  </button>
                </div>
              </form>
            ) : null}
          </article>
        ))}
        {data && live.length === 0 ? <p className="hint">No live alerts. The city is safe.</p> : null}
      </div>

      {data && data.incidents.some((i) => i.status === 'resolved') ? (
        <>
          <h2>Recently resolved</h2>
          <div className="table">
            <table>
              <thead>
                <tr>
                  <th>Alert</th>
                  <th>Trip</th>
                  <th>Opened</th>
                  <th>Resolved</th>
                  <th>Code</th>
                  <th>Notes</th>
                  <th>NTSA report</th>
                </tr>
              </thead>
              <tbody>
                {data.incidents
                  .filter((i) => i.status === 'resolved')
                  .map((i) => (
                    <tr key={i.incidentId}>
                      <td>
                        <code>{i.incidentId.slice(0, 12)}…</code>
                      </td>
                      <td>
                        <code>{i.tripId.slice(0, 12)}…</code>
                      </td>
                      <td>{clockOf(i.openedAt)}</td>
                      <td>{clockOf(i.resolvedAt)}</td>
                      <td>{i.resolutionCode?.replace(/_/g, ' ').toLowerCase()}</td>
                      <td className="hint" style={{ maxWidth: '22rem', overflowWrap: 'anywhere', whiteSpace: 'normal' }}>
                        {i.notes ?? '—'}
                      </td>
                      <td>
                        {i.ntsaReportable ? (
                          i.ntsaExportedAt ? (
                            <span className="chip ok">exported {timeAgo(i.ntsaExportedAt)}</span>
                          ) : (
                            <button type="button" className="primary" disabled={busy !== null} onClick={() => void exportNtsa(i.incidentId)}>
                              Export
                            </button>
                          )
                        ) : (
                          <span className="hint">not reportable</span>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </section>
  );
}
