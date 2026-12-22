'use client';

import { useEffect, useRef, useState } from 'react';
import { useScoresHeld } from './show/reveal';
import { killingFloorReveal, wavelengthReveal } from '@/lib/party/reveal-timelines';
import { useWakeLock } from '@/components/useWakeLock';
import { line, loadPrefs, partyAudio, type Mood, type SoundPrefs } from './audio';
import { TEAMS } from '@/lib/party/clue-words';
import type { RulesMoment } from '@/lib/party/next-game';

// Presentation layer for the TV: music, sound effects, a narrator, round title
// cards, flying reactions and a live scoreboard. It only watches game state;
// the games themselves are unchanged.

type Player = { id: string; name: string; score: number; avatar?: string; avatarColor: string; connected?: boolean; left?: boolean };
type Reaction = { id: number; from: string; emoji: string; at: number };
type HostState = {
  gameType: string;
  phase: string;
  players: Record<string, Player>;
  playerOrder: string[];
  hostData: any;
  /** The TV gets only lobby settings and the scores each player started this game with. */
  gameData?: { baseScores?: Record<string, number> };
  paused?: unknown;
  /** This game's awards (final results only). */
  awards?: { title: string; playerIds: string[] }[] | null;
};

export const GAME_TITLES: Record<string, { title: string; tagline: string; color: string }> = {
  'kart-clash': { title: 'Kart Clash', tagline: 'Tilt your phone. Drift the corners. Rule the track.', color: 'var(--party-cyan)' },
  'quip-clash': { title: 'Quip Clash', tagline: 'Be funny. Get votes. Crush your friends.', color: 'var(--party-yellow)' },
  'the-faker': { title: 'The Faker', tagline: 'One of you has no idea what’s going on.', color: 'var(--party-red)' },
  'trivia-death': { title: 'Trivia Death', tagline: 'Answer right… or go down to the Crypt.', color: 'var(--party-purple-lt)' },
  'bracket-battles': { title: 'Bracket Battles', tagline: 'Win your match or go home.', color: 'var(--party-cyan)' },
  'ready-set-bet': { title: 'Dice Derby', tagline: 'Bet big. Yell louder.', color: 'var(--party-green)' },
  'spyfall': { title: 'Out of Place', tagline: 'Everyone knows where we are… except The Spy.', color: 'var(--party-red)' },
  'herd-mentality': { title: 'Flock Together', tagline: 'Think like the crowd, or be the Odd Duck.', color: 'var(--party-orange)' },
  'wavelength': { title: 'Mind Meter', tagline: 'One clue. One needle. Everybody pulls.', color: 'var(--party-cyan)' },
  'bluff-clash': { title: 'Bluff Clash', tagline: 'Fake the truth. Spot the liars.', color: 'var(--party-yellow)' },
  'emoji-telephone': { title: 'Emoji Telephone', tagline: 'Words to emojis to total chaos.', color: 'var(--party-green)' },
  'clue-crew': { title: 'Clue Crew', tagline: 'One word. Many links. Don’t touch the trap.', color: 'var(--party-cyan)' },
  'debate-duel': { title: 'Debate Duel', tagline: 'You don’t pick the side. You just have to win.', color: 'var(--party-red)' },
};

/** Hide the website chrome so the TV / phone shows only the game, and keep its screen on. */
export function useImmersive(className: 'party-tv' | 'party-phone') {
  useWakeLock(true);
  useEffect(() => {
    document.body.classList.add(className);
    return () => document.body.classList.remove(className);
  }, [className]);
}

function moodFor(state: HostState): Mood | null {
  // The race has its own track music and engine sounds
  if (state.gameType === 'kart-clash' && state.phase === 'RACING') return null;
  // Someone is talking out loud; the room needs to hear them.
  if (state.gameType === 'debate-duel' && state.phase === 'PITCH') return null;
  if (state.phase === 'LOBBY') return 'lobby';
  if (state.phase === 'FINAL_RESULTS') return 'results';
  if (state.gameType === 'trivia-death' && state.phase.startsWith('KILLING_FLOOR')) return 'crypt';
  if (['KILLING_FLOOR', 'TIEBREAKER', 'FINAL_ESCAPE'].includes(state.phase)) return 'tense';
  if ((state.gameType === 'the-faker' || state.gameType === 'spyfall') && ['VOTING', 'ACTION', 'DISCUSSION', 'ACCUSATION', 'ACCUSE_TURN', 'SPY_LAST_CHANCE'].includes(state.phase)) return 'tense';
  return 'play';
}

const names = (state: HostState, ids: string[]) => ids.map((id) => state.players[id]?.name).filter(Boolean).join(' and ');

type Sfx = Parameters<typeof partyAudio.sfx>[0];
/**
 * `later`: lines for a staged reveal's beats, `at` ms after the screen appears. A result spoken
 * as the screen appears would give the reveal away, so results screens open with a teaser and
 * name the outcome on its beat. Dropped if the screen changes first.
 */
type Cue = { say?: string; card?: { title: string; subtitle?: string }; sfx?: Sfx; later?: { at: number; say?: string; sfx?: Sfx }[] };

/** The beat of a reveal timeline (hostData.revealTimeline), counted from the end when negative. */
const beatAt = (timeline: unknown, i: number): number => {
  const t = Array.isArray(timeline) ? (timeline as number[]) : [];
  return t[i < 0 ? t.length + i : i] ?? 0;
};

/** What the narrator says and which title card (if any) to show on entering a phase. Exported for tests. */
export function onPhase(state: HostState, prevPhase: string): Cue {
  const h = state.hostData || {};
  const g = GAME_TITLES[state.gameType] || GAME_TITLES['quip-clash'];
  // The game's first real phase, straight from the lobby or after the rules moment.
  const starting = prevPhase === 'LOBBY' || prevPhase === 'RULES';
  const intro = starting ? { title: g.title, subtitle: g.tagline } : undefined;
  // The rules moment reads its own cards as they appear (useRulesNarration).
  if (state.phase === 'RULES') return { sfx: 'whoosh' };
  switch (`${state.gameType}:${state.phase}`) {
    case 'kart-clash:HEAT_SETUP':
      return {
        card: intro || { title: 'Tournament Heats', subtitle: 'Set the bracket and launch the next heat!' },
        sfx: 'whoosh',
        say: line([
          'Set up your tournament heats and get ready to race!',
          'Drivers, check the bracket! Set your heats and hit the grid!',
        ]),
      };
    case 'kart-clash:TRACK_VOTE':
      return {
        card: intro || { title: h.heatName || 'Vote for the Track!', subtitle: 'Pick a course on your phone' },
        sfx: 'whoosh',
        say: line([
          'Vote for the next track on your phones!',
          'Pick your battleground! Vote for a course now!',
        ]),
      };
    case 'kart-clash:RACING':
      return {
        sfx: 'slam',
        say: line(
          [
            'Welcome to {track}! Hold drift right on one for a rocket start!',
            '{track} awaits! Drivers to your marks!',
          ],
          { track: h.trackName || 'the grid' },
        ),
      };
    case 'kart-clash:RACE_RESULTS': {
      // winnerName is always set (it falls back to 'Winner'); only trust it with a winner behind it
      const winnerName = h.winnerId ? h.winnerName : h.topHumanId ? state.players[h.topHumanId]?.name : null;
      return {
        sfx: 'fanfare',
        say: winnerName
          ? line(['What a finish! {name} wins the race!', 'Checkered flag! Victory goes to {name}!'], { name: winnerName })
          : 'Checkered flag! What a race!',
      };
    }
    case 'quip-clash:PROMPTING':
      if (h.finalRound && !intro) {
        return { card: { title: 'Final Round!', subtitle: 'One prompt for everyone' }, sfx: 'slam', say: 'It’s the Final Round! One prompt, everyone answers, and you each get three votes to spread!' };
      }
      if ((h.multiplier ?? 1) > 1 && !intro) {
        return { card: { title: `Round ${h.round || ''}`, subtitle: 'Double points!' }, sfx: 'whoosh', say: `Round ${h.round || ''}. Every vote is now worth double!` };
      }
      return { card: intro || { title: 'Next Round!', subtitle: 'New prompts on your phones' }, sfx: 'whoosh',
        say: line(['Check your phones and write something funny. The dumber, the better.', 'Prompts are out! You have one minute to be hilarious.', 'Write your answers. Remember: your mother might be watching.']) };
    case 'quip-clash:VOTING': {
      // The prompt, then both answers, so the room hears them as well as reads them.
      const [a, b] = (h.answers || []).map((x: { answer?: string }) => x?.answer).filter(Boolean);
      return { sfx: 'slam', say: a && b ? `${h.prompt || ''}. ${a}… or… ${b}?` : `${h.prompt || ''}` };
    }
    case 'quip-clash:ROUND_RESULTS': {
      // The reveal (QuipClashViews) lands faces, bars, then the authors: the winner is named with them.
      const tl = h.revealTimeline;
      const forfeit = Array.isArray(tl) && tl.length === 3;
      const authorAt = beatAt(tl, forfeit ? 1 : 2);
      if (h.quipLash) {
        return { sfx: 'whoosh', say: 'And the votes are in…', later: [{ at: beatAt(tl, -1), sfx: 'cheer', say: line(['Clean sweep! {name} took every single vote!', 'Total domination by {name}!'], { name: state.players[h.quipLash]?.name || '' }) }] };
      }
      const tally: Record<string, number> = h.tally || {};
      const ids = Object.keys(tally);
      const best = Math.max(0, ...ids.map((id) => tally[id]));
      const winners = ids.filter((id) => tally[id] === best);
      if (best === 0) return { sfx: 'whoosh', later: [{ at: beatAt(tl, 1), sfx: 'boo', say: line(['Nobody voted. Brutal.', 'Silence. The crowd has spoken, by not speaking.']) }] };
      return {
        sfx: 'whoosh', say: line(['And the votes are in…', 'Let’s see how you voted…']),
        later: [{ at: authorAt, sfx: 'ding', say: winners.length > 1 ? 'It’s a tie!' : line(['{name} wins that one!', 'The crowd goes for {name}!', 'Point to {name}!'], { name: names(state, winners) }) }],
      };
    }
    case 'quip-clash:FINAL_VOTING':
      return { sfx: 'slam', say: `${h.prompt ? `${h.prompt}. ` : ''}You have three votes each. Spread them around, or go all in. Just not on your own!` };
    case 'quip-clash:FINAL_ROUND_RESULTS': {
      const winners: string[] = Array.isArray(h.winners) ? h.winners : [];
      return {
        sfx: 'drumroll', say: 'Let’s see how the votes fell, from the bottom up…',
        later: winners.length ? [{ at: beatAt(h.revealTimeline, -1), sfx: 'fanfare', say: `${names(state, winners)} ${winners.length > 1 ? 'win' : 'wins'} the Final Round!` }] : [],
      };
    }
    case 'the-faker:TASK_DELIVERY':
      // The next task of the same round: same Faker, so no round card.
      if (prevPhase === 'DISCUSSION') {
        return { card: { title: `Task ${h.taskNumber || ''} of ${h.tasksPerRound || ''}`, subtitle: h.category ? `${h.categoryEmoji || ''} ${h.category}` : undefined }, sfx: 'whoosh', say: line(['Same Faker. New task. Check your phones.', 'Another task. The Faker is still among you.']) };
      }
      return { card: intro || { title: `Round ${h.round || ''}`, subtitle: h.category ? `${h.categoryEmoji || ''} ${h.category}` : 'Secret tasks incoming' }, sfx: 'whoosh', say: 'Everyone has a secret task. Except one of you. Don’t say it out loud!' };
    case 'the-faker:ACTION':
      return { sfx: 'slam', say: 'Three. Two. One. Go! And freeze!' };
    case 'the-faker:DISCUSSION':
      return { sfx: 'ding', say: h.task ? `The task was: ${h.task}. Who looked lost?` : 'Who looked lost? Talk it over.' };
    case 'the-faker:VOTING':
      return { sfx: 'whoosh', say: line(['Who’s faking it? Vote on your phones.', 'Point fingers. Vote out the faker.']) };
    case 'the-faker:RESULTS': {
      if (h.voided) return { sfx: 'boo', say: 'The Faker fled the scene! No points this round.' };
      const faker = state.players[h.fakerId]?.name || 'someone';
      // FakerViews plays the cheer or boo on its verdict beat (hostData.revealMs); the name waits for it.
      return {
        say: line(['The votes are in… Let’s see who you suspected.', 'Fingers have been pointed. Let’s see.']),
        later: [{ at: Number(h.revealMs) || 0, say: h.fakerCaught
          ? line(['Busted! {name} was the faker!', 'Caught red-handed! It was {name}!'], { name: faker })
          : line(['The faker got away! It was {name} all along.', '{name} fooled you all.'], { name: faker }) }],
      };
    }
    case 'trivia-death:QUESTION':
      return { card: intro, sfx: starting ? 'whoosh' : 'tick', say: `${h.stake ? `For ${Number(h.stake).toLocaleString()} dollars: ` : ''}${h.question || ''}` };
    case 'trivia-death:QUESTION_RESULTS':
      return { sfx: 'ding' };
    case 'trivia-death:KILLING_FLOOR':
      return { card: { title: 'The Crypt', subtitle: h.miniGameName }, sfx: 'buzzer', say: `${line(['Welcome… to the Crypt.', 'Down you go. Mind the step.', 'The Crypt is open.'])} ${h.miniGameSubtitle || ''}` };
    case 'trivia-death:KILLING_FLOOR_RESULTS': {
      // TriviaDeathViews lands the survivors, then each death, with their own sounds; the verdict waits.
      const dead: string[] = h.dead || [];
      const { timeline, beats } = killingFloorReveal((h.survived || []).length, dead.length, h.revealExtras);
      const last = state.players[h.lastBreathing]?.name;
      return {
        say: line(['Who lives… and who dies?', 'The results are in. Brace yourselves.']),
        later: [
          { at: timeline[beats.verdict], say: dead.length ? `Rest in peace, ${names(state, dead)}.` : 'Everybody survived. Boring!' },
          ...(beats.last === null ? [] : [{ at: timeline[beats.last], sfx: 'drumroll' as const, say: last ? `Which leaves ${last}. The last one breathing.` : 'And now… nobody is breathing. How peaceful.' }]),
        ],
      };
    }
    case 'trivia-death:FINAL_ESCAPE':
      // Each escape question is a new key; only the first gets the title card, or it hides 2.6 s of every question.
      if (prevPhase === 'ESCAPE_RESULTS') return { sfx: 'tick', say: h.question || '' };
      return { card: { title: 'The Final Escape', subtitle: 'First one out wins' }, sfx: 'whoosh', say: 'This is it. The final escape. Run!' };
    case 'trivia-death:ESCAPE_RESULTS': {
      if (h.winnerName) return { sfx: 'fanfare', say: line(['{name} is out the door! {name} escapes!', 'Freedom! {name} made it out alive!'], { name: h.winnerName }) };
      const answer = Array.isArray(h.choices) && Number.isInteger(h.correctAnswer) ? h.choices[h.correctAnswer] : null;
      return { sfx: 'ding', say: answer ? `The answer was ${answer}.` : '' };
    }
    case 'bracket-battles:BRACKET': {
      if (h.stage === 'draw') return { sfx: 'fanfare', say: line(['Here’s the draw! Find your name, and find your rival.', 'The bracket is set! Who have you got?']) };
      // The winners are known by now: they walk to their new slots, then get called.
      const next = ((h.bracket || []) as { id: number; p1: string; p2: string }[]).filter((m) => (h.fresh || []).some((id: number) => Math.floor(id / 2) + h.bracketSize / 2 === m.id));
      const through = next.flatMap((m) => [m.p1, m.p2]).filter(Boolean);
      const [m] = next;
      const say = next.length === 1 ? `Your final: ${state.players[m.p1]?.name || 'someone'}, against ${state.players[m.p2]?.name || 'someone'}!`
        : through.length <= 4 ? `Through to the ${h.roundName || 'next round'}: ${names(state, through)}!` : `On to the ${h.roundName || 'next round'}!`;
      return { sfx: 'whoosh', later: [{ at: 900, sfx: 'slam', say }] };
    }
    case 'bracket-battles:PROMPTING':
      if (h.isFinal) return { card: { title: 'The Final', subtitle: 'Best of three' }, sfx: 'fanfare', say: 'This is the final! Finalists, three prompts. Everyone else, back your winner.' };
      return { sfx: 'whoosh', say: h.backers?.length ? line(['Writers, write! Everyone else, back your winners.', 'New prompts are on your phones. Not playing? Back a winner.']) : 'Answer your prompt. Beat your rival, or go home.' };
    case 'bracket-battles:MATCHUP': {
      const [a, b] = h.answers || [];
      const versus = a && b ? `${a.answer}… versus… ${b.answer}!` : '';
      if (h.isFinal) {
        // The final got its title card when the writing began; only one game each earns another.
        const decider = h.game === 3;
        return {
          card: decider ? { title: 'The Decider', subtitle: 'Winner takes the crown' } : undefined, sfx: decider ? 'fanfare' : 'slam',
          say: `${decider ? 'One game each. This is for the crown! ' : `Game ${h.game || 1}. `}${h.prompt ? `${h.prompt}. ` : ''}${versus}`,
        };
      }
      return { sfx: 'slam', say: a && b ? `${h.prompt || ''}. ${versus}` : '' };
    }
    case 'bracket-battles:TIEBREAKER':
      return { sfx: 'buzzer', say: 'It’s a tie! Mash those buttons!' };
    case 'bracket-battles:CHAMPION': {
      // The view drums, then slams the champion's name (beat 1).
      const champion = state.players[h.championAuthor]?.name;
      return {
        sfx: 'drumroll', say: 'And your champion is…',
        later: [{ at: beatAt(h.revealTimeline, 1), sfx: 'fanfare', say: champion ? `${champion}! Champion of the bracket!` : 'We have a champion!' }],
      };
    }
    case 'bracket-battles:ROBBED': {
      const author = state.players[h.author]?.name;
      return {
        sfx: 'boo', say: 'But first… the best answer that lost.',
        later: [
          { at: beatAt(h.revealTimeline, 1), say: h.answer || '' },
          { at: beatAt(h.revealTimeline, 2), sfx: 'cheer', say: author ? `${author}, you were robbed!` : 'Robbed!' },
        ],
      };
    }
    case 'bracket-battles:MATCH_RESULT': {
      const who = state.players[h.winnerAuthor]?.name;
      const answer = h.winner?.answer;
      const outcome = h.isFinal ? (h.matchOver ? 'wins the final!' : 'takes the game!') : 'goes through!';
      const say = h.decidedBy === 'forfeit' ? `No answer from ${state.players[h.loserAuthor]?.name || 'their rival'}. ${who || 'Their rival'} ${outcome}`
        : h.decidedBy === 'empty' ? `Nobody wrote a word! The coin says ${who || 'someone'} ${outcome}`
        : h.decidedBy === 'walkover' ? `A walkover. ${who || 'Someone'} ${outcome}`
        : `${answer || ''}! ${who || 'That one'} ${outcome}`;
      return { sfx: 'whoosh', later: h.winner ? [{ at: beatAt(h.revealTimeline, 2), sfx: 'ding', say }] : [] };
    }
    case 'ready-set-bet:RACING':
      // The race itself is called from the track (hostData.call, spoken by ReadySetBetHost).
      if (h.stakes > 1) return { card: { title: 'The Last Race', subtitle: 'Double stakes, double payouts' }, sfx: 'slam', say: 'Last race, and it’s for double! Nobody is out of this yet. Place your bets!' };
      return { card: intro || { title: h.message || 'Next Race', subtitle: 'Place your bets' }, sfx: 'whoosh', say: line(['Place your bets! The gates open in a moment.', 'Nine horses, two dice. Place your bets!']) };
    case 'ready-set-bet:RACE_RESULTS': {
      // Chips pay out smallest first; the biggest win is named on the last beat.
      const top = (h.payoutOrder || []).at(-1);
      return {
        sfx: 'slam',
        say: line(['It’s official! Let’s see who got paid.', 'That’s the race! Now, the money.']),
        later: [{
          at: beatAt(h.revealTimeline, -1),
          say: top ? `${state.players[top]?.name || 'Someone'} wins ${h.results?.[top]?.net ?? ''} dollars!` : 'Nobody made a penny! The house says thank you.',
        }],
      };
    }
    case 'spyfall:DISCUSSION':
      // Back from a failed accusation: the clock picks up where it stopped.
      if (prevPhase === 'ACCUSATION') return { sfx: 'boo', say: line(['Not enough votes. Back to the questions!', 'The accusation fails. Keep asking.']) };
      return { card: intro || { title: `Round ${h.round || ''}`, subtitle: 'Find the Spy' }, sfx: 'whoosh', say: `Check your secret role: one of you is the spy! ${state.players[h.askerId]?.name || 'Someone'}, ask the first question, and tap who you’re asking.` };
    case 'spyfall:ACCUSATION': {
      const accuser = state.players[h.accuserId]?.name;
      const accused = state.players[h.accusedId]?.name;
      return { sfx: 'slam', say: accuser && accused ? `${accuser} accuses ${accused}! Everyone else, vote on your phones.` : 'An accusation! Vote on your phones.' };
    }
    case 'spyfall:ACCUSE_TURN': {
      const who = state.players[h.turnPlayerId]?.name;
      return { sfx: 'buzzer', say: prevPhase === 'DISCUSSION' ? `Time’s up! ${who || 'Someone'}, make your accusation.` : `${who || 'Next player'}, your turn to accuse.` };
    }
    case 'spyfall:SPY_LAST_CHANCE':
      return { sfx: 'cheer', say: `${state.players[h.spyId]?.name || 'The Spy'} was the Spy! One last chance to name the place.` };
    case 'spyfall:RESULTS':
      return { sfx: h.spyCaught ? 'cheer' : 'boo', say: h.headline || '' };
    case 'herd-mentality:PROMPTING':
      return { card: intro || { title: `Question ${h.round || ''}` }, sfx: 'whoosh', say: h.prompt || 'Think like the flock!' };
    case 'herd-mentality:HERD_CHECK':
      return { sfx: 'ding', say: line(['Flock check! Did anyone mean the same thing?', 'Any answers that should count together? Merge them now.']) };
    case 'herd-mentality:ROUND_RESULTS': {
      // HerdMentalityViews plays the beat sounds; the Odd Duck and split-flock banners land last (revealMs).
      const end = Number(h.revealMs) || 0;
      const later = h.newPinkCowId
        ? [{ at: end, say: `Quack! ${state.players[h.newPinkCowId]?.name || 'Someone'} is the Odd Duck!` }]
        : h.splitHerd ? [{ at: end, say: 'Split flock! A tie at the top means nobody scores.' }] : [];
      return { say: 'Let’s see the flock!', later };
    }
    case 'wavelength:CLUE_GIVING':
      return { card: intro || { title: 'New clues!', subtitle: 'Everyone writes one' }, sfx: 'whoosh', say: 'Everyone, look at your phone and write a clue for your secret spot. No numbers!' };
    case 'wavelength:DIALING': {
      const last = (h.multiplier ?? 1) > 1;
      const clue = `${h.psychicName || 'The clue'} says: ${h.clue || ''}.`;
      return last
        ? { card: { title: 'Last round!', subtitle: 'Double points!' }, sfx: 'slam', say: `Last round! Double points! ${clue}` }
        : { sfx: 'slam', say: `${clue} ${line(['Move that needle!', 'Where does it go?', 'Talk it out!'])}` };
    }
    case 'wavelength:ROUND_RESULTS': {
      if (h.voided) return { sfx: 'buzzer', say: 'Not a single clue! Let’s move on.' };
      // The lights sweep, then the zone lights up: the verdict waits for its own beat.
      const heroes: string[] = h.heroes || [];
      const { timeline, beats } = wavelengthReveal(heroes.length > 0);
      const verdict = ['Bullseye! Points all round!', 'So close! That still pays.', 'In the area. A few points each.', 'Miles off! Nothing for the team.'][h.teamZone as number] || '';
      const later = [{ at: timeline[beats.verdict], say: verdict }];
      if (beats.hero !== null) later.push({ at: timeline[beats.hero] + 1200, say: heroes.length === 1 ? `${state.players[heroes[0]]?.name || 'Someone'} was closer. You should have listened!` : 'Some of you were closer. They should have listened!' });
      return { say: line(['Hands off! Where is it hiding?', 'Needle’s frozen. Let’s see…']), later };
    }
    case 'bluff-clash:BLUFFING':
      if (h.finalFib && !intro) {
        return { card: { title: 'The Final Fib!', subtitle: `Every point ×${h.multiplier || 2}` }, sfx: 'slam', say: `The Final Fib! Every point counts ${h.multiplier === 3 ? 'triple' : 'double'}. Write your best lie!` };
      }
      return { card: intro || { title: `Fact ${h.round || ''}` }, sfx: 'whoosh', say: 'Write a convincing lie on your phone!' };
    case 'bluff-clash:VOTING': {
      const choices: string[] = (h.choices || []).map((c: { text?: string }) => c?.text).filter(Boolean);
      if (choices.length < 2) return { sfx: 'slam', say: 'Spot the real truth among the lies!' };
      const list = `${choices.slice(0, -1).join('? ')}? Or ${choices[choices.length - 1]}?`;
      return { sfx: 'slam', say: `${h.prompt ? `${h.prompt}. ` : ''}Is it… ${list} Find the truth!` };
    }
    case 'bluff-clash:ROUND_RESULTS':
      // The lies are unmasked one by one; "THE TRUTH" lands three beats from the end.
      return { sfx: 'whoosh', say: line(['Let’s see who fell for what…', 'Time to unmask the liars.']), later: [{ at: beatAt(h.revealTimeline, -3), sfx: 'ding', say: `The real truth was: ${h.truth || ''}!` }] };
    case 'emoji-telephone:TRANSLATE':
      return { card: intro, sfx: 'whoosh', say: 'Translate your secret prompt into emojis only!' };
    case 'emoji-telephone:GUESS':
      return { sfx: 'slam', say: h.authorName ? `Clue ${h.round || ''} is from ${h.authorName}. Everyone else, what is it?` : 'Decode the emojis!' };
    case 'emoji-telephone:REVEAL':
      // Guesses land worst to best, then the phrase (second-to-last beat).
      return { sfx: 'whoosh', say: 'Let’s see your guesses, worst first…', later: h.reveal ? [{ at: beatAt(h.revealTimeline, -2), sfx: 'ding', say: `It was… ${h.reveal.phrase}!` }] : [] };
    case 'emoji-telephone:CHAIN_DRAW':
      return { card: intro, sfx: 'whoosh', say: h.step === 1 ? 'There’s a secret phrase on your phone. Turn it into emojis!' : 'Now draw the phrase you’ve just been handed!' };
    case 'emoji-telephone:CHAIN_READ':
      return { sfx: 'whoosh', say: line(['Someone’s emojis just landed on your phone. What do they say?', 'New emojis for you! What’s the phrase?']) };
    case 'emoji-telephone:CHAIN_QUICK':
      return { sfx: 'whoosh', say: 'First, the quick ones. Start against end!' };
    case 'emoji-telephone:CHAIN_PLAY': {
      // The story: each phrase is read out as its card lands, and the ending waits for the verdict's beat.
      const c = h.chain;
      if (!c) return { sfx: 'whoosh' };
      const steps: { kind: string; text: string; standIn?: string }[] = c.steps || [];
      return {
        sfx: 'whoosh',
        later: [
          { at: beatAt(h.revealTimeline, 0), say: `It started as: ${c.phrase}.` },
          ...steps.map((s, i) => ({ at: beatAt(h.revealTimeline, i + 1), sfx: 'pop' as const, say: s.kind === 'phrase' ? (s.standIn ? 'No answer, so it passed on.' : `${s.text}!`) : undefined })),
          { at: beatAt(h.revealTimeline, -1), sfx: c.closeness >= 0.5 ? 'cheer' : 'boo', say: c.closeness >= 1 ? 'It survived, word for word!' : c.closeness >= 0.5 ? 'It survived! Mostly.' : 'And the chain derailed!' },
        ],
      };
    }
    case 'emoji-telephone:CHAIN_VOTE':
      return { sfx: 'ding', say: line(['Which step was the funniest? Vote on your phones!', 'Where did it go wrong? Vote for the funniest step!']) };
    case 'emoji-telephone:CHAIN_RESULT': {
      const best: string[] = (h.funniest || []).map((n: number) => h.chain?.steps?.[n - 1]?.authorId);
      return { sfx: 'drumroll', later: best.length ? [{ at: beatAt(h.revealTimeline, 1), sfx: 'ding', say: `The funniest step is from ${names(state, best)}!` }] : [] };
    }
    case 'clue-crew:TEAMS':
      return { card: intro, sfx: 'whoosh', say: 'Two crews, one board. Check your phone to see your team, and who’s giving the clues.' };
    case 'clue-crew:CLUE': {
      const team = TEAMS[h.turnTeam as 0 | 1]?.name || 'Next team';
      return { card: { title: `${team}’ turn`, subtitle: `${h.giverName || 'The clue-giver'} is thinking…` }, sfx: 'whoosh', say: `${team}, you’re up. ${h.giverName || 'Your clue-giver'}, give us one word.${h.turn <= 2 ? ' Everyone else, call the number.' : ''}` };
    }
    case 'clue-crew:GUESSING':
      return { sfx: 'slam', say: `The clue is ${String(h.clue || '').toLowerCase()}, for ${h.count}. Talk it over, then tap your guesses.${h.turn <= 2 ? ` ${TEAMS[h.turnTeam === 0 ? 1 : 0].name}, read them: what will they tap?` : ''}` };
    case 'clue-crew:TURN_RESULT': {
      const r = h.result || {};
      return { sfx: r.correct ? 'ding' : 'buzzer', say: r.correct ? `${r.correct} found. ${r.outcome || ''}` : r.outcome || 'Turn over.' };
    }
    case 'clue-crew:GAME_OVER':
      return { sfx: 'fanfare', say: `${h.reason || ''} ${TEAMS[h.winner as 0 | 1]?.name || 'They'} win!` };
    case 'debate-duel:TOPIC':
      return { card: intro || { title: `Round ${h.round || ''}`, subtitle: 'Write a hot take' }, sfx: 'whoosh',
        say: h.again ? 'Nobody wrote one! I need your hot takes, people.' : line(['Write a hot take. Something goofy enough to argue about.', 'Hot takes, please! Somebody is going to have to defend them.']) };
    case 'debate-duel:TOO_FEW':
      return { sfx: 'boo', say: 'We need three for a debate: two to argue, and somebody to win over. So that’s where we stop. Let’s see the scores.' };
    case 'debate-duel:UP_NEXT': {
      const [pro, con] = (h.debaters || []).map((id: string) => state.players[id]?.name || 'someone');
      const topic = (h.words || []).join(' ');
      if (h.stage === 0) return { card: { title: `${pro} vs ${con}`, subtitle: topic }, sfx: 'slam', say: `${topic}. ${pro} argues for. ${con} argues against. Everyone else, pick a side!` };
      if (h.stage === 2) return { sfx: 'whoosh', say: `Round two! ${pro}, defend the new topic.` };
      return { sfx: 'whoosh', say: `${con}, your turn.` };
    }
    case 'debate-duel:PITCH':
      return { sfx: 'ding', say: line(['{name}, go!', 'The floor is yours, {name}.'], { name: state.players[h.speakerId]?.name || '' }) };
    case 'debate-duel:SWITCH':
      return { card: { title: 'Switch It Up!', subtitle: 'Change one word of the topic' }, sfx: 'whoosh', say: 'Time to switch it up! Pick a word and change it.' };
    case 'debate-duel:SWITCH_VOTE':
      return { sfx: 'slam', say: 'Several of you switched it! Vote for the best new topic.' };
    case 'debate-duel:SWITCH_REVEAL':
      return h.switch
        ? { sfx: 'buzzer', say: `Switched by ${h.switch.byName}! The topic is now: ${(h.words || []).join(' ')}` }
        : { sfx: 'boo', say: 'Nobody switched it. Same topic, round two!' };
    case 'debate-duel:VERDICT':
      return { sfx: 'whoosh', say: h.mode === 'rate' ? 'Rate each other. Be honest. Ish.' : 'Final call! Lock in your side.' };
    case 'debate-duel:VERDICT_RESULTS': {
      const debaters: string[] = h.debaters || [];
      const tally: number[] = h.tally || [0, 0];
      if (h.micDrop !== null && h.micDrop !== undefined) {
        return { sfx: 'cheer', say: line(['Mic drop! {name} took every vote!', 'A unanimous verdict for {name}!'], { name: state.players[debaters[h.micDrop]]?.name || '' }) };
      }
      if (tally[0] + tally[1] === 0) return { sfx: 'boo', say: 'Nobody voted. The judges are asleep.' };
      if (h.winnerSide === null || h.winnerSide === undefined) return { sfx: 'ding', say: 'A dead heat! Both sides live to argue another day.' };
      return { sfx: 'ding', say: line(['{name} wins the debate!', 'The room sides with {name}!'], { name: state.players[debaters[h.winnerSide]]?.name || '' }) };
    }
  }
  if (state.phase === 'FINAL_RESULTS') {
    // The staged results (components/party/show/FinalShow.tsx) call each award and place in turn,
    // and the winner's name only after the drumroll (finalBeatCue).
    return state.awards?.length
      ? { sfx: 'fanfare', say: line(['That’s the game! First, the awards.', 'Game over! Before the podium, some awards.']) }
      : { sfx: 'fanfare', say: line(['That’s the game! Let’s see the podium.', 'Game over! Who came out on top?']) };
  }
  return {};
}

/** A beat of the staged final results (see FinalShow's timeline). */
export type FinalBeat =
  | { kind: 'award'; title: string; names: string[] }
  | { kind: 'tier'; place: number; names: string[] }
  | { kind: 'drumroll' }
  | { kind: 'winner'; names: string[]; escaped?: boolean }
  | { kind: 'board' }
  /** A new season leader or a record, once everyone's points are up (lib/party/hall.ts writes the line). */
  | { kind: 'hall'; line: string };

const andList = (list: string[]) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0] || '');

/** What the narrator says and plays as each beat of the final results lands. */
export function finalBeatCue(beat: FinalBeat): Cue {
  switch (beat.kind) {
    case 'award':
      return { sfx: 'ding', say: `${beat.title}: ${andList(beat.names)}!` };
    case 'tier': {
      const where = beat.place === 2 ? 'second' : 'third';
      return {
        sfx: 'slam',
        say: beat.names.length > 1
          ? `Sharing ${where} place: ${andList(beat.names)}!`
          : line([`In ${where} place… {name}!`, `${where === 'second' ? 'Second' : 'Third'} place goes to {name}!`], { name: beat.names[0] }),
      };
    }
    case 'drumroll':
      return { sfx: 'drumroll', say: line(['And the winner is…', 'And your champion is…']) };
    case 'winner':
      if (beat.names.length > 1) return { sfx: 'fanfare', say: `It’s a tie! ${andList(beat.names)} share the win!` };
      return { sfx: 'fanfare', say: beat.escaped ? `${beat.names[0]}! First out of the Crypt!` : `${beat.names[0]}!` };
    case 'hall':
      return { sfx: 'fanfare', say: beat.line };
    default:
      return {};
  }
}

/** Play a final-results beat on the TV. */
export function playFinalBeat(beat: FinalBeat) {
  const cue = finalBeatCue(beat);
  if (cue.sfx) partyAudio.sfx(cue.sfx);
  if (beat.kind === 'winner') setTimeout(() => partyAudio.sfx('cheer'), 300);
  if (cue.say) partyAudio.say(cue.say);
}

/** The line the narrator reads for rules card `index` (the first one names the game). */
export function rulesLine(rules: Pick<RulesMoment, 'name' | 'cards'>, index: number): string {
  const card = rules.cards[index];
  if (!card) return '';
  return index === 0 ? `${rules.name}! ${card.big}` : card.big;
}

/** Read each rules card as it comes up on the TV. */
export function useRulesNarration(rules: RulesMoment | null | undefined, index: number) {
  const said = useRef('');
  useEffect(() => {
    if (!rules) return;
    const key = `${rules.gameType}:${index}`;
    if (said.current === key) return;
    said.current = key;
    if (index > 0) partyAudio.sfx('pop');
    partyAudio.say(rulesLine(rules, index));
  }, [rules, index]);
}

/** Drive music, narration, sfx and title cards from game state changes. */
export function useShowDirector(state: HostState | null, secondsLeft: number | null) {
  const [prefs, setPrefsState] = useState<SoundPrefs>({ music: true, sfx: true, voice: true });
  const [soundOn, setSoundOn] = useState(false);
  const [card, setCard] = useState<{ title: string; subtitle?: string; key: number } | null>(null);
  const prevPhase = useRef<string | null>(null);
  const prevHostKey = useRef('');
  const laterTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const knownPlayers = useRef<Set<string> | null>(null);
  const lastTick = useRef<number | null>(null);

  useEffect(() => {
    const p = loadPrefs();
    setPrefsState(p);
    partyAudio.prefs = p;
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.getVoices();
  }, []);

  const enableSound = () => {
    partyAudio.unlock();
    setSoundOn(true);
    if (state) partyAudio.music(moodFor(state), state.gameType);
    partyAudio.say('Welcome to the party!');
  };

  const unlockSoundQuietly = () => {
    partyAudio.unlock();
    setSoundOn(true);
  };

  const setPrefs = (next: SoundPrefs) => {
    setPrefsState(next);
    partyAudio.setPrefs(next);
    if (next.music && state && !state.paused) partyAudio.resumeMusic();
  };

  // A pause goes quiet, and the music comes back with the clock.
  const paused = !!state?.paused;
  const wasPaused = useRef(false);
  useEffect(() => {
    if (paused) partyAudio.hush();
    else if (wasPaused.current) partyAudio.resumeMusic();
    wasPaused.current = paused;
  }, [paused]);

  // New players: a pop and a welcome.
  useEffect(() => {
    if (!state) return;
    const ids = new Set(state.playerOrder);
    if (knownPlayers.current) {
      const fresh = state.playerOrder.filter((id) => !knownPlayers.current!.has(id));
      if (fresh.length && soundOn) {
        partyAudio.sfx('pop');
        partyAudio.say(line(['Welcome, {name}!', '{name} has entered the building.', 'Look who showed up. It’s {name}!', 'Hello {name}. Prepare to lose.'], { name: names(state, fresh) }));
      }
    }
    knownPlayers.current = ids;
  }, [state, soundOn]);

  // Phase changes (and new prompts/matches within a phase).
  useEffect(() => {
    if (!state) return;
    const hostKey = `${state.phase}|${state.hostData?.prompt || ''}|${state.hostData?.matchId ?? ''}|${state.hostData?.round ?? ''}|${state.hostData?.question || ''}|${state.hostData?.raceId || ''}`;
    if (prevPhase.current === null) { prevPhase.current = state.phase; prevHostKey.current = hostKey; return; }
    if (hostKey === prevHostKey.current) return;
    const from = prevPhase.current;
    prevPhase.current = state.phase;
    prevHostKey.current = hostKey;
    partyAudio.music(moodFor(state), state.gameType);
    const cue = onPhase(state, from);
    if (cue.card) {
      const key = Date.now();
      setCard({ ...cue.card, key });
      setTimeout(() => setCard((c) => (c?.key === key ? null : c)), 2600);
    }
    if (cue.sfx) partyAudio.sfx(cue.sfx);
    if (cue.say) setTimeout(() => partyAudio.say(cue.say!), cue.card ? 600 : 250);
    // A new screen drops the last one's pending beat lines.
    laterTimers.current.forEach(clearTimeout);
    laterTimers.current = (cue.later || []).map((l) => setTimeout(() => {
      if (l.sfx) partyAudio.sfx(l.sfx);
      if (l.say) partyAudio.say(l.say);
    }, Math.max(0, l.at)));
  }, [state]);
  useEffect(() => () => laterTimers.current.forEach(clearTimeout), []);

  // Countdown ticks for the last five seconds, and a buzzer at zero.
  useEffect(() => {
    if (secondsLeft === null) { lastTick.current = null; return; }
    const s = Math.ceil(secondsLeft);
    if (s === lastTick.current) return;
    lastTick.current = s;
    if (s <= 5 && s > 0) partyAudio.sfx('tick');
    if (s === 0) partyAudio.sfx('buzzer');
  }, [secondsLeft]);

  return { prefs, setPrefs, soundOn, enableSound, unlockSoundQuietly, card };
}

export function SoundBar({ prefs, setPrefs, soundOn, enableSound }: Pick<ReturnType<typeof useShowDirector>, 'prefs' | 'setPrefs' | 'soundOn' | 'enableSound'>) {
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const onChange = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const btn = (on: boolean): React.CSSProperties => ({
    background: on ? 'rgba(255,255,255,0.15)' : 'transparent', border: '1px solid var(--party-border)', color: '#fff',
    borderRadius: 999, padding: '0.35rem 0.7rem', cursor: 'pointer', fontSize: '0.85rem', opacity: on ? 1 : 0.55,
  });
  return (
    <div className="party-soundbar">
      {!soundOn ? (
        <button onClick={enableSound} className="party-sound-cta">🔊 Tap to turn on sound &amp; narrator</button>
      ) : (
        <>
          <button style={btn(prefs.music)} onClick={() => setPrefs({ ...prefs, music: !prefs.music })} aria-pressed={prefs.music}>🎵 Music</button>
          <button style={btn(prefs.sfx)} onClick={() => setPrefs({ ...prefs, sfx: !prefs.sfx })} aria-pressed={prefs.sfx}>💥 Effects</button>
          <button style={btn(prefs.voice)} onClick={() => setPrefs({ ...prefs, voice: !prefs.voice })} aria-pressed={prefs.voice}>🎙️ Narrator</button>
          {prefs.voice && <VoicePicker prefs={prefs} setPrefs={setPrefs} />}
        </>
      )}
      <button style={btn(fullscreen)} onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}>
        {fullscreen ? '🗗 Exit full screen' : '⛶ Full screen'}
      </button>
    </div>
  );
}

const VOICE_SAMPLES = ['Welcome to the party! Let’s play.', 'And the winner is… you, obviously.', 'This is how I sound. Ready when you are!'];

/** Choose the narrator's voice from the ones this device has, best first, and hear a sample. */
export function VoicePicker({
  prefs,
  setPrefs,
  className = 'party-voice-select',
}: {
  prefs: SoundPrefs;
  setPrefs: (next: SoundPrefs) => void;
  className?: string;
}) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    if (typeof speechSynthesis === 'undefined') return;
    const refresh = () => setVoices(partyAudio.voices());
    refresh();
    speechSynthesis.addEventListener('voiceschanged', refresh);
    const timer = setTimeout(refresh, 500);
    return () => {
      clearTimeout(timer);
      speechSynthesis.removeEventListener('voiceschanged', refresh);
    };
  }, []);
  if (voices.length < 2) return null;
  const current = voices.some((v) => v.name === prefs.voiceName) ? prefs.voiceName! : '';
  return (
    <select
      className={className}
      aria-label="Narrator voice"
      value={current}
      onChange={(e) => {
        partyAudio.unlock();
        setPrefs({ ...prefs, voiceName: e.target.value || undefined });
        partyAudio.say(line(VOICE_SAMPLES));
      }}
    >
      <option value="">🗣️ Best voice ({shortVoiceName(voices[0].name)})</option>
      {voices.map((v) => <option key={v.name} value={v.name}>{shortVoiceName(v.name)} · {v.lang}</option>)}
    </select>
  );
}

/** "Microsoft Ryan Online (Natural) - English (United Kingdom)" → "Ryan (Natural)". */
function shortVoiceName(name: string) {
  return name.replace(/^(Microsoft|Google|Apple)\s+/i, '').replace(/\s+Online/i, '').replace(/\s+-\s+.*$/, '').trim() || name;
}

export function TitleCard({ card, color }: { card: { title: string; subtitle?: string; key: number }; color?: string }) {
  return (
    <div key={card.key} className="party-title-card" role="status">
      <div className="party-title-card-inner">
        <div className="party-title-card-title" style={{ color }}>{card.title}</div>
        {card.subtitle && <div className="party-title-card-sub">{card.subtitle}</div>}
      </div>
    </div>
  );
}

/** Emoji reactions from phones, floating up the TV (or up every phone, in a room without one). */
export function ReactionLayer({ reactions, players }: { reactions?: Reaction[]; players: Record<string, Player> }) {
  const [shown, setShown] = useState<(Reaction & { left: number })[]>([]);
  const seen = useRef<number>(Number.POSITIVE_INFINITY);

  useEffect(() => {
    const list = reactions || [];
    // On first load, skip reactions that happened before the TV connected.
    if (seen.current === Number.POSITIVE_INFINITY) { seen.current = list[list.length - 1]?.id || 0; return; }
    const fresh = list.filter((r) => r.id > seen.current && Date.now() - r.at < 5000);
    if (!fresh.length) return;
    seen.current = list[list.length - 1].id;
    const added = fresh.map((r) => ({ ...r, left: 5 + Math.random() * 85 }));
    setShown((prev) => [...prev, ...added].slice(-40));
    const ids = new Set(added.map((a) => a.id));
    setTimeout(() => setShown((prev) => prev.filter((r) => !ids.has(r.id))), 3200);
  }, [reactions]);

  return (
    <div className="party-reaction-layer" aria-hidden>
      {shown.map((r) => (
        <div key={r.id} className="party-reaction" style={{ left: `${r.left}%` }}>
          <span className="party-reaction-emoji">{r.emoji}</span>
          <span className="party-reaction-from">{players[r.from]?.avatar || '👀'}</span>
        </div>
      ))}
    </div>
  );
}

/** Bottom strip of everyone's score; changes pop a "+N". */
/** How long the strip waits before taking new scores: long enough for a reveal to hold it. */
export const SCORE_CATCH_UP_MS = 80;

export function ScoreTicker({ players, order }: { players: Record<string, Player>; order: string[] }) {
  // While a reveal is landing the strip keeps its old numbers, so it can't spoil the result.
  const held = useScoresHeld();
  const liveKey = order.map((id) => `${id}:${players[id]?.score ?? 0}`).join(',');
  const [shown, setShown] = useState(() => ({ key: liveKey, scores: Object.fromEntries(order.map((id) => [id, players[id]?.score ?? 0])) as Record<string, number> }));
  // Catch up a moment after new scores arrive, never during render: the results screen that
  // arrives with them sets its hold in an effect, after this strip has rendered (it renders
  // first), so an immediate catch-up showed the new totals before the reveal began.
  useEffect(() => {
    if (held || shown.key === liveKey) return;
    const t = setTimeout(() => setShown({ key: liveKey, scores: Object.fromEntries(order.map((id) => [id, players[id]?.score ?? 0])) }), SCORE_CATCH_UP_MS);
    return () => clearTimeout(t);
  }, [held, liveKey, shown.key]);
  const scoreOf = (id: string) => shown.scores[id] ?? players[id]?.score ?? 0;
  const shownKey = shown.key;

  const prev = useRef<Record<string, number>>({});
  const [bumps, setBumps] = useState<Record<string, { n: number; key: number }>>({});

  useEffect(() => {
    const next: Record<string, { n: number; key: number }> = {};
    for (const id of order) {
      const was = prev.current[id];
      const now = scoreOf(id);
      if (was !== undefined && now > was) next[id] = { n: now - was, key: Date.now() + Math.random() };
      prev.current[id] = now;
    }
    if (Object.keys(next).length) {
      setBumps((b) => ({ ...b, ...next }));
      setTimeout(() => setBumps((b) => {
        const copy = { ...b };
        for (const id of Object.keys(next)) if (copy[id]?.key === next[id].key) delete copy[id];
        return copy;
      }), 2200);
    }
    // shownKey stands for the shown scores: bump only when what's on screen changes.
  }, [shownKey]);

  // Players who left mid-game stay in state for names in results, but not on the strip.
  const ranked = [...order].filter((id) => players[id] && !players[id].left).sort((a, b) => scoreOf(b) - scoreOf(a));
  return (
    <div className="party-score-ticker" data-size={ranked.length > 12 ? 'full' : ranked.length > 9 ? 'crowded' : undefined}>
      {ranked.map((id, i) => {
        const p = players[id];
        return (
          <div key={id} className="party-score-chip" style={{ borderColor: p.avatarColor, opacity: p.connected === false ? 0.5 : 1 }}>
            <span className="party-score-rank">{i + 1}</span>
            <span className="party-score-avatar">{p.avatar || p.name.charAt(0)}</span>
            <span className="party-score-name">{p.name}</span>
            <span className="party-score-value">{scoreOf(id)}</span>
            {bumps[id] && <span key={bumps[id].key} className="party-score-bump">+{bumps[id].n}</span>}
          </div>
        );
      })}
    </div>
  );
}

/** Faces of the players who voted for something, popping in one by one. */
export function VoterFaces({ ids, players }: { ids?: string[]; players: Record<string, Player> }) {
  if (!ids?.length) return null;
  return (
    <div className="party-voter-faces">
      {ids.map((id, i) => (
        <span key={id} className="party-voter-face" title={players[id]?.name} style={{ animationDelay: `${0.4 + i * 0.18}s`, borderColor: players[id]?.avatarColor }}>
          {players[id]?.avatar || players[id]?.name.charAt(0) || '?'}
        </span>
      ))}
    </div>
  );
}
