import type { DateKey } from '@/lib/habits/dates';
import type { JournalEntry, Mood } from './journal';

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
