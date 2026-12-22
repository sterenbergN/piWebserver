'use client';

// Whether this room has a TV. The player page sets it; phone screens read it, so a phones-only room
// is never told to watch a TV it doesn't have.

import { createContext, useContext } from 'react';

const TvContext = createContext(true);

export const HasTv = TvContext.Provider;
export const useHasTv = () => useContext(TvContext);

/** "Watch the TV" in a room with one; without one, just to wait. */
export function useWatchTv(): string {
  return useHasTv() ? 'Watch the TV 📺' : 'Hang tight…';
}
