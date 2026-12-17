'use client';

// Where the TV's "control from my phone" QR code leads. A phone that already has a seat in
// the room takes the controls and goes to its screen. A phone that hasn't joined leaves the
// code in sessionStorage and joins first; its controller screen sends the code once it's in
// (usePendingControlClaim in components/party/PhoneController.tsx).

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { pendingControlKey } from '@/components/party/PhoneController';

type Seat = { roomCode: string; playerId: string; audience?: boolean };

function savedSeat(roomCode: string): Seat | null {
  try {
    const raw = JSON.parse(localStorage.getItem('partyLastPlayed') || 'null');
    return raw && raw.roomCode === roomCode && raw.playerId && !raw.audience ? raw : null;
  } catch {
    return null;
  }
}

export default function ControlPage({ params }: { params: Promise<{ roomCode: string }> }) {
  const { roomCode: rawCode } = use(params);
  const roomCode = rawCode.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  const router = useRouter();
  const [problem, setProblem] = useState('');
  const [seat, setSeat] = useState<Seat | null>(null);

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('t') || '';
    const joinFirst = () => {
      try { sessionStorage.setItem(pendingControlKey(roomCode), token); } catch { /* ignore */ }
      router.replace(`/party?code=${roomCode}`);
    };
    if (!token) { setProblem('This link is missing its control code. Scan the one on the TV again.'); return; }
    const mine = savedSeat(roomCode);
    if (!mine) { joinFirst(); return; }
    setSeat(mine);
    fetch('/api/party/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomCode, playerId: mine.playerId, action: { type: 'CLAIM_CONTROLLER', token } }),
    })
      .then(async (res) => {
        if (res.ok) { router.replace(`/party/player/${roomCode}/${mine.playerId}`); return; }
        const data = await res.json().catch(() => ({}));
        const error = String(data.error || '');
        // The saved seat is from an earlier visit: join this room, then take the controls.
        if (/not in this room/i.test(error)) { joinFirst(); return; }
        setProblem(error || 'That didn’t work. Scan the code on the TV again.');
      })
      .catch(() => setProblem('Connection problem. Scan the code on the TV again.'));
  }, [roomCode, router]);

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1rem', padding: '1.5rem', textAlign: 'center', background: 'var(--party-bg)' }}>
      <div style={{ fontSize: '3rem' }}>🎮</div>
      {problem ? (
        <>
          <p style={{ fontWeight: 800, maxWidth: 340 }}>{problem}</p>
          {seat
            ? <Link href={`/party/player/${roomCode}/${seat.playerId}`} className="party-btn party-btn-primary" style={{ maxWidth: 340 }}>Back to my screen</Link>
            : <Link href={`/party?code=${roomCode}`} className="party-btn party-btn-primary" style={{ maxWidth: 340 }}>Join room {roomCode}</Link>}
        </>
      ) : (
        <p style={{ fontWeight: 800 }}>Taking the controls for room {roomCode}…</p>
      )}
    </div>
  );
}
