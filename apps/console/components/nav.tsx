'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { clearSession, getUser, post, type SessionUser } from '../lib/api';

/** The permissions matrix, as navigation: a desk appears only for the roles the core allows to read it. */
const DESKS: Array<{ href: string; label: string; roles: string[] }> = [
  { href: '/live', label: 'Live wall', roles: ['support', 'safety', 'admin', 'finance'] },
  { href: '/incidents', label: 'Incident room', roles: ['support', 'safety', 'admin'] },
  { href: '/drivers', label: 'Driver desk', roles: ['support', 'admin'] },
  { href: '/money', label: 'Money desk', roles: ['admin', 'finance'] },
  { href: '/audit', label: 'Audit', roles: ['admin'] },
];

export function Nav() {
  const pathname = usePathname();
  const [user, setUser] = useState<SessionUser | null>(null);

  useEffect(() => {
    const sync = () => setUser(getUser());
    sync();
    window.addEventListener('focus', sync);
    return () => window.removeEventListener('focus', sync);
  }, []);

  const signOut = async () => {
    const tokens = sessionStorage.getItem('njia.console.tokens');
    if (tokens) {
      const refresh = (JSON.parse(tokens) as { refreshToken: string }).refreshToken;
      await post('/v1/auth/logout', { refreshToken: refresh }).catch(() => undefined);
    }
    clearSession();
    window.location.assign('/sign-in');
  };

  return (
    <nav className="top">
      <span className="brand">
        Njia <span>console</span>
      </span>
      {user
        ? DESKS.filter((d) => d.roles.includes(user.role)).map((d) => (
            <Link key={d.href} href={d.href} className={`desk${pathname === d.href ? ' active' : ''}`}>
              {d.label}
            </Link>
          ))
        : null}
      {user ? (
        <span className="who">
          {user.phone} · {user.role}{' '}
          <button type="button" onClick={() => void signOut()}>
            Sign out
          </button>
        </span>
      ) : null}
    </nav>
  );
}
