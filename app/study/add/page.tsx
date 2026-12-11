'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import SignInPrompt from '@/components/journal/SignInPrompt';
import { SignedOut, studyGet, studyPost } from '@/components/study/api';
import { CopyPrompt, PasteReply } from '@/components/study/PromptSteps';
import { InlineMath } from '@/components/study/InlineMath';
import GenerateReply from '@/components/ai/GenerateReply';
import { ALL_RESULTS, buildEvenChoicesPrompt, buildTestPrompt, DIFFICULTIES, MAX_AVOID, type PromptSource, type PromptStyle, type ResultChoices } from '@/lib/study/prompt';
import { dropRepeats, suggestDifficulty, type SetBrief, type SetSummary } from '@/lib/study/sets';
import { choiceLetter, lengthGiveaway, mergeFixedQuestions, packToReply, parseTestReply, StudyInputError, type ParsedPack, type StudySummary } from '@/lib/study/study';

// Two steps, because the AI lives elsewhere: copy a prompt into it with your
// notes, then paste what it wrote back here. The reply is checked as you paste,
// so a problem shows before anything is saved. A test can belong to a set, and
// then the prompt knows what the set has already asked and how it went.

const QUESTION_COUNTS = [5, 10, 15, 20, 25, 30, 40, 50, 60, 75, 100, 125, 150, 200];
/** Past this, a reply is likely to get cut off. Whole questions are still kept. */
const LONG_TEST = 100;
const NEW_SET = 'new';
const NO_SET = 'none';

function readPack(text: string, earlier: string[]): { pack?: ParsedPack; error?: string } {
  if (!text.trim()) return {};
  try {
    return { pack: dropRepeats(parseTestReply(text), earlier) };
  } catch (error) {
    return { error: error instanceof StudyInputError ? error.message : 'That couldn’t be read.' };
  }
}

const someTopics = (topics: { topic: string }[]) => `${topics.slice(0, 3).map((t) => t.topic).join(', ')}${topics.length > 3 ? ` and ${topics.length - 3} more` : ''}`;

/** Her results in this set, each hers to use or leave out. Only not repeating is fixed. */
function Tailoring({ brief, use, onChange }: { brief: SetBrief; use: ResultChoices; onChange: (use: ResultChoices) => void }) {
  const options = [
    { key: 'missed', show: brief.missed.length, label: 'Go back over what I missed', detail: `The ideas behind ${brief.missed.length} you got wrong, asked in new ways.` },
    { key: 'weak', show: brief.weak.length, label: 'Work on my trouble areas', detail: `About half the test on ${someTopics(brief.weak)}.` },
    { key: 'unsure', show: brief.unsure.length, label: 'Retest what I wasn’t sure of', detail: `${brief.unsure.length} you got right but marked “Not sure”.` },
    { key: 'strong', show: brief.strong.length, label: 'Go easy on what I’m solid on', detail: `Fewer questions on ${someTopics(brief.strong)}, and only harder ones.` },
  ] as const;
  const shown = options.filter((o) => o.show);
  return (
    <div className="sd-tailoring">
      {shown.length > 0 && (
        <fieldset className="sd-results">
          <legend className="sd-setup-title">Use my results from this set</legend>
          {shown.map((o) => (
            <label key={o.key} className="sd-check">
              <input type="checkbox" checked={use[o.key]} onChange={(e) => onChange({ ...use, [o.key]: e.target.checked })} />
              <span><strong>{o.label}</strong><small>{o.detail}</small></span>
            </label>
          ))}
        </fieldset>
      )}
      <p className="hb-hint">It won’t repeat the {brief.stems.length} question{brief.stems.length === 1 ? '' : 's'} so far.{brief.answered ? '' : ' Take the tests already in this set first, and it can use your results too.'}</p>
    </div>
  );
}

export default function AddTestPage() {
  const router = useRouter();
  const [signedOut, setSignedOut] = useState(false);
  const [summary, setSummary] = useState<StudySummary | null>(null);
  const [sets, setSets] = useState<SetSummary[]>([]);
  const [target, setTarget] = useState(NEW_SET);
  const [setName, setSetName] = useState('');
  const [brief, setBrief] = useState<SetBrief | null>(null);
  const [source, setSource] = useState<PromptSource>('notes');
  const [course, setCourse] = useState('');
  const [focus, setFocus] = useState('');
  const [count, setCount] = useState(25);
  const [style, setStyle] = useState<PromptStyle>('vignette');
  const askedStyle = useRef<PromptStyle | null>(null);
  const [difficulty, setDifficulty] = useState(3);
  /** The level was moved for her from the last test's score: from what, to what, and why. */
  const [autoMoved, setAutoMoved] = useState<{ from: number; to: number; why: string } | null>(null);
  const [useWeak, setUseWeak] = useState(true);
  const [use, setUse] = useState(ALL_RESULTS);
  const [reply, setReply] = useState('');
  const [excluded, setExcluded] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [evenNote, setEvenNote] = useState('');
  // Topics she never wants asked about, kept on her account so every new test leaves them out.
  const [avoid, setAvoid] = useState('');
  const savedAvoid = useRef('');
  const [avoidNote, setAvoidNote] = useState('');

  useEffect(() => {
    studyGet<{ summary: StudySummary; sets: SetSummary[]; avoid?: string }>().then((body) => {
      setSummary(body.summary);
      setSets(body.sets);
      savedAvoid.current = body.avoid ?? '';
      setAvoid(body.avoid ?? '');
    }).catch((error) => { if (error instanceof SignedOut) setSignedOut(true); });
    const params = new URLSearchParams(window.location.search);
    // The map sends you here to make a test on one organ system, and a set to make its next test.
    const wanted = params.get('focus');
    if (wanted) setFocus(wanted.slice(0, 200));
    // Trivia sends you here for short questions, which a set's own style mustn't undo.
    const asked = params.get('style');
    if (asked === 'recall' || asked === 'mixed' || asked === 'vignette') {
      askedStyle.current = asked;
      setStyle(asked);
    }
    const set = params.get('set');
    if (set) setTarget(set);
  }, []);

  // Choosing a set picks up where its last test left off.
  useEffect(() => {
    if (target === NEW_SET || target === NO_SET) {
      setBrief(null);
      return;
    }
    let cancelled = false;
    studyGet<{ brief: SetBrief }>(`set=${encodeURIComponent(target)}`).then((body) => {
      if (cancelled) return;
      const { set } = body.brief;
      setBrief(body.brief);
      setCourse(set.course);
      setFocus(set.focus);
      setStyle(askedStyle.current ?? set.style);
      askedStyle.current = null;
      setCount(set.count);
      // Tuned to her: a step up or down from how the last test in the set went (undo shown).
      const tuned = suggestDifficulty(body.brief, set.difficulty);
      setDifficulty(tuned?.level ?? set.difficulty);
      setAutoMoved(tuned ? { from: set.difficulty, to: tuned.level, why: tuned.why } : null);
    }).catch(() => { if (!cancelled) setTarget(NEW_SET); });
    return () => { cancelled = true; };
  }, [target]);

  const weakTopics = useMemo(() => summary?.weakTopics.map((t) => t.topic) ?? [], [summary]);
  // A set's own trouble areas come first. Until it has some, she can still use her overall ones.
  const offerOverall = !brief?.weak.length && weakTopics.length > 0;
  const prompt = useMemo(() => buildTestPrompt({
    source, course, focus, count, style, difficulty, use, avoid,
    weakTopics: useWeak && offerOverall ? weakTopics : [],
    ...(brief ? { brief } : {}),
  }), [source, course, focus, count, style, difficulty, use, avoid, useWeak, offerOverall, weakTopics, brief]);

  async function keepAvoid() {
    if (avoid.trim() === savedAvoid.current.trim()) return;
    try {
      const body = await studyPost<{ avoid: string }>('set-avoid', { avoid });
      savedAvoid.current = body.avoid;
      setAvoid(body.avoid);
      setAvoidNote(body.avoid ? 'Saved: new tests leave these out.' : 'Cleared.');
    } catch {
      setAvoidNote('Couldn’t save that. It still applies to this test.');
    }
  }
  const { pack, error } = useMemo(() => readPack(reply, brief?.stems ?? []), [reply, brief]);
  const keptQuestions = useMemo(() => (pack ? pack.questions.filter((q) => !excluded.includes(q.stem)) : []), [pack, excluded]);
  // Questions whose right answer is clearly the longest choice (SeKLiLDa), still included.
  const giveaways = useMemo(() => (pack ? pack.questions.filter((q) => lengthGiveaway(q) && !excluded.includes(q.stem)) : []), [pack, excluded]);
  const nudge = brief && !autoMoved ? suggestDifficulty(brief, difficulty) : null;
  const level = DIFFICULTIES[difficulty - 1] ?? DIFFICULTIES[2];
  const sameName = target === NEW_SET ? sets.find((s) => s.title.toLowerCase() === setName.trim().toLowerCase()) : undefined;

  async function save() {
    if (!pack || !keptQuestions.length || saving) return;
    setSaving(true);
    setSaveError('');
    const settings = { course, focus, style, count, difficulty };
    try {
      const body = await studyPost<{ id: string }>('add-test', {
        text: reply,
        exclude: excluded,
        title,
        course: course || pack.course,
        ...(source === 'notes' ? { difficulty } : {}),
        ...(target === NEW_SET ? { newSet: { title: setName.trim() || focus.trim() || course.trim() || pack.title || 'Practice tests', ...settings } } : {}),
        ...(brief ? { setId: brief.set.id, ...(source === 'notes' ? { settings } : {}) } : {}),
      });
      router.push(`/study/tests/${body.id}`);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Couldn’t save the test.');
      setSaving(false);
    }
  }

  if (signedOut) return <div className="sd"><SignInPrompt title="Sign in to add tests">Your tests are only shown to your account.</SignInPrompt></div>;

  const topics = [...new Set(keptQuestions.map((q) => q.topic))];
  const selectAll = keptQuestions.filter((q) => q.correct.length > 1).length;
  const titleHint = brief ? `Test ${brief.testCount + 1}` : target === NEW_SET ? 'Test 1' : pack?.title || 'Practice test';
  return (
    <div className="sd sd-narrow animate-fade-in">
      <header className="sd-head">
        <div>
          <Link className="sd-back" href={brief ? `/study/tests/sets/${brief.set.id}` : '/study/tests'}>← {brief ? brief.set.title : 'Practice tests'}</Link>
          <h1>{brief ? `Test ${brief.testCount + 1} in ${brief.set.title}` : 'Add a test'}</h1>
        </div>
      </header>

      <CopyPrompt prompt={prompt}>
        <div className="sd-segments" role="radiogroup" aria-label="What the AI is working from">
          <button type="button" role="radio" aria-checked={source === 'notes'} onClick={() => setSource('notes')}>From my notes</button>
          <button type="button" role="radio" aria-checked={source === 'old-test'} onClick={() => setSource('old-test')}>Convert an old test</button>
        </div>
        <div className="sd-fields">
          <label className="sd-wide">Set
            <select value={target} onChange={(e) => { setTarget(e.target.value); setUse(ALL_RESULTS); }}>
              <option value={NEW_SET}>New set</option>
              {sets.map((s) => <option key={s.id} value={s.id}>{s.title} ({s.tests} test{s.tests === 1 ? '' : 's'})</option>)}
              <option value={NO_SET}>Not in a set</option>
            </select>
          </label>
          {target === NEW_SET && (
            <label className="sd-wide">Name the set after its subject
              <input value={setName} maxLength={120} placeholder="Heart failure" onChange={(e) => setSetName(e.target.value)} />
              {sameName && <small className="hb-hint">You already have this set, so the test will join it.</small>}
            </label>
          )}
          <label>Class or module
            <input list="sd-courses" value={course} maxLength={80} placeholder="Clinical Medicine II" onChange={(e) => setCourse(e.target.value)} />
            <datalist id="sd-courses">{summary?.courses.map((c) => <option key={c} value={c} />)}</datalist>
          </label>
          {source === 'notes' && (
            <>
              <label>Questions
                <select value={count} onChange={(e) => setCount(Number(e.target.value))}>
                  {[...new Set([...QUESTION_COUNTS, count])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <label>Style
                <select value={style} onChange={(e) => setStyle(e.target.value as PromptStyle)}>
                  <option value="vignette">Patient scenarios</option>
                  <option value="mixed">Mixed</option>
                  <option value="recall">Quick recall</option>
                </select>
              </label>
              <label className="sd-wide">Focus on (optional)
                <input value={focus} maxLength={200} placeholder="Heart failure and antiarrhythmics" onChange={(e) => setFocus(e.target.value)} />
              </label>
              <label className="sd-wide">Never ask about (saved for every test)
                <input value={avoid} maxLength={MAX_AVOID} placeholder="Statistics, billing codes" onChange={(e) => { setAvoid(e.target.value); setAvoidNote(''); }} onBlur={keepAvoid} />
                {avoidNote && <small className="hb-hint" role="status">{avoidNote}</small>}
              </label>
              <label className="sd-wide sd-difficulty">
                <span className="sd-difficulty-head"><span>Difficulty</span><strong>{level.level}. {level.label}</strong></span>
                <input type="range" min={1} max={DIFFICULTIES.length} step={1} value={difficulty} aria-valuetext={`${level.label}: ${level.blurb}`} onChange={(e) => setDifficulty(Number(e.target.value))} />
                <span className="sd-difficulty-ends" aria-hidden><span>Easier</span><span>Harder</span></span>
                <small className="hb-hint">{level.blurb}</small>
              </label>
              {autoMoved && difficulty === autoMoved.to && (
                <div className="sd-wide sd-nudge">
                  <span>{autoMoved.why}</span>
                  <button type="button" className="hb-small-btn" onClick={() => setDifficulty(autoMoved.from)}>Keep level {autoMoved.from}</button>
                </div>
              )}
              {nudge && (
                <div className="sd-wide sd-nudge">
                  <span>{nudge.why}</span>
                  <button type="button" className="hb-small-btn" onClick={() => setDifficulty(nudge.level)}>Use level {nudge.level}</button>
                </div>
              )}
              {offerOverall && (
                <label className="sd-check sd-wide">
                  <input type="checkbox" checked={useWeak} onChange={(e) => setUseWeak(e.target.checked)} />
                  Ask about my weakest topics too ({weakTopics.slice(0, 3).join(', ')}{weakTopics.length > 3 ? '…' : ''})
                </label>
              )}
            </>
          )}
        </div>
        {source === 'notes' && count > LONG_TEST && (
          <p className="hb-hint">An AI may stop partway through a test this long. Every whole question still gets saved, or you can make two shorter tests.</p>
        )}
        {source === 'notes' && brief && brief.testCount > 0 && <Tailoring brief={brief} use={use} onChange={setUse} />}
      </CopyPrompt>

      <PasteReply
        value={reply}
        onChange={(text) => { setReply(text); setExcluded([]); setSaveError(''); setEvenNote(''); }}
        prompt={prompt}
        check={(text) => readPack(text, brief?.stems ?? []).error ?? null}
        material={source === 'notes'
          ? { label: 'Your notes, for the AI to write from', placeholder: 'Paste notes here, or attach PDFs and photos below', required: true, files: true }
          : { label: 'The old test', placeholder: 'Paste the test’s questions and answers here, or attach it as a PDF or photos below', required: true, files: true }}
      >
        {error && <div className="hb-banner is-error" role="alert"><span>{error}</span></div>}
        {pack && (
          <div className="sd-preview">
            <p className="sd-found">
              <strong>{keptQuestions.length} of {pack.questions.length} question{pack.questions.length === 1 ? '' : 's'} included</strong>
              {keptQuestions.length > 0 && <> across {topics.length} topic{topics.length === 1 ? '' : 's'}{selectAll ? `, ${selectAll} select-all` : ''}</>}.
            </p>
            {pack.warnings.map((w) => <p key={w} className="sd-warning">{w}</p>)}
            {evenNote && <p className="hb-hint" role="status">{evenNote}</p>}
            {giveaways.length > 0 && (
              <EvenChoices
                pack={pack}
                giveaways={giveaways}
                numberOf={(stem) => pack.questions.findIndex((q) => q.stem === stem) + 1}
                onFixed={(text, note) => { setReply(text); setSaveError(''); setEvenNote(note); }}
                onLeaveOut={() => setExcluded((list) => [...new Set([...list, ...giveaways.map((q) => q.stem)])])}
              />
            )}
            {pack.problems.length > 0 && (
              <details className="sd-problems" open={pack.problems.length <= 3}>
                <summary>{pack.problems.length} couldn’t be used</summary>
                <ul>{pack.problems.map((p) => <li key={p}>{p}</li>)}</ul>
              </details>
            )}
            <div className="sd-actions">
              <button type="button" className="hb-small-btn" disabled={!excluded.length} onClick={() => setExcluded([])}>Include all</button>
              <button type="button" className="hb-small-btn" disabled={!keptQuestions.length} onClick={() => setExcluded(pack.questions.map((q) => q.stem))}>Uncheck all</button>
            </div>
            <ul className="sd-preview-list" aria-label="Questions to include">
              {pack.questions.map((q, i) => {
                const included = !excluded.includes(q.stem);
                return (
                  <li key={q.stem} className={included ? '' : 'is-excluded'}>
                    <label className="sd-check">
                      <input
                        type="checkbox"
                        checked={included}
                        onChange={(e) => setExcluded((list) => (e.target.checked ? list.filter((s) => s !== q.stem) : [...list, q.stem]))}
                      />
                      <span className="sd-test-main">
                        <strong>Q{i + 1}{q.topic !== 'General' ? ` · ${q.topic}` : ''}{q.system ? ` · ${q.system}` : ''}</strong>
                        <span className="sd-preview-stem"><InlineMath>{q.stem}</InlineMath></span>
                        <small>Answer: {q.correct.map((idx) => `${choiceLetter(idx)}. ${q.choices[idx]}`).join(', ')}</small>
                        {lengthGiveaway(q) && <small className="sd-giveaway">The right answer stands out by its length</small>}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
            <div className="sd-fields">
              <label className="sd-wide">Name (optional)
                <input value={title} maxLength={120} placeholder={titleHint} onChange={(e) => setTitle(e.target.value)} />
              </label>
            </div>
            {saveError && <div className="hb-banner is-error" role="alert"><span>{saveError}</span></div>}
            <button type="button" className="btn btn-primary" disabled={saving || !keptQuestions.length} onClick={save}>{saving ? 'Saving…' : 'Save and open the test'}</button>
          </div>
        )}
      </PasteReply>
    </div>
  );
}

/**
 * Questions whose right answer gives itself away by length (SeKLiLDa): send them back to the
 * AI to even out, paste its answer to put them back in place, or leave them out.
 */
function EvenChoices({ pack, giveaways, numberOf, onFixed, onLeaveOut }: {
  pack: ParsedPack;
  giveaways: ParsedPack['questions'];
  numberOf: (stem: string) => number;
  onFixed: (reply: string, note: string) => void;
  onLeaveOut: () => void;
}) {
  const prompt = useMemo(() => buildEvenChoicesPrompt(giveaways), [giveaways]);
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [fix, setFix] = useState('');
  const [note, setNote] = useState('');
  const promptBox = useRef<HTMLTextAreaElement>(null);
  useEffect(() => setCopied('idle'), [prompt]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied('copied');
    } catch {
      setCopied('failed');
      requestAnimationFrame(() => promptBox.current?.select());
    }
  }
  /** Read the AI's evened-out questions and put them in place; a message when that can't be done. */
  function read(text: string): string | null {
    try {
      const fixed = parseTestReply(text);
      const { pack: merged, replaced } = mergeFixedQuestions(pack, fixed.questions);
      if (!replaced) return 'None of those questions match the ones here. Ask the AI to keep each question’s text exactly as it was.';
      const still = merged.questions.filter(lengthGiveaway).length;
      onFixed(packToReply(merged), `Evened out ${replaced} question${replaced === 1 ? '' : 's'}.${still ? ` ${still} still stand${still === 1 ? 's' : ''} out: try again, or leave ${still === 1 ? 'it' : 'them'} out.` : ''}`);
      setFix('');
      return null;
    } catch (error) {
      return error instanceof StudyInputError ? error.message : 'That couldn’t be read.';
    }
  }
  const numbers = giveaways.map((q) => `Q${numberOf(q.stem)}`).join(', ');
  return (
    <div className="sd-even" role="group" aria-label="Answers that stand out">
      <p><strong>{giveaways.length === 1 ? 'One answer stands out' : `${giveaways.length} answers stand out`}</strong> ({numbers}): the right choice is much longer than the others, so it can be picked without knowing the topic. Send {giveaways.length === 1 ? 'it' : 'them'} back to your AI to even out the choices, or leave {giveaways.length === 1 ? 'it' : 'them'} out.</p>
      <div className="sd-actions">
        <button type="button" className="hb-small-btn" onClick={copy}>{copied === 'copied' ? 'Copied: paste it into your AI' : `Copy a prompt to even ${giveaways.length === 1 ? 'it' : 'them'} out`}</button>
        <button type="button" className="hb-small-btn" onClick={onLeaveOut}>Leave {giveaways.length === 1 ? 'it' : 'them'} out</button>
      </div>
      {copied === 'failed' && <textarea ref={promptBox} className="sd-reply" rows={4} readOnly value={prompt} aria-label="Prompt to even out the choices" />}
      <GenerateReply task="study-tests" prompt={prompt} onReply={(text) => { const problem = read(text); if (problem) setNote(problem); }} check={(text) => { try { parseTestReply(text); return null; } catch (e) { return e instanceof StudyInputError ? e.message : 'That couldn’t be read.'; } }} />
      <textarea
        className="sd-reply" rows={3} value={fix} placeholder="Paste the AI’s evened-out questions here" aria-label="The AI’s evened-out questions"
        onChange={(e) => { const text = e.target.value; setFix(text); if (text.trim()) { const problem = read(text); setNote(problem ?? ''); } else setNote(''); }}
      />
      {note && <p className="hb-hint" role="status">{note}</p>}
    </div>
  );
}
