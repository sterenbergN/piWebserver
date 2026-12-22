'use client';

import type { KeyboardEvent, ReactNode } from 'react';
import { lowerKey } from '@/lib/keys';
import { nextTab } from '@/lib/ui/tabs';
import './ui.css';

const tabId = (group: string, tab: string) => `${group}-tab-${tab}`;
const panelId = (group: string, tab: string) => `${group}-panel-${tab}`;

/**
 * A row of tabs for switching what a page shows. Tab lands on the picked one, and the arrow keys,
 * Home and End move between them. `id` ties it to its <TabPanel>s, so make it unique on the page.
 * For links to other pages use a <nav>, and for filters a group of pressed buttons.
 */
export default function Tabs<T extends string>({ id, label, tabs, value, onChange, className = 'ui-tabs' }: {
  id: string;
  /** What the row is, for screen readers. */
  label: string;
  tabs: readonly { id: T; label: ReactNode }[];
  value: T;
  onChange: (tab: T) => void;
  className?: string;
}) {
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const to = nextTab(lowerKey(e), tabs.findIndex((t) => t.id === value), tabs.length);
    if (to === null || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    onChange(tabs[to].id);
    const tab = document.getElementById(tabId(id, tabs[to].id));
    tab?.focus();
    tab?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  return (
    <div className={className} role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {tabs.map((t) => {
        const on = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={tabId(id, t.id)}
            // Only the open panel is in the page, so only its tab can point at one.
            aria-controls={on ? panelId(id, t.id) : undefined}
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            className={on ? 'is-on' : ''}
            onClick={() => onChange(t.id)}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

/** What a tab shows. Render it for the picked tab, with the same `id` as its <Tabs>. */
export function TabPanel({ id, tab, className, children }: { id: string; tab: string; className?: string; children: ReactNode }) {
  return <div role="tabpanel" id={panelId(id, tab)} aria-labelledby={tabId(id, tab)} className={className}>{children}</div>;
}
