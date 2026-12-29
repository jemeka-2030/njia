'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { getTokens } from '../lib/api';

export default function Home() {
  const router = useRouter();
  useEffect(() => {
    router.replace(getTokens() ? '/live' : '/sign-in');
  }, [router]);
  return (
    <p className="hint" style={{ textAlign: 'center', marginTop: '4rem' }}>
      Taking you to your desk…
    </p>
  );
}
