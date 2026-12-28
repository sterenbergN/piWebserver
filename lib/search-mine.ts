import fs from 'fs/promises';
import path from 'path';
import { choresFile, findHousehold } from '@/lib/chores/households';
import { normalizeChoresData } from '@/lib/chores/chores';
import { coffeeFile } from '@/lib/coffee/store';
import { methodInfo, normalizeCoffee } from '@/lib/coffee/model';
import { golfUserFile } from '@/lib/golf/store';
import type { Course, RoundSummary } from '@/lib/golf/types';
import { localToday } from '@/lib/habits/dates';
import { normalizeHabitsData } from '@/lib/habits/habits';
import { markdownToPlain, normalizeJournal } from '@/lib/journal/journal';
import { folder as privatePostsFolder, isPostId, type PrivatePost } from '@/lib/journal/private-posts';
import { isId, type BookRecord, type InkText, type LibraryRecord, type Notebook, type PageElement, type PageRecord, type RecordFile } from '@/lib/notes/items';
import { notesFolder, type BookFile } from '@/lib/notes/store';
import { normalizeQuickNotes } from '@/lib/quick-notes/quick-notes';
import type { NotesFile } from '@/lib/reader/items';
import { libraryFile as readerLibraryFile, notesFolder as readerNotesFolder, type ReaderLibrary } from '@/lib/reader/store';
import { extractIngredients, normalizeRecipesData, type RecipesData } from '@/lib/recipes/recipes';
import { groupHits, searchDocs, type SearchDoc } from '@/lib/search';
import { spotId, type MineGroup, type MineKind } from '@/lib/search-mine-kinds';
import { skillsFolder } from '@/lib/skills/store';
import type { SkillsData } from '@/lib/skills/types';
import { normalizePlan } from '@/lib/study/plan';
import { studyFolder } from '@/lib/study/store';
import { normalizeTests } from '@/lib/study/study';
import { listsFile } from '@/lib/wishlist/store';
import { normalizeWishlist } from '@/lib/wishlist/model';
import type { Kept } from '@/lib/worklog/kept';
import { EVERY, type Repeat } from '@/lib/worklog/repeats';
import { pageDay } from '@/lib/worklog/store';
import { isWorklogTemplate } from '@/lib/worklog/layout';

// Searching a signed-in person's own things: their notes, journal, books, chores and
// so on. Kept apart from the public search (app/api/search) on purpose: nothing from
// here ever goes in its shared index.
//
// Every file read is named from the account's own id or its household, as in the
// account export, and a file shared between accounts (workouts, golf, recipes) only
// gives up the records that are this account's. What was read is kept in memory for a
// few minutes, separately for each account, and read again only when its file changes.

type Doc = SearchDoc<MineKind>;

// ── What's been read, kept for a little while ───────────────────────────────────

type Held = { key: string; value: unknown; size: number };
type Shelf = { usedAt: number; size: number; held: Map<string, Held>; gathering?: Promise<Doc[]> };

const IDLE_MS = 10 * 60 * 1000;
const MAX_ACCOUNTS = 5;
/** Characters kept for one account; past it, files are read again each time. */
const MAX_CHARS = 6_000_000;
const MAX_BODY = 60_000;
/** Files open at once: enough to keep a Pi's card busy without swamping it. */
const AT_ONCE = 8;

const shelves = new Map<string, Shelf>();

function sweep(now = Date.now()) {
  for (const [id, shelf] of shelves) if (now - shelf.usedAt > IDLE_MS) shelves.delete(id);
  while (shelves.size > MAX_ACCOUNTS) {
    const oldest = [...shelves].reduce((a, b) => (b[1].usedAt < a[1].usedAt ? b : a));
    shelves.delete(oldest[0]);
  }
}

function shelfFor(userId: string) {
  const now = Date.now();
  const shelf = shelves.get(userId) ?? { usedAt: now, size: 0, held: new Map<string, Held>() };
  shelf.usedAt = now;
  shelves.set(userId, shelf);
  sweep(now);
  // Also dropped when nobody searches again to sweep it.
  setTimeout(() => sweep(), IDLE_MS + 1000).unref?.();
  return shelf;
}

/** Forget what's held (tests, and an account being removed). */
export const forgetSearches = () => shelves.clear();

/** How much is held, for the tests. */
export const heldSearches = () => [...shelves].map(([userId, shelf]) => ({ userId, size: shelf.size, files: shelf.held.size }));

const sizeOf = (value: unknown): number => (typeof value === 'string' ? value.length
  : Array.isArray(value) ? value.reduce((n: number, d: Doc) => n + d.title.length + (d.subtitle?.length ?? 0) + (d.body?.length ?? 0) * 2 + 100, 0) : 100);

async function keep<T>(shelf: Shelf, name: string, key: string, read: () => Promise<T>): Promise<T> {
  const before = shelf.held.get(name);
  if (before?.key === key) return before.value as T;
  const value = await read();
  const size = sizeOf(value);
  const already = shelf.held.get(name);
  if (already) { shelf.held.delete(name); shelf.size -= already.size; }
  if (shelf.size + size <= MAX_CHARS) {
    shelf.held.set(name, { key, value, size });
    shelf.size += size;
  }
  return value;
}

/** A file's version, or null when there's no such file. */
const versionOf = (file: string) => fs.stat(file).then((s) => `${s.mtimeMs}:${s.size}`, () => null);
const readRaw = async <T>(file: string) => JSON.parse((await fs.readFile(file, 'utf-8')) || 'null') as T;

/** The documents in one JSON file, read again only when it has changed. `extra` is anything else they depend on. */
async function fromFile<T>(shelf: Shelf, file: string, docs: (data: T) => Doc[], extra = ''): Promise<Doc[]> {
  const version = await versionOf(file);
  if (!version) return [];
  return keep(shelf, file, `${version}|${extra}`, async () => docs(await readRaw<T>(file)));
}

async function mapLimit<T, R>(items: T[], run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await run(items[i]); }
  }));
  return out;
}

// ── Words ───────────────────────────────────────────────────────────────────────

const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value.filter((v) => v && typeof v === 'object') as T[]) : []);
const text = (...parts: unknown[]) => parts.flat().filter((p): p is string => typeof p === 'string' && !!p.trim()).join('\n').slice(0, MAX_BODY);
const line = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(' · ');
const firstLine = (value: string, max = 90) => {
  const first = value.trim().split('\n')[0].trim();
  return first.length > max ? `${first.slice(0, max).trimEnd()}…` : first;
};
const dayName = (key: string) => new Date(`${key.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const dayOf = (iso: string) => (Number.isNaN(Date.parse(iso)) ? '' : localToday(new Date(iso)));
const enc = encodeURIComponent;

// ── Each place ──────────────────────────────────────────────────────────────────

const data = (...parts: string[]) => path.join(process.cwd(), '.data', ...parts);

async function quickNotes(userId: string, shelf: Shelf) {
  return fromFile<unknown>(shelf, data('quick-notes', `${userId}.json`), (raw) => normalizeQuickNotes(raw).notes.map((n) => ({
    kind: 'jot', title: firstLine(n.text), body: text(n.text), at: n.createdAt, url: `/quick-notes#${spotId(n.id)}`,
    subtitle: line(dayName(dayOf(n.createdAt)), n.doneAt && 'checked off'),
  })));
}

async function journal(userId: string, shelf: Shelf) {
  return fromFile<unknown>(shelf, data('journal', `${userId}.json`), (raw) => Object.entries(normalizeJournal(raw).entries).map(([date, entry]) => ({
    kind: 'journal', title: dayName(date), at: date, url: `/journal?date=${date}`,
    body: text(markdownToPlain(entry.text), ...(entry.talks ?? []).flatMap((t) => [
      t.topic, t.headline, t.summary && markdownToPlain(t.summary), t.quote, ...(t.tags ?? []), ...(t.people ?? []), ...(t.followUps ?? []).map((f) => f.text), ...(t.questions ?? []), t.transcript,
    ])),
  })));
}

async function privatePosts(userId: string, shelf: Shelf) {
  return fromFile<PrivatePost[]>(shelf, path.join(privatePostsFolder(userId), 'posts.json'), (posts) => list<PrivatePost>(posts).filter((p) => isPostId(p.id)).map((p) => ({
    kind: 'private-post', title: p.title || 'Untitled', subtitle: p.description, at: p.updatedAt, url: `/journal/posts/${p.id}`, body: text(markdownToPlain(p.markdown ?? '')),
  })));
}

const alive = <T extends { deleted?: boolean }>(items: Record<string, T> | undefined) => Object.values(items ?? {}).filter((item) => item && !item.deleted);

/** What's typed on a page and its labels. A page of only pen strokes, by far the biggest kind, isn't even parsed. */
async function typedOn(file: string) {
  const raw = await fs.readFile(file, 'utf-8').catch(() => '');
  if (!raw.includes('"kind":"text"') && !raw.includes('"kind":"mark"')) return '';
  const elements = alive((JSON.parse(raw) as RecordFile<PageElement>).items);
  return text(...elements.map((e) => (e.kind === 'text' ? (e.md ? markdownToPlain(e.text) : e.text) : e.kind === 'mark' ? e.label : '')));
}

/** What the work log keeps off its pages: notes on to-dos, what was taken off and why, and the to-dos that come round again. */
async function worklogKept(userId: string, shelf: Shelf) {
  return fromFile<Partial<Kept>>(shelf, data('worklog', `${userId}.json`), (kept) => {
    const days = new Map<string, string[]>();
    const add = (date: string, ...words: string[]) => days.set(date, [...(days.get(date) ?? []), ...words]);
    for (const note of Object.values(kept.notes ?? {})) add(note.date, note.text);
    for (const item of Object.values(kept.dropped ?? {})) add(item.date, item.text, item.note);
    return [
      ...[...days].map(([day, words]): Doc => ({ kind: 'worklog', title: `${dayName(day)}, notes`, subtitle: 'Work log', at: day, url: `/worklog?date=${day}`, body: text(...words) })),
      ...list<Repeat>(kept.repeats).map((repeat): Doc => ({ kind: 'worklog', title: repeat.text, subtitle: EVERY[repeat.every]?.label, at: new Date(repeat.createdAt).toISOString(), url: '/worklog', body: '' })),
    ];
  });
}

async function notebookDocs(folder: string, notebook: Notebook, shelf: Shelf): Promise<Doc[]> {
  const bookFile = path.join(folder, 'book.json');
  const inkFile = path.join(folder, 'inktext.json');
  const [bookVersion, inkVersion] = await Promise.all([versionOf(bookFile), versionOf(inkFile)]);
  const self: Doc[] = notebook.worklog ? [] : [{
    kind: 'notebook', title: notebook.title || 'Notebook', subtitle: 'Notebook', url: `/notes?notebook=${enc(notebook.id)}`, at: new Date(notebook.updatedAt).toISOString(),
  }];
  if (!bookVersion) return self;
  // A page's contents move the notebook's own file along too (pageSeqs), so these two say when anything changed.
  return keep(shelf, bookFile, `${bookVersion}|${inkVersion}|${notebook.title}|${notebook.updatedAt}`, async () => {
    const book = await readRaw<Partial<BookFile>>(bookFile);
    const ink = inkVersion ? await readRaw<Partial<RecordFile<InkText>>>(inkFile) : null;
    const records = alive<BookRecord>(book?.items);
    const pages = records.filter((r): r is PageRecord => r.kind === 'page' && isId(r.id)).sort((a, b) => a.order - b.order);
    const typed = await mapLimit(pages, (page) => {
      const seq = book.pageSeqs?.[page.id];
      if (!seq) return Promise.resolve('');
      const file = path.join(folder, 'pages', `${page.id}.json`);
      return keep(shelf, file, String(seq), () => typedOn(file).catch(() => ''));
    });
    const read = pages.map((page) => (ink?.items?.[page.id]?.lines ?? []).map((l) => l.text).join('\n'));

    if (notebook.worklog) {
      // The work log opens by day, however many pages the day ran to.
      const days = new Map<string, string[]>();
      pages.forEach((page, i) => {
        if (!isWorklogTemplate(page.template)) return;
        const day = pageDay(page);
        days.set(day, [...(days.get(day) ?? []), typed[i], read[i]]);
      });
      return [...days].map(([day, words]): Doc => ({ kind: 'worklog', title: dayName(day), subtitle: 'Work log', at: day, url: `/worklog?date=${day}`, body: text(...words), loose: true }));
    }
    return [...self, ...pages.flatMap((page, i): Doc[] => {
      const body = text(typed[i], read[i], ...(page.questions ?? []).map((q) => q.title));
      if (!page.title && !page.tags?.length && !body) return [];
      return [{
        kind: 'notebook', title: page.title || `${notebook.title || 'Notebook'}, page ${i + 1}`,
        subtitle: line(page.title && `${notebook.title}, page ${i + 1}`, ...(page.tags ?? []).map((t) => `#${t}`)),
        at: new Date(page.updatedAt).toISOString(), url: `/notes?notebook=${enc(notebook.id)}&page=${enc(page.id)}`, body, loose: true,
      }];
    })];
  });
}

async function notes(userId: string, shelf: Shelf) {
  const root = notesFolder(userId);
  const libraryFile = path.join(root, 'library.json');
  if (!(await versionOf(libraryFile))) return [];
  const library = await readRaw<RecordFile<LibraryRecord>>(libraryFile);
  const books = alive<LibraryRecord>(library?.items).filter((r): r is Notebook => r.kind === 'notebook' && !r.trashedAt && isId(r.id));
  const docs: Doc[] = [];
  // One at a time: each already reads its pages several at once.
  for (const book of books) docs.push(...await notebookDocs(path.join(root, 'books', book.id), book, shelf).catch(() => []));
  return docs;
}

async function reader(userId: string, shelf: Shelf) {
  const file = readerLibraryFile(userId);
  if (!(await versionOf(file))) return [];
  const books = list<ReaderLibrary['books'][number]>((await readRaw<ReaderLibrary>(file))?.books);
  const shelfDocs = books.map((b): Doc => ({
    kind: 'book', title: b.title, subtitle: line(b.author, b.series && `${b.series}${b.seriesIndex ? ` ${b.seriesIndex}` : ''}`, b.format === 'audio' && 'Audio book'), at: b.addedAt, url: `/reader?book=${enc(b.id)}`,
  }));
  const notesOf = await mapLimit(books.filter((b) => isId(b.id)), (b) => fromFile<NotesFile>(shelf, path.join(readerNotesFolder(userId), `${b.id}.json`), (raw) => alive(raw?.items)
    .filter((n) => n.kind !== 'ink' && n.text?.trim())
    .map((n) => ({
      kind: 'book-note', title: firstLine(n.text!), subtitle: line(b.title, n.anchor?.chapter, b.format !== 'audio' && n.anchor?.page ? `p. ${n.anchor.page}` : ''),
      at: new Date(n.updatedAt).toISOString(), body: text(n.text), loose: n.kind === 'sketch',
      url: `/reader?book=${enc(b.id)}&at=${[n.anchor?.page ?? 1, n.anchor?.s, n.anchor?.o].filter((v) => v !== undefined).join('.')}`,
    })), b.title).catch(() => []));
  return [...shelfDocs, ...notesOf.flat()];
}

async function skills(userId: string, shelf: Shelf) {
  return fromFile<Partial<SkillsData>>(shelf, path.join(skillsFolder(userId), 'skills.json'), (raw) => {
    const subjects = list<SkillsData['subjects'][number]>(raw?.subjects);
    const nameOf = new Map(subjects.map((s) => [s.id, s.name]));
    return [
      ...subjects.flatMap((s): Doc[] => {
        const url = `/skills/${enc(s.id)}`;
        return [
          { kind: 'skill', title: s.name, subtitle: line('Subject', s.area), at: s.updatedAt, url, body: text(s.goal, s.background, s.roadmap && markdownToPlain(s.roadmap), ...list<{ title: string; detail?: string }>(s.steps).flatMap((p) => [p.title, p.detail])) },
          ...list<SkillsData['subjects'][number]['topics'][number]>(s.topics).map((t): Doc => ({ kind: 'skill', title: t.name, subtitle: line(s.name, 'topic'), at: t.createdAt, url: `${url}?tab=topics`, body: text(t.description, t.notes) })),
          ...list<SkillsData['subjects'][number]['resources'][number]>(s.resources).map((r): Doc => ({
            kind: 'skill', title: r.title, subtitle: line(s.name, r.kind, r.author), at: r.createdAt, url: `${url}#r-${r.id}`,
            body: text(r.detail, r.takeaways, ...list<{ title: string; note?: string }>(r.logs).flatMap((l) => [l.title, l.note])),
          })),
        ];
      }),
      ...list<NonNullable<SkillsData['inquiries']>[number]>(raw?.inquiries).map((q): Doc => ({
        kind: 'lookup', title: q.question, subtitle: line(q.status === 'solved' ? 'Answered' : 'To look up', q.subjectId && nameOf.get(q.subjectId)), at: q.updatedAt,
        url: `/skills?view=inquiries&lookup=${enc(q.id)}`, body: text(q.answer && markdownToPlain(q.answer), q.takeaways, q.context, ...(q.tags ?? [])),
      })),
    ];
  });
}

async function chores(userId: string, shelf: Shelf) {
  // Looked up each time, so leaving a household ends it at once. Finding one never makes one.
  const household = await findHousehold(userId);
  if (!household) return [];
  const today = localToday();
  return fromFile<unknown>(shelf, choresFile(household.id), (raw) => normalizeChoresData(raw, today).chores.map((c) => ({
    kind: 'chore', title: c.name, subtitle: c.archivedOn ? 'Done' : c.due ? `Due ${dayName(c.due)}` : 'Whenever', at: c.due ?? c.createdOn, body: text(c.notes), url: `/chores#${spotId(c.id)}`,
  })), today);
}

async function habits(userId: string, shelf: Shelf) {
  const today = localToday();
  return fromFile<unknown>(shelf, data('habits', `${userId}.json`), (raw) => normalizeHabitsData(raw, today).habits.map((h) => ({
    kind: 'habit', title: h.name, subtitle: h.archivedOn ? 'Put away' : 'Habit', at: h.createdOn, url: h.archivedOn ? '/habits' : `/habits#${spotId(h.id)}`,
  })), today);
}

async function study(userId: string, shelf: Shelf) {
  const folder = studyFolder(userId);
  const [tests, plan] = await Promise.all([
    fromFile<Parameters<typeof normalizeTests>[0]>(shelf, path.join(folder, 'tests.json'), (raw) => {
      const { tests: all, sets } = normalizeTests(raw);
      return [
        ...sets.map((s): Doc => ({ kind: 'study', title: s.title, subtitle: line(s.course, 'set of tests'), body: text(s.focus), at: s.createdAt, url: `/study/tests/sets/${enc(s.id)}` })),
        // The questions, not the answers: finding a test shouldn't give any of it away.
        ...all.map((t): Doc => ({ kind: 'study', title: t.title, subtitle: line(t.course, `${t.questions.length} questions`), body: text(...new Set(t.questions.map((q) => q.topic)), ...t.questions.map((q) => q.stem)), at: t.createdAt, url: `/study/tests/${enc(t.id)}` })),
      ];
    }),
    fromFile<Parameters<typeof normalizePlan>[0]>(shelf, path.join(folder, 'plan.json'), (raw) => {
      const { deadlines, tasks } = normalizePlan(raw);
      const due = new Map(deadlines.map((d) => [d.id, d]));
      return [
        ...deadlines.map((d): Doc => ({ kind: 'plan', title: d.title, subtitle: line(d.course, dayName(d.dueOn)), at: d.dueOn, url: `/study/plan#${spotId(d.id)}` })),
        ...tasks.map((t): Doc => ({ kind: 'plan', title: t.title, subtitle: line(t.deadlineId && due.get(t.deadlineId)?.title, `${t.eaten} of ${t.pancakes} pancakes eaten`), at: t.createdOn, url: `/study/plan#${spotId(t.id)}` })),
      ];
    }),
  ]);
  return [...tests, ...plan];
}

/** The person's own lists and nothing else: claims and "received" say who is giving what, so neither is ever read here. */
async function wishlist(userId: string, shelf: Shelf) {
  return fromFile<unknown>(shelf, listsFile(userId), (raw) => normalizeWishlist(raw, () => 'x').lists.flatMap((l): Doc[] => [
    { kind: 'wish', title: l.name, subtitle: line('List', l.person && `for ${l.person}`), at: l.date, body: text(l.note, l.occasion), url: `/wishlist?list=${enc(l.id)}` },
    ...l.items.map((i): Doc => ({ kind: 'wish', title: i.title || i.store || 'Wish', subtitle: line(l.name, i.store), at: i.addedAt, body: text(i.description, i.note), url: `/wishlist?list=${enc(l.id)}#${spotId(i.id)}` })),
  ]));
}

async function golf(userId: string, shelf: Shelf) {
  const [rounds, courses, bag] = await Promise.all([
    fromFile<{ rounds?: RoundSummary[] }>(shelf, data('golf', 'rounds-index.json'), (raw) => list<RoundSummary>(raw?.rounds).filter((r) => r.userIds?.includes(userId)).map((r) => ({
      kind: 'golf', title: r.courseName || (r.sport === 'disc' ? 'Disc golf' : 'Golf'), subtitle: line(dayName(r.date), `${r.holes} holes`, r.players?.join(', ')), at: r.date, url: `/golf#round/${enc(r.id)}`,
    }))),
    // Courses are shared by everyone who plays here.
    fromFile<{ courses?: Course[] }>(shelf, data('golf', 'courses.json'), (raw) => list<Course>(raw?.courses).map((c) => ({
      kind: 'golf', title: c.name, subtitle: c.sport === 'disc' ? 'Disc golf course' : 'Golf course', at: '', body: text(...list<{ name: string }>(c.layouts).map((l) => l.name)), url: `/golf#course/${enc(c.id)}`,
    }))),
    fromFile<{ discs?: { name: string; brand?: string }[]; clubs?: { name: string }[] }>(shelf, golfUserFile(userId), (raw) => [...list<{ name: string; brand?: string }>(raw?.discs), ...list<{ name: string; brand?: string }>(raw?.clubs)]
      .filter((d) => d.name).map((d) => ({ kind: 'golf', title: d.name, subtitle: line('In your bag', d.brand), url: '/golf#bag' }))),
  ]);
  return [...rounds, ...courses, ...bag];
}

/** Only recipes this account made and kept private: the public ones are in everyone's search. */
async function recipes(userId: string, shelf: Shelf) {
  return fromFile<RecipesData>(shelf, data('recipes', 'recipes.json'), (raw) => normalizeRecipesData(raw).recipes.filter((r) => r.private && r.ownerId === userId).map((r) => ({
    kind: 'recipe', title: r.title, subtitle: line(r.category, r.summary), at: r.updatedAt, url: `/recipes?recipe=${enc(r.slug)}`, body: text(r.notes, ...r.tags, ...r.equipment, ...extractIngredients(r).map((i) => i.name)),
  })));
}

type PastWorkout = { id?: string; userId?: string; timestamp?: string; name?: string; type?: { name?: string }; gymName?: string; notes?: string; liftMeta?: Record<string, { name?: string; exercise?: string } | undefined> };

async function workouts(userId: string, shelf: Shelf) {
  const [past, types] = await Promise.all([
    fromFile<{ history?: PastWorkout[] }>(shelf, data('workouts', 'history.json'), (raw) => list<PastWorkout>(raw?.history).filter((w) => w.userId === userId && w.id && w.timestamp).map((w) => ({
      kind: 'workout', title: w.type?.name || w.name || 'Workout', subtitle: line(dayName(dayOf(w.timestamp!) || w.timestamp!), w.gymName), at: w.timestamp, url: `/workout/analytics?tab=history#${spotId(w.id!)}`,
      body: text(w.notes, ...Object.values(w.liftMeta ?? {}).map((l) => l?.name || l?.exercise)),
    }))),
    fromFile<{ types?: { ownerId?: string; name?: string }[] }>(shelf, data('workouts', 'workout_types.json'), (raw) => list<{ ownerId?: string; name?: string }>(raw?.types).filter((t) => t.ownerId === userId && t.name).map((t) => ({
      kind: 'workout', title: t.name!, subtitle: 'Workout to start', at: '9999', url: '/workout',
    }))),
  ]);
  return [...types, ...past];
}

async function coffee(userId: string, shelf: Shelf) {
  return fromFile<unknown>(shelf, coffeeFile(userId), (raw) => {
    const { beans, brews, methods } = normalizeCoffee(raw);
    const beanOf = new Map(beans.map((b) => [b.id, b]));
    return [
      ...beans.map((b): Doc => ({ kind: 'bean', title: b.name, subtitle: line(b.roaster, b.origin, b.roastLevel && `${b.roastLevel} roast`), at: b.roastDate ?? '', url: `/recipes?view=coffee#gear&${spotId(b.id)}`, body: text(...(b.tastingNotes ?? []), b.process, b.notes) })),
      ...brews.map((b): Doc => {
        const bean = b.beanId ? beanOf.get(b.beanId) : undefined;
        const method = methodInfo(b.method, methods).label;
        return {
          kind: 'brew', title: bean ? `${method}, ${bean.name}` : b.place ? `${method} at ${b.place}` : method, subtitle: line(dayName(dayOf(b.at)), b.rating ? `${b.rating}★` : ''), at: b.at,
          url: `/recipes?view=coffee#log&${spotId(b.id)}`, body: text(b.notes, ...(b.tasteNotes ?? []), b.setting),
        };
      }),
    ];
  });
}

const PLACES = [quickNotes, notes, worklogKept, journal, privatePosts, reader, skills, chores, habits, study, wishlist, golf, recipes, workouts, coffee];

async function gather(userId: string, shelf: Shelf): Promise<Doc[]> {
  // One damaged or half-written file only leaves its own things out. The reason stays out of the logs: it could quote what's in the file.
  const found = await Promise.all(PLACES.map((place) => place(userId, shelf).catch(() => {
    console.error(`Private search: couldn't read ${place.name}`);
    return [] as Doc[];
  })));
  return found.flat();
}

/** What's on this account that matches, a kind at a time. */
export async function searchMine(userId: string, query: string, each = 5): Promise<MineGroup[]> {
  if (!/^[\w-]{1,64}$/.test(userId)) throw new Error('Invalid account');
  const shelf = shelfFor(userId);
  // Letters typed while the first look is still reading wait for that one.
  shelf.gathering ??= gather(userId, shelf).finally(() => { shelf.gathering = undefined; });
  return groupHits(searchDocs(await shelf.gathering, query, 200), each);
}
