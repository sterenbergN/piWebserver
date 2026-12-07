import type { TriviaStudyQuestion } from '../study/games';

export type GameType =
  | 'quip-clash'
  | 'the-faker'
  | 'trivia-death'
  | 'bracket-battles'
  | 'ready-set-bet'
  | 'spyfall'
  | 'herd-mentality'
  | 'wavelength'
  | 'bluff-clash'
  | 'emoji-telephone'
  | 'debate-duel'
  | 'kart-clash'
  | 'clue-crew';

export interface Player {
  id: string;
  name: string;
  score: number;
  connected: boolean;
  avatarColor: string;
  /** Character emoji picked on joining (see AVATARS). */
  avatar?: string;
  /** Set when a player explicitly leaves or is kicked mid-game; purged on return to lobby. */
  left?: boolean;
  /** Set for the phones-only VIP host player so only they receive VIP controls. */
  isVip?: boolean;
  /** When their last live connection closed (see DISCONNECT_GRACE_MS); cleared on reconnect. */
  disconnectedAt?: number;
}

/** An emoji a phone threw at the TV. */
export interface Reaction { id: number; from: string; emoji: string; at: number }

export interface AudienceMember {
  id: string;
  name: string;
  connected: boolean;
  /** Play-along points (e.g. correct trivia answers). */
  score: number;
}

/** A vote the audience can take part in during the current phase. */
export interface AudienceVote {
  key: string;
  phase: string;
  prompt: string;
  choices: { id: string; label: string }[];
  votes: Record<string, string>; // audienceId -> choice id
}

export interface GameState {
  roomCode: string;
  gameType: GameType;
  phase: string;
  players: Record<string, Player>;
  playerOrder: string[]; // Keep track of join order
  hostId: string;
  /** Public player ID of the VIP host in phones-only/VIP rooms. */
  vipId?: string;
  // Secret key -> player id. The key is the player's credential (it's in their
  // URL); the id is public (other players vote by it), so the two must differ.
  playerKeys?: Record<string, string>;
  // Spectators beyond the player limit (or who arrive mid-game). They vote in
  // an audience poll that the games open and read; they never act as players.
  audience?: Record<string, AudienceMember>;
  audienceKeys?: Record<string, string>;
  audienceVote?: AudienceVote | null;
  /** Recent reactions for the TV to animate (newest last, capped). */
  reactions?: Reaction[];
  /** Host choices that survive between games in the room. */
  settings?: {
    packs?: string[];
    phonesOnly?: boolean;
    /** Number of rounds configured for multi-round games like Quip Clash (1–3). */
    rounds?: number;
    /** A host's own study questions are in play: what the room may know about them. */
    study?: { count: number; seconds: number };
  };
  /** Whose AI access the room's games may use (who created it; see lib/party/clue-ai.ts). Never leaves the server. */
  aiOwner?: { key: string; who: { userId: string | null; isAdmin: boolean } };
  /** The questions behind `settings.study`. Answers are in here, so it never leaves the server. */
  studyDeck?: TriviaStudyQuestion[];
  /** Prompts, questions and places this room has already had, per list, oldest first (see drawFresh in prompts.ts). Lasts between games, so a party doesn't repeat itself. */
  seen?: Record<string, string[]>;
  /** The host has stopped the clock. Holds the deadline to put back on resuming (see pause.ts). */
  paused?: { at: number; autoAdvanceAt: number; autoAdvanceAction: string };
  // Game-specific data for the host
  hostData: any;
  // Game-specific data tailored for players (playerId -> data)
  playerData: Record<string, any>;
  // Internal backend game data
  gameData?: any;
  updatedAt: number;
}
