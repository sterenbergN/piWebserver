// What a person's calendar address can carry. Shared by the page and the server.

export const CALENDAR_PARTS = ['chores', 'meals', 'exams', 'wishlist', 'habits'] as const;
export type CalendarPart = (typeof CALENDAR_PARTS)[number];
export type CalendarChoices = Record<CalendarPart, boolean>;

export const PART_LABEL: Record<CalendarPart, { icon: string; label: string; note: string }> = {
  chores: { icon: '🧹', label: 'Chores', note: 'Yours, and the ones for anyone in your household' },
  meals: { icon: '🍳', label: 'Planned meals', note: 'From your household’s meal plan' },
  exams: { icon: '📝', label: 'Exams and deadlines', note: 'From your study plan' },
  wishlist: { icon: '🎁', label: 'Wishlist dates', note: 'From your own lists. Gift ideas you keep for other people stay out' },
  habits: { icon: '✅', label: 'Habits', note: 'One line a day, for the next month' },
};

export const DEFAULT_CHOICES: CalendarChoices = { chores: true, meals: true, exams: true, wishlist: true, habits: false };

export function readChoices(value: unknown): CalendarChoices {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return Object.fromEntries(CALENDAR_PARTS.map((p) => [p, typeof raw[p] === 'boolean' ? raw[p] : DEFAULT_CHOICES[p]])) as CalendarChoices;
}
