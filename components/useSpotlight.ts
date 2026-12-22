'use client';

import { useEffect, useRef } from 'react';
import { spotIn } from '@/lib/search-mine-kinds';
import './spotlight.css';

/**
 * Scroll to an element and light it up for a moment, waiting a little for it if the
 * page is still drawing it, and opening any fold it's in. Returns a way to stop waiting.
 */
export function showSpot(elementId: string) {
  let tries = 0;
  const timer = setInterval(() => {
    const el = document.getElementById(elementId);
    if (!el) { if (++tries > 30) clearInterval(timer); return; }
    clearInterval(timer);
    for (let fold = el.closest('details'); fold; fold = fold.parentElement?.closest('details') ?? null) fold.open = true;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
    el.classList.add('is-spotlit');
    setTimeout(() => el.classList.remove('is-spotlit'), 2600);
  }, 80);
  return () => clearInterval(timer);
}

/**
 * For a page whose links can point at one thing on it (`#at-<id>`, from search): once
 * `ready`, and whenever the address changes, show the element with id `spotId(id)`.
 * `arrive` runs first, to open the tab or list it's on.
 */
export function useSpotlight(ready: boolean, arrive?: (id: string) => void) {
  const arriving = useRef(arrive);
  useEffect(() => { arriving.current = arrive; });
  useEffect(() => {
    if (!ready) return;
    let stop = () => {};
    const look = () => {
      const id = spotIn(window.location.hash);
      if (!id) return;
      arriving.current?.(id);
      stop();
      stop = showSpot(`at-${id}`);
    };
    look();
    window.addEventListener('hashchange', look);
    return () => { stop(); window.removeEventListener('hashchange', look); };
  }, [ready]);
}
