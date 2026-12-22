import { readJson } from '@/lib/json-store';
import { ticketsFile } from './store';
import { emptyTickets, isUnreadByReporter, normalizeTickets } from './tickets';

/** How many of this person's tickets have a reply or status change they haven't read. */
export async function countUnread(reporterId: string) {
  const data = normalizeTickets(await readJson(ticketsFile(), emptyTickets()));
  return data.tickets.filter((t) => t.userId === reporterId && isUnreadByReporter(t)).length;
}
