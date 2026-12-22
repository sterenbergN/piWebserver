// Dice Derby's runners, drawn here so they're our own: one small horse in each runner's coat,
// mane and saddlecloth, with whatever it wears on its head. The legs and body move with CSS
// transforms (derby.css), faster while it's the one moving.

import { STABLE, type Horse } from '@/lib/party/derby';

export function DerbyHorse({ horse }: { horse: string }) {
  const look = STABLE[horse as Horse];
  if (!look) return null;
  return (
    <span className="derby-horse" aria-hidden>
      <svg viewBox="0 0 84 58" focusable="false">
        <g className="derby-legs back" stroke={look.coat} strokeWidth="5" strokeLinecap="round">
          <path d="M24 36 L17 53" /><path d="M54 36 L62 52" />
        </g>
        <g className="derby-legs front" stroke={look.coat} strokeWidth="5" strokeLinecap="round">
          <path d="M28 37 L34 54" /><path d="M50 37 L45 54" />
        </g>
        <path d="M19 26 Q6 24 5 40 Q12 34 20 33 Z" fill={look.mane} />
        <ellipse cx="38" cy="30" rx="21" ry="11" fill={look.coat} />
        <path d="M48 32 L58 8 L70 12 L60 34 Z" fill={look.coat} />
        <path d="M58 8 Q72 6 79 19 Q80 24 74 24 L62 21 Z" fill={look.coat} />
        <path d="M58 9 L60 1 L65 8 Z" fill={look.coat} />
        <path d="M58 6 Q47 12 46 27 Q52 24 56 20 Q59 12 62 8 Z" fill={look.mane} />
        <circle cx="68" cy="14" r="1.9" fill="#160b24" />
        <rect x="27" y="19" width="22" height="19" rx="4" fill={look.color} stroke="#fff" strokeWidth="1.5" />
        <text x="38" y="33" textAnchor="middle" fontSize={horse.length > 2 ? 9.5 : 14} fontWeight="900" fill="#fff" fontFamily="var(--party-font-display)">{horse}</text>
      </svg>
      <span className="derby-hat">{look.hat}</span>
    </span>
  );
}
