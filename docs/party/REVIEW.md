# Party games review (2026-12-15)

> **Status, 2026-12-21:** waves 1, 2 and 3 are done, and so are the renames from wave 4. What's left is
> content (the owner's to add) and trying it all on real phones and a real TV. The findings below are as written
> on the 15th and use the old names: Spyfall is now **Out of Place**, Wavelength **Mind Meter**, Herd Mentality
> **Flock Together** (the Pink Cow is the Odd Duck), Ready Set Bet **Dice Derby**, and Trivia Death's Killing
> Floor **the Crypt**. The ids in the code keep the old names.

A full audit of all 13 party games plus the shared shell (lobby, streams, results). Findings were proven with
scratch simulations against the real game logic and checked in the browser at 1080p (TV) and 390×844 (phone).
The goal: nobody at the party says "let's just play the real one instead".

## What's wrong, in one paragraph

The games *run*, but several are broken in ways a group notices within minutes (Spyfall's spy wins 75–96% by
calling an instant vote; a lone Trivia Death player always dies in 4 of 8 Killing Floor games; Bracket Battles'
phones go blank; Herd Mentality's Pink Cow does nothing; Clue Crew's AI hands out a free clue). And almost every
game *reveals* badly: votes, authors and points all appear at once for 7–10 seconds, the narrator doesn't read
answers aloud, the final screen crowns the night's leader instead of this game's winner, and nobody's last round
matters more than the first. Content is thin (Bluff Clash has 12 facts; Quip Clash 56 prompts; Wavelength 24
spectrums). The fixes below are grouped into waves.

---

## Wave 1 — bugs (each gets a test that fails without the fix)

### Shared shell (engine, streams, results)
- **VIP leaves → no host.** Phones-only rooms never hand the VIP role on (`engine.ts` remove/purge). Promote the next present player.
- **Server restart strands rooms.** Auto-advance timers are in memory only; players stay `connected:true` forever (never skipped, can't rejoin by name). Re-arm timers and mark everyone disconnected on first read after boot; client fallbacks retry and re-arm.
- **Final screen crowns the session leader**, not this game's winner (TV podium, phone list, narrator). Order by `score − baseScores`; session totals second; ties share a step.
- **Left players** still win awards ("Tough Crowd"), show in the score strip, go to Trivia's Killing Floor, stay scheduled to debate, and a departed Faker/spy still "loses/escapes". Add an `onPlayerLeft` hook per game and re-check "everyone done?" on leave/kick.
- **Joining between games** is refused at FINAL_RESULTS; an audience member can't become a player under the same name.
- **`maxPlayers` never enforced** (Quip/Faker/Trivia/Debate with 12+).
- **TV receives every secret** (`hostView` sends all `gameData`/`playerData`: faker, spy, place, trivia answers, Clue Crew key, Bluff truths, Herd answers). Strip per game.
- **Rename mid-vote** replaces your *answer* text with your name in the audience poll (Quip/Bracket).
- **"Locked in" is phone-only state**: a refresh shows vote buttons again. Use the server's `waitingOn`.
- **Dead streams undetected** (SSE comment heartbeats are invisible to page code; no `visibilitychange` reconnect; TV has no `onerror`).
- **Reactions and mash taps rewrite the room file** (13–50 writes/s on the Pi's SD card). Keep reactions in memory; batch mash taps.
- Small: prune leftover `*.tmp` room files; VIP shouldn't hold the host token (reads every role).

### Per game
- **Quip Clash**: stuck forever (and writing to disk every 250 ms) if fewer than 3 players remain between rounds; "Too slow!" answers can win votes (forfeit instead); prompts repeat within a game; Quiplash bonus impossible with 3–4 players.
- **Bracket Battles**: phone blank in every WAITING state; champion and prediction ("Oracle") never shown; later rounds show a prompt the answers weren't written for; audience-forced ties always go to the side with player voters; empty TV PROMPTING; round labels and "1 Votes".
- **Bluff Clash**: near-copies of the truth ("emu" vs "emus") accepted as lies; unlimited probing confirms the truth; ignores the rounds setting.
- **The Faker**: one vote of eight eliminates (majority of votes cast, not voters); 3-player games end after round 1 (82%); caught Faker is eliminated for a random role; Faker's phone card is a different colour *and* height; phones say NOW 2.7 s before the TV; rules text wrong; phone results hide your own result.
- **Spyfall**: instant CALL_VOTE wins for the spy 75–96%; spy can guess the place during a vote against them; same spy repeatedly (77% at 3 players); spy's phone obvious at a glance; "457s" instead of 7:37.
- **Herd Mentality**: matching misses fries/fry, mac & cheese/and, café/cafe, hyphens, typos; Pink Cow has no consequence; tied biggest groups all score; results overflow the TV at 10+ players.
- **Trivia Death**: lone player always dies in Wheel, Hot Coffin, Chainsaw and Auction; Roulette rewards not picking; Chainsaw has no "wait for it"; Auction tie kills everyone; Séance grid never hides and accepts pasted answers; Final Escape ends after ~1 question with no answer shown and no winner announced; same questions in the same order on Play Again; rules text says 5 rounds (it's 7).
- **Wavelength**: with 6+ players some never give a clue, and the clue-giver bonus is summed across guessers (decides the game); psychic order shifts on a dropout; no psychic → everyone dials blind; numbers allowed in clues.
- **Emoji Telephone**: keyword-stuffing scores 1000; one typo scores 0; letter filter bypassed with full-width/maths letters.
- **Debate Duel**: phones never receive `debaters`/`crowd`/`voters` ("PRO ?"); departed debaters stay scheduled; odd counts make one player debate twice; 2-player rating rewards voting low; 0 hot takes loops forever; undecided avatars overlap.
- **Clue Crew**: AI clue shown mid-game is a free extra clue; a giver whose phone locks for 20 s becomes a guesser who has seen the key; clue check refuses OPEN (PEN), POLICE (ICE), PLANET (NET)…; team with no guessers waits 150 s; tiny phone card text (8.6 px).
- **Ready Set Bet**: horses jump back to the start on the results screen; just-moved highlight works on 2 of 9 lanes; "🎲 null".

---

## Wave 2 — make it feel like a show (shared, then per game)

- **Sequenced reveals** everywhere votes are revealed: voters' faces land → bar fills → beat → author slams in → points. Score strip waits for the beat. (Quip, Bluff, Bracket, Faker, Herd, Wavelength, Emoji, Trivia answers.)
- **Narrator reads the answers** in voting (Quip, Bluff), not just the prompt.
- **Escalation**: round multipliers and a distinct final round (Quip final "spread 3 votes"; Bluff ×2/×3 "Final Fib"; Wavelength double last round).
- **Rules moment on Start**: 3 narrated cards (~12 s, skippable, auto-skipped if the room played it before); phones show "Watch the TV".
- **Staged final results**: awards one at a time, then 3rd → 2nd → 1st with avatars; name spoken after the drumroll; phones say "You came 2nd!". Vote for the next game from phones.
- **TV lobby fits 1080 with no scroll**: big code/QR, avatar wall, settings in a drawer; full-width "start the show 🔊" bar.
- **TV-mode phone controller**: first player (or a "control from my phone" QR) gets Start/Skip/Next, so nobody needs a mouse at the TV.
- **Phone waiting screens**: one shared component (avatar, "Locked in ✓", who we're waiting on, mini scoreboard, tip). iPhone has no vibration: flash + sound instead.
- **TV type scale and safe area** (overscan), avatars in status dots, accessibility (contrast, colour-blind-safe player colours, reduced motion, self-hosted fonts).
- **Music per game** instead of one loop per mood all night.

## Wave 3 — game redesigns (the "better than the real one" changes) — done 2026-12-21

- **The Faker**: tasks tagged by category shown to all (incl. the Faker); same Faker for 2–3 tasks; discussion after each freeze with the task shown; no elimination; identical phone cards; synced 3-2-1.
- **Spyfall**: named accusations that need near-unanimity, one per player, none in the first minute; a caught spy gets a last-chance place guess; tracked question chain on the TV; spy rotation; 30–40 places, 20–24 per board.
- **Herd Mentality**: a 10–15 s "herd check" where the VIP merges groups on screen; Pink Cow costs something real; split herd = nobody scores; lone answers folded into one row; rounds setting.
- **Bracket Battles**: survivors write a fresh answer each round (true knockouts); eliminated players judge/bet; byes instead of bot-vs-bot; bracket tree shown between matches; champion finale.
- **Trivia Death**: fair mini-games (real reaction game, memory Séance with tap tiles), ghosts/safe players get a job during the Killing Floor, a 5-step escape with a results beat per question and a crowned winner, ~150 harder questions.
- **Wavelength**: one shared team dial shown live on the TV; zone wedge instead of "73%"; everyone is psychic once; big phone dial.
- **Ready Set Bet**: early bets pay more (odds shrink as the leader advances); fix 4/10 odds; props priced by odds; your bets shown on the lanes; sounds + race calls; faster rolls after betting closes.
- **Debate Duel**: spectators earn points for the winning side and debaters for converts; vote on the funniest switch; built-in hot takes top up; min 3 players.
- **Clue Crew**: AI clue only in an end-of-game "Humans vs Machine" table; waiting team predicts the next pick; fair clue check.
- **Emoji Telephone**: precision+recall scoring with typo tolerance; speed bonus; staged reveal worst→best; optional true chain mode; emoji search.

## Wave 4 — content and names

Still thin, as of 2026-12-21: Bracket Battles' classic pack has 15 prompts and a 16-player cup uses 17, so one can
come up twice in a game; Out of Place's board holds 24 places and the classic pack has 16.


- 3–5× content: Quip 150+ (varied formats, `{player}` prompts), Bluff 100+ obscure facts with decoys, Wavelength 60+ spectrums, Herd 150+ narrow questions, Emoji 80+ drawable phrases, Faker 60 category-tagged tasks, Spyfall 30–40 places, Trivia 150+ mixed-difficulty questions (drop the ambiguous ones).
- Household-wide prompt memory (not per room), so next week's party doesn't repeat.
- Rename borrowed commercial names (Spyfall, Wavelength, Herd Mentality/Pink Cow, Ready Set Bet, Killing Floor, "Quiplash!", "Jackbox-style").

---

## Kart Clash

Solid: physics (no stuck karts or teleports in ~70 headless races), lap counting, phone input, Three.js cleanup.

- **Bugs**: bot scores mix between races (`BOT_${slot}` id reshuffled each race); disconnected racers delay every start 20 s (orientation wait); a server restart mid-race strands the room; no wake lock on phones; WebGL context not released (`forceContextLoss`); fixed 25 s finish window DNFs slow players; Lightning counts one hit per victim, rocket start counts as a drift; no pause.
- **Fun**: Normal bots won 17 of 18 races against equally skilled humans (bot top speed above a human's and they only ease off 4.5 s ahead) → cap bots and hold the leader within ~1.5 s; autopilot outdrives real newbies (limit it to ~85% speed, no items/drifts/shortcuts); catch-up by gap to the leader, not rank; laps by class; rocket start with timing skill; garage between races; tracks that actually differ on Hard/Expert.
- **Looks**: TV sidebar text 0.74–0.8 rem (use vh, hide host controls in a drawer); track-vote and results text too small.
- **Names**: bots, items and turbo labels copy a commercial kart game; rename and restyle the mushroom/shell models.
- **Perf**: ~10.5 KB per tick (~1.2 MB/s with 8 phones); send coins/boxes only on change and give phones an own-kart payload.
