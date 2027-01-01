// The Faker's task categories, on their own so client code (the admin import box) can read
// them without the game's server code.

/** What kind of move a task asks for. Everyone sees it, the Faker included. */
export const FAKER_CATEGORIES: Record<string, string> = {
  'Hands up': '✋',
  'Point at someone': '👉',
  'Hold up fingers': '🖐️',
  'Thumbs up or down': '👍',
  'Act it out': '🎭',
};

/**
 * Tasks that ask for an expression. They're out of the game: a face is gone or faked before anyone
 * can compare, so the vote was a guess. Lists saved with them in just skip them.
 */
export function isFaceTask(raw: string): boolean {
  const tag = /^\s*\[([^\]]{1,40})\]/.exec(raw)?.[1];
  // "Point to the person with the best poker face" is a pointing task.
  if (tag && tag.trim().toLowerCase() !== 'act it out') return /\bfaces?\b|\bexpressions?\b/i.test(tag);
  return /\b(?:make|pull|show|do)\b[^.]*\b(?:face|expression)\b/i.test(raw) && !/\bpoint\b/i.test(raw);
}
