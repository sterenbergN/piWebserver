// Pieces the party TV page and several games' screens share.

// Gradient titles paint text with a transparent fill, which turns emoji into flat
// silhouettes. Wrap each emoji so it keeps its own colours.
const EMOJI_RUN = new RegExp('(\\p{Extended_Pictographic}(?:\uFE0F|\\p{Emoji_Modifier}|\u200D\\p{Extended_Pictographic})*)', 'gu');
export function EmojiText({ text }: { text: string }) {
  return <>{String(text ?? '').split(EMOJI_RUN).map((part, i) => (i % 2 ? <span key={i} className="host-emoji">{part}</span> : part))}</>;
}
