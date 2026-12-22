'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import CookedOffer from '@/components/food/CookedOffer';
import Plate from '@/components/study/Plate';
import { usePlan } from '@/components/study/usePlan';
import { plateView } from '@/lib/study/plan';
import { skillsDay, studyDay, type SkillsDay, type StudyDay } from '@/lib/today-progress';
import { useKitchen } from '../recipes/useKitchen';
import { localToday, type DateKey } from '@/lib/habits/dates';
import { markdownToPlain, MOODS, promptFor, wordCount, type JournalSummary, type Mood, type OpenFollowUp } from '@/lib/journal/journal';
import { progressText, type BookMeta, type Progress } from '@/lib/reader/items';
import { groceriesLeft, mealsToday, missingIngredients, recipesFor } from '@/lib/recipes/kitchen';
import type { Recipe } from '@/lib/recipes/recipes';
import type { BoardSummary } from '@/lib/skills/model';
import { REVIEW_DAY_ANSWERS } from '@/lib/skills/xp';
import QuickNotesList, { QuickNoteInput } from '@/components/quick-notes/QuickNotesList';
import { useQuickNotes } from '@/components/quick-notes/useQuickNotes';
import { openNotes } from '@/lib/quick-notes/quick-notes';
import { normalizeCoffee } from '@/lib/coffee/model';
import { followUpsCard, journalCard, readerCard, skillsCard, type FollowUpsData, type JournalCardData, type ReaderCardData, type SkillsCardData } from '@/lib/today-cards';
import { coffeeCard, type CoffeeCardData } from '@/lib/today-coffee';
import { covers, mealIdea, type CardRecipes } from '@/lib/today-kitchen';
import { sharedJson, summaryPart } from '@/components/today/first-load';
import { setFollowUp } from '@/components/today/follow-ups';
import { useToast } from '@/components/ui/toast';
import { openMyTickets, useUnreadTickets } from '@/components/tickets/unread';

const MOOD_NAMES = ['Rough', 'Meh', 'Okay', 'Good', 'Great'];

/** Today's plate, from Study. Stays out of the way for anyone not using it. */
export function StudyCard({ onDay }: { onDay: (day: StudyDay | null) => void }) {
  const planner = usePlan();
  const data = planner.data;
  const today = planner.today;
  // Tells the page how study stands, so it counts toward the day.
  useEffect(() => {
    if (data) onDay(studyDay(plateView(data.plan, today, data.reviewsDue), data.reviewedToday));
  }, [data, today, onDay]);
  if (!data || (!data.tests.length && !data.plan.tasks.length && !data.plan.deadlines.length)) return null;
  return <div className="td-study"><Plate planner={planner} compact /></div>;
}

/**
 * Skills: what's due for review, a done-for-today mark once enough are answered,
 * and the one next step that would help most. Out of the way until there's a subject.
 */
export function SkillsCard({ onDay }: { onDay: (day: SkillsDay | null) => void }) {
  const [board, setBoard] = useState<SkillsCardData | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const part = await summaryPart('skills') ?? await sharedJson<{ board: BoardSummary }>(`/api/skills?today=${localToday()}`).then((body) => body && skillsCard(body.board));
      if (!cancelled && part) setBoard(part);
    })().catch(() => {});
    return () => { cancelled = true; };
  }, []);
  // Tells the page how today's review stands, so it counts toward the day.
  useEffect(() => { if (board) onDay(board.subjects ? skillsDay(board, REVIEW_DAY_ANSWERS) : null); }, [board, onDay]);

  if (!board || !board.subjects) return null;
  const done = !!skillsDay(board, REVIEW_DAY_ANSWERS)?.done;
  const { step, fading, sme } = board;

  return (
    <section className="td-card td-skills">
      <div className="td-card-head">
        <h2><span aria-hidden>🎯</span> Skills</h2>
        {done ? <span className="td-chip is-done">Reviewed</span> : board.due > 0 ? <span className="td-chip">{board.due} due</span> : null}
      </div>
      <p className="hb-hint">
        {board.due > 0 ? `${board.due} question${board.due === 1 ? '' : 's'} waiting across your subjects.` : 'Nothing due. Practise a weak spot to keep it moving.'}
        {board.streak > 1 ? ` ${board.streak}-day streak.` : ''}
        {fading ? ` ${fading} topic${fading === 1 ? ' is' : 's are'} fading.` : ''}
        {sme ? ` SME in ${sme}.` : ''}
      </p>
      {step && (
        <Link className="td-skills-step" href={step.href}>
          <strong>{step.title}</strong>
          <small>{step.detail}</small>
        </Link>
      )}
      <Link className={`btn ${done ? 'btn-secondary' : 'btn-primary'}`} href={board.due > 0 ? '/skills/review' : '/skills/review?mode=weak'}>
        {board.due > 0 ? `Review ${board.due}` : 'Weak spots'}
      </Link>
    </section>
  );
}

/** A reply to their feedback they haven't read. Shows only while there's one. */
export function TicketRepliesCard({ signedIn }: { signedIn: boolean }) {
  const unread = useUnreadTickets(signedIn);
  if (!unread) return null;
  return (
    <section className="td-card td-ticket-replies">
      <div className="td-card-head">
        <h2><span aria-hidden>💬</span> Your feedback</h2>
        <span className="td-chip">{unread} new</span>
      </div>
      <p className="hb-hint">{unread === 1 ? 'One of your tickets has a reply or an update.' : `${unread} of your tickets have replies or updates.`}</p>
      <button type="button" className="btn btn-primary" onClick={openMyTickets}>Read {unread === 1 ? 'it' : 'them'}</button>
    </section>
  );
}

/** When a brew happened, in a few friendly words. */
function brewWhen(at: string, now: Date): string {
  const then = new Date(at);
  if (Number.isNaN(then.getTime())) return '';
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(then)) / 86_400_000);
  if (days <= 0) return then.getHours() < 12 ? 'this morning' : then.getHours() < 17 ? 'this afternoon' : 'this evening';
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

/** The last brew and a way to log the next. Out of the way for anyone who doesn't use the coffee log. */
export function CoffeeCard({ signedIn }: { signedIn: boolean }) {
  const [data, setData] = useState<CoffeeCardData | null>(null);
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    void (async () => {
      const part = await summaryPart('coffee') ?? await sharedJson<{ data: unknown }>('/api/coffee').then((body) => body && coffeeCard(normalizeCoffee(body.data)));
      if (!cancelled && part) { setData(part); setNow(new Date()); }
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [signedIn]);

  if (!signedIn || !data || !now) return null;
  if (!data.used) return null;
  const { last, week } = data;

  return (
    <section className="td-card td-coffee">
      <div className="td-card-head">
        <h2><span aria-hidden>☕</span> Coffee</h2>
        {data.brews > 0 && <span className="td-chip">{week} this week</span>}
      </div>
      {last ? (
        <p className="hb-hint">
          Last: <span aria-hidden>{last.icon}</span> {last.short}
          {last.bean ? ` · ${last.bean}` : ''}
          {last.rating ? ` · ★ ${last.rating}` : ''}
          {brewWhen(last.at, now) ? ` · ${brewWhen(last.at, now)}` : ''}
        </p>
      ) : (
        <p className="hb-hint">No brews logged yet</p>
      )}
      <Link className="btn btn-primary" href="/recipes?view=coffee#new">Log a brew</Link>
      <Link className="td-more" href="/recipes?view=coffee">Coffee log →</Link>
    </section>
  );
}

/** Quick notes still open, to tick off, and a box to jot another. Out of the way until the first note. */
export function QuickNotesCard() {
  const notes = useQuickNotes();
  if (notes.status !== 'ready' || !notes.data.notes.length) return null;
  const open = openNotes(notes.data).length;
  return (
    <section className="td-card td-quick-notes">
      <div className="td-card-head">
        <h2><span aria-hidden>🗒️</span> Quick notes</h2>
        <span className={`td-chip${open ? '' : ' is-done'}`}>{open ? `${open} open` : 'All checked off'}</span>
      </div>
      <QuickNotesList notes={notes} limit={5} showDone={false} empty="Nothing open." />
      <QuickNoteInput notes={notes} />
      <Link className="td-more" href="/quick-notes">{open > 5 ? `All ${open} notes →` : 'All quick notes →'}</Link>
    </section>
  );
}

/** What you're reading, a tap from where you left off. */
export function ReaderCard() {
  const [shelf, setShelf] = useState<ReaderCardData | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const part = await summaryPart('reader') ?? await sharedJson<{ books: BookMeta[]; progress: Record<string, Progress> }>('/api/reader').then((body) => body && readerCard(body.books, body.progress));
      if (!cancelled && part) setShelf(part);
    })().catch(() => {});
    return () => { cancelled = true; };
  }, []);

  if (!shelf) return null;
  const { reading, finished } = shelf;
  const { book: current, place } = shelf.current ?? {};

  return (
    <section className="td-card td-reader">
      <div className="td-card-head">
        <h2><span aria-hidden>📖</span> Reading</h2>
        {shelf.books > 0 && <span className="td-chip">{reading} on the go{finished ? ` · ${finished} finished` : ''}</span>}
      </div>
      {current && place ? (
        <>
          <Link className="td-reader-book" href={`/reader?book=${encodeURIComponent(current.id)}`}>
            {current.hasCover && <img src={`/api/reader/file?book=${encodeURIComponent(current.id)}&cover=1`} alt="" />}
            <span>
              <strong>{current.title}</strong>
              <small>{progressText(place, current.format)}</small>
              <span className="td-reader-bar"><span style={{ width: `${Math.round(place.pct * 100)}%` }} /></span>
            </span>
          </Link>
          <Link className="td-more" href="/reader">{reading > 1 ? `${reading - 1} more on the go →` : 'All your books →'}</Link>
        </>
      ) : (
        <>
          <p className="hb-hint">{shelf.books ? 'Nothing on the go. Pick something off the shelf.' : 'Your own books and notes, on your phone and iPad, with or without a connection.'}</p>
          <Link className="btn btn-secondary" href="/reader">{shelf.books ? 'Open your books' : 'Add a book'}</Link>
        </>
      )}
    </section>
  );
}

const NO_ENTRY: JournalCardData = { written: false, text: '', mood: null, talks: 0, before: 0 };

/** Today's journal entry: tap a mood right here, or open the page to write. */
export function JournalCard({ today, signedIn, onWritten }: { today: DateKey; signedIn: boolean; onWritten: (written: boolean) => void }) {
  const [state, setState] = useState<'loading' | 'ready' | 'signed-out' | 'error'>(signedIn ? 'loading' : 'signed-out');
  /** Today's entry as the card shows it, and the days in a row up to yesterday. */
  const [card, setCard] = useState<JournalCardData>(NO_ENTRY);

  useEffect(() => {
    if (!signedIn) {
      setState('signed-out');
      setCard(NO_ENTRY);
      onWritten(false);
      return;
    }
    let cancelled = false;
    setState('loading');
    (async () => {
      try {
        let part = await summaryPart('journal');
        if (cancelled) return;
        if (!part) {
          const [one, all] = await Promise.all([
            fetch(`/api/journal?date=${today}`, { cache: 'no-store' }),
            fetch('/api/journal', { cache: 'no-store' }),
          ]);
          if (cancelled) return;
          if (one.status === 401) { setState('signed-out'); return; }
          const [day, list] = await Promise.all([one.json(), all.json()]);
          if (cancelled) return;
          if (!day.success || !list.success) throw new Error('Not loaded');
          part = journalCard(day.entry, (list.entries as JournalSummary[]).map((s) => s.date), today);
        }
        setCard(part);
        setState('ready');
        onWritten(part.written);
      } catch {
        if (!cancelled) setState('error');
      }
    })();
    return () => { cancelled = true; };
    // onWritten only reports; it isn't a reason to load again.
  }, [today, signedIn]);

  const setMood = async (value: Mood) => {
    const mood = card.mood === value ? null : value;
    const previous = card;
    const written = Boolean(card.text.trim() || mood || card.talks);
    setCard({ ...card, mood, written });
    onWritten(written);
    const res = await fetch('/api/journal', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: today, text: card.text, mood, today }),
    }).catch(() => null);
    if (!res?.ok) {
      setCard(previous);
      onWritten(previous.written);
    }
  };

  const words = wordCount(card.text);
  const streak = card.before + (card.written ? 1 : 0);

  return (
    <section className="td-card td-journal">
      <div className="td-card-head">
        <h2><span aria-hidden>📓</span> Journal</h2>
        {state === 'ready' && <span className={`td-chip${card.written ? ' is-done' : ''}`}>🔥 {streak} day{streak === 1 ? '' : 's'}</span>}
      </div>
      {state === 'loading' && <p className="hb-hint">Loading…</p>}
      {state === 'error' && <><p className="hb-hint">Couldn’t open your journal.</p><Link className="btn btn-secondary" href="/journal">Open journal</Link></>}
      {state === 'signed-out' && (
        <>
          <p className="hb-hint">A private place to write, one entry a day. It’s kept in your account and only you can read it.</p>
          <button type="button" className="btn btn-secondary" onClick={() => window.dispatchEvent(new Event('site:sign-in'))}>Sign in to write</button>
        </>
      )}
      {state === 'ready' && (
        <>
          <div className="td-moods" role="radiogroup" aria-label="Today’s mood">
            {MOODS.map((face, i) => {
              const value = (i + 1) as Mood;
              return <button key={face} type="button" role="radio" aria-checked={card.mood === value} aria-label={MOOD_NAMES[i]} title={MOOD_NAMES[i]} onClick={() => setMood(value)}>{face}</button>;
            })}
          </div>
          {words > 0 ? (
            <>
              <p className="td-journal-preview">{markdownToPlain(card.text)}</p>
              <Link className="btn btn-secondary" href="/journal">Keep writing · {words.toLocaleString()} word{words === 1 ? '' : 's'}</Link>
            </>
          ) : (
            <>
              <p className="hb-hint td-prompt">{promptFor(today)}</p>
              <Link className="btn btn-primary" href="/journal">Write today’s entry</Link>
            </>
          )}
        </>
      )}
    </section>
  );
}

const followUpId = (f: OpenFollowUp) => `${f.date}/${f.talkId}/${f.index}`;

/** What you said you'd do, from the journal's talks: ticked here or there, it's the same tick. Out of the way when there's nothing. */
export function FollowUpsCard({ today, signedIn }: { today: DateKey; signedIn: boolean }) {
  const [data, setData] = useState<FollowUpsData | null>(null);
  const toast = useToast();

  useEffect(() => {
    if (!signedIn) { setData(null); return; }
    let cancelled = false;
    void (async () => {
      const part = await summaryPart('followUps') ?? await sharedJson<{ todo: OpenFollowUp[] }>(`/api/journal?today=${today}`).then((body) => body && followUpsCard(body.todo));
      if (!cancelled && part) setData(part);
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [today, signedIn]);

  if (!data?.total) return null;

  const mark = async (f: OpenFollowUp, done: boolean) => {
    const before = data;
    if (done) setData({ shown: data.shown.filter((x) => followUpId(x) !== followUpId(f)), total: data.total - 1 });
    try {
      setData(followUpsCard(await setFollowUp(f, done)));
      if (done) toast.show(`Done: ${f.text}`, { action: { label: 'Undo', run: () => void mark(f, false) } });
    } catch (e) {
      if (done) setData(before);
      toast.show(e instanceof Error ? e.message : 'That didn’t save. Try again.');
    }
  };

  const more = data.total - data.shown.length;
  return (
    <section className="td-card td-followups">
      <div className="td-card-head">
        <h2><span aria-hidden>📌</span> From your journal</h2>
        <span className="td-chip">{data.total} to follow up</span>
      </div>
      <ul className="td-follow">
        {data.shown.map((f) => (
          <li key={followUpId(f)}>
            <button type="button" className="td-follow-check" aria-label={`Done: ${f.text}`} onClick={() => void mark(f, true)}><span aria-hidden /></button>
            <Link href={`/journal?date=${f.date}`}>
              <strong>{f.text}</strong>
              <small>{f.when ? `${f.when} · ` : ''}{new Date(`${f.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</small>
            </Link>
          </li>
        ))}
      </ul>
      {more > 0 && <Link className="td-more" href="/journal">{more} more →</Link>}
    </section>
  );
}

/** What's for dinner and what to buy: the kitchen, without leaving the day. */
export function KitchenCard({ today, signedIn, known }: { today: DateKey; signedIn: boolean; /** Whether there's an account is settled, so what's asked for is asked once. */ known: boolean }) {
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  /** The few recipes the page's first answer sent, until the kitchen needs one that isn't among them. */
  const [sent, setSent] = useState<CardRecipes | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [newItem, setNewItem] = useState('');
  /** Meals ticked here just now, to offer to the food log. */
  const [justCooked, setJustCooked] = useState<string[]>([]);
  const kitchen = useKitchen(signedIn);

  useEffect(() => {
    if (!known) return;
    let cancelled = false;
    void (async () => {
      const part = signedIn ? await summaryPart('recipes') : null;
      const all = part?.recipes ?? (await sharedJson<{ recipes?: Recipe[] }>('/api/recipes'))?.recipes;
      if (cancelled) return;
      if (part) setSent(part);
      if (Array.isArray(all)) setRecipes(all);
      setLoaded(true);
    })();
    return () => { cancelled = true; };
  }, [signedIn, known]);

  // Something else is planned now, or was already on this device: get the whole book.
  const short = !!sent && !!kitchen.household && !covers(sent, kitchen.state, today);
  useEffect(() => {
    if (!short) return;
    let cancelled = false;
    void sharedJson<{ recipes?: Recipe[] }>('/api/recipes').then((body) => {
      if (cancelled || !Array.isArray(body?.recipes)) return;
      setRecipes(body.recipes);
      setSent(null);
    });
    return () => { cancelled = true; };
  }, [short]);

  const cookable = useMemo(() => recipesFor(recipes, kitchen.state), [recipes, kitchen.state]);
  const { week, tonight, prep } = useMemo(() => mealsToday(cookable, kitchen.state, today), [cookable, kitchen.state, today]);
  const toBuy = useMemo(() => groceriesLeft(cookable, kitchen.state, week, today), [cookable, kitchen.state, week, today]);
  // Nothing planned: the recipe you're closest to having everything for.
  const idea = useMemo(() => (tonight.length ? null : mealIdea(cookable, kitchen.state)), [tonight.length, cookable, kitchen.state]);
  const ideaMissing = idea ? missingIngredients(idea, kitchen.state).length : 0;

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItem.trim()) return;
    kitchen.addListItem(newItem);
    setNewItem('');
  };

  return (
    <section className="td-card td-kitchen">
      <div className="td-card-head">
        <h2><span aria-hidden>🍳</span> Kitchen</h2>
        {toBuy > 0 && <span className="td-chip">🛒 {toBuy} to buy</span>}
      </div>

      {!loaded ? <p className="hb-hint">Loading…</p> : tonight.length > 0 ? (
        <ul className="td-meals" aria-label="On the plan today">
          {tonight.map(({ entry, recipe }) => (
            <li key={entry.id} className={entry.cooked ? 'is-done' : ''}>
              <button type="button" className="td-meal-check" aria-pressed={!!entry.cooked} aria-label={entry.cooked ? `${recipe.title}: not cooked yet` : `${recipe.title}: cooked`}
                onClick={() => { setJustCooked((ids) => [...ids.filter((id) => id !== entry.id), ...(entry.cooked ? [] : [entry.id])]); if (entry.cooked) kitchen.uncookEntry(week, entry); else kitchen.cook(recipe, entry.servings, { week, entry }); }}>{entry.cooked ? '✓' : ''}</button>
              <Link className="td-meal-title" href={`/recipes?recipe=${encodeURIComponent(recipe.slug)}&servings=${entry.servings}`}>{recipe.title}</Link>
              <small>serves {entry.servings}</small>
              <Link className="td-meal-cook" href={`/recipes?recipe=${encodeURIComponent(recipe.slug)}&servings=${entry.servings}&cook=1`} aria-label={`Cook ${recipe.title}`}>Cook</Link>
            </li>
          ))}
        </ul>
      ) : idea ? (
        <p className="hb-hint">Nothing planned today. How about <Link className="td-inline" href={`/recipes?recipe=${encodeURIComponent(idea.slug)}`}>{idea.title}</Link>{kitchen.state.have.length ? `? You’d need ${ideaMissing} more thing${ideaMissing === 1 ? '' : 's'}.` : '?'}</p>
      ) : <p className="hb-hint">Nothing planned today.</p>}
      {tonight.filter(({ entry }) => entry.cooked && justCooked.includes(entry.id)).map(({ entry, recipe }) => (
        <CookedOffer key={entry.id} recipeId={recipe.id} plan={entry.id} date={today} servings={entry.servings} />
      ))}
      {prep.length > 0 && <p className="hb-hint">Meal prep to cook this week: {prep.map((p) => p.recipe.title).join(', ')}</p>}

      <form className="td-add" onSubmit={add}>
        <input aria-label="Add to the grocery list" placeholder={(kitchen.household?.members.length ?? 0) > 1 ? 'Add to the shared grocery list…' : 'Add to the grocery list…'} maxLength={120} value={newItem} onChange={(e) => setNewItem(e.target.value)} enterKeyHint="done" />
        <button type="submit" className="btn btn-secondary" disabled={!newItem.trim()}>Add</button>
      </form>
      <div className="td-links">
        <Link href="/recipes?view=list">🛒 Grocery list{toBuy ? ` (${toBuy})` : ''}</Link>
        <Link href="/recipes?view=pantry">🥫 Pantry</Link>
        <Link href="/recipes?view=week">🗓️ Meal plan</Link>
        <Link href="/recipes">🍳 Recipes</Link>
      </div>
    </section>
  );
}
