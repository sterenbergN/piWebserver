import { hasChange, rememberChange, type SentChange } from '@/lib/offline/request';
import type { DateKey } from '@/lib/habits/dates';
import { normalizeJournal, saveEntry, type JournalData, type JournalEntry, type Mood } from './journal';

// Writing a day's entry from a device that may have been out of touch. A write carries only
// what was changed (words, mood or both) and marks of the texts it was written over. If the
// stored words are none of those, someone wrote on another device since: nothing is saved,
// both texts are kept and the person is asked.

export type EntryWrite = {
  date: DateKey;
  /** Left out when only the mood was changed. */
  text?: string;
  mood?: Mood | null;
  /** Marks of the texts this one may replace. */
  bases: string[];
};
export type EntryClash = { text: string; mood?: Mood };

/** A short mark of a text, to tell whether two are the same without sending both (53 bits, cyrb53). */
export function textMark(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${text.length.toString(36)}-${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

/** The words saved since on another device, if this write would lose them. */
export function entryClash(current: JournalEntry | undefined, write: Pick<EntryWrite, 'text' | 'bases'>): EntryClash | null {
  if (write.text === undefined || !current?.text.trim() || current.text === write.text) return null;
  if (write.bases.includes(textMark(current.text))) return null;
  return { text: current.text, ...(current.mood ? { mood: current.mood } : {}) };
}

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
