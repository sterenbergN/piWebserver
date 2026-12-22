'use client';

import { LEVEL_TITLES, nextTitle, xpForLevel } from '@/lib/progress/levels';
import { levelOf, totalXp, XP_SOURCES, type XpSource, type XpSources } from '@/lib/progress/sources';
import { XP_RULES } from '@/lib/daily/progress';
import { XP as HABIT_XP } from '@/lib/habits/stats';
import { CHORE_XP } from '@/lib/chores/stats';
import { STUDY_XP } from '@/lib/study/xp';
import { MIN_SETS, WORKOUT_XP } from '@/lib/workout/xp';
import { REVIEW_DAY_ANSWERS, SKILLS_XP } from '@/lib/skills/xp';
import './level-info.css';

type Props = {
  /** XP by where it came from. */
  sources: XpSources;
  /** Question XP per week, oldest first (the last is this week). */
  weeks?: { week: string; xp: number }[];
  /** Shows a close button (when the panel was opened from a level badge). */
  onClose?: () => void;
};

/** Parts of the site not everyone uses: listed once they've earned something. */
const SOME_USE: XpSource[] = ['workouts', 'study', 'skills'];

/**
 * What your profile level means: where the XP came from, how far to the next
 * level and title, every title on the way, and how each part of the site
 * earns XP.
 */
export default function LevelInfo({ sources, weeks, onClose }: Props) {
  const { study, skills, workouts } = sources;
  const total = totalXp(sources);
  const level = levelOf(sources);
  const title = nextTitle(level.level);
  // Question pace over the last four full weeks (this week isn't over).
  const recent = (weeks ?? []).slice(-5, -1);
  const pace = recent.length ? recent.reduce((s, w) => s + w.xp, 0) / recent.length : 0;
  const weeksTo = (xp: number) => (pace > 0 ? Math.ceil(xp / pace) : null);
  const toNext = weeksTo(level.toNext);
  const ranks = LEVEL_TITLES.map(([at, name], i) => ({ at, name, until: LEVEL_TITLES[i + 1] ? LEVEL_TITLES[i + 1][0] - 1 : null, xp: xpForLevel(at) }));

  return (
    <section className="lv-info" id="level" aria-labelledby="level-title">
      <div className="lv-title">
        <h3 id="level-title">🏅 Your level</h3>
        {onClose && <button type="button" className="lv-close" onClick={onClose} aria-label="Close level info">✕</button>}
      </div>
      <div className="lv-head">
        <span className="lv-badge">Lv {level.level}</span>
        <div>
          <strong>{level.title}</strong>
          <span className="lv-muted">{total.toLocaleString()} XP in all · {level.toNext.toLocaleString()} XP to level {level.level + 1}</span>
          {title && <span className="lv-muted">{title.title} at level {title.level} ({(title.xp - total).toLocaleString()} XP to go)</span>}
        </div>
      </div>
      <div className="lv-bar" role="progressbar" aria-label="XP to next level" aria-valuemin={0} aria-valuemax={level.size} aria-valuenow={level.into}>
        <span style={{ width: `${(level.into / level.size) * 100}%` }} />
      </div>
      <p className="lv-muted">
        Level {level.level + 1} comes at {xpForLevel(level.level + 1).toLocaleString()} XP in all; each level takes 100 XP more than the one before.
        {toNext !== null && ` At your question pace (about ${Math.round(pace)} XP a week lately), the next level is ${toNext <= 1 ? 'about a week' : `about ${toNext} weeks`} away from questions alone.`}
      </p>

      <h4 className="lv-sub">Where your XP comes from</h4>
      <ul className="lv-sources">
        {XP_SOURCES.filter((s) => sources[s.key] > 0 || !SOME_USE.includes(s.key)).map((s) => {
          const xp = sources[s.key];
          return (
            <li key={s.key}>
              <a href={s.href}><span aria-hidden>{s.icon}</span> {s.label}</a>
              <span className="lv-source-bar"><i style={{ width: `${total ? (xp / total) * 100 : 0}%` }} /></span>
              <strong>{xp.toLocaleString()}</strong>
              <small>{total ? Math.round((xp / total) * 100) : 0}%</small>
            </li>
          );
        })}
      </ul>

      <h4 className="lv-sub">Titles</h4>
      <ol className="lv-ranks">
        {ranks.map((r) => {
          const here = level.level >= r.at && (r.until === null || level.level <= r.until);
          return (
            <li key={r.name} className={here ? 'is-current' : level.level < r.at ? 'is-locked' : 'is-done'}>
              <strong>{r.name}</strong>
              <span>{r.until === null ? `level ${r.at}+` : r.until === r.at ? `level ${r.at}` : `levels ${r.at}–${r.until}`}</span>
              <small>{r.xp.toLocaleString()} XP{here ? ' · you' : ''}</small>
            </li>
          );
        })}
      </ol>

      <details className="lv-rules">
        <summary>How to earn XP</summary>
        <dl>
          <dt>🧠 Questions</dt>
          <dd>
            A full solve is worth {XP_RULES.base} + {XP_RULES.perDifficulty} × difficulty ({XP_RULES.base + XP_RULES.perDifficulty}–{XP_RULES.base + 5 * XP_RULES.perDifficulty} XP), with partial credit per part.
            Each hint −{Math.round(XP_RULES.hintCost * 100)}%, each extra check −{Math.round(XP_RULES.retryCost * 100)}% (up to {XP_RULES.maxTries}).
            A wrong answer still earns {XP_RULES.effort}, reading the worked solution {XP_RULES.studied}. Friday boss problems ×{XP_RULES.boss}; earlier days and Practice are half XP.
          </dd>
          <dt>✅ Habits</dt>
          <dd>
            {HABIT_XP.habit} per habit done, {HABIT_XP.perfectDay} more for a day with every habit done, {HABIT_XP.weeklyGoal} for hitting a weekly goal.
            Streak bonuses: {HABIT_XP.milestones.map(([len, bonus]) => `${len} → +${bonus}`).join(', ')}.
          </dd>
          <dt>🧹 Chores</dt>
          <dd>
            {CHORE_XP.effort.slice(1).join(' / ')} for quick / medium / big chores, +{CHORE_XP.onTime} when done by the due date.
            On-time streaks: {CHORE_XP.milestones.map(([len, bonus]) => `${len} in a row → +${bonus}`).join(', ')}.
          </dd>
          {workouts > 0 && (
            <>
              <dt>🏋️ Workouts</dt>
              <dd>
                {WORKOUT_XP.session} for a session of {MIN_SETS} or more sets, and {WORKOUT_XP.set} for each set. {WORKOUT_XP.record} for a personal record on a lift. Up to {WORKOUT_XP.dayCap} a day.
              </dd>
            </>
          )}
          {study > 0 && (
            <>
              <dt>🩺 Study</dt>
              <dd>
                {STUDY_XP.answered} for each question answered, {STUDY_XP.right} more when you get it right (retakes don’t count twice), {STUDY_XP.reviewRight} for a review you get right, {STUDY_XP.cleared} for clearing a miss.
                {' '}{STUDY_XP.pancake} per pancake, {STUDY_XP.cleanPlate} for a clean plate. {STUDY_XP.nightShift} for a Night Shift, {STUDY_XP.nightShiftSurvived} more for finishing it. {STUDY_XP.gridSession} for a grid, {STUDY_XP.patientRun} for a mock patient, {STUDY_XP.puzzleSolved} for a Differential you solve.
              </dd>
            </>
          )}
          {skills > 0 && (
            <>
              <dt>🎯 Skills</dt>
              <dd>
                {SKILLS_XP.answered} for each question or card you finish, {SKILLS_XP.right} + its difficulty more when you get it (the same question twice in a day counts once).
                {' '}{SKILLS_XP.reviewDay} for a day with {REVIEW_DAY_ANSWERS} or more answers. Finishing a book or course is {SKILLS_XP.resource.book}, a project {SKILLS_XP.resource.project}, a paper or activity {SKILLS_XP.resource.paper}, anything else {SKILLS_XP.resource.other}.
              </dd>
            </>
          )}
        </dl>
      </details>
    </section>
  );
}
