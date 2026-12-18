import { localToday } from '@/lib/habits/dates';
import type { PageRecord, TemplateId } from '@/lib/notes/items';
import { isWorklogTemplate, worklogLayout } from './layout';

// How a work log runs over pages, the same in Notes and on the server: each day has one day page
// (to-dos, then the log), and when that's full the day carries on over continuation pages,
// numbered and headed with the day, kept together after it in the notebook.

/** The day a page is for: its own, or (made by a device that didn't say) the day it was made. */
export const dayOfPage = (page: Pick<PageRecord, 'day' | 'createdAt'>) => page.day ?? localToday(new Date(page.createdAt));

const longDay = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
const shortDay = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

export type NewWorklogPage = {
  day: string;
  more: boolean;
  template: TemplateId;
  /** The page it goes after, or null for the end. */
  after: string | null;
  title: string;
  heading: string;
};

/**
 * The page to add to a work log. A continuation (`worklog-more`) chosen on purpose carries on the
 * day of the page you're on; anything else is for today: its day page, or its next page when
 * today already has one. Other papers aren't the log's business (null).
 */
export function nextWorklogPage(pages: PageRecord[], here: PageRecord | undefined, today: string, chosen?: TemplateId): NewWorklogPage | null {
  if (chosen && !isWorklogTemplate(chosen)) return null;
  const day = chosen === 'worklog-more' && here ? dayOfPage(here) : today;
  const sorted = [...pages].sort((a, b) => a.order - b.order);
  const ofDay = sorted.filter((page) => isWorklogTemplate(page.template) && dayOfPage(page) === day);
  const more = ofDay.length > 0;
  const after = sorted.filter((page) => dayOfPage(page) <= day).pop()?.id ?? null;
  const number = ofDay.length + 1;
  return {
    day, more, template: more ? 'worklog-more' : 'worklog', after,
    title: more ? `${shortDay(day)} (${number})` : shortDay(day),
    heading: more ? `${longDay(day)} · page ${number}` : longDay(day),
  };
}

/** Where the heading goes on a work log page. */
export function headingBox(page: { w: number; h: number }) {
  const { heading } = worklogLayout(page.w, page.h);
  return { x: heading.x, y: heading.y, w: page.w - heading.x * 2, h: heading.size * 1.3, rot: 0, size: heading.size };
}
