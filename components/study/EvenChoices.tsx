'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import GenerateReply from '@/components/ai/GenerateReply';
import { buildEvenChoicesPrompt } from '@/lib/study/prompt';
import { parseTestReply, StudyInputError, type DraftQuestion } from '@/lib/study/study';

// Questions whose right answer gives itself away by length (SeKLiLDa): send them back to
// the AI to even out the choices, paste what it wrote, and the page puts them in place: in a
// test being added (Add a test) or one already saved (Edit this test).

type Question = Pick<DraftQuestion, 'stem' | 'choices' | 'correct'>;

const readError = (error: unknown) => (error instanceof StudyInputError ? error.message : 'That couldn’t be read.');

export function EvenChoices({ questions, numberOf, apply, onLeaveOut, leaveOutLabel }: {
  /** The questions that stand out. */
  questions: Question[];
  /** A question's number on the page, to name it. */
  numberOf: (stem: string) => number;
  /** Put the AI's evened-out questions in place: a message when that can't be done, else null. */
  apply: (fixed: DraftQuestion[]) => Promise<string | null> | string | null;
  /** Leave them out instead (only where that makes sense). */
  onLeaveOut?: () => void;
  leaveOutLabel?: string;
}) {
  const prompt = useMemo(() => buildEvenChoicesPrompt(questions), [questions]);
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [fix, setFix] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const promptBox = useRef<HTMLTextAreaElement>(null);
  useEffect(() => setCopied('idle'), [prompt]);
  const one = questions.length === 1;

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied('copied');
    } catch {
      // Some phones refuse the clipboard: show it, selected, to copy by hand.
      setCopied('failed');
      requestAnimationFrame(() => promptBox.current?.select());
    }
  }
  async function read(text: string) {
    let fixed: DraftQuestion[];
    try {
      fixed = parseTestReply(text).questions;
    } catch (error) {
      setProblem(readError(error));
      return;
    }
    setBusy(true);
    try {
      const message = await apply(fixed);
      setProblem(message ?? '');
      if (!message) setFix('');
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'That didn’t save. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sd-even" role="group" aria-label="Answers that stand out">
      <p>
        <strong>{one ? 'One answer stands out' : `${questions.length} answers stand out`}</strong> ({questions.map((q) => `Q${numberOf(q.stem)}`).join(', ')}): the right choice is much longer than the others, so it can be picked without knowing the topic.
        {' '}Send {one ? 'it' : 'them'} back to your AI to even out the choices{onLeaveOut ? `, or leave ${one ? 'it' : 'them'} out` : ''}.
      </p>
      <div className="sd-actions">
        <button type="button" className="hb-small-btn" onClick={copy}>{copied === 'copied' ? 'Copied: paste it into your AI' : `Copy a prompt to even ${one ? 'it' : 'them'} out`}</button>
        {onLeaveOut && <button type="button" className="hb-small-btn" onClick={onLeaveOut}>{leaveOutLabel ?? `Leave ${one ? 'it' : 'them'} out`}</button>}
      </div>
      {copied === 'failed' && <textarea ref={promptBox} className="sd-reply" rows={4} readOnly value={prompt} aria-label="Prompt to even out the choices" />}
      <GenerateReply
        task="study-tests"
        prompt={prompt}
        disabled={busy}
        onReply={(text) => { void read(text); }}
        check={(text) => { try { parseTestReply(text); return null; } catch (error) { return readError(error); } }}
      />
      <textarea
        className="sd-reply" rows={3} value={fix} disabled={busy} placeholder="Paste the AI’s evened-out questions here" aria-label="The AI’s evened-out questions"
        onChange={(e) => { const text = e.target.value; setFix(text); setProblem(''); if (text.trim()) void read(text); }}
      />
      {busy && <p className="hb-hint" role="status">Putting them in place…</p>}
      {problem && <p className="sd-warning" role="alert">{problem}</p>}
    </div>
  );
}
