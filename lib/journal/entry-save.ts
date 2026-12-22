import { hasChange, rememberChange, type SentChange } from '@/lib/offline/request';
import { entryClash, type EntryClash } from './entry-write';
import { normalizeJournal, saveEntry, type JournalData, type JournalEntry } from './journal';

// The server's half of entry-write.ts, kept apart because that one is in the page too.

/**
 * Save a write into the stored journal, once. Nothing is changed when it clashes. Without
 * `bases` (the Today card before this, or a script) it replaces what's there. Throws JournalInputError.
 */
export function saveEntryWrite(stored: JournalData, body: { date?: unknown; text?: unknown; mood?: unknown; bases?: unknown }, sent: SentChange, now: string): { entry: JournalEntry | null } | { clash: EntryClash } {
  const data = normalizeJournal(stored);
  const current = typeof body.date === 'string' && Object.hasOwn(data.entries, body.date) ? data.entries[body.date] : undefined;
  if (hasChange(stored, sent.id)) return { entry: current ?? null };
  const text = body.text === undefined && sent.id ? current?.text ?? '' : body.text;
  const mood = body.mood === undefined && sent.id ? current?.mood : body.mood;
  if (typeof body.text === 'string' && Array.isArray(body.bases)) {
    const clash = entryClash(current, { text: body.text, bases: body.bases.filter((b): b is string => typeof b === 'string') });
    if (clash) return { clash };
  }
  // Written just before flying west, "today" there can be a day the server's idea of today isn't at yet.
  const latest = sent.madeOn > sent.today ? sent.madeOn : sent.today;
  const entry = saveEntry(data, body.date, text, mood, latest, now);
  stored.entries = data.entries;
  rememberChange(stored, sent.id);
  return { entry };
}
