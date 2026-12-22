// Writes a calendar file (RFC 5545) that Apple, Google and Outlook calendars can
// subscribe to. Pure; its opposite, reading one, is lib/study/ical.ts.

import { addDays, type DateKey } from '@/lib/habits/dates';

export type CalendarEvent = {
  /** Must stay the same between downloads, or calendars show the event twice. */
  uid: string;
  title: string;
  /** An all-day event on `day`… */
  day: DateKey;
  /** …unless it starts at a moment, given as one so daylight saving can't shift it. */
  start?: Date;
  minutes?: number;
  description?: string;
  url?: string;
};

/** Backslashes, semicolons, commas and line breaks mean something in this format. Other control characters aren't allowed at all. */
export const escapeText = (text: string) => text
  .replace(/\r\n?/g, '\n')
  .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
  .replace(/[\\;,]/g, (c) => `\\${c}`)
  .replace(/\n/g, '\\n');

const utf8 = new TextEncoder();
const MAX_OCTETS = 75;

/** No line over 75 bytes: the rest goes on lines that start with a space, never splitting a character in two. */
export function foldLine(line: string): string {
  const lines: string[] = [];
  let current = '';
  let size = 0;
  for (const char of line) {
    const bytes = utf8.encode(char).length;
    if (size + bytes > MAX_OCTETS) {
      lines.push(current);
      current = ' ';
      size = 1;
    }
    current += char;
    size += bytes;
  }
  return [...lines, current].join('\r\n');
}

const dateValue = (day: DateKey) => day.replaceAll('-', '');
const utcValue = (at: Date) => `${at.toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;

export function writeCalendar({ name, events, now }: { name: string; events: CalendarEvent[]; now: Date }): string {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Pi site//Reminders//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(name)}`,
    // How often to look again, for the calendars that ask (Google decides for itself).
    'REFRESH-INTERVAL;VALUE=DURATION:PT4H', 'X-PUBLISHED-TTL:PT4H',
  ];
  for (const event of events) {
    lines.push('BEGIN:VEVENT', `UID:${escapeText(event.uid)}`, `DTSTAMP:${utcValue(now)}`);
    if (event.start) {
      lines.push(`DTSTART:${utcValue(event.start)}`, `DTEND:${utcValue(new Date(event.start.getTime() + (event.minutes ?? 60) * 60_000))}`);
    } else {
      // The end day isn't part of the event, so one day ends on the next.
      lines.push(`DTSTART;VALUE=DATE:${dateValue(event.day)}`, `DTEND;VALUE=DATE:${dateValue(addDays(event.day, 1))}`);
    }
    lines.push(`SUMMARY:${escapeText(event.title)}`);
    if (event.description) lines.push(`DESCRIPTION:${escapeText(event.description)}`);
    if (event.url) lines.push(`URL:${event.url}`);
    // A chore or a dinner doesn't make anyone busy.
    lines.push('TRANSP:TRANSPARENT', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}
