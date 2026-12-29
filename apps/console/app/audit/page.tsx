'use client';

import { useEffect, useState } from 'react';
import { getUser } from '../../lib/api';
import { usePoll } from '../../lib/use-poll';
import { clockOf } from '../../lib/money';

interface AuditEntry {
  id: string;
  at: string;
  actor_id: string | null;
  actor_role: string | null;
  action: string;
  subject_type: string;
  subject_id: string;
  detail: Record<string, unknown>;
}

interface AuditPage {
  entries: AuditEntry[];
  nextBefore: number | null;
}

const PAGE = 25;

export default function AuditViewer() {
  const [role, setRole] = useState<string | null>(null);
  useEffect(() => setRole(getUser()?.role ?? null), []);
  const [before, setBefore] = useState<number | undefined>(undefined);
  const [filter, setFilter] = useState('');
  const { data, error, loading } = usePoll<AuditPage>(role === 'admin' ? `/v1/admin/audit?limit=${PAGE}${before !== undefined ? `&before=${before}` : ''}` : null, 15000);

  const entries = (data?.entries ?? []).filter((e) => (filter ? e.action.includes(filter.toLowerCase()) || e.subject_id.includes(filter) : true));

  return (
    <section>
      <h1>
        Audit <small>every privileged action, newest first — append-only</small>
      </h1>
      <div className="ribbon" aria-hidden="true">
        <i style={{ width: '95%' }} />
      </div>
      <p className="row">
        <input
          type="search"
          placeholder="Filter by action or subject — try: refund, driver.verify"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{ flex: 1, minWidth: '16rem' }}
          aria-label="Filter audit entries"
        />
        {before !== undefined ? (
          <button className="quiet" type="button" onClick={() => setBefore(undefined)}>
            Back to newest
          </button>
        ) : null}
      </p>
      {error ? <p className="error">{error}</p> : null}
      {role !== null && role !== 'admin' ? <p className="hint">Admins only.</p> : null}
      {data ? (
        <div className="table">
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Action</th>
                <th>Actor</th>
                <th>Subject</th>
                <th>Detail</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <td className="hint" title={e.at}>
                    {clockOf(e.at)}
                  </td>
                  <td>
                    <code>{e.action}</code>
                  </td>
                  <td className="hint">
                    {e.actor_role ?? 'system'}
                    <div>{e.actor_id ? `${e.actor_id.slice(5, 15)}…` : 'the platform'}</div>
                  </td>
                  <td className="hint">
                    {e.subject_type}
                    <div>
                      <code>{e.subject_id.length > 16 ? `${e.subject_id.slice(0, 16)}…` : e.subject_id}</code>
                    </div>
                  </td>
                  <td className="hint" style={{ maxWidth: '26rem', whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
                    <code>{JSON.stringify(e.detail)}</code>
                  </td>
                </tr>
              ))}
              {entries.length === 0 && !loading ? (
                <tr>
                  <td colSpan={5} className="hint" style={{ textAlign: 'center', padding: '2rem' }}>
                    Nothing matches.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : loading ? (
        <p className="hint">loading…</p>
      ) : null}
      {data?.nextBefore !== null && data ? (
        <p style={{ marginTop: '.75rem' }}>
          <button className="quiet" type="button" onClick={() => data.nextBefore !== null && setBefore(data.nextBefore)}>
            Older →
          </button>
        </p>
      ) : null}
    </section>
  );
}
