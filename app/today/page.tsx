'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import HabitCard from '@/components/habits/HabitCard';
import ChoreCard from '@/components/chores/ChoreCard';
import { useChores } from '@/components/chores/useChores';
import { useHabits } from '@/components/habits/useHabits';
import RecapOffer from '@/components/recap/RecapOffer';
import OfflineNote from '@/components/offline/OfflineNote';
import { keep, known, PATIENCE_MS } from '@/components/offline/outbox';
import { useKeepOffline } from '@/components/offline/prepare';
import { notesLinks, useTiedPages } from '@/components/daily/notes-links';
import WorkInNotes from '@/components/daily/WorkInNotes';
import { isActive } from '@/lib/habits/habits';
import { freezeState, habitMeta, habitXp, isDueOn, isWeekly, plantState } from '@/lib/habits/stats';
import { Plant } from '@/components/habits/Garden';
import { habitColor } from '@/components/habits/HabitCard';
import type { DateKey } from '@/lib/habits/dates';
import type { Habit, HabitLog } from '@/lib/habits/habits';
import type { Chore, ChoresData } from '@/lib/chores/chores';
import { levelOf, noXp, type XpSources } from '@/lib/progress/sources';
import { loadProgress, loadQuestion, loadWorkout, loadXp } from '@/components/today/cards';
import { summaryHasAccount, summaryPart, useSummaryVisit } from '@/components/today/first-load';
import LevelInfo from '@/components/progress/LevelInfo';
import ExamHelpBanner from '@/components/study/ExamHelpBanner';
import { isOpen as choreOpen, latestEntry } from '@/lib/chores/chores';
import { byUrgency, choreXp, chorePlant, dueStatus } from '@/lib/chores/stats';
import { formatRelativeDay } from '@/lib/workout/session-insights';
import type { QuestionStatus } from '@/lib/daily/grade';
import { TRACK_LABEL } from '@/lib/daily/types';
import type { ProgressCardData, QuestionCardData, WorkoutCardData } from '@/lib/today-cards';
import { readTodayHidden, type TodayCard } from '@/lib/today-prefs';
import { dayProgress, type SkillsDay, type StudyDay } from '@/lib/today-progress';
import { CoffeeCard, FollowUpsCard, JournalCard, KitchenCard, QuickNotesCard, ReaderCard, SkillsCard, StudyCard, TicketRepliesCard } from './DayCards';
import '../habits/habits.css';
import '../chores/chores.css';
import '../study/study.css';
import '../study/plan.css';
import './today.css';

const STATUS: Record<QuestionStatus, string> = { solved: '✅ Solved', partial: '🟡 Partly right', wrong: '❌ Answered', studied: '📖 Studied' };

/** "today", "3 days ago", or a date as it's written. */
function when(at: string) {
  const said = formatRelativeDay(at);
  return /^(Today|Yesterday|\d+ days ago)$/.test(said) ? said.toLowerCase() : said;
}

function greeting(now = new Date()) {
  const h = now.getHours();
  return h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

/** One page for the day: the question, the habits to tick off, chores that are due, and where workouts stand. */
export default function TodayPage() {
  const h = useHabits();
  const { data, today } = h;
  useKeepOffline('/today');
  const ch = useChores();
  const me = ch.household?.me ?? null;
  // The page's first answer says there's an account even when the habits in it couldn't be
  // read, so that costs the Habits card and not the page.
  const [account, setAccount] = useState(false);
  useSummaryVisit();
  useEffect(() => {
    let cancelled = false;
    void summaryHasAccount().then((yes) => { if (!cancelled && yes) setAccount(true); });
    return () => { cancelled = true; };
  }, []);
  const signedIn = h.mode === 'account' || (account && h.mode !== 'device');
  /** Undefined while they load; null when there's no question, or no telling how it stands; 'offline' when the question couldn't be had. */
  const [question, setQuestion] = useState<QuestionCardData | null | 'offline' | undefined>(undefined);
  const [standing, setStanding] = useState<ProgressCardData | null | undefined>(undefined);
  const [workout, setWorkout] = useState<WorkoutCardData | 'offline' | null>(null);
  /** The level panel, opened from the level badge (or /today#level). */
  const [showLevel, setShowLevel] = useState(false);
  const [journalWritten, setJournalWritten] = useState(false);
  /** How Study and Skills stand today, told by their cards. */
  const [study, setStudy] = useState<StudyDay | null>(null);
  const [skills, setSkills] = useState<SkillsDay | null>(null);
  useEffect(() => { if (window.location.hash === '#level') setShowLevel(true); }, []);

  // What this account has taken off the page. Held back until known, so a hidden card never flashes up.
  const [savedHidden, setSavedHidden] = useState<TodayCard[] | null>(null);
  const [hiddenError, setHiddenError] = useState('');
  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    // With no connection, the cards they'd taken off stay off.
    const kept = () => { if (!cancelled) setSavedHidden((now) => now ?? readTodayHidden(known('today-hidden'))); };
    const slow = setTimeout(() => { if (known('today-hidden')) kept(); }, PATIENCE_MS);
    summaryPart('hidden').then(async (part) => part?.cards ?? readTodayHidden((await fetch('/api/today', { cache: 'no-store' }).then((r) => r.json())).hidden))
      .then((cards) => { if (cancelled) return; setSavedHidden(cards); keep('today-hidden', cards); })
      .catch(kept)
      .finally(() => clearTimeout(slow));
    return () => { cancelled = true; };
  }, [signedIn]);
  const hidden = signedIn ? savedHidden : h.mode === 'loading' ? null : [];
  const showQuestion = !!hidden && !hidden.includes('question');
  const showStudy = signedIn && !!hidden && !hidden.includes('study');
  const showReader = signedIn && !!hidden && !hidden.includes('reader');
  const showSkills = signedIn && !!hidden && !hidden.includes('skills');
  const showNotes = signedIn && !!hidden && !hidden.includes('notes');

  const setCardShown = async (card: TodayCard, shown: boolean) => {
    const before = savedHidden ?? [];
    const next = shown ? before.filter((c) => c !== card) : [...before, card];
    setSavedHidden(next);
    setHiddenError('');
    const res = await fetch('/api/today', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hidden: next }) }).catch(() => null);
    if (!res?.ok) {
      setSavedHidden(before);
      setHiddenError('That didn’t save. Try again.');
    } else keep('today-hidden', next);
  };

  // Today's question, and how the question streak stands. On a hidden card the question isn't
  // read; how the streak stands still counts toward the level.
  const settled = signedIn || h.mode === 'device';
  const wantsQuestion = settled && showQuestion;
  useEffect(() => {
    if (!wantsQuestion) return;
    let cancelled = false;
    loadQuestion(today).catch(() => 'offline' as const).then((card) => { if (!cancelled) setQuestion(card); });
    return () => { cancelled = true; };
  }, [wantsQuestion, today]);
  useEffect(() => {
    if (!settled) return;
    let cancelled = false;
    loadProgress(today, signedIn).catch(() => null).then((p) => { if (!cancelled) setStanding(p); });
    return () => { cancelled = true; };
  }, [settled, signedIn, today]);

  // Workouts (signed in only; signed out the tracker is a demo).
  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    loadWorkout().catch(() => null).then((w) => { if (!cancelled) setWorkout(w ?? 'offline'); });
    return () => { cancelled = true; };
  }, [signedIn]);

  const [otherXp, setOtherXp] = useState<XpSources | null>(null);
  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    loadXp(true, 'habits', 'chores').then((xp) => { if (!cancelled) setOtherXp(xp); }).catch(() => { /* no level shown */ });
    return () => { cancelled = true; };
  }, [signedIn]);

  const frozen = useMemo(() => freezeState(data, today).frozen, [data, today]);
  const xpSources = { ...(otherXp ?? noXp()), questions: standing?.xp ?? otherXp?.questions ?? 0, habits: habitXp(data, today), chores: choreXp(ch.data, me) };
  const level = levelOf(xpSources);
  // Chores due in the next week, overdue first (yours or anyone's), plus chores completed today.
  const openChores = ch.data.chores.filter(choreOpen);
  const choreById = new Map(ch.data.chores.map((x) => [x.id, x]));
  const doneTodayMap = new Map<string, { chore: Chore; entryId: string }>();
  for (const e of ch.data.log) {
    if (e.date !== today || e.skipped) continue;
    const chore = choreById.get(e.choreId);
    if (!chore) continue;
    if (chore.assignee && chore.assignee !== me && e.by !== me) continue;
    if (latestEntry(ch.data, chore.id)?.id === e.id) {
      doneTodayMap.set(chore.id, { chore, entryId: e.id });
    }
  }
  const doneTodayChores = [...doneTodayMap.values()];
  const doneTodayIds = new Set(doneTodayChores.map((x) => x.chore.id));
  const dueChores = byUrgency(openChores.filter((x) => !doneTodayIds.has(x.id) && ['overdue', 'today', 'soon'].includes(dueStatus(x, today).status) && (!x.assignee || x.assignee === me)));
  const lateChores = dueChores.filter((x) => dueStatus(x, today).status === 'overdue').length;
  const todayChores = dueChores.filter((x) => dueStatus(x, today).status === 'today').length;
  const habits = data.habits.filter((x) => isActive(x) && (isWeekly(x) || isDueOn(x, today)));
  const daily = habits.filter((x) => !isWeekly(x));
  const doneDaily = daily.filter((x) => (data.log[today]?.[x.id] ?? 0) >= x.target).length;
  const dateText = new Date(`${today}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

  // A hidden question doesn't count toward the day. Its XP still counts toward her level.
  const core = (showQuestion && question !== 'offline' && question) || undefined;
  const streak = standing?.streak ?? 0;
  // Today's question's page in Notes, if it's been made.
  const tied = useTiedPages(core ? [core.id] : [], signedIn);

  // The day at a glance: the question, each daily habit, chores due/done today, study, skills, a workout,
  // and the journal once signed in. A card taken off the page doesn't count.
  const pendingDueToday = dueChores.filter((x) => ['overdue', 'today'].includes(dueStatus(x, today).status)).length;
  const choresDoneToday = doneTodayChores.length;
  const { total: dayTotal, done: dayDone, left: dayLeft } = dayProgress({
    question: core ? { done: !!core.status } : null,
    habits: { due: daily.length, done: doneDaily },
    chores: { pending: pendingDueToday, done: choresDoneToday },
    journal: signedIn ? { done: journalWritten } : null,
    study: showStudy ? study : null,
    skills: showSkills ? skills : null,
    // A workout habit already shows it.
    workedOut: workout !== 'offline' && !!workout?.today && !daily.some((x) => x.link === 'workout'),
  });

  return (
    <div className="td animate-fade-in">
      <header className="td-head">
        <div>
          <h1>{greeting()}</h1>
          <p>{dateText}</p>
        </div>
        {h.mode !== 'loading' && h.mode !== 'error' && (!signedIn || otherXp) && (
          <button type="button" className="hb-level hb-level-btn" aria-expanded={showLevel} aria-controls="level"
            title={`${level.xp} XP total. Tap for what your level means.`} onClick={() => setShowLevel((v) => !v)}>
            <span className="hb-level-badge">Lv {level.level}</span>
            <div className="hb-level-text">
              <strong>{level.title}</strong>
              <div className="hb-level-bar" role="progressbar" aria-label="XP to next level" aria-valuemin={0} aria-valuemax={level.size} aria-valuenow={level.into}>
                <span style={{ width: `${(level.into / level.size) * 100}%` }} />
              </div>
              <small>{level.into} / {level.size} XP to level {level.level + 1}</small>
            </div>
            <span className="hb-level-more" aria-hidden>{showLevel ? '▲' : 'ⓘ'}</span>
          </button>
        )}
      </header>

      {dayTotal > 0 && (
        <div className="td-progress" role="group" aria-label="Today’s progress">
          <div className="progress-label"><span>{dayDone === dayTotal ? '✨ All done for today' : `${dayDone} of ${dayTotal} done today`}</span><span>{dayLeft}</span></div>
          <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={dayTotal} aria-valuenow={dayDone}><div style={{ width: `${(dayDone / dayTotal) * 100}%` }} /></div>
        </div>
      )}

      {signedIn && <p className="td-open"><Link href="/open">Everything open, on every list →</Link></p>}

      {showLevel && h.mode !== 'loading' && h.mode !== 'error' && (
        <LevelInfo sources={xpSources} weeks={standing?.weeks} onClose={() => setShowLevel(false)} />
      )}

      <OfflineNote />

      {signedIn && <ExamHelpBanner />}

      {h.mode === 'device' && (
        <div className="hb-banner">
          <span>Habits and answers are kept on this device only.</span>
          <button type="button" className="hb-small-btn" onClick={() => window.dispatchEvent(new Event('site:sign-in'))}>Sign in to keep them</button>
        </div>
      )}
      {ch.error && <div className="hb-banner is-error" role="alert"><span>{ch.error}</span><button type="button" className="hb-small-btn" onClick={ch.clearError}>OK</button></div>}
      {h.error && <div className="hb-banner is-error" role="alert"><span>{h.error}</span><button type="button" className="hb-small-btn" onClick={h.clearError}>OK</button></div>}
      {h.mode === 'error' && <div className="hb-banner is-error"><span>{signedIn ? 'Couldn’t load your habits.' : 'Couldn’t load your day.'}</span><button type="button" className="hb-small-btn" onClick={h.reload}>Try again</button></div>}

      {/* Two columns that stack on their own, so a long habit list leaves no gap beside it. */}
      <div className="td-grid">
        <div className="td-col">
          {signedIn && <RecapOffer className="td-recap" />}
          {/* Today's question */}
          {showQuestion && (
            <section className={`td-card td-question${core ? ` is-${core.track}` : ''}`}>
              <div className="td-card-head">
                <h2><span aria-hidden>🧠</span> Today’s question</h2>
                {standing !== undefined && question !== 'offline' && <span className="td-chip">🔥 {streak} day{streak === 1 ? '' : 's'}</span>}
              </div>
              {question === undefined ? <p className="hb-hint">Loading…</p> : question === 'offline' ? <p className="hb-hint">Couldn’t load the question. It needs a connection.</p> : !core ? (
                <>
                  <p className="hb-hint">No question today yet.</p>
                  <Link className="btn btn-secondary" href="/daily#archive">Try one from the archive</Link>
                </>
              ) : (
                <>
                  <p className="td-eyebrow">
                    {core.boss ? '👹 Boss problem · ' : ''}{TRACK_LABEL[core.track]} · {core.topic} · difficulty {core.difficulty}
                  </p>
                  <h3 className="td-question-title">{core.title}</h3>
                  {core.status ? (
                    <>
                      <p className="td-status">{STATUS[core.status]}{standing?.doneToday ? ' · streak kept' : ''}</p>
                      <Link className="btn btn-secondary" href="/daily">See the solution{core.bonus ? ` and ${core.bonus} bonus` : ''}</Link>
                    </>
                  ) : (
                    <>
                      <p className="hb-hint">{streak ? `Answer it to make it ${streak + 1} days in a row.` : 'Answer it to start a streak.'}</p>
                      <Link className="btn btn-primary" href="/daily">Answer it</Link>
                    </>
                  )}
                  {signedIn && <WorkInNotes className="dq-notes td-notes" question={core.id} date={core.date} pages={notesLinks(core, core.date, tied).pages} signedIn />}
                </>
              )}
            </section>
          )}

          <TicketRepliesCard signedIn={signedIn} />

          <CoffeeCard signedIn={signedIn} />

          {showStudy && <StudyCard onDay={setStudy} />}

          {showSkills && <SkillsCard onDay={setSkills} />}

          <JournalCard today={today} signedIn={signedIn} onWritten={setJournalWritten} />

          <FollowUpsCard today={today} signedIn={signedIn} />

          {showNotes && <QuickNotesCard />}

          {showReader && <ReaderCard />}

          {/* Workout */}
          <section className="td-card td-workout">
            <div className="td-card-head">
              <h2><span aria-hidden>🏋️</span> Workout</h2>
              {workout && workout !== 'offline' && <span className="td-chip">{workout.thisWeek} this week</span>}
            </div>
            {!signedIn ? (
              <>
                <p className="hb-hint">Sign in to track workouts here. Without an account the tracker runs as a demo.</p>
                <Link className="btn btn-secondary" href="/workout">Try the tracker</Link>
              </>
            ) : !workout ? <p className="hb-hint">Loading…</p> : workout === 'offline' ? (
              <>
                <p className="hb-hint">Couldn’t load your history. You can still log a workout: it’s sent when you’re back online.</p>
                <Link className="btn btn-primary" href="/workout">Start a workout</Link>
              </>
            ) : (
              <>
                <p className="td-status">
                  {workout.last ? <>Last: <strong>{workout.last.name}</strong>, {when(workout.last.at)}</> : 'No workouts logged yet.'}
                </p>
                {workout.weekStreak > 0 && <p className="hb-hint">🔥 {workout.weekStreak}-week streak</p>}
                <Link className="btn btn-primary" href="/workout">{workout.thisWeek ? 'Start another workout' : 'Start a workout'}</Link>
              </>
            )}
          </section>
        </div>
        <div className="td-col is-wide">
          {/* Habits */}
          <section className="td-card td-habits">
            <div className="td-card-head">
              <h2><span aria-hidden>✅</span> Habits</h2>
              {daily.length > 0 && <span className={`td-chip${doneDaily === daily.length ? ' is-done' : ''}`}>{doneDaily} of {daily.length} done</span>}
            </div>
            {h.mode === 'loading' ? <p className="hb-hint">Loading…</p> : h.mode === 'error' ? <p className="hb-hint">Couldn’t load your habits.</p> : habits.length === 0 ? (
              <>
                <p className="hb-hint">{data.habits.some(isActive) ? 'Nothing due today. Enjoy it.' : 'No habits yet. Start with one small one.'}</p>
                <Link className="btn btn-secondary" href="/habits">{data.habits.some(isActive) ? 'Open habits' : 'Pick a habit'}</Link>
              </>
            ) : (
              <>
                <div className="hb-list">
                  {habits.map((habit) => (
                    <HabitCard key={habit.id} habit={habit} value={data.log[today]?.[habit.id]} meta={habitMeta(habit, data.log, today, today, frozen)}
                      onSet={(value) => h.dispatch({ type: 'log', habitId: habit.id, date: today, value })} />
                  ))}
                </div>
                <Link className="td-more" href="/habits">Garden, stats and editing →</Link>
              </>
            )}
          </section>

          <KitchenCard today={today} signedIn={signedIn} known={settled || h.mode === 'error'} />

          {/* Chores */}
          <section className="td-card td-chores">
            <div className="td-card-head">
              <h2><span aria-hidden>🧹</span> Chores</h2>
              {(ch.mode === 'account' || ch.mode === 'device') && (openChores.length > 0 || choresDoneToday > 0) && (
                <span className={`td-chip${dueChores.length ? '' : ' is-done'}${lateChores ? ' is-late' : ''}`}>
                  {lateChores ? `${lateChores} overdue` : todayChores ? `${todayChores} due today` : dueChores.length ? `${dueChores.length} this week` : 'All caught up'}
                </span>
              )}
            </div>
            {ch.mode === 'loading' ? <p className="hb-hint">Loading…</p> : ch.mode === 'error' ? <p className="hb-hint">Couldn’t load your chores. <Link className="td-inline" href="/chores">Open Chores</Link></p> : openChores.length === 0 && choresDoneToday === 0 ? (
              <>
                <p className="hb-hint">Keep track of vacuuming, the bathroom, the vet, and share the list with your household.</p>
                <Link className="btn btn-secondary" href="/chores">Set up chores</Link>
              </>
            ) : dueChores.length === 0 && choresDoneToday === 0 ? (
              <>
                <p className="hb-hint">Nothing due in the next week.</p>
                <Link className="td-more" href="/chores">All chores →</Link>
              </>
            ) : (
              <>
                {dueChores.length > 0 && (
                  <div className="hb-list">
                    {dueChores.slice(0, 8).map((chore) => (
                      <ChoreCard key={chore.id} chore={chore} data={ch.data} today={today} members={ch.household?.members ?? []} me={me}
                        onDone={() => ch.dispatch({ type: 'done', id: chore.id, date: today })}
                        onUndo={(entryId) => ch.dispatch({ type: 'undo', entryId })} />
                    ))}
                  </div>
                )}
                {doneTodayChores.length > 0 && (
                  <ul className="td-done-chores" aria-label="Completed today">
                    {doneTodayChores.map(({ chore, entryId }) => (
                      <li key={chore.id}>
                        <span aria-hidden>{chore.emoji}</span>
                        <span className="td-done-name">{chore.name}</span>
                        <small>Done today</small>
                        <button type="button" className="hb-text-btn" onClick={() => ch.dispatch({ type: 'undo', entryId })}>Undo</button>
                      </li>
                    ))}
                  </ul>
                )}
                <Link className="td-more" href="/chores">{dueChores.length > 8 ? `${dueChores.length - 8} more this week →` : 'All chores →'}</Link>
              </>
            )}
          </section>
        </div>
      </div>

      {(h.mode === 'account' || h.mode === 'device') && (
        <TodayGarden habits={data.habits} log={data.log} chores={openChores.filter((x) => x.repeat)} choresData={ch.data} today={today} frozen={frozen} />
      )}

      {signedIn && savedHidden && (
        <details className="td-card td-options">
          <summary>Choose what’s on this page</summary>
          <label className="sd-check">
            <input type="checkbox" checked={showQuestion} onChange={(e) => setCardShown('question', e.target.checked)} />
            <span>
              <strong>Today’s question</strong>
              <small>The daily engineering question. Hidden, it stops counting toward your day and showing as new. Questions stays in Explore.</small>
            </span>
          </label>
          <label className="sd-check">
            <input type="checkbox" checked={showStudy} onChange={(e) => setCardShown('study', e.target.checked)} />
            <span>
              <strong>PA Today</strong>
              <small>What’s waiting in Study, when there’s anything in it. PA Today stays in Explore.</small>
            </span>
          </label>
          <label className="sd-check">
            <input type="checkbox" checked={showReader} onChange={(e) => setCardShown('reader', e.target.checked)} />
            <span>
              <strong>Reading</strong>
              <small>The book you’re partway through. The Reader stays in Explore.</small>
            </span>
          </label>
          <label className="sd-check">
            <input type="checkbox" checked={showSkills} onChange={(e) => setCardShown('skills', e.target.checked)} />
            <span>
              <strong>Skills</strong>
              <small>Questions due across your subjects and the next step, once you have a subject. Skills stays in Explore.</small>
            </span>
          </label>
          <label className="sd-check">
            <input type="checkbox" checked={showNotes} onChange={(e) => setCardShown('notes', e.target.checked)} />
            <span>
              <strong>Quick notes</strong>
              <small>Notes you’ve jotted down and not checked off yet, once you have any. Quick notes stay in Explore.</small>
            </span>
          </label>
          {hiddenError && <p className="sd-warning" role="alert">{hiddenError}</p>}
        </details>
      )}
    </div>
  );
}

/** Every plant at once: habits and chores side by side, with how many need some care. */
function TodayGarden({ habits, log, chores, choresData, today, frozen }: { habits: Habit[]; log: HabitLog; chores: Chore[]; choresData: ChoresData; today: DateKey; frozen: Set<DateKey> }) {
  const plants = [
    ...habits.filter(isActive).map((habit) => ({ id: `h-${habit.id}`, href: '/habits#garden', kind: 'Habit', item: habit, ...plantState(habit, log, today, frozen) })),
    ...chores.map((chore) => ({ id: `c-${chore.id}`, href: '/chores#garden', kind: 'Chore', item: chore, ...chorePlant(chore, choresData, today) })),
  ];
  if (!plants.length) return null;
  const thriving = plants.filter((p) => p.mood === 'thriving').length;
  const thirsty = plants.filter((p) => p.mood === 'wilting').length;
  const watered = plants.filter((p) => p.wateredToday).length;
  const grown = plants.filter((p) => p.stage >= 5).length;

  return (
    <section className="td-card td-garden">
      <div className="td-card-head">
        <h2><span aria-hidden>🌱</span> Your garden</h2>
        <span className="td-chip">{plants.length} plant{plants.length === 1 ? '' : 's'}</span>
      </div>
      <p className="td-garden-stats">
        <span>🌞 {thriving} thriving</span>
        {thirsty > 0 && <span className="is-late">🥀 {thirsty} need{thirsty === 1 ? 's' : ''} water</span>}
        <span>💧 {watered} watered today</span>
        {grown > 0 && <span>🌸 {grown} in bloom</span>}
      </p>
      <ul className="td-plants">
        {plants.map((p) => (
          <li key={p.id} style={habitColor(p.item)}>
            <Link href={p.href} title={`${p.kind}: ${p.item.name} · ${p.stageName}`}>
              <Plant stage={p.stage} mood={p.mood} watered={p.wateredToday} label={`${p.item.name}: ${p.stageName}, ${p.mood}`} />
              <span className="td-plant-name"><span aria-hidden>{p.item.emoji}</span> {p.item.name}</span>
              <span className="td-plant-stage">{p.stageName}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
