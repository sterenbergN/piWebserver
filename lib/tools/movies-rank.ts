import type { UserMovieState } from './movies-types';

// On its own, away from movies-types.ts, because the movie picker's page uses it and that file
// brings the whole film list (124 KB) with it.
export function rankFilm(state: UserMovieState, filmId: string, targetRank: number): UserMovieState {
  const current = (state.rankings || []).filter((id) => id !== filmId);
  // targetRank is 1-based: rank 1 means index 0. Values <= 1 go to start.
  const index = Math.max(0, Math.min(current.length, targetRank - 1));
  current.splice(index, 0, filmId);
  return {
    ...state,
    rankings: current,
    updatedAt: new Date().toISOString(),
  };
}
