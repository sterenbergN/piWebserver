import type { TriviaStudyQuestion } from '../study/games';
import type { HallResult } from './hall';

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
  /**
   * The choices are players (choice id = player id, label shows their name), as in Spyfall's or The
   * Faker's "who is it?" poll. Only then does a rename relabel a choice; answer polls (Quip Clash,
   * Bracket Battles) use author ids for answers, and their labels must stay the answer text.
   */
  choicesArePlayers?: boolean;
}

/** Who holds the VIP controls changed; phones show it briefly. */
export interface VipNotice {
  id: string;
  name: string;
  /** 'left': the VIP left; 'away': their phone was gone too long; 'back': the room's creator took it back; 'claimed': they scanned the TV's "control from my phone" code. */
  reason: 'left' | 'away' | 'back' | 'claimed';
  at: number;
}

/** What the final show adds once everyone's points are in: a new season leader or a record (see lib/party/hall.ts). */
export interface HallBeat { kind: 'lead' | 'run' | 'margin' | 'night'; playerIds: string[]; value: number }

export interface GameState {
  roomCode: string;
  gameType: GameType;
  phase: string;
  players: Record<string, Player>;
  playerOrder: string[]; // Keep track of join order
  hostId: string;
  /** Public player ID of the VIP host in phones-only/VIP rooms. */
  vipId?: string;
  /** The player who created the phones-only room (joined with the host token). They take VIP back when they return. */
  vipOwnerId?: string;
  /** The last VIP hand-over, for a short note on the phones. */
  vipNotice?: VipNotice;
  /**
   * TV rooms: the secret in the TV's "control from my phone" QR code. A player who sends it
   * (CLAIM_CONTROLLER) becomes the VIP and runs the TV from their phone. Only the TV sees it
   * (hostView); it changes after every claim, so an old link can't take the controls back.
   */
  controlToken?: string;
  // Secret key -> player id. The key is the player's credential (it's in their
  // URL); the id is public (other players vote by it), so the two must differ.
  playerKeys?: Record<string, string>;
  // Spectators beyond the player limit (or who arrive mid-game). They vote in
  // an audience poll that the games open and read; they never act as players.
  audience?: Record<string, AudienceMember>;
  audienceKeys?: Record<string, string>;
  audienceVote?: AudienceVote | null;
  /** Host choices that survive between games in the room. */
  settings?: {
    packs?: string[];
    phonesOnly?: boolean;
    /** Number of rounds configured for multi-round games (ROUND_PICKER in catalog.ts has the choices). */
    rounds?: number;
    /** The way of playing picked in the lobby, for games with more than one (MODE_PICKER in catalog.ts). Cleared when the room switches game. */
    mode?: string;
    /** A host's own study questions are in play: what the room may know about them. */
    study?: { count: number; seconds: number };
    /** Games this room has begun, so the rules moment on Start plays only the first time (see engine.ts). */
    playedGames?: GameType[];
  };
  /** Whose AI access the room's games may use (who created it; see lib/party/clue-ai.ts). Never leaves the server. */
  aiOwner?: { key: string; who: { userId: string | null; isAdmin: boolean } };
  /**
   * Who's behind each seat, for the hall of fame: the account signed in on that phone when it joined
   * (from its session, never from what it says), or `unnamed` for someone who asked to play as a guest.
   * Seats not in here are guests by name. Account ids never leave the server.
   */
  people?: Record<string, { userId?: string; unnamed?: true }>;
  /**
   * The game being played, so its result is kept once (see hall.ts). `result` and `seats` wait here from
   * the save that ends the game until they're in the hall, so a restart in between loses nothing.
   */
  play?: { id: string; cut?: true; result?: HallResult; seats?: string[]; done?: true; beat?: HallBeat };
  /** The questions behind `settings.study`. Answers are in here, so it never leaves the server. */
  studyDeck?: TriviaStudyQuestion[];
  /** Prompts, questions and places this room has already had, per list, oldest first (see drawFresh in prompts.ts). Lasts between games, and is seeded from (and saved to) the household's memory, so next week's party doesn't repeat itself either. */
  seen?: Record<string, string[]>;
  /** The host has stopped the clock. Holds the deadline to put back on resuming (see pause.ts). */
  /** `autoAdvanceAt` is missing for a Kart Clash race, which has no deadline. */
  paused?: { at: number; autoAdvanceAt?: number; autoAdvanceAction?: string };
  // Game-specific data for the host
  hostData: any;
  // Game-specific data tailored for players (playerId -> data)
  playerData: Record<string, any>;
  // Internal backend game data
  gameData?: any;
  updatedAt: number;
}
