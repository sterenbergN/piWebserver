'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { ProcessContent } from '@/lib/loop-lab/content';
import type { ProcessId } from '@/lib/loop-lab/model';

const read = new Map<ProcessId, ProcessContent>();

/** One process's written parts, fetched when a view that shows them is open; until then, a note to show in their place. */
export function useProcessText(id: ProcessId, wanted: boolean): [ProcessContent | undefined, ReactNode] {
  const [, loaded] = useState(0);
  const [failed, setFailed] = useState<ProcessId | null>(null);

  const load = useCallback(async () => {
    setFailed(null);
    try {
      const res = await fetch(`/loop-lab/text/${id}`);
      if (!res.ok) throw new Error(String(res.status));
      read.set(id, await res.json());
      loaded((n) => n + 1);
    } catch {
      setFailed(id);
    }
  }, [id]);
  useEffect(() => { if (wanted && !read.has(id)) void load(); }, [id, wanted, load]);

  const note = failed === id
    ? <p className="ll-note">The text for this process didn’t load. <button className="ll-link" onClick={() => void load()}>Try again</button></p>
    : <p className="ll-small">Loading the text…</p>;
  return [read.get(id), note];
}
