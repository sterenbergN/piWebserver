// Characters players pick when they join, and the reactions they can throw
// at the TV. Shared by the server (validation) and the pages.

export const AVATARS = [
  '🦊', '🐸', '🐙', '🦄', '🐼', '🐯', '🐵', '🦖',
  '👽', '🤖', '👻', '🎃', '🦩', '🐧', '🦉', '🐝',
  '🌮', '🍕', '🥑', '🍩', '🌵', '🍄', '🚀', '🎸',
] as const;

/**
 * Player colours, in the order they're handed out. Chosen to stay apart for red-green colour
 * blindness (deuteranopia and protanopia, checked in tests/party-show-shell.test.ts) and to read
 * at 6:1 or better on the party's dark background, since names are drawn in them. The first
 * eight differ most; the avatar emoji tells players apart beyond that.
 */
export const PLAYER_COLORS = [
  '#E69F00', '#56B4E9', '#F0E442', '#F7A1D5', '#1FAF8F', '#F26B3A',
  '#E8E8E8', '#7B8CFF', '#B5E06B', '#FFD8A8', '#FF5C6C', '#8EE3F5',
] as const;

export const REACTIONS = ['😂', '🔥', '👏', '😱', '💀', '🤔', '😍', '🍅'] as const;

export const isAvatar = (v: unknown): v is string => typeof v === 'string' && (AVATARS as readonly string[]).includes(v);
export const isReaction = (v: unknown): v is string => typeof v === 'string' && (REACTIONS as readonly string[]).includes(v);
