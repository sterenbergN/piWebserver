import { addDays, isDateKey } from '@/lib/habits/dates';

// The day a workout counts for. Ticking the habits linked to it is tickLinkedHabits (lib/habits/sync.ts).

export function resolveWorkoutHabitDate(localDate: unknown, fallbackTimestamp?: string): string {
  const parsed = fallbackTimestamp ? Date.parse(fallbackTimestamp) : NaN;
  const serverDay = Number.isFinite(parsed)
    ? new Date(parsed).toISOString().slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  if (isDateKey(localDate) && localDate >= addDays(serverDay, -1) && localDate <= addDays(serverDay, 1)) {
    return localDate;
  }
  return serverDay;
}
