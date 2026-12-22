'use client';

import type { EntryClash } from '@/lib/journal/entry-write';
import { bothTexts } from '@/lib/journal/device';

/** A day written on two devices while one had no signal: both texts, and what to do with them. Nothing is replaced until they choose. */
export default function TwoVersions({ mine, clash, confirm, onChoose }: {
  mine: string;
  clash: EntryClash;
  confirm: (options: { title: string; message: string; confirmLabel: string; danger: boolean }) => Promise<boolean>;
  onChoose: (text: string) => void;
}) {
  const pick = async (text: string, lost: string) => {
    if (await confirm({ title: 'Keep only this one?', message: `${lost} is deleted for good.`, confirmLabel: 'Keep only this one', danger: true })) onChoose(text);
  };
  return (
    <section className="jr-two" aria-label="Two versions of this day">
      <h3>This day was written in two places</h3>
      <p className="jr-hint">You wrote here with no connection, and on another device too. Both are safe. What should the day say?</p>
      <button type="button" className="btn btn-primary" onClick={() => onChoose(bothTexts(clash.text, mine))}>Keep both, one after the other</button>
      <div className="jr-two-texts">
        <div>
          <h4>On this device</h4>
          <p>{mine.trim() ? mine : <em>You cleared it.</em>}</p>
          <button type="button" className="hb-small-btn" onClick={() => pick(mine, 'What you wrote on the other device')}>Only this one</button>
        </div>
        <div>
          <h4>On the other device</h4>
          <p>{clash.text}</p>
          <button type="button" className="hb-small-btn" onClick={() => pick(clash.text, 'What you wrote on this device')}>Only this one</button>
        </div>
      </div>
    </section>
  );
}
