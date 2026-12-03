# Checkpoint

Last updated: 2026-12-03 by the Lead (server session).

Resume point for any session. Overwritten, never appended. Details live in `ops/journal.md` and `ops/work/`.

## Objective

Get the beta slice ([#22](https://github.com/amshahed/sensei/issues/22)) into the app: 120 lessons in 17 chapters (M.1.a), each drafted, gated, critiqued, PM-reviewed and published. Then a learner runs it end to end (Alpha).

## State

- **108 of 120 lessons are live** (17 chapters, 874 checks). Only the 12 audio lessons remain, and they wait for Azure (Blocker 2). The PM reviewed every wave (`ops/work/22c-full-batch/`).
- Merged since 2026-11-16, each with a Tester PASS: **#123 `kanji-taught-reading`** (2026-12-01, `9861f7f`, live data applied: placement and the outline use each kanji's taught reading; G.4.k, G.4.l), **#119 `chapter-test-retry`** (2026-12-01, `2589ba4`: a Retry grades only unjudged answers, so free-tier chapter tests decide; I.4.d.d), **#115 `chapter-test-outage`** (2026-12-01, `972555e`: an outage never decides a chapter test or skip-test, I.4.d.b and I.4.d.c), #82 `authoring-hardening`, #91 `open-check-followup`, #95 `authoring-polish`, #99 `grading-fallback-honesty` (B5) and **#112 `exact-meaning-grading`** (2026-11-28, `8470662`). With #112, a typed listed meaning is marked right without the grader in reviews, practice, chapter tests and skip-tests (G.4.h to G.4.j).
- One code PR is open (#107). Server units run beside it only if they touch none of its files (Lead ruling 2026-11-28, in the journal).

## Next actions

1. **`age-confirmation`, PR #107** (M.5, 18+, before any real learner). Head `4c75871`, CI green.
   - **Tester half 1 (server): PASS** (`ops/work/age-confirmation/test.md`).
   - **Next: Tester half 2 on the Mac**, a fresh Tester on the same commit and on `test-age-confirmation` (`br-red-mud-batele3k`). It runs S1 to S7 exactly as `test.md` "For half 2 (Mac)" lists. If the head moves, half 1 re-runs too.
   - Then G3 and the merge, the live deploy (`tech.md` 3.3: `pnpm prisma:deploy` from the main checkout), and the Alpha run.
   - Standing rulings: F1 is deferred to the backlog. Alpha accepts the branch evidence for P5. P6 end to end is Blocker 7 only.
2. **`answer-limits`** (H.2.f, H.2.g; `ops/work/answer-limits/`): **PR #128**, head `0f4e13f`, `dev.md` written. **Next: a fresh Tester** against `tech.md` section 6, including real-API runs on `test-open-check-followup` only. If there's no `test.md`, restart it. Then G3 and the merge; no live-data step. Founder-side items move the beta most: #107 half 2 on the Mac, and Blockers 10, 9 and 2.
3. **Alpha run (G4)**, blocked on **Blocker 10**: a session that can tap and type in the simulator.
   - Device `Sensei 22a SE3` (UDID `D7C64108-6D56-4043-8801-6B8A84A790B1`) has Expo Go.
   - Start with `expo start --offline`, then `open_url exp://127.0.0.1:8081`.
   - Use a fresh learner and dev-stub auth.
4. **Audio lessons (12)** once Azure exists (Blocker 2). Drafting is about $1. Use `run-wave.mjs <from> <to> <cap> --include-audio`.
5. **B1** (lesson 120's rubric) needs a clean grader eval. That is realistic only after Gemini billing (Blocker 9), and it must land before any real learner.

If a Mac session and the server run at the same time, each edits only its own unit's lines here.

## Devices

- The server `turingMachine` is the default: tmux session `sensei`, with Remote Control under the name "sensei". The Mac is needed for the simulator, the Alpha run and Testers that need on-screen proof. See `ops/DEVICES.md`.
- Move with `bash ops/bin/handoff.sh` (leaving) and `bash ops/bin/setup-device.sh` (arriving). Secrets, transcripts and drafts travel through the private store with `state.mjs`.
- **Auto-resume:** tmux window `sensei:auto-resume` types a resume prompt when a usage limit lifts. It failed on 2026-11-28 (a side column made the box look full; idle for 3 days) and was fixed on 2026-12-01. Since 2026-12-03 it ignores the "used 91% of your limit" warning (journal). After a limit, check its log and that any cut-off agent was restarted.

## In flight

| What | Where | State |
|---|---|---|
| `feat/age-confirmation` | Server worktree `.claude/worktrees/age-confirmation`, PR #107 | Half 1 PASS; half 2 needs the Mac |
| `feat/answer-limits` | Server worktree `.claude/worktrees/answer-limits`, PR #128 | Tester verifying `0f4e13f` |
| Tester worktree (#107) | Server `.claude/worktrees/test-age-confirmation`, detached at `4c75871` | Kept for a re-run; remove after merge |
| Old worktrees (Mac only) | `wt-14`, `wt-grading`, `wt-22a`, `wt-22b`, `test-66` to `test-78`, `authoring-hardening` | Merged work; safe to clean up |
| Throwaway Neon branches | `test-78-check-explanation` (`br-red-forest-baxm7pzr`), `test-open-check-followup` (`br-winter-poetry-baq6sbs4`), `test-age-confirmation` (`br-red-mud-batele3k`) | Deleting needs the founder's yes (Blocker 11) |

## PM backlog

- **[PICKED 2026-11-28: unit `chapter-test-outage`, brief at `ops/work/chapter-test-outage/brief.md`, decision I.4.d.b. The brief's fix replaces the "minimum share" below.]** **Skip-test outage loophole, before real learners** (`exact-meaning-grading/test.md` F1, already on `main`). With the grader down, unscored answers drop out of the total, so one right answer plus 19 junk ones passes a skip-test and skips the chapter (`assessments.service.ts:237`). Fix: require a minimum share of scored answers before `passed`, at least for a skip-test.
- **After #107 merges:** HTTP cases for no-result submits (`chapter-test-outage/test.md`). Also `exact-meaning-grading/test.md` F2. `app.integration.spec.ts:731` no longer reaches the grader's fallback. Give its item a meaning like 'sushi; raw fish'.
- **After #107 merges:** `age-confirmation/test.md` F1. Two simultaneous first requests for an account with no row: the loser gets a 500. Make `submitAge`, `submitIntake` and `ensureUser` conflict-safe. In the app, ignore a failed `answerAge` once an answer is stored.
- Placement can't ask an adjective kanji such as 高い (`kanji-taught-reading/dev.md` section 8).
- **Before these words are taught** (`exact-meaning-grading/test.md` F3 to F7):
  - 全然 and ちっとも “(not) at all” would accept “at all”, 決して “(not) ever” would accept “ever”, and それほど “to that degree” would accept “that degree”;
  - 犬's nested brackets mean “dog” isn't accepted;
  - full-width letters, and word-split collisions.
  Each fails safe or is an accepted cost today.
- `grading-fallback-honesty/test.md`:
  - F1: comments repeat the verdict. That is the grading prompt, so bundle it with B1.
  - F2: the end screen keeps 🎉 when nothing counted.
- `open-check-followup/triage.md`: B3 (the eval's pair rule), and B4 (the Android keyboard, before any Android build).
- `authoring-polish/test.md` gate gaps F1 to F3 (Low; none hits today's drafts). Also the untaught-word warning for the drafter, before the audio wave.
- **[PICKED 2026-12-01: unit `kanji-taught-reading`, brief at `ops/work/kanji-taught-reading/brief.md`, decision G.4.k. Widened to 21 of 41 kanji and the course outline.]** Placement asks for 食's reading with く(う) as the answer.
- Lesson 20 won't republish until its passage drops と and の. The PM's view (2026-12-01): nothing a learner meets in it is wrong, so it stays live as it is.
- A self-answering prompt with an English-lookalike answer isn't caught (Tester T2, Low).
- **[PICKED 2026-12-03: unit `answer-limits`, brief at `ops/work/answer-limits/brief.md`, decision H.2.f.]** The two 500s: a long typed answer (wanakana overflows at about 3,500 characters) and a NUL byte (`chapter-test-retry/test.md` R6). The 12-second-timeout and kana-punctuation notes were stale (journal 2026-12-03).
- **After #107 merges:** a mobile unit for `answer-limits`. It adds a 1,000-character limit on the four answer boxes, shows the server's reason on a refusal, and folds onboarding's free text into H.2.f.
- **Before any deploy (Blocker 4):** `start:prod` runs `node dist/main`, but the Developer reports `nest build` writes `dist/src/main.js`, so `pnpm start:prod` would fail (`answer-limits/dev.md`). Confirm, then fix it.
- A NUL or a lone surrogate in a URL id (`/reviews/:itemId`, `/checks/:id`, `/assessments/:id/submit`) probably gives a 500 at the database lookup. Low: hand-built requests only. One id guard fixes it (`answer-limits/tech.md` section 9).
- 「」 around a typed answer doesn't match (`「ねこ」` vs `ねこ`). Minor; there's no evidence learners type it.
- Watch `arigato` at Alpha: long vowels are taught, so it stays wrong (H.2.a).

## Live facts

- Anthropic credit: **about $10 left**. The rest of the course is about $2.
- Neon default branch: migrations through `20261104230000_reminders`. 108 lessons (874 checks), 1 user, 1,625 items. Kanji rows hash `184a498e…` since 2026-12-01 (backup `ops/work/kanji-taught-reading/kanji-rows-before.json`).
- `skeleton.json` is gitignored. Rebuild it only with `authoring:outline --force` when the outline spec changes, and diff it against a backup.
- Drafts live in `tools/authoring/output/` and approved lessons in `tools/authoring/published/`, both gitignored. Don't delete them.
- The founder is on Claude Pro. Run one agent at a time, and scope re-tests to the diff.
