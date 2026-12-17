'use client';

// Live parts of the phone's race screen. Each listens to the stream feed itself, so a frame
// redraws only the bit that changed instead of the whole controller.

import React, { useEffect, useState } from 'react';
import { ROULETTE_EMOJIS } from '@/lib/party/kart-shared';
import TrackMinimap from '@/components/party/kart/TrackMinimap';
import type { KartTelemetrySnapshot } from '@/lib/party/kart-physics';
import { HUD_MIN_INTERVAL_MS, hudDelay, phoneHud, sameHud, type PhoneHud, type PhoneSnapFeed } from './PhoneHud';

/**
 * The HUD the controller renders: changes only when something shown changes, and at most every
 * HUD_MIN_INTERVAL_MS (a change inside that window is drawn when it ends, from the newest frame).
 */
export function usePhoneHud(feed: PhoneSnapFeed, meId: string): PhoneHud | null {
  const [hud, setHud] = useState<PhoneHud | null>(null);
  useEffect(() => {
    let shown: PhoneHud | null = null;
    let lastAt = -Infinity;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const show = (next: PhoneHud | null) => {
      shown = next;
      lastAt = performance.now();
      setHud(next);
    };
    const flush = () => {
      timer = null;
      const snap = feed.latest();
      const next = snap ? phoneHud(snap, meId) : null;
      if (!sameHud(next, shown)) show(next);
    };
    const onSnap = (snap: KartTelemetrySnapshot | null) => {
      if (timer) return; // already due: it reads the newest frame when it fires
      const next = snap ? phoneHud(snap, meId) : null;
      if (sameHud(next, shown)) return;
      const wait = hudDelay(performance.now(), lastAt);
      if (wait <= 0) show(next);
      else timer = setTimeout(flush, wait);
    };
    onSnap(feed.latest());
    const off = feed.subscribe(onSnap);
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [feed, meId]);
  return hud;
}

/** The newest frame, re-rendering no more often than every `minMs`. */
function useThrottledFeed(feed: PhoneSnapFeed, minMs: number) {
  const [snap, setSnap] = useState<KartTelemetrySnapshot | null>(null);
  useEffect(() => {
    let lastAt = -Infinity;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const flush = () => {
      timer = null;
      lastAt = performance.now();
      setSnap(feed.latest());
    };
    const onSnap = () => {
      if (timer) return;
      const wait = hudDelay(performance.now(), lastAt, minMs);
      if (wait <= 0) flush();
      else timer = setTimeout(flush, wait);
    };
    onSnap();
    const off = feed.subscribe(onSnap);
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [feed, minMs]);
  return snap;
}

/** The course map with every racer on it, redrawn with the stream (~10 Hz), on its own. */
export const LiveMinimap = React.memo(function LiveMinimap({ feed, highlightId, size }: { feed: PhoneSnapFeed; highlightId?: string; size: number }) {
  const snap = useThrottledFeed(feed, 90);
  if (!snap?.trackId) return null;
  return <TrackMinimap trackId={snap.trackId} karts={snap.karts} hazards={snap.hazards} highlightId={highlightId} size={size} />;
});

/** Speed bar and km/h: the only part of the cockpit that moves on every frame. */
export const SpeedMeter = React.memo(function SpeedMeter({ feed, meId }: { feed: PhoneSnapFeed; meId: string }) {
  const [kmh, setKmh] = useState(0);
  const [hot, setHot] = useState(false);
  useEffect(() => {
    const read = (snap: KartTelemetrySnapshot | null) => {
      const me = snap?.karts.find((k) => k.id === meId);
      setKmh(Math.max(0, Math.round(Math.abs(me?.speed || 0) * 2.2)));
      setHot((me?.boostTimer || 0) > 0 || (me?.starTimer || 0) > 0);
    };
    read(feed.latest());
    return feed.subscribe(read);
  }, [feed, meId]);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'center', gap: '3px', flex: 1 }}>
        {Array.from({ length: 10 }).map((_, i) => {
          const lit = i / 10 < kmh / 170;
          const color = hot ? '#22d3ee' : i < 5 ? '#22c55e' : i < 8 ? '#facc15' : '#ef4444';
          return <div key={i} style={{ flex: 1, maxWidth: '16px', height: 'clamp(4px, 2vmin, 8px)', borderRadius: '2px', background: lit ? color : 'rgba(255,255,255,0.12)' }} />;
        })}
      </div>
      <span style={{ fontWeight: 900, fontSize: 'clamp(0.64rem, 3vmin, 0.8rem)', color: hot ? '#22d3ee' : '#e2e8f0', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
        {kmh} km/h
      </span>
    </div>
  );
});

/** The item slot spinning through every item while the roulette runs. */
export function RouletteEmoji() {
  const [idx, setIdx] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setIdx((prev) => (prev + 1) % ROULETTE_EMOJIS.length), 80);
    return () => clearInterval(id);
  }, []);
  return <>{ROULETTE_EMOJIS[idx]}</>;
}
