'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { loadHabitCount, loadProgress, loadQuestion, loadWorkout, loadXp } from '@/components/today/cards';
import { startSummary, useSummaryVisit } from '@/components/today/first-load';
import { localToday } from '@/lib/habits/dates';
import { levelOf } from '@/lib/progress/sources';
import { formatRelativeDay } from '@/lib/workout/session-insights';
import type { QuestionStatus } from '@/lib/daily/grade';
import { TRACK_LABEL } from '@/lib/daily/types';
import type { QuestionCardData, WorkoutCardData } from '@/lib/today-cards';

type DailyState = {
  /** Undefined: it couldn't be had. */
  question: QuestionCardData | null | undefined;
  streak: number;
  habits: { done: number; due: number };
  /** Null: the XP couldn't be had. */
  level: ReturnType<typeof levelOf> | null;
};

const STATUS: Record<QuestionStatus, string> = { solved: '✅ Solved', partial: '🟡 Partly right', wrong: '❌ Answered', studied: '📖 Studied' };

async function loadDaily(today: string, signedIn: boolean): Promise<DailyState> {
  const [question, progress, habits, xp] = await Promise.all([loadQuestion(today).catch(() => undefined), loadProgress(today, signedIn), loadHabitCount('', signedIn), loadXp(signedIn)]);
  return { question, streak: progress?.streak ?? 0, habits, level: xp && levelOf(xp) };
}

/**
 * The two parts of the site used every day, as widgets at the top of the home
 * page: the daily question, habits and level, and where workouts stand.
 * `signedIn`: with an account, which is where everything here is kept.
 */
export default function HomeWidgets({ signedIn }: { signedIn: boolean }) {
  const [daily, setDaily] = useState<DailyState | null>(null);
  const [fitness, setFitness] = useState<WorkoutCardData | null>(null);
  useSummaryVisit();

  useEffect(() => {
    let cancelled = false;
    // One request for these and for the counts on the rooms below.
    if (signedIn) startSummary('home');
    loadDaily(localToday(), signedIn).then((d) => { if (!cancelled) setDaily(d); }).catch(() => { if (!cancelled) setDaily(null); });
    if (signedIn) loadWorkout().then((w) => { if (!cancelled) setFitness(w ?? { today: false, thisWeek: 0, weekStreak: 0, last: null }); }).catch(() => { if (!cancelled) setFitness(null); });
    return () => { cancelled = true; };
  }, [signedIn]);

  const q = daily?.question;
  return (
    <section className="home-widgets" aria-label="Daily and fitness">
      <article className="home-widget is-daily">
        <header className="home-widget-head">
          <span className="home-widget-icon" aria-hidden>☀️</span>
          <h2><Link href="/today" className="home-widget-link">Daily</Link></h2>
          {daily?.level && <span className="home-widget-level" title={`${daily.level.xp} XP`}>Lv {daily.level.level} · {daily.level.title}</span>}
        </header>
        <div className="home-widget-main">
          <small>Today’s question</small>
          <strong>{daily ? (q ? q.title : q === null ? 'No question today yet' : 'It needs a connection') : '…'}</strong>
          {q && <span className="home-widget-sub">{TRACK_LABEL[q.track]} · {q.status ? STATUS[q.status] : 'Not answered yet'}</span>}
        </div>
        <dl className="home-widget-stats">
          <div><dt>Question streak</dt><dd>🔥 {daily?.streak ?? '–'}</dd></div>
          <div><dt>Habits today</dt><dd>{daily ? (daily.habits.due ? `${daily.habits.done} / ${daily.habits.due}` : 'None due') : '–'}</dd></div>
        </dl>
        <nav className="home-widget-chips" aria-label="Daily pages">
          <Link href="/daily">🧠 Questions</Link>
          <Link href="/habits">✅ Habits</Link>
          <Link href="/chores">🧹 Chores</Link>
          <Link href="/journal">📓 Journal</Link>
          <Link href="/recipes?view=list">🛒 Groceries</Link>
          <Link href="/daily/leaderboard">🏆 Leaderboard</Link>
        </nav>
      </article>

      <article className="home-widget is-fitness">
        <header className="home-widget-head">
          <span className="home-widget-icon" aria-hidden>🏋️</span>
          <h2><Link href="/workout" className="home-widget-link">Fitness</Link></h2>
        </header>
        <div className="home-widget-main">
          <small>{signedIn ? 'Last workout' : 'Workout tracker'}</small>
          <strong>{!signedIn ? 'Plan, log and track your lifts' : !fitness ? '…' : fitness.last ? fitness.last.name : 'No workouts yet'}</strong>
          {fitness?.last && <span className="home-widget-sub">{formatRelativeDay(fitness.last.at)}</span>}
          {!signedIn && <span className="home-widget-sub">Sign in to keep your training history</span>}
        </div>
        <dl className="home-widget-stats">
          <div><dt>This week</dt><dd>{fitness ? `${fitness.thisWeek} workout${fitness.thisWeek === 1 ? '' : 's'}` : '–'}</dd></div>
          <div><dt>Week streak</dt><dd>{fitness ? `🔥 ${fitness.weekStreak}` : '–'}</dd></div>
        </dl>
        <nav className="home-widget-chips" aria-label="Fitness pages">
          <Link href="/workout">▶ Start a workout</Link>
          <Link href="/workout/health">❤️ Health</Link>
          <Link href="/workout/analytics">📈 Progress</Link>
        </nav>
      </article>
    </section>
  );
}
