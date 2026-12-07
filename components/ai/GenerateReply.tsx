'use client';

import { useEffect, useRef, useState } from 'react';
import { AiClientError, cancelReply, startReply, useAiStatus, waitForReply } from '@/lib/ai/client';
import { clearPending, pendingKey, readPending, savePending } from '@/lib/ai/pending';
import type { AiAttachment } from '@/lib/ai/attachments';
import type { AiTask } from '@/lib/ai/tasks';
import { fileSize, pickFiles } from './attach-files';
import { reportProblem } from '@/components/AutoErrorReporter';
import { conversionById, kindOf } from '@/lib/convert/formats';
import { loadPiTools, runOnPi } from '@/components/tools/converter/run-pi';
import './ai.css';

// "Generate" for any copy-prompt / paste-reply flow. It only shows when the site has
// an AI connected (Admin → AI). It writes the reply into the same box a pasted reply
// goes in, so the page's own reading, preview and save steps run as before. When
// anything goes wrong it says so in a line and copy-paste is right there.


export type GenerateMaterial = {
  /** Asks for the text the prompt expects to be attached (notes, a syllabus…). */
  label: string;
  placeholder?: string;
  /** Without it Generate stays off: the prompt makes no sense without the text (or a file). */
  required?: boolean;
  /** Offer to attach PDFs and photos, sent to the AI with the prompt. */
  files?: boolean;
};

export default function GenerateReply({ task, prompt, onReply, check, material, disabled, className }: {
  /** Which job this is, so it uses the model chosen for it in Admin → AI. */
  task: AiTask;
  /** The prompt, or a way to get it (some pages build it on the server). */
  prompt: string | (() => Promise<string>);
  /** Put the reply where a pasted one goes. */
  onReply: (text: string) => void;
  /** The page's own reader: a message when the reply can't be used, null when it can. */
  check?: (text: string) => string | null;
  material?: GenerateMaterial;
  disabled?: boolean;
  className?: string;
}) {
  const status = useAiStatus();
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [text, setText] = useState('');
  const [files, setFiles] = useState<AiAttachment[]>([]);
  const [reading, setReading] = useState(false);
  const [readingNote, setReadingNote] = useState('');
  const [fileProblems, setFileProblems] = useState<string[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  const run = useRef<AbortController | null>(null);
  const jobId = useRef<string | null>(null);
  /** A reply started on an earlier visit that has come back, waiting for Use it or Discard. */
  const [earlier, setEarlier] = useState<string | null>(null);
  /** Waiting on a reply started on an earlier visit. */
  const [resumed, setResumed] = useState(false);
  const storage = () => { try { return window.localStorage; } catch { return null; } };
  const keyFor = () => pendingKey(task, window.location.pathname);

  // Leaving the page only stops checking: the job keeps writing on the site, and the
  // page picks it up when you come back (below).
  useEffect(() => () => run.current?.abort(), []);

  // Back on the page with a reply that was still being written when you left.
  const ready = !!status?.ready;
  useEffect(() => {
    if (!ready) return;
    const key = pendingKey(task, window.location.pathname);
    const store = (() => { try { return window.localStorage; } catch { return null; } })();
    const pending = readPending(store, key);
    if (!pending) return;
    const controller = new AbortController();
    run.current = controller;
    jobId.current = pending.id;
    setState('busy');
    setResumed(true);
    waitForReply(pending.id, controller.signal)
      .then((reply) => {
        if (controller.signal.aborted) return;
        clearPending(store, key);
        setEarlier(reply);
        setState('idle');
      })
      .catch((error) => {
        // Cancel pressed (or the page left, where this is harmless): back to Generate.
        if (controller.signal.aborted) { setState('idle'); return; }
        clearPending(store, key);
        const kind = error instanceof AiClientError ? error.kind : 'unknown';
        // Stopped, or gone (finished replies are kept 15 minutes): nothing to offer, Generate is there as usual.
        if (kind === 'cancelled' || kind === 'unknown') { setState('idle'); return; }
        setState('error');
        setMessage(`The reply you started earlier didn’t finish: ${error.message.replace(/\.$/, '')}.`);
      })
      .finally(() => {
        if (run.current === controller) run.current = null;
        if (!controller.signal.aborted) setResumed(false);
      });
    return () => controller.abort();
  }, [ready, task]);
  useEffect(() => {
    if (state !== 'busy') return;
    const started = Date.now();
    const t = window.setInterval(() => setSeconds(Math.round((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(t);
  }, [state]);

  if (!status?.ready) return null;
  const model = status.models?.[task] ?? status.model;
  const needsText = !!material?.required && !text.trim() && !files.length;

  const attach = async (chosen: File[]) => {
    if (!chosen.length) return;
    setReading(true);
    try {
      // PowerPoint, Word and Excel can't go to the AI, but the Pi can make PDFs of them first.
      const toPdf = async (file: File) => {
        const pi = await loadPiTools();
        if (!pi.signedIn || !pi.office) return null;
        // A spreadsheet split across pages is hard to read, so it goes landscape with every column on the page.
        const layout = kindOf(file.name, file.type) === 'sheet' ? { orientation: 'landscape' as const, fit: 'width' as const } : {};
        const out = await runOnPi(conversionById('office-pdf')!, file, (text) => setReadingNote(text.replace(/converting on the Pi/, 'turning it into a PDF on the Pi')), undefined, layout);
        return new File([out.blob], out.name, { type: 'application/pdf' });
      };
      const picked = await pickFiles(chosen, files, toPdf);
      setFiles((prev) => [...prev, ...picked.attachments]);
      if (picked.text.length) setText((prev) => [prev.trim(), ...picked.text.map((t) => t.trim())].filter(Boolean).join('\n\n'));
      setFileProblems(picked.problems);
    } finally {
      setReading(false);
      setReadingNote('');
    }
  };

  /** Put a reply in the page's box and check it the way a pasted one is checked. */
  const use = (reply: string) => {
    onReply(reply);
    const problem = check?.(reply);
    if (problem) {
      // Counted as the site's own ticket: a prompt or a reader that keeps failing needs work.
      reportProblem(`AI reply for ${task} couldn’t be read by the page`, { source: 'ai', detail: `${model}: ${problem}` });
      setState('error');
      // The page's own message is about pasting, so it isn't repeated here; the text is in the box to look at.
      setMessage(`${model}’s reply came out in a form this page can’t read. Generate again, or copy the prompt into your own AI.`);
    } else {
      setState('done');
      setMessage('Filled in. Check it over before you save.');
    }
  };

  const go = async () => {
    run.current?.abort();
    setEarlier(null);
    setResumed(false);
    const controller = new AbortController();
    run.current = controller;
    setState('busy');
    setSeconds(0);
    setMessage('');
    const key = keyFor();
    try {
      const base = typeof prompt === 'string' ? prompt : await prompt();
      if (!base.trim()) throw new AiClientError('There’s nothing to ask yet.');
      const full = material && text.trim() ? `${base}\n\n<material>\n${text.trim()}\n</material>` : base;
      const id = await startReply(full, task, controller.signal, material?.files ? files : []);
      jobId.current = id;
      // Remembered until it comes back, so leaving the page doesn't lose it.
      savePending(storage(), key, { id, at: Date.now() });
      const reply = await waitForReply(id, controller.signal);
      clearPending(storage(), key);
      if (controller.signal.aborted) return;
      use(reply);
    } catch (error) {
      // Left the page, or Cancel: the pending note stays for a later visit unless Cancel cleared it.
      if (controller.signal.aborted || (error instanceof AiClientError && error.kind === 'cancelled')) {
        setState('idle');
        return;
      }
      clearPending(storage(), key);
      setState('error');
      const reason = error instanceof Error ? error.message.replace(/\.$/, '') : 'Something went wrong';
      setMessage(`Couldn’t generate it: ${reason}. Copy the prompt and paste the reply instead.`);
    } finally {
      if (run.current === controller) run.current = null;
    }
  };

  return (
    <div className={`ai-gen${className ? ` ${className}` : ''}`}>
      {material && (
        <label className="ai-gen-material">
          <span>{material.label}</span>
          <textarea rows={text ? 5 : 3} value={text} placeholder={material.placeholder ?? 'Paste the text here'} onChange={(e) => setText(e.target.value)} disabled={state === 'busy'} />
        </label>
      )}
      {material?.files && (
        <div className="ai-gen-files">
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            accept="application/pdf,.pdf,image/jpeg,image/png,image/webp,image/*,.heic,.heif,text/plain,.txt,.md,.pptx,.ppt,.odp,.docx,.doc,.odt,.rtf,.xlsx,.xls,.ods"
            onChange={(e) => { const chosen = [...(e.target.files ?? [])]; e.target.value = ''; void attach(chosen); }}
          />
          <button type="button" className="ai-gen-attach" disabled={state === 'busy' || reading} onClick={() => picker.current?.click()}>
            <span aria-hidden>📎</span> {reading ? 'Reading…' : files.length ? 'Attach more' : 'Attach PDFs, slides or photos'}
          </button>
          {readingNote && <p className="ai-gen-hint" role="status">{readingNote}</p>}
          {files.length > 0 && (
            <ul className="ai-gen-file-list" aria-label="Attached files">
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`}>
                  <span aria-hidden>{f.type === 'application/pdf' ? '📄' : '🖼️'}</span>
                  <span className="ai-gen-file-name">{f.name}</span>
                  <span className="ai-gen-file-size">{fileSize(f)}</span>
                  <button type="button" aria-label={`Remove ${f.name}`} disabled={state === 'busy'} onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}>×</button>
                </li>
              ))}
            </ul>
          )}
          {fileProblems.map((p) => <p key={p} className="ai-gen-error" role="alert">{p}</p>)}
          {files.length > 0 && <p className="ai-gen-hint">Sent to {model} with this request only; not kept on this site. Slides: save as PDF first.</p>}
        </div>
      )}
      <div className="ai-gen-row">
        {state === 'busy' ? (
          <>
            <span className="ai-gen-spinner" aria-hidden />
            <span className="ai-gen-status" role="status">
              {resumed ? `Still writing the reply you started earlier with ${model}…` : <>Writing with {model}… {seconds > 0 && <span className="ai-gen-time">{seconds}s</span>}</>}
            </span>
            <button
              type="button"
              className="ai-gen-link"
              onClick={() => {
                if (jobId.current) cancelReply(jobId.current);
                clearPending(storage(), keyFor());
                setResumed(false);
                run.current?.abort();
              }}
            >
              Cancel
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-primary ai-gen-btn" disabled={disabled || needsText || reading} onClick={go}>
              <span aria-hidden>✨</span> {state === 'idle' ? 'Generate' : 'Generate again'}
            </button>
            <span className="ai-gen-note">
              {needsText ? (material?.files ? 'Attach your notes or paste them above, or copy the prompt into your own AI.' : 'Add the text above, or copy the prompt into your own AI.') : `with ${model}, or paste a reply from your own AI`}
            </span>
          </>
        )}
      </div>
      {state === 'busy' && seconds >= 20 && <p className="ai-gen-hint">Long replies can take a couple of minutes. You can leave this page: it keeps writing, and the reply is here when you come back.</p>}
      {earlier !== null && state !== 'busy' && (
        <div className="ai-gen-earlier" role="status">
          <span>The reply you started earlier is ready.</span>
          <button type="button" className="btn btn-primary" onClick={() => { const reply = earlier; setEarlier(null); use(reply); }}>Use it</button>
          <button type="button" className="ai-gen-link" onClick={() => setEarlier(null)}>Discard</button>
        </div>
      )}
      {message && state !== 'busy' && <p className={state === 'error' ? 'ai-gen-error' : 'ai-gen-ok'} role={state === 'error' ? 'alert' : undefined}>{message}</p>}
    </div>
  );
}
