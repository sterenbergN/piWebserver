'use client';

// A sound on a reveal's beat: the growl when the Odd Duck lands, a slam when the Faker's name
// does. Plays only the beat just reached, so reduced motion (every beat at once) makes one
// sound, not a pile of them.

import { useEffect, useRef } from 'react';
import { partyAudio } from '../audio';

type Sfx = Parameters<typeof partyAudio.sfx>[0];

/** `sounds[i]` plays when `step` reaches beat i. A new `key` starts over. */
export function useBeatSfx(key: string | null, step: number, sounds: Record<number, Sfx | undefined>) {
  const played = useRef<{ key: string | null; step: number }>({ key: null, step: -1 });
  useEffect(() => {
    if (key === null) return;
    if (played.current.key !== key) played.current = { key, step: -1 };
    if (step <= played.current.step) return;
    played.current.step = step;
    const sfx = sounds[step];
    if (sfx) partyAudio.sfx(sfx);
    // The sounds map is rebuilt each render; the beat is what matters.
  }, [key, step]);
}
