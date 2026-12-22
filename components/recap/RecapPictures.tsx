'use client';

import '@/app/workout/workout.css';
import ShareViewer from '@/components/workout/ShareViewer';
import { drawRecapCards } from '@/lib/recap/draw';
import type { RecapCard } from '@/lib/recap/recap';

/** Cards as pictures to save or send. Loaded when it's asked for. */
export default function RecapPictures({ cards, title, onClose }: { cards: RecapCard[]; title: string; onClose: () => void }) {
  return <ShareViewer title={title} render={() => drawRecapCards(cards)} fileBase="recap" shareTitle={title} onClose={onClose} />;
}
