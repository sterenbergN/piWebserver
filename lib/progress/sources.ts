// Every part of the site that earns XP. The level is worked out from all of them
// here, so the pages that show it can't disagree about what counts.

import { levelFromXp } from './levels';

export const XP_SOURCES = [
  { key: 'questions', icon: '🧠', label: 'Daily questions', href: '/daily' },
  { key: 'habits', icon: '✅', label: 'Habits', href: '/habits' },
  { key: 'chores', icon: '🧹', label: 'Chores', href: '/chores' },
  { key: 'workouts', icon: '🏋️', label: 'Workouts', href: '/workout' },
  { key: 'study', icon: '🩺', label: 'Study', href: '/study' },
  { key: 'skills', icon: '🎯', label: 'Skills', href: '/skills' },
] as const;

export type XpSource = (typeof XP_SOURCES)[number]['key'];
export type XpSources = Record<XpSource, number>;

export const noXp = (): XpSources => ({ questions: 0, habits: 0, chores: 0, workouts: 0, study: 0, skills: 0 });

export const totalXp = (sources: XpSources) => XP_SOURCES.reduce((sum, s) => sum + (sources[s.key] || 0), 0);

export const levelOf = (sources: XpSources) => levelFromXp(totalXp(sources));
