'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { localToday } from '@/lib/habits/dates';
import { recapsOn, spanOf, type RecapKind } from '@/lib/recap/recap';
import './recap.css';

/** For Today: a way into the recap on the days it's worth a look, and nothing on the others. */
export default function RecapOffer({ className = '' }: { className?: string }) {
  // The server doesn't know what day it is here, so it starts with nothing.
  const [offers, setOffers] = useState<{ kind: RecapKind; title: string }[]>([]);
  useEffect(() => {
    const first = setTimeout(() => { const today = localToday(); setOffers(recapsOn(today).map((kind) => ({ kind, title: spanOf(kind, today).title }))); }, 0);
    return () => clearTimeout(first);
  }, []);
  if (!offers.length) return null;
  return (
    <section className={`rk-offer ${className}`} aria-label="Recap">
      {offers.map(({ kind, title }) => (
        <Link key={kind} href={`/recap?of=${kind}`}>
          <span aria-hidden>{kind === 'week' ? '🗓️' : '🎆'}</span>
          <span><strong>{title}</strong><small>{kind === 'week' ? 'What you did last week, on a few cards' : 'Everything you did, on a few cards'}</small></span>
          <span aria-hidden>›</span>
        </Link>
      ))}
    </section>
  );
}
