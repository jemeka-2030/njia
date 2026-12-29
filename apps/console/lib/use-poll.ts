'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api';

/**
 * Polls a core endpoint on an interval, and stops politely when the tab is
 * hidden. A `null` path means "do not ask" (signed out, or not this desk's
 * role) — the hook then rests.
 */
export function usePoll<T>(path: string | null, intervalMs = 5000): { data: T | null; error: string | null; loading: boolean; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(path !== null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    if (path === null) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    try {
      const body = await api<T>(path);
      setData(body);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? `${e.code}: ${e.message}` : 'The core is not answering.');
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    if (path === null) return;
    void load();
    timer.current = setInterval(() => void load(), intervalMs);
    const onVisible = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      if (timer.current) clearInterval(timer.current);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load, intervalMs, path]);

  return { data, error, loading, reload: () => void load() };
}
