import type { HitGroup } from './search';

// The kinds of thing a person's own search finds, in words (shared by the server
// and the Explore panel).

export const MINE_KINDS = {
  notebook: { label: 'Notes', icon: '✏️' },
  worklog: { label: 'Work log', icon: '🗂️' },
  jot: { label: 'Quick notes', icon: '🗒️' },
  journal: { label: 'Journal', icon: '📓' },
  'private-post': { label: 'Private posts', icon: '🔏' },
  book: { label: 'Reader', icon: '📖' },
  'book-note': { label: 'Notes in books', icon: '🔖' },
  skill: { label: 'Skills', icon: '🎯' },
  lookup: { label: 'Lookups', icon: '❓' },
  chore: { label: 'Chores', icon: '🧹' },
  habit: { label: 'Habits', icon: '✅' },
  study: { label: 'Practice tests', icon: '📝' },
  plan: { label: 'Study plan', icon: '🥞' },
  wish: { label: 'Wishlist', icon: '🎁' },
  golf: { label: 'Golf & disc golf', icon: '⛳' },
  recipe: { label: 'Your private recipes', icon: '🍳' },
  workout: { label: 'Workouts', icon: '🏋️' },
  bean: { label: 'Coffee beans', icon: '🫘' },
  brew: { label: 'Coffee brews', icon: '☕' },
} as const;

export type MineKind = keyof typeof MINE_KINDS;
export type MineGroup = HitGroup<MineKind>;

/** Where a link points at one thing on a page: the page's element with this id is scrolled to and lit up (components/useSpotlight.ts). */
export const spotId = (id: string) => `at-${id}`;

/** The id a `#at-<id>` address points at (also after a tab: `#gear&at-<id>`), or null. */
export const spotIn = (hash: string) => /(?:^#|&)at-([\w-]{1,80})$/.exec(hash)?.[1] ?? null;
