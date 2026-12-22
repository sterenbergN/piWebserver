import { CARD_H, CARD_PAD, CARD_W, background, fitText, font, hero, kicker, storyFooter, wrap } from '@/lib/workout/recap-cards';
import { RECAP_LOOKS, type RecapCard } from './recap';

// A recap card as a story picture (1080×1920), drawn in the browser with the workout recap's brushes.

function draw(ctx: CanvasRenderingContext2D, card: RecapCard, index: number, count: number) {
  const look = RECAP_LOOKS[card.id];
  const width = CARD_W - CARD_PAD * 2;
  background(ctx, look, index);
  storyFooter(ctx, index, count, 'noahstuf.com');
  ctx.textAlign = 'left';
  ctx.font = font(400, 130);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(card.icon, CARD_PAD - 8, 330);
  kicker(ctx, card.title, look.accent, 430);

  let y: number;
  if (/^[\d,]+$/.test(card.big)) y = hero(ctx, card.big, card.caption, 690, look.accent) + 110;
  else {
    ctx.fillStyle = look.accent;
    ctx.font = font(900, 120);
    y = wrap(ctx, card.big, CARD_PAD, 580, width, 132, 3);
    ctx.fillStyle = '#ffffff';
    ctx.font = font(700, 54);
    if (card.caption) y = wrap(ctx, card.caption, CARD_PAD, y, width, 70, 5);
    y += 50;
  }
  const row = Math.min(104, (CARD_H - 230 - y) / Math.max(1, card.lines.length));
  for (const line of card.lines) {
    ctx.textAlign = 'right';
    ctx.fillStyle = look.accent;
    ctx.font = font(800, 46);
    const value = fitText(ctx, line.value, width * 0.5);
    ctx.fillText(value, CARD_W - CARD_PAD, y);
    const room = width - ctx.measureText(value).width - 40;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = font(600, 44);
    ctx.fillText(fitText(ctx, line.label, room), CARD_PAD, y);
    y += row;
  }
  if (card.note) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = font(600, 34);
    ctx.fillText(fitText(ctx, card.note, width), CARD_PAD, Math.min(y + 10, CARD_H - 150));
  }
}

/** One PNG per card. */
export const drawRecapCards = (cards: RecapCard[]): Promise<Blob[]> => Promise.all(cards.map((card, i) => {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  draw(canvas.getContext('2d')!, card, i, cards.length);
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not draw the card'))), 'image/png'));
}));
