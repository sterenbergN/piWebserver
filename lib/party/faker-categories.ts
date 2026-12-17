// The Faker's task categories, on their own so client code (the admin import box) can read
// them without the game's server code.

/** What kind of move a task asks for. Everyone sees it, the Faker included. */
export const FAKER_CATEGORIES: Record<string, string> = {
  'Hands up': '✋',
  'Point at someone': '👉',
  'Hold up fingers': '🖐️',
  'Make a face': '😝',
  'Thumbs up or down': '👍',
  'Act it out': '🎭',
};
