'use client';

import { useEffect } from 'react';

/** The URL hash (#gear, #new) is invisible to the server, so the hop happens here. */
export default function CoffeeRedirect() {
  useEffect(() => {
    window.location.replace('/recipes?view=coffee' + window.location.hash);
  }, []);
  return <p style={{ padding: '2rem', textAlign: 'center' }}>Opening Coffee…</p>;
}
