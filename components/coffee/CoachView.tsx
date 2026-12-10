'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import GenerateReply from '@/components/ai/GenerateReply';
import { buildCoachPrompt, CoachReplyError, parseCoachReply, type CoachAdvice } from '@/lib/coffee/ai';
import { formatDuration, formatRatio, formatTemp, methodInfo, methodList, type BrewDraft, type MethodId } from '@/lib/coffee/model';
import { suggestNext } from '@/lib/coffee/suggest';
import { SuggestionList } from './StatsView';
import type { CoffeeApi } from './useCoffee';

/** The brew coach: the log's own suggestions, then an AI's read of the recent brews. */
export default function CoachView({ api, now, onBrew }: { api: CoffeeApi; now: Date; onBrew: (draft: BrewDraft) => void }) {
  const { data } = api;
  const last = data.brews[0];
  const [method, setMethod] = useState<MethodId>(last?.method ?? 'v60');
  const [beanId, setBeanId] = useState(last?.beanId ?? '');
  const [question, setQuestion] = useState('');
  const [reply, setReply] = useState('');
  const [advice, setAdvice] = useState<CoachAdvice | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [showPrompt, setShowPrompt] = useState(false);
  const promptBox = useRef<HTMLTextAreaElement>(null);

  const used = [...new Set(data.brews.map((b) => b.method))];
  const methodOptions = [...used, ...methodList().map((m) => m.id).filter((m) => !used.includes(m))];
  const beans = data.beans.filter((b) => !b.finished || b.id === beanId);
  const suggestions = useMemo(() => suggestNext(data, { method, beanId: beanId || undefined, now }), [data, method, beanId, now]);
  const prompt = useMemo(() => buildCoachPrompt(data, { method, beanId: beanId || undefined, suggestions, question }), [data, method, beanId, suggestions, question]);
  const base = data.brews.find((b) => b.method === method && (!beanId || b.beanId === beanId));
  const unit = data.settings.tempUnit;
  const count = data.brews.filter((b) => b.method === method && (!beanId || b.beanId === beanId)).length;

  useEffect(() => { setCopied('idle'); }, [prompt]);

  const read = (text: string) => {
    try {
      setAdvice(parseCoachReply(text, { method, unit, base }));
      setError('');
    } catch (e) {
      setAdvice(null);
      setError(e instanceof CoachReplyError ? e.message : 'Couldn’t read that reply.');
    }
  };
  const check = (text: string) => { try { parseCoachReply(text, { method, unit, base }); return null; } catch (e) { return (e as Error).message; } };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied('copied');
    } catch {
      setCopied('failed');
      setShowPrompt(true);
      window.setTimeout(() => { promptBox.current?.focus(); promptBox.current?.select(); }, 0);
    }
  };
  const paste = async () => {
    try { const text = await navigator.clipboard.readText(); if (text) { setReply(text); read(text); } } catch { setError('This browser wants you to paste by hand: hold or right-click in the box.'); }
  };

  const next = advice?.next;
  const nextInfo = methodInfo(method);

  return (
    <div className="cf-stack">
      <section className="cf-filters-bar" aria-label="Coach me on">
        <select value={method} aria-label="Method" onChange={(e) => { setMethod(e.target.value as MethodId); setAdvice(null); }}>
          {methodOptions.map((m) => <option key={m} value={m}>{methodInfo(m).label}</option>)}
        </select>
        <select value={beanId} aria-label="Beans" onChange={(e) => { setBeanId(e.target.value); setAdvice(null); }}>
          <option value="">All beans</option>
          {beans.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <span className="cf-sub">{count} brew{count === 1 ? '' : 's'} to go on</span>
      </section>

      <section className="cf-card">
        <h2 className="cf-card-title">From your log</h2>
        <SuggestionList suggestions={suggestions} onBrew={onBrew} />
      </section>

      <section className="cf-card cf-coach">
        <div className="cf-card-head">
          <h2 className="cf-card-title"><span aria-hidden>✨</span> Ask an AI coach</h2>
        </div>
        <p className="cf-sub">It gets your last {Math.min(count, 18)} {nextInfo.label} brews{beanId ? ' of these beans' : ''}, your gear and the suggestions above, and sends back changes to try and a recipe.</p>
        <label className="cf-field">
          <span className="cf-field-label">Anything to ask? (optional)</span>
          <textarea rows={2} value={question} maxLength={1000} placeholder="It's been sour all week… / How do I get more sweetness?" onChange={(e) => setQuestion(e.target.value)} />
        </label>

        <ol className="cf-steps">
          <li className={copied === 'copied' ? 'is-done' : ''}>
            <span className="cf-step-n">{copied === 'copied' ? '✓' : 1}</span>
            <div>
              <strong>Copy the prompt into your AI</strong>
              <div className="cf-row">
                <button type="button" className={`btn ${copied === 'copied' ? 'btn-secondary' : 'btn-primary'} cf-btn-sm`} onClick={copy}>{copied === 'copied' ? 'Copied' : 'Copy prompt'}</button>
                <button type="button" className="cf-link" aria-expanded={showPrompt} onClick={() => setShowPrompt(!showPrompt)}>{showPrompt ? 'Hide the prompt' : 'Read the prompt'}</button>
              </div>
              {copied === 'failed' && <p className="cf-error">Couldn’t reach the clipboard. It’s selected below, so copy it from there.</p>}
              {showPrompt && <textarea ref={promptBox} className="cf-prompt" readOnly rows={8} value={prompt} aria-label="The prompt to copy" />}
              <GenerateReply className="cf-gen" task="coffee" prompt={prompt} onReply={(text) => { setReply(text); read(text); }} check={check} />
            </div>
          </li>
          <li>
            <span className="cf-step-n">2</span>
            <div>
              <div className="cf-row is-between">
                <strong>Paste what it wrote</strong>
                <button type="button" className="cf-mini" onClick={paste}>Paste</button>
              </div>
              <textarea rows={reply ? 6 : 3} value={reply} placeholder="Paste the whole reply here" aria-label="The AI’s reply" onChange={(e) => { setReply(e.target.value); setError(''); }} />
              <div className="cf-row">
                <button type="button" className="btn btn-secondary cf-btn-sm" disabled={!reply.trim()} onClick={() => read(reply)}>Read the advice</button>
              </div>
              {error && <p className="cf-error" role="alert">{error}</p>}
            </div>
          </li>
        </ol>

        {advice && (
          <div className="cf-advice">
            {advice.summary && <p className="cf-advice-summary">{advice.summary}</p>}
            {advice.text && <p className="cf-advice-text">{advice.text}</p>}
            {advice.suggestions.length > 0 && (
              <ul className="cf-advice-list">
                {advice.suggestions.map((s, i) => <li key={i}><strong>{s.change}</strong>{s.why && <span>{s.why}</span>}</li>)}
              </ul>
            )}
            {next && next.dose && next.water && (
              <div className="cf-next">
                <span className="cf-pick-label">Next brew</span>
                <span className="cf-brew-facts">
                  {[`${next.dose} g → ${next.water} g`, formatRatio(Math.round((next.water / next.dose) * 10) / 10), next.grindSetting ?? '', next.waterTemp !== undefined ? formatTemp(next.waterTemp, unit) : '', next.brewTime ? formatDuration(next.brewTime, nextInfo.timeInHours) : '', next.bloomWater ? `bloom ${next.bloomWater} g` : ''].filter(Boolean).map((f) => <span key={f}>{f}</span>)}
                </span>
                {advice.nextNotes && <p className="cf-sub">{advice.nextNotes}</p>}
                <button type="button" className="btn btn-primary cf-btn-sm" onClick={() => onBrew({ ...next, method } as BrewDraft)}>Brew this recipe</button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
