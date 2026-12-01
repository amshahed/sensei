# Test: a retried chapter test reaches a result on the free grading tier

Unit `chapter-test-retry`. Tester, 2026-12-01. PR **#119**, branch `feat/chapter-test-retry`.

# Verdict: PASS on `b29feb9`

Exact commit: `b29feb9e770ff22f6f5ff16e78d273bc5db0048e`. A new commit voids this verdict.

- **Round 2 (2026-12-01).** My PASS on `b8228b2` was voided by `b29feb9`, which adds C10 for R1. I re-verified scoped to `b8228b2..b29feb9`, as the Lead asked (section 0). The real-API evidence in sections 1 to 2 was gathered on `b8228b2`. It still applies, because the new commit changes no non-test code.
- **R1 is fixed.** The other findings are unchanged.

- P1 holds on the real API and database, at 15 calls a minute and also at an effective 5 a minute.
- Every outage promise (P1 to P6) is unchanged: the Q8 runs, and identical snapshots across every 503.
- The three things the Lead asked about:
  - **A kept verdict is never reused for a different answer or question.** I tried a changed answer, a changed case, a stale prompt, a stale expected answer, an entry stored under the wrong item, and a second attempt by the same learner. Each was asked again. Only a trimmed-equal answer is reused.
  - **Overlapping submits.** The guard held when an undecided save landed about 4 s after another submit's claim. In a double tap, a submit with no new verdict never overwrote the other's. A true split loses only the losing submit's verdicts, which are asked again (accepted in tech section 5).
  - **No answer text reached any log** in 8 instances. That includes a forced real save failure and a pre-existing 500.
- Findings: none blocking. R1 (a test-coverage gap) is fixed in `b29feb9`. The four `/code-review high` points (R2 to R5) are justified below. One pre-existing bug (R6) is out of scope.

---

# 0. Round 2: re-verification on `b29feb9` (scoped to `b8228b2..b29feb9`)

| Check | Result |
|---|---|
| What the diff touches | One commit, `b29feb9`. One file, `apps/api/src/assessments/assessments.service.spec.ts`: +33 lines, 0 removed. No non-test code |
| Overlap with PR #107 | None: `gh pr diff 107 --name-only` and the diff's files have no file in common |
| The new case | `C10: on 5 calls a minute, each save carries the earlier kept verdicts forward, so every Retry gets closer`. It asserts `pending` grows 5, 10, 15 (the second save holds the first 5), then `passed: true, 20/20` with `gradeOpen` called 20 + 15 + 10 + 5 times and one claim. This is R1's reproduction with the call counts corrected (see R1) |
| `pnpm typecheck && pnpm lint && pnpm test` in my worktree at `b29feb9` | Green. 67 suites, **1725 of 1725** |
| Mutation X5 (a save drops the reused verdicts), re-run by me | **1 failed, 220 passed: exactly C10.** On `b8228b2` it was 0 red |
| Control: mutation 1 (ignore `pending`) | 11 red, C10 among them. `git status` clean after both |
| CI `verify` on `b29feb9` | success (10:48:25 UTC). GitHub reports `CLEAN` |

---

# 1. Evidence (round 1, on `b8228b2`)

## 1.1 Setup
- **My worktree:** `.claude/worktrees/ctr-test`, detached at `b8228b2`, set up per `ops/PROJECT.md`, `dist` built from source.
- **Rollback build:** `.claude/worktrees/ctr-main`, detached at `eef1a24`. I checked it: `git diff eef1a24 f47cba1 -- apps packages` is empty. It had no `dist`, so I built it from source.
- **Database:** only `test-open-check-followup` (`br-winter-poetry-baq6sbs4`). `describe_branch` gave `default: false` and `primary: false` before any write.
  - I took the pooler URL from the Neon MCP and dropped `-pooler`. The direct URL went only into `DATABASE_URL`, under `env -i`, in two launch commands. It is in no file or log.
  - My own preload refuses any other host and any pooler host. All 8 instances printed `DB_HOST_OK ep-small-firefly-bath9jbb`. No `.env` exists in either worktree.
- **My own fake grader** (`preload.cjs`, written for this run, scratch, never committed):
  - It fakes Gemini at `fetch`. `rl` mode grants `RL_QUOTA` (15) calls per rolling 60 s, and every other call gets HTTP 429 without using a slot.
  - `NOPEMARK` in the request makes it answer `Again`. `OK_RATING` sets the granted rating (Good by default).
  - It writes its counters to a separate file, never to the API's stdout, so the API logs could be grepped cleanly for answer text.
  - Each boot check used one slot. Rate-limited submits started more than 60 s after boot.

  | Port | Build | Grader |
  |---|---|---|
  | 3611, 3616 | PR | `rl`, 15 a minute, Good |
  | 3617 | PR | `rl`, 15 a minute, **Easy** |
  | 3612 | PR | off (`GEMINI_API_KEY` empty) |
  | 3613 | PR | `good` |
  | 3614 | `main` `eef1a24` | `good` |
  | 3615 | PR | `rl`, **1** a minute, granted call answers after **5 s** |
  | 3618 | PR | `rl`, 15 a minute, granted calls answer after **300 ms** |

- **Driver:** HTTP only, dev-stub auth.
  - It builds answers with the PR build's own `recallQuestionFor` and `asksGrader`, and refuses any answer that wouldn't route as intended.
  - *Paraphrase* is `in my own words TKnn <first sense>`. `TKnn` tags the question index, so the fake's log shows which item was asked.
  - *Again* is `NOPEMARK TKnn …`, *right* is the first listed sense, *blank* is `""`, and *ungraded* is `zzz` with the grader off.
  - Every 2xx response is checked item by item against the intended kind.
- **Learners:** 17 fresh `tst-ctr-qa-*` (none existed). Each passed chapters 1 to 3 by skip-test on the grader-off instance. Every chapter 4 and chapter 5 test had 20 meaning questions.
- **Snapshots:** read-only SQL, before every first submit and after each 503 and each decision.
  - The attempt row: status, count, `submittedAt`, an md5 of `results`, its keys and the `pending` length.
  - The count and md5 of chapter marks, lesson skips, mastery rows and StudyDay rows.

## 1.2 Commands

| Command | Result |
|---|---|
| `pnpm typecheck && pnpm lint && pnpm test` on `b8228b2` | Green. 67 suites, **1724 of 1724**. Lint clean (round 2 on `b29feb9`: 1725 of 1725, section 0) |
| CI `verify` on `b8228b2` | success. GitHub reports `MERGEABLE`, `CLEAN`. Head re-checked at the end: unchanged |
| `/code-review high` on PR #119 | 4 findings (1 pre-existing, 3 nits), none blocking. All covered in section 3 (R2 to R5) |
| Spec diff (`git diff origin/main...HEAD`) | The only removed lines are the I.4.d.c resubmit case (rewritten as planned) and one doc comment. Every other existing case is unedited |
| Mutations, tech 4.2, run by me on `src/assessments src/recall`, each applied once, then reverted (`git status` clean) | 1 ignore `pending`: **10 red**. 2 reuse on `itemId` alone (in `keptVerdict`): **6 red** (C5, C6 ×2, and 3 pure `keptVerdict` cases). The Developer's 3 came from mutating the caller instead. 3 no status guard: **1 red** (C9). 4 keep every scored verdict: **7 red** (incl. F1 repro and 12/4/4). 5 drop `rating` from reused: **2 red** (C1 ×2). 6 `asksGrader` always false: **43 red** |
| My extra mutations | X1 reuse ignores the answer: **2 red**. X2 ignores `expected`: **2 red**. X3 ignores `prompt`: **2 red**. X4 save with no new verdict: **8 red**. **X5 save drops the reused verdicts (keeps only new ones): 0 red, 220 of 220 pass.** See R1. On `b29feb9`, 1 red: C10 |

## 1.3 Real API: the plan's runs (tech 4.3)

Chapter 4 skip-tests unless stated. Fetches are counted from my fake's log, and `[..]` lists the `TK` indexes asked.

| Run | Submit | Result | Grader calls |
|---|---|---|---|
| **Q1** P20 (`:3611`) | 1 | **503**, `right=15 ungraded=5`. `results` keys = `pending` only, 15 entries. Marks, skips, mastery and StudyDay hashes equal to the baseline | 15 ok [00 to 14], 5 × 429 [15 to 19] |
| **Q5** | 2, at once | **503**. `pending` md5 `f5175d17` before and after | **0 ok, 5 × 429 [15 to 19]**: none of the 15 kept |
| **Q1** | 3, +84 s | **201 `passed: true, 20/20`**, all scored. Stored keys `items,skippedLessonIds,total`, no `pending`. 4 marks, mastery 46 → 71 | **+5 [15 to 19]** |
| | replay | 201, same | +0 |
| **Q2** P16 B4 (`:3616`) | 1, then 2 | **503** (`right=15 ungraded=1`), then **201 `16/20`** | 15 + 1 × 429, then **+1 [15]** |
| **Q3** P15 A5 (`:3616`) | 1, then 2 | **503** (`right=15 ungraded=5`, the 5 `Again` answers are the rate-limited ones), then **201 `passed: false, 15/20`**. `FAILED`, marks still 3, mastery +15: no penalty, no seeding | 15 + 5 × 429, then **+5, all Again** |
| **Q4** EXIT P20 (`:3617`) | 1, then 2 | Start said `kind: EXIT`. **503**, hashes equal to the baseline (6 skips), then **201 `kind: EXIT`, `20/20`**, 4 marks, skips still 6. Replay +0 | 15 + 5 × 429, then **+5 [15 to 19]** |
| **Q6** P20 (`:3611`) | 1, change answer 0 to another non-listed paraphrase, 2 | **503**, then **201 `20/20`** | 15 + 5 × 429, then **+6 [00, 15 to 19]** |
| **Q7** rollback | 1 on PR `:3611` | **503**, `pending` 15 | 15 + 5 × 429 |
| | identical body to **`main`** `:3614` | **201 `20/20`**. `main` ignores `pending` and regrades every answer. The row is `PASSED` with the normal keys and no `pending` | **+20** |
| | replay on `main`, then on PR | 201 both. The results md5 `4a4b1b94` is identical on all three responses | +0, +0 |
| **Q8a** 1/0/19, grader off | 1 | **503**, `results` still **null**, every hash equal to the baseline | 0 |
| **Q8b** 16/0/4, off | 1 | **201 `16/16`**, 4 listed `scored: false`, mastery +25 | 0 |
| **Q8c** 10/6/4, off | 1 | **201 `passed: false, 10/16`**, no mark, mastery +10 | 0 |
| **Q8d** 12/4/4 | off twice, then `good` | **503**, **503**, then **201 `16/20`**. Replays on both builds give 201, same | **+4**, then +0 |

- **FSRS uses the kept rating (Easy run, `:3617`).** P20 gave 503, then 201 `20/20` with +5. All 20 sampled words, 15 of them reused verdicts, have the Easy signature: stability 8.2956, difficulty 1.000, due in 8 days. Q1's (Good) have 2.3065, 2.118, 3 days. A rating derived from `correct` would have given Good.
- **The wire and stored shapes:** item keys are exactly `answer, correct, correctAnswer, itemId, prompt, scored` on every 201. There is no `pending`, `keep` or `reused` anywhere. `pending` entries have exactly `answer, correct, expected, itemId, prompt, rating`, and `expected` equals the item's stored meaning.

## 1.4 Beyond the plan

**Reuse safety: never a different answer or question.**
- **Tamper.** After a 503 with 15 kept, I edited `tst-ctr-qa-tamper`'s own open row:
  - item 0's `expected` to `"stale meaning"`;
  - item 1's `prompt` to `"stale prompt"`;
  - item 2's entry re-keyed to item 17's id;
  - item 3's verdict flipped to `correct: false, rating: 1`;
  - item 4's `rating` to 9.
- The good grader was then asked about exactly **[00, 01, 02, 04, 15 to 19]**.
  - Item 2 lost its entry.
  - The re-keyed entry was **not** reused for item 17, because its prompt, expected answer and answer don't match.
  - The rating-9 entry was dropped.
  - Item 3 came back wrong with no call. This proves reuse reads the row, which only the server writes.
- **Whitespace and case.** After a 503, answer 0 was padded with spaces and answer 1 upper-cased. The Retry asked **[01, 15 to 19]**: the padded answer trims equal and is reused, and the upper-cased one is a different string and is asked again (the safe direction).
- **Cross-attempt.** `tst-ctr-qa-cross`'s first attempt kept one verdict (`ja:vocab:一緒`, TK00). The same learner then started a new chapter 4 attempt and sent the **identical answer text** for all 15 shared items. All **20** were asked, TK00 included. Nothing crosses attempts.

**Overlapping submits.**
- **An unplanned submit, reported plainly.** Building the race body with my driver's `submit` sent it to the grader-off instance: **503**, `right=0 ungraded=20`. The snapshot then showed `results` still null and every hash equal to the baseline, so the race below started from a clean open attempt.
- **Undecided save against a claim.**
  - X went to `:3615`: 1 slot answered after 5 s, so 1 ok and 19 × 429, then undecided, then a late save.
  - Y went to `:3613` 500 ms later and decided 20/20, claiming at `10:35:40.482`.
  - X's guarded save came about 4 s later and returned **503**. The row is `PASSED 20/20` with the normal keys and **no `pending`**: the guard held for real.
  - X's Retry replayed **201 20/20 with +0** calls.
- **Double tap, where one submit takes the quota.** Two identical P20 at once on `:3617` made 15 ok and 25 × 429 in all. Both gave 503. `pending` = 15 [00 to 14]. The submit with no new verdict didn't save, so it didn't clobber the other. The Retry made +5 and gave 20/20.
- **Double tap, true split** (`:3618`, 300 ms grants). Both submits got verdicts for [00 to 05]. TK06 and TK07 went to one submit each. Both saved, and **the last save won**: `pending` = 6 [00 to 05], all right and rated 3. The Retry asked exactly the **14** not kept [06 to 19] and gave 20/20. Only quota is lost, never correctness (tech section 5).

**Convergence below N/2 (P1's "each Retry gets closer").**
- On `:3616`, before each Retry of `tst-ctr-qa-q1`'s chapter 5 test, a filler submit used 10 calls, so the target saw **5 slots a minute**.
- The log shows `right=5`, then `right=10` (asked only the 15 waiting: [05 to 19]), then `right=15` (asked [10 to 19]), then **201 `20/20`** with +5 [15 to 19]. The replay made +0.
- That is exactly ⌈20/5⌉ = 4 minute-spaced submits (tech 1.4), and `pending` grew 5, 10, 15. Mutation X5 would break this, and no test catches it (R1).

**A forced real save failure.**
- An answer with a NUL byte on `:3615` was the one granted call, so it was kept. Postgres rejected the jsonb (22P05).
- The log shows `ASSESSMENT_PENDING_SAVE_FAILED attempt=cmx4k7h1001fl33lqbrtccn5i error=PrismaClientUnknownRequestError`, then the usual `ASSESSMENT_UNDECIDED` and **503**.
- `results` is still null, and every hash is equal to the baseline.

**Logs.**
- I grepped all 8 API logs for `own words` (any case), `roughly put`, `NOPEMARK`, `TK[0-9]` and `zzz`, and for NUL bytes: **0** hits each.
- The error lines are 184 × `GRADING_DEGRADED reason=rate_limited` (SDK message only), 1 × `ASSESSMENT_PENDING_SAVE_FAILED` (above) and the two R6 500s. Neither 500 contains answer text.
- There are 26 `ASSESSMENT_UNDECIDED` lines, counts only.

---

# 2. Promises

| Promise | Status | How checked |
|---|---|---|
| **P1** Each Retry of the same answers gets closer, and within the hour gives a normal pass or "Not this time" by the outage rules | **Delivered** | T1 replayed (Q1): 503, then 20/20 a minute later with +5. Q2 (N = 16): +1. Q3 gives "Not this time" 15/20 with no penalty. Q4 on EXIT. Q5: an immediate Retry asks only the 5 waiting and loses nothing. Q6: a changed answer is asked again. At 5 slots a minute it converged in exactly 4 submits. Unit C1 to C9, and mutations 1 to 6 as predicted |
| **Outage P1 to P6 unchanged** (brief) | **Delivered** | Q8a to Q8d give the outage outcomes. Grader-off 503s leave `results` null (Q8a, and the race attempt's unplanned grader-off submit in 1.4). Every 503 in Q1 to Q7 left marks, skips, mastery and StudyDay hashes equal to the baseline. Every pre-existing spec is unedited except the one the plan said to rewrite. Full suite green |

## Tech plan test lines
- **4.1 unit cases:** C1 to C9 and the rewritten case are present and pass. The pure `assessment-pending.spec.ts` and `asksGrader` cases are present.
- **4.2 mutations:** all six run by me, each red as predicted.
- **4.3 real-API runs:** Q1 to Q8, all run by me, with my own fake grader, learners and driver. Every number matches the plan.

---

# 3. Findings

## R1 (coverage gap, minor): no test pinned that a save carries earlier verdicts forward. **Fixed in `b29feb9`**
- **Where:** `assessments.service.ts` 457 to 478, line 465 (`keepPending` maps every `g.keep`, reused or new). Mutation X5 changes the filter to `g.keep && !g.reused && …`.
- **Scenario:** with X5, all 220 tests pass. At the plan's parameters (15 a minute, N ≤ 20) it can't be seen, because the second submit always decides. Below N/2 a minute it matters:
  - the second save would hold only the second batch, so the third submit asks the first batch again;
  - Retries would stop "getting closer", and tech 1.4's ⌈N/Q⌉ bound would fail.
  - That is the realistic case when Reviews and Practice share the key's minute (T1's side effect).
- **Why it doesn't block:** the code is correct, and the live 5-a-minute run in 1.4 proves it (`pending` grows 5, 10, 15, then a pass). The gap is regression protection only.
- **Repro for the Developer (a C10):** use the free-tier fake with `quota = 5`.
  - Submit P20: 503, `pending` = 5.
  - `minutePasses()`, submit again: 503, `pending` has the first 5 plus 5 new = 10.
  - `minutePasses()`, submit again: `pending` = 15.
  - `minutePasses()`, submit again: `passed: true, 20/20`, with `gradeOpen` called 20 + 15 + 10 + 5 times. My round 1 text said 5 for the first submit. That was wrong, because every submit asks about all its still-unjudged answers (the first asks 20 and 15 come back rate-limited). The Developer corrected it in `dev.md` 3.4.
  - With X5 the second save holds 5 and the case fails.
- **Status: fixed in `b29feb9`.** C10 is that case. With X5 applied it is the only red test (section 0).

## R2 (pre-existing behaviour, from `/code-review high`): a submit whose guarded save finds the attempt decided still returns 503
- **Where:** `assessments.service.ts` 322 and 480 to 483 (the `count` is ignored).
- **Justified:**
  - Tech 1.1 specifies it: "If `count` is 0 … throw the usual 503 anyway, and the app's Retry replays the stored result".
  - Before this PR, an undecided submit racing a deciding one also returned 503.
  - Seen live (1.4): X gave 503, and its Retry replayed 201 with +0.
- No action.

## R3 (accepted cost, from `/code-review high`): each saving submit rewrites `pending` from its own answers
- **Effect:** verdicts for answers this submit didn't send identically are dropped, and so is the losing side of a split double tap (seen live: 2 verdicts lost, then asked again on the next Retry).
- **Justified:** tech 1.1 ("What `pending` holds after each save") and section 5 ("Performance only"). The cost is quota, never a wrong or reused-wrongly verdict: each entry is built from its own submit's answer and grade, and reuse needs an exact match.
- No action.

## R4 (accepted, from `/code-review high`): answers stay on an open attempt that is abandoned
- **Effect:** grader-bound answers on an undecided attempt that later expires stay in `results`. Before this PR such a row held nothing.
- **Justified:** tech section 3 "Retention" covers it. It is the same data a decided attempt keeps today, it is deleted with the user (cascade), and it is never served (`storedResult` reads only decided rows). Clearing it would be a live-data change, which is on the stop list.
- **For the PM:** noted if a privacy review ever lists stored answer text.

## R5 (doc nit, from `/code-review high`): the `schema.prisma` comment on `AssessmentAttempt.results` doesn't mention `pending`
- **Justified:** `schema.prisma` is a #107 file, and tech section 5 already lists it as a touch-up after #107 merges. The shape is documented in `assessment-pending.ts`.
- The Lead should carry it in the checkpoint.

## R6 (pre-existing, out of scope): an answer containing a NUL byte can never be decided
- **Where:** the claim's `updateMany` (`assessments.service.ts` 359). Postgres jsonb rejects `\u0000` (22P05).
- **Seen live:** the same body gives **500** on `main` (`:3614`) and on the PR (`:3613`). Each time 20 grader calls are spent and nothing is written. The attempt stays open until the 410.
- The PR's own path is safe: an undecided submit with such an answer logs `ASSESSMENT_PENDING_SAVE_FAILED`, then 503, with nothing written and no answer text in the log.
- Only a hand-built API request can send one. The app's keyboard can't.
- **Follow-up for the PM or Tech Lead:** reject or strip control characters at submit (400). This is a new unit, not this PR.

---

# 4. Not verified
- **The real Gemini free tier.** I simulated it: a rolling 60 s window, and 429s that use no slot. A fixed window, or 429s that count against quota, would change the timing, not convergence, because each Retry asks only what is unjudged. A daily cap is a full outage (outage P3, Blocker 9).
- **The fallback exact-match keep** (an answer equal to a whole multi-sense meaning, typed while the grader is down). Checked in code and by the `asksGrader('x; y')` unit case only. Not run live.
- **`errorKind` with a `PrismaClientKnownRequestError`** (the `:<code>` suffix). Only the unknown-error class happened live. The known-error path is covered by C9 only.
- **The app screen and HTTP integration cases.** Out of scope by the brief (#107). There is no simulator on this server.
- **The default branch.** Not touched, by instruction.

# 5. Left behind on `test-open-check-followup`
- **Learners:** `tst-ctr-qa-{q1,q2,q3,q4,q6,q7,q8a,q8b,q8c,q8d,easy,race,dbl,cross,tamper,nul,ws}`, with their rows.
  - `q1` and `q2` also passed chapter 5. `q3` has 4 extra FAILED chapter 4 filler attempts.
  - Still open: `cross`'s first attempt (1 kept verdict), `nul`'s and `q8a`'s (`results` null). They expire as usual.
- **Direct writes, all to these learners' own rows:**
  - 6 `UserLessonSkip` rows for `q4`;
  - `tamper`'s `pending` edited (1.4), and that attempt since decided.
- No content row and no other learner was touched. No branch was created or deleted.
- **Instances:** all 8 stopped.
- **Worktrees:** `.claude/worktrees/ctr-test` (detached `b29feb9`, clean) can be removed. `.claude/worktrees/ctr-main` (detached `eef1a24`, clean) now has a built `dist`.
- **Scripts and logs:** in the scratchpad `ctr-test/`, never committed.
