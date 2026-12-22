// The minute-by-minute look at who should hear what. Each account's times are on its own
// clock. What's gone out is written down before it's sent, so a restart can't send it
// twice; anything over an hour late is dropped, so a Pi that was off all day doesn't
// come back with a pile of them; and one account's trouble never holds up the others.

import fs from 'fs/promises';
import { loadAgenda } from '@/lib/agenda/load';
import { localMoment, readClock } from '@/lib/agenda/zone';
import { questionStreak } from '@/lib/daily/progress';
import { readDay, readUserDaily } from '@/lib/daily/store';
import { addDays, type DateKey } from '@/lib/habits/dates';
import { readJson } from '@/lib/json-store';
import { ticketsFile } from '@/lib/tickets/store';
import { emptyTickets, isUnreadByReporter, normalizeTickets, reporterNewsAt } from '@/lib/tickets/tickets';
import { loadUsersData } from '@/lib/workout/users';
import { isQuiet, PUSH_KINDS, type PushKind, type ReminderSettings } from './kinds';
import { badgeCount, choresMessage, dinnerMessage, examsMessage, habitsMessage, pricesMessage, repliesMessage, streakMessage } from './messages';
import { sendToAccount, sendWebPush, type PushMessage, type PushSender } from './send';
import { accountsWithDevices, loadSettings, loadState, updateState, type PushState } from './store';

export const LATE_MINUTES = 60;
const HOUR_MS = 3_600_000;

/** The kinds whose time has come in the last hour, today, and that haven't gone out today. */
export function dueKinds(settings: ReminderSettings, sent: PushState['sent'], now: Date): { day: DateKey; kinds: PushKind[] } | null {
  if (!settings.timeZone) return null;
  const { day, minutes } = localMoment(now, settings.timeZone);
  if (isQuiet(minutes, settings.quiet)) return { day, kinds: [] };
  const kinds = PUSH_KINDS.filter((kind) => {
    const { on, at } = settings.kinds[kind];
    const due = at ? readClock(at) : null;
    if (!on || due === null) return false;
    // `>=`: flying west can make today yesterday again, and that isn't a new day.
    if ((sent[kind] ?? '') >= day) return false;
    return minutes >= due && minutes - due < LATE_MINUTES;
  });
  return { day, kinds };
}

export type TicketNews = { userId: string; at: string };

/** News about their tickets to announce now: from the last hour, or from the quiet hours that have just ended. */
export function dueReplies(news: TicketNews[], settings: ReminderSettings, upTo: string, now: Date): TicketNews[] {
  if (!settings.kinds.replies.on) return [];
  const zone = settings.timeZone ?? 'UTC';
  const here = localMoment(now, zone).minutes;
  if (isQuiet(here, settings.quiet)) return [];
  const sinceQuiet = settings.quiet.on ? here - (readClock(settings.quiet.to) ?? 0) : -1;
  const justOver = sinceQuiet >= 0 && sinceQuiet < LATE_MINUTES;
  return news.filter(({ at }) => {
    const age = now.getTime() - Date.parse(at);
    if (at <= upTo || !(age >= 0)) return false;
    return age < LATE_MINUTES * 60_000 || (justOver && age < 24 * HOUR_MS && isQuiet(localMoment(Date.parse(at), zone).minutes, settings.quiet));
  });
}

let ticketCache: { file: string; mtimeMs: number; news: TicketNews[] } | null = null;

/** Tickets with something their filer hasn't read. The file is only read again when it has changed. */
async function ticketNews(): Promise<TicketNews[]> {
  const file = ticketsFile();
  const mtimeMs = await fs.stat(file).then((s) => s.mtimeMs, () => -1);
  if (mtimeMs < 0) return [];
  if (ticketCache?.file !== file || ticketCache.mtimeMs !== mtimeMs) {
    const { tickets } = normalizeTickets(await readJson(file, emptyTickets()));
    ticketCache = { file, mtimeMs, news: tickets.filter(isUnreadByReporter).map((t) => ({ userId: t.userId, at: reporterNewsAt(t)! })) };
  }
  return ticketCache.news;
}

/** The message for one kind right now, with today's open count for the app's icon; null when there's nothing to say. */
async function compose(userId: string, kind: PushKind, day: DateKey, timeZone: string, state: PushState): Promise<PushMessage | null> {
  if (kind === 'prices') return pricesMessage(state.drops);
  if (kind === 'streak') return streakMessage(questionStreak((await readUserDaily(userId)).attempts, day), !!(await readDay(day)));
  const { items } = await loadAgenda(userId, { from: day, to: addDays(day, 3), today: day, timeZone, overdue: true, kinds: ['chore', 'habit', 'study', 'exam', 'deadline', 'meal'] });
  const message = kind === 'chores' ? choresMessage(items, day)
    : kind === 'exams' ? examsMessage(items, day)
    : kind === 'dinner' ? dinnerMessage(items, day)
    : kind === 'habits' ? habitsMessage(items, day)
    : null;
  return message && { ...message, badge: badgeCount(items, day) };
}

async function tellAccount(userId: string, now: Date, send: PushSender) {
  const state = await loadState(userId);
  if (!state.devices.length) return;
  const settings = await loadSettings(userId);

  const due = dueKinds(settings, state.sent, now);
  for (const kind of due?.kinds ?? []) {
    const day = due!.day;
    const before = state.sent[kind];
    // Written down first: being cut off here loses one reminder, not writing it would repeat one.
    const claimed = await updateState(userId, (s) => {
      if ((s.sent[kind] ?? '') >= day) return false;
      s.sent[kind] = day;
      return true;
    });
    if (!claimed) continue;
    // Something that can't be read is logged once and tried again tomorrow, not every minute.
    const message = await compose(userId, kind, day, settings.timeZone!, state).catch((error) => {
      console.error(`Notifications: couldn't work out "${kind}":`, error instanceof Error ? error.message : 'unknown error');
      return null;
    });
    if (!message) continue;
    const result = await sendToAccount(userId, message, { ttl: LATE_MINUTES * 60 }, send);
    if (!result.sent && result.failed) {
      // Nobody got it (no internet, say): try again next minute, until it's an hour late.
      await updateState(userId, (s) => { if (before) s.sent[kind] = before; else delete s.sent[kind]; });
    } else if (kind === 'prices') {
      const told = new Set(state.drops.map((d) => `${d.title}|${d.at}`));
      await updateState(userId, (s) => { s.drops = s.drops.filter((d) => !told.has(`${d.title}|${d.at}`)); });
    }
  }

  if (!settings.kinds.replies.on) return;
  const news = dueReplies((await ticketNews()).filter((n) => n.userId === userId), settings, state.repliesUpTo, now);
  if (!news.length) return;
  const upTo = news.map((n) => n.at).sort().at(-1)!;
  await updateState(userId, (s) => { s.repliesUpTo = upTo; });
  const result = await sendToAccount(userId, repliesMessage(news.length), { ttl: 24 * 3600 }, send);
  if (!result.sent && result.failed) await updateState(userId, (s) => { s.repliesUpTo = state.repliesUpTo; });
}

/** One look at every account. */
export async function runReminders({ now = new Date(), send = sendWebPush }: { now?: Date; send?: PushSender } = {}) {
  const accounts = await accountsWithDevices();
  if (!accounts.length) return;
  const { users } = await loadUsersData();
  const known = new Set(users.map((u) => u.id));
  // Side by side, so a push service that's slow for one person doesn't make the next one late.
  await Promise.all(accounts.filter((id) => known.has(id)).map((id) => tellAccount(id, now, send).catch((error) => {
    console.error('Notifications: skipped an account:', error instanceof Error ? error.message : 'unknown error');
  })));
}

const holder = globalThis as { _remindersStarted?: boolean };

/** Started once with the server (instrumentation-node.ts). */
export function startReminders() {
  if (holder._remindersStarted) return;
  holder._remindersStarted = true;
  let running = false;
  const look = async () => {
    if (running) return;
    running = true;
    try {
      await runReminders();
    } catch (error) {
      console.error('Notifications: the check failed:', error instanceof Error ? error.message : 'unknown error');
    } finally {
      running = false;
    }
  };
  setTimeout(() => void look(), 20_000).unref();
  setInterval(() => void look(), 60_000).unref();
}
