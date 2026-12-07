'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { installErrorBuffer } from './error-buffer';
import './tickets.css';

// The footer's "Feedback" button. The layout only renders this for accounts that can
// file tickets; the sheet itself loads the first time it's opened. The sheet goes on
// <body>, not in the footer: full-screen apps (Notes, Reader) hide the footer, and a
// sheet inside it opened unseen and only showed once you left for another page.
const TicketSheet = dynamic(() => import('./TicketSheet'), { ssr: false });

export default function FeedbackButton() {
  const [open, setOpen] = useState(false);
  useEffect(() => installErrorBuffer(), []);
  // Menus on any page (account menu, Reader, Notes) open this sheet with the
  // `site:feedback` event; the marker tells them this account can send feedback.
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener('site:feedback', show);
    document.documentElement.dataset.feedback = '1';
    return () => { window.removeEventListener('site:feedback', show); delete document.documentElement.dataset.feedback; };
  }, []);
  return (
    <>
      <button type="button" className="tk-footer-btn" onClick={() => setOpen(true)}>💬 Feedback</button>
      {open && createPortal(<TicketSheet onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}
