'use client';

// Phones hold their results until the TV's reveal has landed the outcome, so nobody reads the
// answer off a phone while the room is watching the build-up. The game sends how long the TV
// takes (`revealMs`, from lib/party/reveal-timelines.ts); until then the phone says to watch.

import type { ReactNode } from 'react';
import { useHasTv } from './hasTv';
import { PhoneWaiting } from './PhoneWaiting';
import { useRevealStep } from './reveal';

export function PhoneRevealGate({ revealKey, revealMs, tip, children }: {
  /** Changes with each result (round, question…), so the hold starts over. */
  revealKey: string;
  /** How long the TV takes to land the outcome. Nothing to wait for when missing. */
  revealMs?: number;
  tip?: string;
  children: ReactNode;
}) {
  const hasTv = useHasTv();
  const wait = hasTv && typeof revealMs === 'number' && revealMs > 0;
  const step = useRevealStep(wait ? revealKey : null, [wait ? revealMs : 0]);
  if (wait && step < 0) {
    return <PhoneWaiting title="👀 Eyes on the TV" detail="The reveal is happening now…" tip={tip} />;
  }
  return <>{children}</>;
}
