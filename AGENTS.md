<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

<!-- BEGIN:engineering-manager-delegation -->
# Delegating to subagents

Work like a lead engineer: split big jobs, run the pieces in parallel, and check everything that comes back.

1. **Use Claude Code's subagents for big, separable work.** The user gives standing permission to use the Agent tool without asking each time when a task has several independent parts (separate files or features) or needs a broad search of the codebase: `Explore` for read-only searching, `general-purpose` for writing code. A cheaper model (Sonnet or Haiku) is fine for scouting and simple, well-specified edits. Do small fixes and quick questions yourself; a subagent starts cold and is slower for those.
2. **Give each one an explicit spec.** Name the exact files it may change, the types and interfaces it must keep, the edge cases, and how to check its work. Give parallel subagents files that don't overlap, so they can't overwrite each other.
3. **Audit before you report.** Never pass a subagent's result on unchecked: read its diff, run `npx tsc --noEmit -p tsconfig.json`, `npm test` and eslint on the changed files, check UI changes in the browser, then fix or send back what's wrong.
<!-- END:engineering-manager-delegation -->

# Working on this site

- **Commits** go straight to `master`; the user pushes. CI builds a release, and the Pi installs it from Admin › Updates (`scripts/deploy.sh`). Never tell the user to run npm on the Pi.
- **The pre-commit hook** runs typecheck, lint and the unit tests. If it fails, nothing is committed: fix the cause and commit again (never `--no-verify`).
- **Every bug fix gets a test that fails without the fix.** Check it by putting the old code back briefly (`git stash push <file>`), running the test, then restoring it. The test suite is the site's memory of past mistakes.
- **Find the cause, not the symptom**, and say in the commit how you checked it.
- **Self-filed tickets.** The site files its own tickets (`lib/tickets/auto.ts`): browser errors, server errors (`handleApiError`, `onRequestError`), unreadable AI replies, failed jobs and installs that rolled back. They show in Admin › Tickets as "Filed by the site", with a count, the pages and builds they were seen on, and samples. Fix them like any bug and leave `reply` empty: there's no person behind them.
- **Ticket timelines.** Every ticket keeps a history (`lib/tickets/history.ts`): status changes, replies, notes, links between tickets, commits. Reopening a closed ticket needs a reason. Record events through the existing helpers rather than editing `status` directly. The filer sees a reply or status change as unread (footer badge, Today card) until they open My tickets (`isUnreadByReporter`, `readAt`); their own follow-ups and reopens don't count.
- **Self-tuning features** adjust each person's own settings from results (`lib/tuning/`, `levelRule` in quick math, `aim` in chess, the study difficulty). Site-wide starting values change only through Admin › Tuning. Keep any new tuning within fixed limits, show the person why it moved, and give them a reset.

## Testing locally

- `npm test` (all unit tests), `npx tsc --noEmit -p tsconfig.json`, and `npx eslint <files>`. Errors only under `.next-dev/dev/types` are left over from the dev server, not real.
- Dev server: `.claude/launch.json` ("dev", port 3000). It can stop between sessions, so start it again if pages don't load. Next allows one `next dev` per folder: if another session's server is already up, the new one exits ("Another next dev server is already running"), so browse that one on http://localhost:3000 instead (it hot-reloads your edits).
- **Sign-ins:** `npm run seed:workout` creates `tester` / `tester-pass` (and `partner`). The admin passcode for `npm run dev` is in `.env.development.local` (local only, gitignored). Use them on localhost only.
- **Pi-only tools:** ffmpeg and LibreOffice are installed on the Pi but not on the dev PC. Test conversions with a stand-in runner (`createConvertJobs({ runner })`), and say that the real run happens on the Pi.
- **A connected AI** isn't set up locally. To see Generate-first layouts, load a page fresh, replace `window.fetch` so `/api/ai` answers `{ ready: true, … }`, then move with `window.next.router.push(…)`. The AI status is cached per page load, so a page that already asked has to be reloaded first.
- **Self-filed tickets** are only sent from production builds. Set `localStorage['autoTickets:dev'] = '1'` to try them locally.
- **Install checks:** `node scripts/smoke-check.mjs http://127.0.0.1:3000` is the page check `deploy.sh` and CI run. Add new top-level pages to its list.

## Gotchas this codebase has already hit

- **Amazon blocks page reads** (wishlist imports and the daily price check). The user decided against installing an Amazon price service, so Amazon prices are typed in and Amazon links are skipped by the check (`isAmazonLink`). Don't bring back a scraper without asking.
- **Hydration (React #418):** never read `localStorage`, `window` or the time in a `useState` initializer or in the first render. The server can't see them, so its HTML won't match. Start empty, and load in an effect (see `QuickMath`, `ChessPuzzle`).
- **`history.replaceState(window.history.state, …)`** keeps Next.js's own marker, so Next ignores the change and `useSearchParams` never updates. Pass `null` as the state. Hash-only changes don't fire `hashchange`; dispatch one.
- **A `FileList` empties when its `<input>` is cleared.** Copy it (`[...input.files]`) before clearing it or before a state update reads it.
- **Nav "places found":** the found list must be saved on first use (`markFound`); the recent-pages list can't stand in for it.
- **recharts y-axes:** a fixed `width` clips longer labels ("200.5"); size the axis from its labels.
- **pdf.js** needs its worker path set (`/reader-assets/pdfjs-<version>/pdf.worker.min.mjs`); close documents with `doc.loadingTask.destroy()`.
- **Kart shortcuts:** match a kart to a shortcut path by true distance (`projectOntoShortcut`), and while it's on one push it back only across the path. Snapping it to the nearest path point teleported karts 100+ units. Kart items-off mode is `'pure'` (there's no `'off'`). Tests that measure driving (staying on the road, speed) should use `itemsMode: 'pure'`: random shell hits spin karts off the road and made such a test fail about 1 run in 5. A human kart only goes on autopilot after 2.5s of real time with no input, so a test wanting a hands-off human sets `sim.inputs[id].updatedAt = 0` (don't delete the input).
- **Kart ramps:** in the air a kart's travel direction is frozen, airtime grows with take-off speed (`rampAirtime`), and a boost holds it at 115% of top speed up there. Ramps that lead into a bend therefore throw fast or boosted karts off the road; bots line up on the inside, steer round boost pads, and take off no faster than the ramp allows (`rampLandingLateral`, `rampTakeoffSpeed`, `aiRampLineUp`). A new or moved ramp is covered automatically; add it to the ramp test if it's a sharp one.
- **Keydown without a key:** picking a Chrome autofill suggestion fires a `keydown` whose `key` is undefined. Use `lowerKey(e)` from `lib/keys.ts`, never `e.key.toLowerCase()` (a test scans for it).
- **Live telemetry streams** (kart ticks): use `latestFrameStream` (`lib/party/sse.ts`), not `controller.enqueue` on every tick. Enqueueing ignores backpressure, so a stalled connection queued ticks and the TV replayed them fast-forwarded.
- **Party prompts:** draw through `drawFresh` / the `prompts.ts` helpers with the room (`state`), so the party's `seen` memory stops repeats between games.
- **Party TV gets no secrets:** `hostView` strips `gameData` (only `TV_GAME_DATA_KEYS` pass) and `playerData`; per-player "done" comes as `state.done` (`lib/party/progress.ts`). Put what the TV may show in `hostData`. Each game's TV and phone screens live in `components/party/games/<Game>Views.tsx`; check a new screen at 1600x900 (`scrollHeight` must equal `innerHeight`).
- **Party phone controller (TV rooms):** the TV's QR carries `state.controlToken` (sent only in `hostView`, replaced after each claim) → `/party/control/[code]` → `CLAIM_CONTROLLER`, which makes that player the VIP. TV rooms never pass the VIP on by themselves, and only the TV can close the room.
- **Party reveals and narration:** results screens land in beats (`components/party/show/reveal.tsx`, timelines in `hostData.revealTimeline` / `revealMs`), and the TV score strip holds until the points beat. Narration (`onPhase` in HostShow) must not name a result on entry: open with a teaser and put the result in a `later` line at its beat (`tests/party-reveal-narration.test.ts`). Tests that start a game through `processAction` need `START_GAME { skipRules: true }`, or they sit in the RULES phase.
- **Party TV sizing:** the TV page scales its rem with the screen (12.8px at 720p, 16px at 900p, 19.2px at 1080p), so size TV chrome in rem and check new screens at all three. Wave CSS blocks are appended to party.css; a merge once lost a brace and silently dropped every later rule (`tests/party-css.test.ts` checks the balance).
- **Party memory and restarts:** reactions, timers and live-room info are in memory (`globalThis` in engine.ts), not the room file. After a server restart the first read of a room marks everyone disconnected and re-arms its timers; kart races left RACING restart themselves (`kart-recovery.ts`). Games handle leavers in `onPlayerLeft`.
- **Party rounds** are per game (`ROUND_PICKER` in catalog.ts): `settings.rounds` is cleared on SWITCH_GAME, because games read it differently (Wavelength: times each player is Psychic).
- **Party import prompts** (`lib/party/import-prompt.ts`) tell the AI each game's real rules and line format, and The Faker's tasks carry a `[Category]` tag. Change them with the game.
- **Worktree commits:** the pre-commit hook writes its test log under `git rev-parse --git-dir`, so it works in agent worktrees. A plain `git merge` runs no pre-commit hook: run tsc and `npm test` yourself before or after merging a branch.
- **AI in party games** (Clue Crew's AI clue, `lib/party/clue-ai.ts`): uses the room creator's AI access (`state.aiOwner`, set in the create route, kept out of `hostView`), so an open party page can't spend the site's AI. Never await it in an action: start it, and write the result back with `updateRoom` (engine.ts), which takes the room lock. Tests swap the provider with `setClueAiRunner`.
- **iPhone sheets with a growing textarea:** don't `scrollIntoView` on `visualViewport` scroll events; iOS is scrolling to the caret and the two fight (typing froze). Cap the box to the visible height instead (`lib/tickets/sheet-fit.ts`).
- **Full-screen apps hide the site footer** (Notes, Reader: `footer { display: none }`). Anything the footer opens must render outside it (`createPortal(…, document.body)`, as `FeedbackButton` does), or it opens unseen; `tests/feedback-sheet.test.ts` checks the feedback sheet.
- **Question pages in Notes** (`lib/notes/question-sheet.ts`) stay letter size: a taller page zooms the whole notebook out. When formulas don't fit beside the parts they shrink only to 78%, then go on their own page after it (`more`); never shrink them further to make room (boss questions have five formulas and 24 symbol rows).
- **Work log** (`/worklog`, `lib/worklog/`) is a Notes notebook (`worklog: true`) with a page a day (`page.day`). One layout (`lib/worklog/layout.ts`) serves the printed paper, the parser and the lines the server types onto, so change them together. The reader leaves out ticks and strike-throughs on `template: 'worklog'` pages (`splitWorklogInk`), or they come back as stray letters. The formatted view keeps no store of its own: what it changes goes onto the pages as typed text boxes, tick strokes and corrected readings (`editInkLine`).
- **Notes text boxes** can have a fill, border and drawn height (`lib/notes/text-frame.ts`), which add padding. Lay out a box's words through `textWords()` / `textHeight()` in `components/notes/ink.ts`, never `element.w` directly.
- **Shopping list reach:** the current week's list covers next week's meals within 6 days of today (`shoppingPlan`), any day of the week, matching the planner's "Next 7 days". Don't go back to a weekday rule: a Thursday plan was split over two lists.
- **Pre-commit hook** lives in `.githooks/`. If `git config core.hooksPath` is empty in a checkout, it never runs: run the checks yourself (or set it to `.githooks`).
- **Home-screen apps come from the menu** (`lib/home-apps.ts`): any nav link with a plain path (`/coffee`) becomes an installable app, and its folder's layout calls `homeScreenMetadata`. Moving a link to a query (`/recipes?view=coffee`) drops that app, and the old layout then throws (a 500). Coffee now lives in Recipes; `/coffee` only forwards.
- **iPhone sheets:** fields under 16px make Safari zoom in on tap and stay zoomed; keep inputs in sheets at 16px on touch screens, and size a bottom sheet to `visualViewport` (`nextSheetFit`) so the keyboard doesn't cover it (`tests/coffee-sheet.test.ts`).
- **Coffee methods are per person** (`lib/coffee/model.ts`): `methodInfo()` reads the person's own methods and changes to the built-ins from `configureMethods()`, which only the page calls (`useCoffee`); server code passes `data.methods` explicitly. So the store keeps every valid brew value whatever the method, and the brew form leaves out the fields a method hides (`brewFromForm`): never gate stored fields by method again, or changing a method's fields wipes old brews.
- **AI-written study questions:** a rule in the prompt alone didn't stop giveaway choices (KGKyKo-O came back as SeKLiLDa). Check what comes back (`lengthGiveaway` in `parseTestReply`) and give her a way to fix it (`components/study/EvenChoices.tsx`: on Add a test via `mergeFixedQuestions` → `packToReply`; on a saved test via `matchFixed` → `evenedQuestionInput` → `edit-question`, so past answers follow the reworded right answer).
- **Saving JSON data:** use `writeJsonAtomic` (`lib/json-store.ts`), not your own temp file and `fs.rename`. Windows refuses the rename (EPERM) while anything is reading the file, so on the dev PC saves were lost and a party test failed every run; the Pi never shows it.
- **Tests:** `tsx --test` can't use top-level `await`. Tests that wait on background work should poll for the result rather than sleep a fixed time, which flakes when the whole suite runs.
- **Windows shell:** long inline `python - <<'EOF'` scripts can fail with "unexpected EOF". Write the script to the scratchpad and run it instead. Heredocs through the Bash tool can also halve backslashes (`'\\#'` landed as `'\#'`): write anything with backslashes in it (regexes, escape tests) with Write/Edit, and use `String.raw` in tests.

## Feedback tickets

To work through a batch of tickets, use the `feedback-batch` skill (`.claude/skills/feedback-batch/SKILL.md`).

**Keep this file current.** When a session learns something non-obvious about this codebase (a trap, a testing trick, a decision the user made), add it here in a line or two.
