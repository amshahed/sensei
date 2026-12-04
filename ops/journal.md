# Journal

Append-only dump of detail that shouldn't sit in working context: analysis, reasoning, notable output. Newest at the bottom. `ops/CHECKPOINT.md` links here when a resume needs it.

---

## 2026-11-08: state audit before the team model started

Evidence gathered from GitHub, the live database, session transcripts and the code.

- **Live database:** 1 module, 1 chapter, 1 lesson, 1,593 items (92 kana, 1,358 vocab, 103 kanji, 40 grammar), 1 user, 0 lesson completions, 0 mastery rows. All migrations through `20261104230000_reminders` applied.
- **Outline at `tools/authoring/output/skeleton.json`:** 15 chapters, 113 lessons (23 F-Kana, 36 F-Vocab, 18 F-Grammar, 13 F-Kanji, 10 I-Reading, 2 I-Writing, 4 I-Listening, 7 I-Speaking). 92 kana, 162 vocab, 19 grammar and 51 kanji items.
- **Outline gaps confirmed against the item table:**
  - No item matches こんにちは, ありがとう, すみません, はじめまして, よろしく or 日本, by display or reading.
  - No voiced kana (が, ば, ガ), no きゃ, no っ. D.2 makes these derivative, so they are not items.
  - Grammar has no か, の, ます form or て-form, yet the outline teaches ませんか, ましょう and てください.
- **All 40 grammar items have no meaning text**, so AI writes every grammar explanation regardless of source list.
- **D.2 already places set expressions in Vocab** (with `multi_word: true`), so adding phrases is a data gap, not new design.
- **Sound-variant lessons:** `SkeletonSchema` requires at least one `itemId` per lesson, and Checks target items. With no が item, a lesson on が has to target か, so が gets no schedule of its own and misses land on か.
- **Not built:** no Azure or R2 code anywhere in `apps` or `packages`. No Railway or Docker config in the repo.

## 2026-11-14: 22b drafting run

- Drafted from the main checkout with `--max-cost 0.5` per lesson. Measured cost, draft plus critique: lesson 2 $0.071, 20 $0.079, 21 $0.090, 43 $0.055. All four passed the course gate and the critic (lesson 2's critic noted textbook-ish examples, persimmon and voice, as a minor fail on example-feel).
- **Lesson 19 (`foundation-ja-ch04-l05`, small っ) rejected twice by the course gate, about $0.145 spent.** Both drafts wrote typed checks as recall from English ("Type the kana word that means 'school'"), not reading. P4 needs the prompt to show the kana (がっこう) with no rōmaji. The TYPED READING instruction does reach the drafter (`lesson-prompter.ts:151`, `typedReading` is true), and the model ignored it twice. That makes it systematic, so it is likely to hit all 7 sound lessons. Sent to the Tech Lead; no more redrafts until fixed.
- Running total for 22b: about $0.44 of the $2.50 cap.

## 2026-11-23: authoring-polish live kanji apply (tech.md 3.3)

- PR #95 merged (`42f327e`), Tester PASS on `e541cb5`.
- Backup: `ops/work/authoring-polish/kanji-rows-before.json` (9 rows, live, read with Prisma before any write).
- Dry run on live: exactly 9 of 103 rows. 校 meaning "exam" → "school"; `data.word_reading` added to 食 た.べる, 飲 の.む, 読 よ.む, 書 か.く, 行 い.く, 来 く.る, 見 み.る, 聞 き.く.
- Apply: `ingest:items kanji` upserted 103, and a second dry run shows 0 rows to change.
- Verify (SQL on live): 校 = "school"; all eight verb kanji have `word_reading`; no other meaning changed. That matches the PM's 41-kanji audit (brief 4.1: only 校 differed).
- Rollback: re-run the ingest with the supplement emptied, or a nine-row `UPDATE` from the backup. The Tester proved both on `test-open-check-followup`.

## 2026-11-28: device handoff set up (founder request)

- The private store `amshahed/sensei-private` was created and first pushed from the Mac: 1,036 files, 91 MB.
- Verified with a fresh clone from GitHub into a throwaway home:
  - every restored file is byte-identical to the Mac's: both `.env` files, drafts, published lessons, datasets, memory, all 326 transcript files, the global `CLAUDE.md`, settings, templates and skills;
  - 0 readable secrets in the store.
  - The test copy was deleted afterwards.
- Fixed along the way:
  - The passphrase one-liner was bash-only and wrote an empty file in zsh. It is replaced by `ops/bin/set-passphrase.sh`.
  - `state.mjs` no longer pulls straight after a fresh clone.

## 2026-11-28: server `turingMachine` set up for sensei

- Server: Debian 13 (OMV 8), user `shahed`, `192.168.0.51`, Tailscale `100.127.177.30`. Done from the Mac over SSH, with `ed_key` added by the founder using `ssh-copy-id`.
- Installed in the user's home only, with nothing system-wide:
  - nvm with Node 22.23.5;
  - pnpm 11.5.3 through corepack;
  - gh 2.106.0 in `~/.local/bin`, logged in with the Mac's gh token piped over SSH;
  - the plugins `code-review` and `frontend-design`.
- Claude Code was already installed and logged in.
- The passphrase file was copied with scp (600). The repo is cloned to `~/workspace/sensei`. `state.mjs pull` restored 837 files and backed up 26 server files to `~/.sensei-state-backups/`.
- Claude config on the server:
  - the server's own global `CLAUDE.md` (NAS rules) moved to `~/.claude/MACHINE.md`, which the shared `CLAUDE.md` now imports;
  - the server's theme is merged into the synced `settings.json`.
- Verified on the server:
  - `pnpm install`, the types build and `prisma generate`;
  - `prisma migrate status`: up to date, so live Neon is reachable;
  - `pnpm typecheck`;
  - `pnpm test`: 64 suites, 1,582 tests, all passing.
- Launcher `~/.local/bin/sensei` (tmux session `sensei`), and Mac ssh aliases `sensei`, `turing`, `turing-ts`.
- tmux needs the founder's sudo password: `sudo apt-get install -y tmux`.
- Both machines use pnpm's isolated layout. pnpm 11 ignores `.npmrc`'s `node-linker=hoisted`, so that comment is stale. No change is needed, because the Mac already runs this way.

## 2026-11-28: auto-resume after usage limits (founder request)

- The founder is on Claude Pro, and asked for sessions to resume by themselves when a usage limit resets. Claude Code has no setting for this, so a watcher types the resume prompt through tmux.
- `ops/bin/auto-resume.sh` runs in tmux window `sensei:auto-resume`. `~/.local/bin/sensei` (server only, not in the repo) now opens that window whenever it's missing, in a restart loop. The founder approved the launcher change and the new script ("yes, go ahead").
- Rejected:
  - scheduled tasks inside Claude Code: they fire at fixed times, not at the reset;
  - cloud `/schedule`: no server `.env` or Neon, and the same quota;
  - cron `claude --continue`: a second process on the conversation the tmux one holds.
- Tested against a fake Claude pane: a python3 copy named `claude` in a throwaway tmux session.
  - It types once after the reset time, and a second copy refuses to start (flock).
  - It types nothing while busy, nothing over text in the box, and, with a menu up, sends one Escape and types nothing.
  - The parser reads "reset at 5pm (Europe/London)", "resets Dec 2, 9am (America/New_York)" (a time zone conversion), "resets Mon 9am", "resets in 2h 13m" and "resets 11:30pm", and returns unknown for a message with no time.
- Gotcha: Claude's prompt is `❯` plus U+00A0. The script normalises it, or the empty box reads as non-empty.
- The real limit message's wording is unverified: no transcript on this machine holds one. Check `~/.local/state/sensei/auto-resume.log` after the first real limit.
- Found on the way: the server had no git identity, so `sync-state.sh` failed at commit. The Lead set a repo-local `user.name`/`user.email` copied from the Mac's commits on this repo. Worktrees share it. Nothing was set globally.

## 2026-11-28: age-confirmation Developer done, Tester split

- PR #107 at `4c75871`: CI green, mergeable. 67 suites, 1,605 tests. `expo export` bundled 801 modules.
- The T5 smoke ran on `br-winter-poetry-baq6sbs4`: the migration applied once, a second run found nothing pending, and the curl paths behaved as planned. Details in `dev.md`.
- Drift-check gotcha: `prisma migrate diff` always shows `ReferenceDoc_embedding_hnsw_idx`, which Prisma can't model. It predates this unit.
- `9aa0ed2` keeps its "wip" subject. Rewording it would rewrite pushed history.
- Lead ruling: the Tester runs in two halves, server then Mac (checkpoint). Two cold starts cost more usage, but it moves overnight while the founder is away from the Mac.

## 2026-11-28: age-confirmation Tester half 1 (server) PASS

- PASS on `4c75871`, for the server scope (`test.md`).
- Three code mutations each made the specs fail: no `AgeGuard`, the guards in the wrong order, and no compare-and-set.
- Rehearsal steps 1 to 7 on `br-red-mud-batele3k`: the migration is additive, row hashes are identical, and rolling back to the pre-PR code is safe. The default branch is untouched.
- The gate adds about 16 ms per gated request, so no cache yet (O2).
- **F1 ruling (Lead):** the concurrent first-answer 500 stays out of #107 and goes to the PM backlog as one follow-up unit covering all three `upsert` sites.
  - The data is always correct, and it needs two requests in flight, which the UI prevents.
  - A fix now would void half 1 and cost another Developer and Tester round on Pro usage.
  - The same race is already on `main` at two other sites.
- Process note (P-1): the "pristine" branch `test-age-confirmation` already held `dev-age-existing`, most likely written by the first Developer on 2026-11-24 against `tech.md` T5. Harmless, because the Tester took its own baselines. Developers must not write to the Tester's rehearsal branch.

## 2026-11-28: exact-meaning-grading merged (#112)

- Tester PASS on `5450607`, CI green, merged as `8470662`. All of P1 to P8 held on the real API with the grader hanging, off and on, with a `main` build as the before.
- No deploy was needed: no data change, and there is no hosted API. The next API start from `main` picks it up.
- The Lead recorded the `;`-in-brackets deviation as G.4.j instead of starting a Tech Lead run.
- `tech.md` 4.1 is wrong about P8 for lesson 120 (`test.md` F8). It comes back right and scored after about 12 s, on `main` and on the PR. The plan is left as written; `test.md` is the record.
- Findings went to the PM backlog (checkpoint). The skip-test outage loophole (F1) is the important one.
- Cleaned up: the Developer's worktree and the Tester's two worktrees (all clean, commits on `main`), plus the local branch.

## 2026-11-28: chapter-test-outage, Lead ruling on a #107 file

- The fix turns `app.integration.spec.ts` "a chapter test marks each result scored, so an ungraded one is not a miss (P5)" red, because it pinned the loophole (1 right plus 1 ungraded passes 1/1). The plan missed it.
- **Ruling:** the Developer edits that one test in this PR. The kana is answered wrong, and the test expects `passed: false, 0/1`.
  - #107 doesn't change the test's body, and a trial merge had 0 conflicts.
  - CI runs each PR's merge ref, so whichever merges second is still checked in combination.
  - Rejected: waiting for #107 (it stalls on the founder), and skipping the test (never).
  - Only this test is allowed. `exact-meaning-grading` F2 waits for #107.

## 2026-12-01: auto-resume failed for three days, fixed

- The 5-hour limit hit at 03:57 on 2026-11-28.
  - The watcher parsed the real message correctly ("resets 7:20am (Europe/London)", plus "out of usage credits").
  - From 07:22 it refused every 5 minutes with "input box isn't empty", 890 times. Nothing resumed until the founder typed "continue" on 2026-12-01.
  - The chapter-test-outage Developer had finished before the limit: PR #115 was already open.
- **Cause:** Claude's screen had a second column (`  │ <text>`) on the same rows as the prompt. The empty box read as `❯ … │ <panel text>`, which counts as non-empty, and by design the script never types over text.
- **Fixes in `ops/bin/auto-resume.sh`:**
  - `capture()` drops any right-hand column (two or more spaces, then `│`).
  - Repeated refusals are logged once an hour, with what the box held.
  - Sleeps close the lock's file handle. Otherwise an orphaned `sleep` from a killed watcher holds the lock for up to 5 minutes, and the restart refuses ("already running"). Found while restarting the live watcher.
- **Tested on the fake pane:**
  - a replay of the real screen, with a side column on the limit row and the box row, now types;
  - real text in the box is still refused;
  - a screen with no column still types;
  - a watcher killed mid-sleep releases the lock at once.
- The weakness that remains: the watcher reads the screen, so a future Claude UI change can break it again. That's why refusals now say what they saw.

## 2026-12-01: chapter-test-outage merged (#115); chapter-test-retry started

- Tester PASS on `9f31a81`, CI green, merged as `972555e`.
  - All six promises were delivered. R1 to R6 ran against the PR and `main` side by side.
  - The single `app.integration.spec.ts` edit merges cleanly with #107, and the merged suites pass 126 of 126.
- Removed the clean, merged worktrees `chapter-test-outage`, `cto-test`, `cto-test-merge107` and `cto-main`, plus the local branch.
- **T1 (free-tier loop), reproduced by the Tester:**
  - A fake grader allows 15 calls a minute. 20 right paraphrases give 503 on every Retry, where `main` passes at 15 of 15.
  - It wasn't a merge blocker, because `main`'s silent pass was worse.
  - It breaks P3 on the free tier, which Alpha uses. The Lead opened `chapter-test-retry` with a right-sized brief and sent it to the Tech Lead, because the fix reverses I.4.d.c's rejected alternative.
- 2026-12-01, `chapter-test-retry` `tech.md` (G2, I.4.d.d): verdicts are kept on the open attempt, and a Retry grades only unjudged answers. The Tech Lead asked whether I.4.d.b point 3 ("nothing is recorded") forbids any write. **Lead ruling:** no. Point 3 defines it by its own list (no chapter mark, no lesson skips, no FSRS writes), and interim verdicts on the open attempt are none of those, so no PM run was needed.

## 2026-12-01: chapter-test-retry merged (#119)

- The Tester passed `b8228b2`, but the Lead held the merge for R1. No test pinned the carry-forward of kept verdicts, and a mutation dropping them passed all 220 tests.
- The Developer, resumed, added C10. With mutation X5 it is the only failure.
- The Tester, resumed, re-verified the test-only diff: PASS on `b29feb9`, CI green. Merged as `2589ba4`.
- Worktrees `chapter-test-retry`, `ctr-main` and `ctr-test` removed, all clean and on `main`.
- R6 (a NUL byte in an answer gives a 500 on `main`) went to the backlog.
- **Lead: no new server unit for now.** Everything left on the unblocked backlog is Low. Each unit costs about 4 agent runs (roughly 0.8 to 1M tokens) of the founder's Pro allowance, which the Mac half of #107 and the Alpha run need more.
- 2026-12-01: the founder replied "continue" to the Lead's pause on new units, so it's lifted. The PM picks the next server unit.
- 2026-12-01: PM picked `kanji-taught-reading` (G.4.k): 21 of 41 kanji had placement and outline readings the lessons never teach. Backlog tidied: lesson 39's flag is already done (lesson 38 after the swap); the NUL-byte 500 is bundled with the 6,000-character 500, before real learners.
- 2026-12-01, `kanji-taught-reading` `tech.md` (G2, G.4.l). **Lead ruling on the live data class.** `Item.reading` on 20 kanji rows is a reversible update, not the stop list:
  - every new value is already in that row's own KANJIDIC2 reading lists;
  - there is a backup and a one-statement rollback, and a re-ingest without the block also restores the old values;
  - it is the same class as the 2026-11-23 apply (校's meaning, 9 rows).
  
  The stop list covers destructive or irreversible live writes and non-additive schema changes. It goes ahead after a rehearsal (apply, rollback, re-apply, hash-checked) and a dry run that must list exactly those 20 rows.

## 2026-12-01: kanji-taught-reading merged (#123) and applied to live

- Tester PASS on `ce6a4df`, CI green, merged as `9861f7f`.
  - The hard constraint held: four bad supplement entries were refused, and in 40 placements, all 183 right answers and all 549 wrong choices were real readings.
  - P5 is identical against `main`.
- **Live apply (Lead, `tech.md` 3.6), straight after the merge:**
  1. The default branch is `br-little-cell-bariz1cz`. `apps/api/.env`'s endpoint `ep-royal-night-baymfkxg` was confirmed to belong to it through the Neon MCP.
  2. Before-hash `e90e65bd…` (103 rows), identical to the rehearsal's. The backup, read with Prisma, is `ops/work/kanji-taught-reading/kanji-rows-before.json`.
  3. The dry run listed exactly 20 rows, checked by script against the `tech.md` 3.1 table: 20 of 20 identical. The stop condition wasn't met.
  4. Applied: upserted 103 rows. A second dry run shows 0 of 103 would change, so a re-import keeps the fix.
  5. After-hash `184a498e83ad2d8fe8687906addc14fc`, equal to the rehearsal's after-state that the Tester verified. Canonical-reading violations: 0. 食 is た.べる and 三 is サン.
- **Rollback:** the one-statement `UPDATE` in `tech.md` 3.5 (expect `UPDATE 20`), or revert the `readings` block and re-ingest.
- Worktrees `kanji-taught-reading`, `tester-ktr` and `tester-ktr-main` were removed (clean, on `main`). For the PM: placement can't ask an adjective kanji such as 高い (backlog).

## 2026-12-03: auto-resume misread a usage warning; fixed

- On 2026-12-01 at 10:50 the watcher logged "limit seen" for a **warning**, not a limit: "You've used 91% of your 5-hour limit · resets 2:20pm (Europe/London)". It cleared a minute later, so nothing was typed.
- The risk: if that warning stays on screen while the Lead sits idle at an empty prompt, the watcher types a resume prompt at the stated time. The Lead would then start work nobody asked for.
- Fix in `ops/bin/auto-resume.sh`: any line matching `used <n>% of your` never counts as a limit (`WARN_RE`, `limit_grep`). Checked against 6 lines: both warnings are ignored, and the 4 real limit wordings still match.
- The watcher was restarted on the new file (killed at 21:33; the window loop restarts it).
- 2026-12-03: the founder said "continue". The PM picks the next server unit under the standing constraints.

## 2026-12-03: PM picked `answer-limits` (H.2.f)

- **Picked:** the "bundle the two 500s" backlog item, widened to one rule for every typed answer. It is the only before-real-learners item that avoids #107's files and can be proven on the server. Brief at `ops/work/answer-limits/brief.md`.
- **Measured on `main` `24fa180`:** wanakana's rōmaji-to-kana conversion overflows the stack at 3,515 plain `a`s and about 4,700 characters of `ka`, not "about 6,000". That covers lesson typed checks and every reading question. Lesson checks and reviews don't type-check `answer`, so `{"answer": 5}` reaches `.trim()` and gives a 500. The app's four answer boxes have no `maxLength`. The longest expected answer in the 874 live checks is 80 characters (lesson 120, `ch17-l07` q16).
- **Rule:** 1,000 characters.
  - A single answer over it is refused.
  - In a chapter test it counts as a miss, stored cut to 1,000.
  - Control characters and unpaired surrogates are dropped.
  - A non-text answer gets a 400.
- **Backlog notes that are stale (checkpoint line left as is; the Lead may tidy it):**
  - "A rare 12-second timeout marks a right paraphrase wrong" no longer holds. Since B.2.c and B.2.g, a fallback miss is unscored ("couldn't grade") in lessons and in recall (`checks.service.ts` `gradeOpen`, `recall-grader.service.ts`).
  - "Kana differing only in punctuation" is confirmed fixed by H.2.c for 、。,.!?！？. `「ねこ」` still doesn't match `ねこ`. That is minor, with no evidence that learners type it.
- **Follow-up after #107 merges:** a mobile unit. It adds a 1,000-character limit on the answer boxes, shows the server's reason on a refusal in lessons and the chapter test, and folds onboarding's free text into H.2.f.
- **G1 (Lead), 2026-12-03: passed.** The brief's evidence was measured on `main`, and each promise has server-side evidence. For the Tech Lead: control-character stripping must run before I.4.d.d's kept-verdict comparison, and over-limit chapter-test answers must never reach wanakana. The stale backlog notes are tidied in the checkpoint.

## 2026-12-03: Tech Lead plan for `answer-limits` (H.2.g)

- **Plan:** `ops/work/answer-limits/tech.md`. One module, `common/answer-text.ts`, runs first on every surface, then each surface applies its policy:
  - lesson checks, reviews and practice refuse an answer over the limit with a 400;
  - a chapter test scores it wrong and stores it cut to 1,000;
  - checks and reviews get controller type guards.
  A "character" is a code point, counted after dropping control characters (other than whitespace) and lone surrogates, then trimming. Decision H.2.g.
- **Spikes on `main` `9cc0453`** (scratch only; read-only `SELECT`s on `test-open-check-followup`, never the default branch):
  - wanakana overflows from 3,750 code points of plain `a` (1,797 at half the stack). Emoji and combining marks never overflow.
  - Every BMP code point was run through the real matcher. Only U+0000 and U+D800–DBFF throw, both in kuromoji. So **a NUL is a 500 on every typed-reading path**, not only at the chapter-test save (wider than R6).
  - Postgres jsonb refuses `\u0000` (22P05) and both lone surrogates (22P02), and accepts other controls. The brief's surrogate claim is confirmed.
- **Mobile, read only:** reviews and practice turn any 4xx into "can't be checked" with Skip (`RecallCard.tsx`). The brief's claim holds. No mobile change.
- **For the PM:**
  - a composite emoji counts as its code points;
  - "dog + NUL" on a review already passes on `main`, so the Tester separates the builds with reading questions and chapter tests;
  - new backlog item: NUL in a URL id probably gives a 500 at lookup (hand-built only).
- **For #107:** the new HTTP spec seeds learners with `ageAnswer: 'ADULT'`, so it passes on either side of #107. The Tester checks it with a trial merge of `4c75871`.
- **G2 (Lead), 2026-12-03: passed** (`answer-limits/tech.md`, H.2.g). It touches no #107 file, and each promise maps to unit and HTTP cases that are red on `main` (section 5.4). Cleaning runs before `asksGrader`, `keptVerdict` and the `pending` save, so I.4.d.d holds. An over-limit test answer is scored wrong, so I.4.d.b can decide the test.
  - **The Lead accepts the plan's section 8 notes, with no promise change:** characters are code points, so a composite emoji counts as several; an open lesson check now sends trimmed text; NUL also crashes every typed-reading path, and the same fix covers it.
  - The URL-id NUL item went to the PM backlog.

## 2026-12-03: answer-limits PR #128 (Developer)

- PR #128, head `0f4e13f`. The API suite has 70 suites and 1,873 tests (`main`: 68 and 1,765). 48 new tests are red on `main`. A trial merge with #107's `4c75871` is clean, with 73 suites green. Mutations M1 to M8 turn red as planned. No database or #107 file was touched. Details in `dev.md`.
- An empty request body was also a 500 on `main` for checks and reviews (Express 5 leaves `body` undefined). It is now a 400.
- **Lead ruling on U+0085 (NEL), from the code review: keep it as H.2.g says.** JS `trim()` doesn't remove it, so `dog` followed by NEL goes to the grader instead of the listed-meaning match. That is the same as `main`, nothing crashes, no keyboard types it, and the grader still sees the visible text. Changing it would amend H.2.g and force a re-test for no learner gain. No backlog item.
- **For the PM's backlog, before any deploy:** `start:prod` (`node dist/main`) may not match the build's `dist/src/main.js` output.

## 2026-12-03: answer-limits merged (#128)

- The Tester passed `0f4e13f`, and CI is green. Merged as `8018bdd`.
  - P1 to P6 were proven on the real API on `test-open-check-followup`, each against `main`.
  - The fuzz run sent 221 values to all five surfaces: 1,378 single answers and 105 chapter submits, with no 500 and no hang.
  - Lesson 120's real self-introduction gave the grader byte-identical input on both builds.
  - The I.4.d.d Retry still reuses kept verdicts.
- Findings, none blocking:
  - F1 NEL isn't trimmed. It is the same as `main`, and it went to the backlog.
  - F2 and F3 are Low and justified.
  - F4 is a stale comment, on the backlog.
  - F5 narrows the URL-id backlog item to NUL only.
- No live-data step: there's no deployed API yet, and no schema change.
- The 34 `tst-al-*` learners were left on the throwaway branch.
- Worktrees `answer-limits`, `test-answer-limits` and `test-al-main` were removed, and `feat/answer-limits` was deleted locally and on GitHub.
- The finished PICKED lines (chapter-test-outage, kanji-taught-reading, answer-limits) were dropped from the checkpoint backlog. Their units hold the record.
- **Next:** the founder's "continue" stands, so the PM picks the next server unit.

## 2026-12-03: next server unit picked, `api-hardening` (Project Manager)

- **Picked:** the production start fix plus the malformed-id guard, with the stale comment as housekeeping. Brief at `ops/work/api-hardening/brief.md`, decision **L.6.a**. Promises P1 to P4.
- **`start:prod` confirmed on `2b53af9`:** compiling `tsconfig.build.json` into the scratchpad emits `src/main.js` and `prisma/seed.js`. `prisma/seed.ts` widens the compile root, so `node dist/main` can't find the entry. The README has no production build or start steps.
- **Ids, read from the code:** every address id that goes straight to a lookup can 500 on a NUL (lessons, checks, reviews, practice sessions, chapter-test and placement attempts), and so can the practice drill's module or chapter id in the body (`practice.service.ts:268`). The other body ids are matched in memory and already give 400 or 404. The shared HTTP harness's in-memory database accepts NUL, so the 500 needs a real Postgres to show.
- **Declined:** `answer-limits/test.md` F1 (NEL), as an accepted cost; it has no learner gain (L.6.a point 4). Not picked: the placement adjective-kanji gap (no taught kanji affected; CI catches it), the authoring gate gaps and the untaught-word warning (they matter only for the audio wave, so take them up when Blocker 2 clears), and everything marked "after #107".
- **For the Lead:** after this unit, I see no server item worth a unit's cost until #107 merges or a founder blocker clears. Pause server units then.
- **G1 (Lead), 2026-12-03: `api-hardening` passed** (L.6.a). The Lead agrees with the PM: once it merges, server units pause. Nothing else on the server backlog is worth a unit's cost until #107 merges or a founder blocker clears (2, 9 or 10).

## 2026-12-04: `api-hardening` plan written (Tech Lead)

- `ops/work/api-hardening/tech.md` and decision **L.6.b**. Awaits G2.
- **Build:** `tsconfig.build.json` gets `include: ["src"]` and `rootDir: "./src"`, so `nest build` writes `dist/main.js` and `start:prod` is unchanged. Measured in the scratchpad: the same JS, byte for byte, boots and serves `/health`. `nest start` falls back to `dist/main`, and `tsconfig.json` users (typecheck, Jest, ts-node seed and CLIs, ESLint) are unaffected. CI gains `test -f apps/api/dist/main.js`. The README gets production steps, a dev-stub warning and Node ≥ 22.13.
- **Ids:** a global `RouteIdPipe` (`APP_PIPE` in `app.module.ts`) checks route params only. The five body ids are checked in their controllers. "Malformed" uses H.2.g's dropped set (Cc minus whitespace, plus lone surrogates). Every malformed id is a 400.
- **Read-only probes on `test-open-check-followup`:**
  - NUL in a lookup is Postgres 22021 (500);
  - a lone surrogate is Prisma `InvalidArg` (500, reachable through body ids);
  - U+0001, DEL, C1 and tab give no row (404);
  - 0 of about 3,200 stored ids or slugs contain a refused character.
- **Brief corrections, for the PM:**
  - a chapter-test answer's itemId isn't refused on `main`: an unmatched one is dropped and the attempt decided (201);
  - placement gives 409 once the attempt is done;
  - the plan refuses every malformed id with 400 rather than keeping in-memory 404s (L.6.b point 6).
- 2026-12-04, 02:32: **auto-resume worked end to end for the first time.** The watcher saw the real limit message at 23:12 (reset 2:30am), waited, and typed the resume prompt at 02:32. The Tech Lead had been cut off mid-plan with nothing on disk. The Lead resumed that same agent, which finished from its saved transcript.
- **G2 (Lead), 2026-12-04: `api-hardening` passed** (`tech.md`, L.6.b). The build fix was tested in the scratchpad: byte-identical JS, `dist/main.js`, and `deleteOutDir` rules out a stale `dist/src/main.js`. The Lead accepts one 400 for every malformed id (section 1.5): it is within P2 and P3, and the brief's in-memory-404 premise was wrong for the chapter-test itemId (201 today) and for placement (409).

## 2026-12-04: api-hardening PR #133 (Developer)

- PR #133, head `5c9ea09`, CI green. The API has 72 suites and 1,986 tests (`main`: 70 and 1,873). H6 against `main`'s wiring: every P2 and P3 case fails, and P4 passes. The trial merge with #107's `4c75871` is clean (75 suites and 2,009 tests). Two builds in a row, then `start:prod`, `start:dev` and `start:debug` each boot.
- **Deviation 1 (Lead approved mid-task):** `tsBuildInfoFile` goes back into `dist`. With tech.md's explicit `rootDir`, the build-info file landed outside `dist`, survived `deleteOutDir`, and every later build emitted nothing.
- **Deviation 2:** the CI step can't be pushed, because the server's `gh` token lacks the `workflow` scope. It is parked as `333cf16` on local branch `feat/api-hardening-ci` and recorded as **Blocker 15**. The Developer didn't work around the refusal, which is right.
- Code review: two fixes (the harness checks `where` on every method, and the README points to `.env.example`). One pushback, a clean unknown itemId on a chapter test, which went to the PM backlog as Low.

## 2026-12-04: api-hardening merged (#133); server units paused

- The Tester passed `5c9ea09`, and CI is green. Merged as `8d64a74`.
  - **P1:** a fresh GitHub clone ran the README block exactly as written. It built 4 times in a row, each leaving `dist/main.js`. `start:prod` gave the same 37 responses as `start:dev` on the throwaway branch. On `main`, `start:prod` exits 1.
  - **P2 and P3:** 50 malformed-id requests all got a 400 with no id echo. On `main`: NUL gave a 500 on 7 of 8 routes, practice `scope.id` gave a 500, and a NUL itemId gave a 201 that decided the attempt.
  - **P4:** 37 clean-id requests were identical on both builds, and learner-row hashes were unchanged across every refusal.
- Findings:
  - F1 is the missing CI step (Blocker 15).
  - F2 to F4 are minor and ride with the deploy unit (checkpoint backlog).
- The 20 `tst-ah-*` learners were left on the throwaway branch.
- The Tester's scratch clone in the session scratchpad wasn't removed. The machine rule needs the founder's yes for `rm -rf`, and the scratchpad clears itself, so it was left.
- Lead post-merge task done: the `ops/PROJECT.md` Build gotcha (`dist/main.js`, `tsBuildInfoFile`, no `workflow` scope).
- Worktrees `api-hardening`, `test-api-hardening` and `test-ah-main` were removed, and `feat/api-hardening` was deleted. `feat/api-hardening-ci` is kept for Blocker 15.
- **Server units are paused** (PM and Lead). Resume when #107 merges, when Blocker 2, 9 or 10 clears, or when the founder asks.
