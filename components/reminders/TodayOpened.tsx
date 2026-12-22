'use client';

import { useEffect } from 'react';
import { checkIn } from '@/lib/push/client';

/** Opening Today, or coming back to it, clears the number on the app's icon. Draws nothing. */
export default function TodayOpened() {
  useEffect(() => {
    const seen = () => { if (document.visibilityState === 'visible') checkIn().catch(() => { /* offline: next time */ }); };
    seen();
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, []);
  return null;
}
