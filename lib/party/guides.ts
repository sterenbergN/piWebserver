import { GameType } from './types';
import { GAME_CATALOG } from './catalog';

export interface GameGuide {
  id: GameType;
  name: string;
  emoji: string;
  tagline: string;
  players: string;
  rounds: string;
  goal: string;
  steps: [string, string, string];
  scoring: string[];
  tip: string;
}

export const GAME_GUIDES: Record<GameType, GameGuide> = {
  'quip-clash': {
    id: 'quip-clash',
    name: 'Quip Clash',
    emoji: '⚡',
    tagline: 'Head-to-head comedy prompts',
    players: '3–8 Players',
    rounds: '1–5 Rounds (3 by default) · the last is the Final Round',
    goal: 'Write funnier answers than your rival to win the room’s votes.',
    steps: [
      'Type short, funny answers to 2 prompts on your phone.',
      'Your answer goes head-to-head against another player’s, and everyone else votes for their favorite (never on your own).',
      'Final Round (the last round, in games of 2+ rounds): one prompt, everyone answers it, and each voter spreads 3 votes over the other answers.',
    ],
    scoring: [
      '+500 pts for every vote your answer wins: ×1 in round 1, ×2 in the rounds after it, ×3 in the Final Round (+1,500 a vote; +500 with 3 players and +1,000 with 4, so the final is never worth more than three first rounds)',
      'Clean sweep: +250 pts per vote, with the same multiplier, when every voter picks your answer',
      '+500 pts, with the same multiplier, win by forfeit when your rival doesn’t answer',
      '+250 pts Audience Favorite bonus',
    ],
    tip: 'Stuck? Tap "🛟 Safety quip" to fill in a joke before time runs out.',
  },
  'the-faker': {
    id: 'the-faker',
    name: 'The Faker',
    emoji: '🕵️',
    tagline: 'Spot the physical impostor',
    players: '3–8 Players',
    rounds: '5 Rounds (set 3–8 in the lobby) · a new Faker each round',
    goal: 'Catch the one player who didn’t get the secret task. Nobody is knocked out: everyone plays every round.',
    steps: [
      'Everyone sees the task’s type (✋ Hands up, 👉 Point at someone, 🖐️ Hold up fingers…). Press and hold your phone to read the task; The Faker only learns they’re faking.',
      'On "3-2-1 GO!", everyone does it at once and freezes. Then the TV shows the task and you have 30 seconds to argue about who was off.',
      'Then everyone votes for The Faker. Every round has a new task, a new Faker and its own vote.',
    ],
    scoring: [
      '+1,000 pts to each player who votes for The Faker',
      'The Faker is caught when more than half of the other players vote for them (counted against everyone who could vote, not the votes cast)',
      'The Faker gets +250 pts for each player who didn’t vote for them, plus +1,000 pts for escaping',
      'If The Faker leaves mid-round, the round is void and nobody scores',
    ],
    tip: 'As The Faker, you know the type of move: watch the others and copy them half a beat late.',
  },
  'trivia-death': {
    id: 'trivia-death',
    name: 'Trivia Death',
    emoji: '💀',
    tagline: 'Survive the trivia, or survive the Crypt',
    players: '3–8 Players',
    rounds: '7 Questions + Final Escape',
    goal: 'Survive 7 questions and the Crypt under them, then be first out of the door in the Final Escape.',
    steps: [
      'Pick the right answer on your phone. A wrong one sends you down to the Crypt to play for your life: rob a grave, crack a lock, read the clues on five doors. Lose and you’re a Ghost.',
      'Not down there? Call who makes it out. A right call pays, and lights a Ghost’s candle. So does a right answer; a wrong one snuffs one out. 3 candles and the Ghost is alive again.',
      'Final Escape: 5 steps to the door, starting 0–2 steps in by your cash (Ghosts start one step back). Each right answer moves you a step; first out wins.',
    ],
    scoring: [
      'A right answer pays $500 on question 1 and $100 more each question ($1,100 on the 7th). The TV shows the stake. ($200 as a Ghost, +$500 for coming back to life)',
      'Right calls in the Crypt: +$300 for a death, +$150 for an escape. The last one breathing gets +$250',
      '+$300 per correct Final Escape answer, +$1,000 for escaping first',
      'Cash above your starting $500 is your score',
    ],
    tip: 'Behind in the Final Escape? Double down: +2 steps if right, −2 if wrong.',
  },
  'bracket-battles': {
    id: 'bracket-battles',
    name: 'Bracket Battles',
    emoji: '🏆',
    tagline: 'A knockout cup for the funniest player',
    players: '3–16 Players',
    rounds: 'Knockout Bracket',
    goal: 'Out-write your rival every round, and be the last one standing.',
    steps: [
      'You and a rival answer the same prompt, and the room votes without knowing who wrote what.',
      'Win and you write a new answer next round. The final is best of three.',
      'Knocked out, or not writing this round? Back who you think will win each match, then vote.',
    ],
    scoring: [
      '+500 pts for winning a match, +750 for a semi-final or a game of the final, +1,000 for the crown',
      '+100 pts per vote your answer gets (the audience’s pick counts as one vote)',
      '+300 pts for each winner you backed, +200 more if hardly anyone else did',
      '+250 pts for the best answer that lost. No answer? Your rival goes through.',
    ],
    tip: 'Knocked out early? Backing the right players can still beat most of the bracket.',
  },
  'ready-set-bet': {
    id: 'ready-set-bet',
    name: 'Dice Derby',
    emoji: '🐎',
    tagline: 'Live bets on nine dice-powered horses',
    players: '1–16 Players',
    rounds: '4 Races',
    goal: 'Place live bets while horses race down the track before betting closes.',
    steps: [
      'Tap a horse, then WIN (1st), PLACE (top 2) or SHOW (top 3): up to 5 bets a race. Each button shows what it pays right now. Mis-tapped? Undo it before the next roll.',
      'The odds are live: early bets pay best, and they drop when the leading horse reaches 4, 8 and 11. Betting closes at the red line.',
      'A horse moves when the two dice roll its number. Roll it twice in a row for a 🔥 bonus leap!',
    ],
    scoring: [
      'Every bet stakes $100: it pays what its button showed when you placed it, or loses the $100',
      'Side bet: same deal, priced live for YES and NO',
      '⚡ The last race is for double: $200 a bet and double the payouts, so nobody’s out of it',
      'Your race money can go below $0 — a losing bet always costs you — and it’s added to the Session Leaderboard',
    ],
    tip: 'Bet early: opening odds win money on average, and the last-call odds lose it.',
  },
  'spyfall': {
    id: 'spyfall',
    name: 'Out of Place',
    emoji: '🕵️‍♀️',
    tagline: 'Everyone knows the place. Someone’s bluffing.',
    players: '3–12 Players',
    rounds: '3 Rounds',
    goal: 'Detectives unmask The Spy; The Spy figures out the secret place.',
    steps: [
      'Press and hold your phone to peek: everyone sees the secret place and a role, except The Spy. The TV shows who’s asking. Ask anyone a question out loud ("Is it loud here?") and tap their name on your phone; they answer, then ask next. You can’t ask straight back. 8 minutes a round.',
      'After the first minute, anyone can ☝️ accuse a player by name, once per round. The clock stops; everyone but the accused votes. It passes only if everyone agrees (all but one with 7+ players). If it fails, the clock carries on.',
      'When time runs out, everyone takes a turn accusing until one passes. The Spy can open 📍 Places and guess the place any time except during a vote.',
    ],
    scoring: [
      'Spy caught: +800 pts to every Detective, +250 bonus to the accuser',
      'A caught Spy gets 15 seconds to name the place: if right, the Spy gets +400 pts and the Detectives’ points are halved',
      '+1,200 pts to The Spy for naming the place, for an innocent player being convicted, or if no accusation passes',
      '+800 pts to every Detective if The Spy guesses the wrong place',
      'When The Spy wins, +250 pts consolation to each Detective who accused The Spy or agreed to accuse them',
      'If The Spy leaves mid-round, the round is void and nobody scores',
    ],
    tip: 'Ask questions specific enough to prove you know the place without giving it away!',
  },
  'herd-mentality': {
    id: 'herd-mentality',
    name: 'Flock Together',
    emoji: '🦆',
    tagline: 'Think like the crowd, don’t be the Odd Duck',
    players: '3–16 Players',
    rounds: '5 Rounds (set 1–5 in the lobby)',
    goal: 'Write the same answer as the biggest group in the room.',
    steps: [
      'Read the open-ended question (e.g. "Best pizza topping?") and type what you think MOST players will write, not your own favorite.',
      'Answers that mean the same thing are grouped for you (fries = fry, café = cafe, one typo in a long word). In the 15-second flock check, the host or VIP taps two groups to merge any that were missed.',
      'Match the one biggest group to score. Be the only odd one out while everyone else agrees and you become the Odd Duck 🦆.',
    ],
    scoring: [
      '+600 pts each round your answer is in the flock (the one biggest group of 2+)',
      'Split flock: if two groups tie for biggest, nobody scores that round',
      '🦆 A lone odd answer (or no answer) makes you the Odd Duck only when everyone else gave the same answer, and you stay it until someone else takes over',
      '🦆 Whoever is the Odd Duck when the game ends loses 1,000 pts (never below 0)',
    ],
    tip: 'Keep answers short and obvious (e.g. "Pepperoni" instead of "Thin crust pepperoni").',
  },
  'wavelength': {
    id: 'wavelength',
    name: 'Mind Meter',
    emoji: '🎚️',
    tagline: 'One clue, one needle, everybody pulling',
    players: '2–16 Players',
    rounds: 'One round per player (two each with 2 players)',
    goal: 'Drag the team’s needle together onto the spot the clue-giver had in mind.',
    steps: [
      'Everyone gets a secret spot between two ends (like Cold ↔ Hot) and writes a clue that sits right on it: near Hot, "a cup of tea". No clue in time and you miss your turn.',
      'The clues go up one at a time. Drag on your phone: your face rides the meter on the TV, and the big needle is the average of everyone. Argue about it out loud!',
      'Lock in when you’re happy; you can unlock while there’s time. No lock? Wherever you left it counts. The clue-giver watches in silence, and may squirm 😬.',
    ],
    scoring: [
      '🎯 Where the needle lands pays everyone, clue-giver included: Bullseye +600 · So close +400 · In the area +200',
      '🙌 Was your own spot in a better zone than the needle? You get +50 to +300 extra: they should have listened',
      '⚡ The last round is worth double points',
    ],
    tip: 'No numbers or % signs in clues. If you’re sure, say so out loud: one phone can’t move the needle alone.',
  },
  'clue-crew': {
    id: 'clue-crew',
    name: 'Clue Crew',
    emoji: '🧩',
    tagline: 'One-word clues, two teams, one trap',
    players: '4–16 Players · two teams',
    rounds: 'One board (~15 min)',
    goal: 'Be the first team to find all of your words on the board, without ever touching the trap.',
    steps: [
      'Split into two crews. Each crew’s clue-giver sees on their phone which of the 25 words are their team’s, which are the other team’s, which are blank, and which one is the trap.',
      'The clue-giver types ONE word and a number, like “OCEAN 3”, to link that many of their team’s words. It can’t be a word on the board or part of one.',
      'The team taps the words they think it means. Most of the team agreeing locks a guess in. Your own word: keep going (up to the number plus one). Anything else ends the turn, and the trap loses the game.',
    ],
    scoring: [
      '+100 pts to everyone on a team for each of its words it finds',
      '+500 pts to everyone on the winning team',
      '🔮 +50 pts to you for each word you see the other crew coming for, +25 for calling the clue’s number',
      '🔥 Read them well (as many right reads as your crew has readers, two at least) and your crew gets one extra guess next turn',
      '🤖 Humans vs Machine: the AI writes its own clue for every turn, kept secret until the end (when the site has an AI connected)',
    ],
    tip: 'Not your turn? Call the clue’s number, then secretly tap the word the other crew will turn over next, before any of them points at a card.',
  },
  'bluff-clash': {
    id: 'bluff-clash',
    name: 'Bluff Clash',
    emoji: '🤥',
    tagline: 'Write fake answers to bizarre real facts',
    players: '3–16 Players',
    rounds: '1–5 Rounds (4 by default) · the last is the Final Fib',
    goal: 'Fool your friends with believable lies while spotting the real truth.',
    steps: [
      'Read a weird-but-true fact with a blank (e.g. "Ancient Romans used ___ as mouthwash").',
      'Type a convincing fake answer that sounds like it could be the real truth.',
      'All lies + the real truth appear on screen: vote for the REAL truth! The lies are unmasked one at a time, the truth last.',
    ],
    scoring: [
      '+750 pts for voting for the real truth',
      '+400 pts for EVERY player who falls for your lie',
      'The Final Fib (the last round, in games of 2+ rounds): every point ×2, or ×3 in a 5-round game',
      'A lie too close to the truth is sent back, and costs you the truth bonus that round',
    ],
    tip: 'Match the style of the fact (short, lowercase, matter-of-fact) to fool more players.',
  },
  'emoji-telephone': {
    id: 'emoji-telephone',
    name: 'Emoji Telephone',
    emoji: '🔗',
    tagline: 'Pass the phrase using ONLY emojis',
    players: '3–12 Players',
    rounds: '6–12 minutes',
    goal: 'Get phrases through a chain of emojis, or make the room laugh when they don’t.',
    steps: [
      'Turn your secret phrase into emojis (no letters or numbers). The next player sees only the emojis and writes the phrase they think it was; the next turns that into emojis, and so on, 4 to 6 steps. Every chain moves at once, and you never get the same one twice.',
      'The TV plays the chains back step by step, start against end (up to 6 in full; in a big room the others go on one quick list). After each one, vote for its funniest step (not your own).',
      'With 3 players, or if you pick ⚡ Quick decode in the settings: each clue goes up on the TV and everyone else guesses it.',
    ],
    scoring: [
      '+250 pts for every vote your step gets',
      'Up to +500 pts to everyone who wrote in a chain, for how much of the first phrase is in the last one',
      'If someone runs out of time, the house draws for them or the last phrase passes on. A step you didn’t write earns you nothing',
      'Quick decode: +200 for your clue, +1,000 for a whole phrase (up to +600 for part of it), up to +200 more for being fast, and +250 to the author for each player who gets half or more',
    ],
    tip: 'Tap 🔍 on the emoji keyboard and type a word, like “wedding”, to find the right emoji fast.',
  },
  'debate-duel': {
    id: 'debate-duel',
    name: 'Debate Duel',
    emoji: '🎤',
    tagline: 'Argue the room’s hot takes, then argue the switched version',
    players: '3–8 Players · out loud',
    rounds: '1–3 Rounds (~15 min)',
    goal: 'Win the room over arguing for or against someone’s goofy opinion, even after they change a word of it.',
    steps: [
      'Everyone writes a hot take, like “Socks should come in packs of three” (short on takes, the house adds its own). Two players at a time debate one: Pro vs Con, 30 seconds each, out loud (or typed).',
      'Everyone else picks a side on their phone and moves across the TV with it, changing sides whenever they’re swayed. Heckle the speaker: it pops up for everyone, and debaters can use it as ammo.',
      'After the first speeches, anyone can edit one word of the topic and the room votes for the best edit. The debaters argue the new version for 20 seconds each, then everyone locks in a side.',
    ],
    scoring: [
      '+500 pts for everyone on your side at the end, +500 Mic Drop bonus if the whole room (2+) joins you',
      '+100 pts for each person who crosses to your side during your speech, and +100 to everyone who backs the winner',
      '+150 pts when your edit wins the vote, +250 pts Audience Favorite bonus',
      'With an odd number of players one person debates twice: their second debate counts half. If people leave until only two are left, you finish that debate, rate it together (+100 each per star), and the game ends there',
    ],
    tip: 'Switched? Don’t stop. Act like the new topic was your point all along, and steal a heckle or two for ammunition.',
  },
  'kart-clash': {
    id: 'kart-clash',
    name: 'Kart Clash',
    emoji: '🏎️',
    tagline: '3D split-screen kart racing with phone gyro steering',
    players: '1–16 Players · TV required',
    rounds: 'Grand Prix or Tournament Heats',
    goal: 'Tilt your phone like a steering wheel, drift around corners, and fire power-ups to win the Cup or Tournament!',
    steps: [
      'Pick a kart in the lobby, vote for a track, then turn your phone sideways. Tilt it like a steering wheel, or drag the touch pad if you prefer.',
      'Watch your viewport on the TV: steer into corners, hold DRIFT while turning to charge blue, orange and purple sparks, then let go for a Spark, Flare or Nova Boost. Press DRIFT in mid-air off a jump for a trick boost.',
      'Drive through rainbow boxes and tap ITEM to throw Bouncers and Seeker Drones, drop Bananas or hit the Nitro. In Tournament Heats, race to qualify for the Championship Final while waiting players bet and drop Chaos as the Pit Crew!',
    ],
    scoring: [
      '+1,500 / +1,200 / +1,000 / +800 / +600 / +400 / +200 / +100 pts for 1st–8th place finishes',
      '+300 pts Pit Crew bonus for predicting the winner of a heat you are spectating',
      '+500 pts Championship Final winner bonus in Tournament Heats mode',
    ],
    tip: 'Press DRIFT as the countdown shows "1" for the strongest Rocket Start. Press too early and you flood the engine!',
  },
};

export const GUIDE_ORDER: GameType[] = GAME_CATALOG.map((g) => g.id);

/** One card of the rules moment on Start: one big line the narrator reads, and an optional small one. */
export interface RuleCard {
  big: string;
  small?: string;
}

/**
 * The rules moment's three cards per game (the TV shows each for about 4 seconds after Start).
 * Card 1 is the goal, cards 2 and 3 how to play. Keep `big` short enough to read out in ~3 s.
 */
export const RULE_CARDS: Record<GameType, [RuleCard, RuleCard, RuleCard]> = {
  'quip-clash': [
    { big: 'Write funny answers to two prompts', small: 'On your phone. Short beats clever.' },
    { big: 'Your answer goes head to head with a rival’s', small: 'Same prompt, two players, one winner.' },
    { big: 'Everyone votes. Votes are points!', small: '+500 a vote, and a bonus for taking every vote.' },
  ],
  'the-faker': [
    { big: 'Everyone gets a secret task. Except the Faker.', small: 'Press and hold your phone to read it.' },
    { big: 'Three, two, one, go! Do it, then freeze.', small: 'Then argue about who looked lost.' },
    { big: 'Then vote for the Faker, every round', small: 'Catch them for +1,000. Faker: blend in.' },
  ],
  'trivia-death': [
    { big: 'Answer wrong and you go down to the Crypt', small: 'Lose the mini-game there and you’re a ghost.' },
    { big: 'Not down there? Call who makes it out', small: 'Right calls pay. Three candles bring a ghost back to life.' },
    { big: 'Final Escape: first one out the door wins', small: 'Every right answer is a step closer.' },
  ],
  'bracket-battles': [
    { big: 'You and a rival answer the same prompt', small: 'The room votes. The winner goes through.' },
    { big: 'Win, and write a new answer next round', small: 'Until one champion is left.' },
    { big: 'Knocked out? Back the winners for points', small: '+300 each time you call it.' },
  ],
  'ready-set-bet': [
    { big: 'A horse moves when the dice roll its number', small: 'Watch the TV and cheer them on.' },
    { big: 'Bet live on your phone: win, place or show', small: 'Up to five $100 bets a race.' },
    { big: 'Bet early: the odds drop as they run', small: 'Betting closes at the red line. The last race is for double.' },
  ],
  'spyfall': [
    { big: 'Everyone knows the place. Except the Spy.', small: 'Press and hold your phone to peek.' },
    { big: 'Ask each other questions out loud', small: 'Prove you know it without giving it away.' },
    { big: 'Accuse the Spy. Everyone else must agree.', small: 'Spy: name the place to win.' },
  ],
  'herd-mentality': [
    { big: 'Write what most people will write', small: 'Not your favourite. The flock’s.' },
    { big: 'Match the biggest group to score', small: '+600 when you’re in the flock.' },
    { big: 'The lone odd one out is the Odd Duck', small: 'Still the Duck at the end? −1,000.' },
  ],
  'wavelength': [
    { big: 'Everyone writes a clue for a secret spot', small: 'Somewhere between two ends, like Cold ↔ Hot.' },
    { big: 'Drag one needle together. Argue!', small: 'It sits at the average of everyone’s spot.' },
    { big: 'On the bullseye, everyone scores', small: 'Closer than the team? Extra points for you.' },
  ],
  'clue-crew': [
    { big: 'Two crews race to find their own words', small: '25 words on the board. One of them is the trap.' },
    { big: 'Clue-givers give one word and a number', small: 'Like “OCEAN 3”: three words it links.' },
    { big: 'Tap your crew’s words. Never the trap!', small: 'Not your turn? Secretly call the word they’ll tap next.' },
  ],
  'bluff-clash': [
    { big: 'Here’s a weird but true fact, with a blank', small: 'Like: Ancient Romans used ___ as mouthwash.' },
    { big: 'Write a lie that sounds true', small: '+400 for everyone it fools.' },
    { big: 'Then find the real truth among the lies', small: '+750 for spotting it.' },
  ],
  'emoji-telephone': [
    { big: 'Turn a secret phrase into emojis', small: 'No letters, no numbers. Just emojis.' },
    { big: 'The next player guesses it. The next draws that.', small: 'Everyone’s chain moves at once.' },
    { big: 'Then watch every chain fall apart on the TV', small: 'Vote for the funniest step. Surviving chains score.' },
  ],
  'debate-duel': [
    { big: 'Write a goofy hot take', small: 'Like: socks should come in packs of three.' },
    { big: 'Two players argue it out loud, for and against', small: 'Everyone else picks a side on their phone.' },
    { big: 'Then someone switches a word. Argue again!', small: 'Win the room over to score.' },
  ],
  'kart-clash': [
    { big: 'Tilt your phone to steer', small: 'Hold it sideways like a steering wheel.' },
    { big: 'Hold drift round corners for a boost', small: 'Blue, then orange, then purple sparks.' },
    { big: 'Grab boxes and tap item', small: 'First across the line wins.' },
  ],
};

/** Rules cards for a game's other modes (MODE_PICKER in catalog.ts); RULE_CARDS has the usual one's. */
export const MODE_RULE_CARDS: Partial<Record<GameType, Record<string, [RuleCard, RuleCard, RuleCard]>>> = {
  'emoji-telephone': {
    quick: [
      { big: 'Turn your secret phrase into emojis', small: 'No letters, no numbers. Just emojis.' },
      { big: 'Guess everyone else’s emoji clue', small: 'Each clue goes up on the TV in turn.' },
      { big: 'Close guesses score, and fast ones a bit more', small: 'So does a clue people crack. Make it solvable!' },
    ],
  },
};
