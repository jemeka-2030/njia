/** "KSh 650" from integer minor units — the same shape as the domain's formatMoney. */
export function formatKes(minor: number | null | undefined): string {
  if (minor === null || minor === undefined) return '—';
  const sign = minor < 0 ? '−' : '';
  const whole = Math.floor(Math.abs(minor) / 100).toLocaleString('en-KE');
  const cents = Math.abs(minor) % 100;
  return cents === 0 ? `${sign}KSh ${whole}` : `${sign}KSh ${whole}.${String(cents).padStart(2, '0')}`;
}

/** Short, fixed-width ids for tables: trip_9f1c… → 9f1c */
export function shortId(id: string | null | undefined): string {
  if (!id) return '—';
  return id.length > 12 ? `${id.slice(5, 12)}…` : id;
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return '—';
  const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

export function clockOf(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
