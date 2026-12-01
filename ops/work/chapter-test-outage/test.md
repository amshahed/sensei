# Test: an outage never decides a chapter test

Unit `chapter-test-outage`. Tester, 2026-12-01. PR **#115**, branch `feat/chapter-test-outage`.

# Verdict: PASS on `9f31a81`

Exact commit: `9f31a81f994e4b128a03ef96a742ae21cd36b81b`. A new commit voids this verdict.

- All six promises hold on the real API and database, and in the specs.
- One finding is real and not fixed: **T1, the free-tier retry loop.** It doesn't block the merge, for the reasons in T1. It must be decided before the Alpha run uses the free tier.
- Every other finding is justified below or pre-existing.

---

# 1. Evidence

## 1.1 Setup
- **My worktree:** `.claude/worktrees/cto-test`, detached at `9f31a81`, set up per `ops/PROJECT.md`.
- **"Before" build:** `.claude/worktrees/cto-main`, detached at `459c007`, the PR's merge base. Rebuilt from source before use. `main` has since moved to `7d1b9d9`, but only `ops/` files changed.
- **Database:** only `test-open-check-followup` (`br-winter-poetry-baq6sbs4`). `describe_branch` gave `default: false` and `primary: false` before any write.
  - The direct URL (pooler dropped) was passed only through `DATABASE_URL`, in the launch command, under `env -i`. It is in no file or log.
  - My own preload refuses any other host and any pooler host. All five instances printed `DB_HOST_OK ep-small-firefly-bath9jbb.c-8…`.
- **Five API instances at once, dev-stub auth:**

  | Port | Build | Grader |
  |---|---|---|
  | 3501 | PR | off (`GEMINI_API_KEY` empty) |
  | 3502 | PR | fake: every call answers `Good` |
  | 3503 | `main` | off |
  | 3504 | PR | fake free tier: 15 `Good` per rolling 60 s, then HTTP 429 |
  | 3505 | `main` | the same fake free tier |

- **Answers:**
  - *right* is the item's first listed sense, checked with the PR build's `isListedMeaning`;
  - *wrong* is `""`;
  - *ungraded* is `"zzz"`, which isn't listed, so it always goes to the grader (since #112, listed meanings skip it).
  - The driver checks every response: each right answer comes back `scored && correct`, and each blank one `scored && !correct`.
- **Learners:** 19 fresh `tst-cto-qa-*` learners. None existed before. Each passed chapters 1 to 3 by skip-test (and chapter 4 for R6) to open chapter 4 or 5.
- **Snapshots:** read-only SQL per learner, before and after each undecided submit. They hash the attempt row (status, count, `results`, `submittedAt`), and count and hash chapter marks, lesson skips, mastery rows and StudyDay rows.
- Scripts and logs are in the scratchpad `cto-test/`, never committed.

## 1.2 Commands

| Command | Result |
|---|---|
| `pnpm typecheck && pnpm lint && pnpm test` on `9f31a81` | Green. 66 suites, **1678 of 1678** |
| CI `verify` on `9f31a81` | success. GitHub reports the PR `MERGEABLE`, `CLEAN` |
| `/code-review high` on PR #115 | 3 findings, all covered in section 3 (T2 to T4) |
| Mutation runs (tech 4.2), each verified applied, then restored | old pass rule: **7 red**. Seed `attempt.itemIds`: **3 red**. Unaskable counted as ungraded: **2 red**. UNDECIDED throw after the claim: **8 red**. `git diff` clean afterwards |
| #115 merged with #107 (`4c75871`), at the true merge base `cf47d11` | `git merge-tree`: clean. In a scratch worktree, `app.integration.spec.ts` plus `src/assessments`: **126 of 126** pass. The merge was aborted afterwards |

## 1.3 Real API runs

Counts are right / wrong / ungraded, on chapter 4 skip-tests unless stated.

- **R1 (P1). 1/0/19.**
  - PR: **503**, with the log line `ASSESSMENT_UNDECIDED attempt=… kind=SKIP asked=20 right=1 ungraded=19`, which has no answers in it.
  - The before and after snapshots are identical: `IN_PROGRESS`, `results` and `submittedAt` null, 3 marks, 0 skips, the same mastery hash (46 rows), the same StudyDay hash.
  - `main`: **`passed: true, 1/1`**. It wrote a PASSED attempt and the chapter mark, but only 6 mastery rows (1 right plus 5 unsampled). The 19 ungraded words got no schedule. That is the F1 loophole and the P5 gap.
- **R2 (P1, P4, P5). 16/0/4.**
  - **201 `passed: true, correct 16, total 16`**. The 4 `scored: false` items carry a prompt, `answer: "zzz"` and the `correctAnswer`.
  - Wire keys and stored keys are both exactly `answer, correct, correctAnswer, itemId, prompt, scored`, so no `asked` leaks.
  - Stored `total` is 16, with 20 items. Chapter mark `PASSED_ASSESSMENT`. 25 chapter 4 mastery rows.
  - **P5 SQL:** the 4 ungraded words and the 5 unsampled words share one FSRS signature: stability 1.2931, difficulty 5.112, reps 1, state 2, 2 days. The 16 right words have 2.3065, 2.118, 3 days.
- **R3 (P2, P4). 10/6/4.**
  - **201 `passed: false, 10/16`**, which is 62.5%. Status FAILED, no chapter mark, no lesson skips.
  - Chapter 4 mastery rows only for the 10 right answers: no penalty on a failed skip-test, and no seeding.
- **R4 (P3). 12/4/4.**
  - Two submits with the grader off: **503** both times, with two `ASSESSMENT_UNDECIDED … right=12 ungraded=4` lines. The snapshot after is identical to the one before.
  - The identical body to the fake-grader instance gives **201 `passed: true, 16/20`**, all scored, with exactly **+4** grader calls.
  - Replays to both instances: identical results, **+0** calls.
- **R5 (P3, EXIT).** Chapter 4's 6 lessons were marked skipped for this learner (my only content-side write, see section 5).
  - The start response said `kind: EXIT`. 12/4/4 gave **503**, with identical snapshots and no mark.
  - The fake grader then gave **201 `passed: true, 16/20`**, with +4 calls. The replay made +0.
- **R6 (P6),** chapter 5, both builds, grader off:

  | Pattern | PR | `main` |
  |---|---|---|
  | 20/0/0 | pass 20/20, mark, 96 rows | pass 20/20, mark, 96 rows |
  | 16/4/0 | pass 16/20, mark, 96 rows | pass 16/20, mark, 96 rows |
  | 15/5/0 | fail 15/20, no mark, 86 rows | fail 15/20, no mark, 86 rows |

## 1.4 Edge cases beyond the plan
- **Expiry after an undecided submit.** 12/4/4 gave 503. Then the attempt's `createdAt` was moved back 61 minutes, and the identical body went to the **working** grader: **410 "expired"**, +0 calls, and nothing written. P3's "within the hour" bound holds as briefed (brief 5).
- **Every sampled item vanished.** All 20 `itemIds` were pointed at items that don't exist. Two submits gave **410 "This test's questions have changed"**, with identical snapshots (tech 1.4).
- **4 of 20 vanished.** 13 right, 0 wrong and 3 ungraded of the 16 left gives **201 `passed: true, 13/13`**, which is 81.25% of asked. The 4 vanished are listed with an empty prompt and `scored: false`. They don't hold the test open (I.4.d.b point 5).
- **Concurrent submits.**
  - Two at once on an undecided attempt: both 503, nothing written.
  - Two at once with the grader up: both 201, exactly one claim (one PASSED row, one mark, 25 rows). The bodies are equal once keys are sorted: the claim winner and the replay serialise in different key order, which is existing behaviour and harmless.
  - The pair made **8** grader calls, twice one submit's 4. That confirms the Developer's note under F1.
- **Empty and odd inputs.** A blank answer is graded wrong, never ungraded (`recall-grader.service.ts` 61). Only the grader's fallback paths give `scored: false` (`grading.service.ts`), so every asked-but-unscored answer really is "couldn't judge".
- **Item edited, not deleted** (dev 4). Checked in the code: `recallQuestionFor` null makes it unaskable at submit, and `seedUntested` filters on the same call, so it isn't seeded. Not run live, because that needs a content edit.
- **The app.** `AssessmentScreen.tsx` 99: Retry calls `submit(phase.test, answers)`, so the same answers are resent. The screen itself is the Alpha run's job (brief 6).
- **Stale docs.** Code comments, `docs/` and the README don't describe the old "80% of graded" rule. The doc comments on the threshold, `GradedResult.asked`, the 503 and `seedUntested` are updated in the diff.

## 1.5 The free-tier loop, reproduced (T1)
- **Fake free tier.** Every grader call answers `Good` until 15 calls in the rolling minute, then 429. The Gemini client classifies a 429 as `rate_limited` and falls back at once.
- **Chapter 4, 20 meaning answers, every one paraphrased and right.**

  | Submit | PR (`:3504`) | `main` (`:3505`) |
  |---|---|---|
  | first | **503**, 15 OK and 5 × 429 | **201 `passed: true, 15/15`**, 15 OK and 5 × 429 |
  | +65 s, identical body | **503**, 15 OK and 5 × 429 | — |
  | +130 s | **503**, 15 OK and 5 × 429 | — |
  | +195 s | **503**, 15 OK and 5 × 429 | — |

- **The log for the PR attempt:** 4 `ASSESSMENT_UNDECIDED … asked=20 right=15 ungraded=5` lines, next to 20 `GRADING_DEGRADED reason=rate_limited`. That is exactly I.4.d.c's "revisit when" signature.
- **The database:** the PR attempt is still `IN_PROGRESS`, with 3 marks and 46 rows, as before. `main` wrote `PASSED 15/15` and 66 rows. Its 5 rate-limited words got no schedule.

- **The minimal case: N = 16.** 16 paraphrased answers, all right, and 4 blanks. That is a true 16 of 20, a pass.
  - The PR gives **503** at 09:48:19 and again at 09:49:24, each with 15 OK and 1 × 429.
  - The log line is `ASSESSMENT_UNDECIDED … asked=20 right=15 ungraded=1`. One rate-limited answer is enough.
- Each submit is UNDECIDED at `right=15 ungraded=5`, and no Retry converges. A learner with every answer right can't pass this test on the free tier, and on an exit test that leaves the chapter incomplete.

---

# 2. Promises

| Promise | Status | How checked |
|---|---|---|
| **P1** A pass needs 80% of all questions graded right | **Delivered** | R1 (PR 503, and `main` passes 1/1), R2, the partial-vanish case. Verdict spec V1 (every case up to 20 against an integer oracle). Mutation: the old rule turns 7 red |
| **P2** "Not this time" only if short even with every ungraded answer right | **Delivered** | R3 (10/16, no mark, 10 rows only). V1, and the named cases `(10,4,20)` and `(11,4,20)` |
| **P3** Undecided: no pass and no fail, nothing changes, and the same answers get a result once grading works | **Delivered, with T1** | R1, R4, R5, the concurrent pair: identical snapshots (attempt, marks, skips, mastery, StudyDay). R4 and R5: the identical body gives 201 once the grader answers, with +4 calls. Expiry holds at 60 minutes. Mutation: the throw after the claim turns 8 red. **T1:** on the free tier, with more than 15 answers bound for the grader, "once grading works" never comes for that submit |
| **P4** A result with ungraded answers looks as today, and the score agrees with the verdict | **Delivered** | R2 (16/16, the 4 listed with prompt and answer), R3 (62.5% on a fail). No `asked` key on the wire or in the stored JSON. V2 is exhaustive. The screen is the Alpha run's |
| **P5** On a pass, ungraded words get schedules like untested words | **Delivered** | R2 SQL: the FSRS signatures are identical to the unsampled words' and differ from the right ones'. Mutation: seeding `attempt.itemIds` turns 3 red |
| **P6** Every answer graded: exactly as before | **Delivered** | R6: three patterns, PR against `main`, identical in verdict, counts, mark and row counts. V3. Every existing spec passes unedited except the two the brief said to rewrite. In the spec diff only those two cases lose lines. The rest are additions: an import, one `streakRecord.mockClear()` setup line, a helper and the new describe |

## Tech plan test lines (4.1 to 4.3)
- Every unit case in 4.1 is present (`assessment-verdict.spec.ts`, and `describe('an outage never decides a test (I.4.d.b)')`). Both rewritten cases keep their fixtures and now expect 503 with `expectNothingWritten()`.
- All four 4.2 mutations were run by me: 7, 3, 2 and 8 red. They match `dev.md`.
- 4.3 R1 to R6 were all run by me, with my own learners and driver. The results match `dev.md` 3.1, and match its numbers wherever the setup is the same (R6 row counts differ only because my learners also passed chapter 4).

---

# 3. Findings

## T1 (important, not merge-blocking): on the free tier, a strong learner's test can be undecided on every Retry
- **Where:** `assessments.service.ts` 269 to 279 (the UNDECIDED throw), together with I.4.d.c point 3 (a resubmit grades every answer again) and `gemini-llm-client.ts` 54 (a 429 falls back at once, with no retry).
- **Scenario:** a test with N > 15 answers bound for the grader (meanings that aren't blank and aren't listed). On the free tier, at least N − 15 come back rate-limited on **every** submit. If the graded right answers then land in the undecided band (fewer than 16 right, but 16 or more right plus ungraded, on 20), every Retry gives 503 until the 410 at 60 minutes. Reproduced in 1.5. On `main` the same submit passes on the graded answers.
  - **Who it hits:** strong learners who answer in their own words. A weak learner fails cleanly.
  - **Side effect:** every Retry spends the whole minute's quota on one key, so Reviews and Practice grading in that minute fall back too ("couldn't grade"). This is an inference from the shared key, not measured.
  - **How reachable:** 11 of 17 chapters on the branch have 15 to 20 meaning questions per test (chapters 4, 5, 8 to 10, 12 to 17). Grammar meanings almost never match a listed sense. Vocabulary answers mostly do, when typed as taught.
- **Why it doesn't block the merge:**
  1. **The free tier never serves a real learner.** Blocker 9 already gates the paid tier "before any real learner", for its terms as well as its rate limit. The exposure is the Alpha run and internal testing.
  2. **`main` fails worse.** One judged answer can pass a skip-test silently and for good: the chapter is skipped and 19 words are never scheduled (R1). This PR swaps that for a visible, recoverable "no result" in a narrower case.
  3. **The fix is a design call,** not a bug in this PR. The PR implements I.4.d.c faithfully. I.4.d.c's stated cost ("another Retry a minute later") is wrong for N > 15, as the Developer said and 1.5 shows, so its "revisit when" trigger is met by construction.
- **Required before the Alpha run uses the free tier:** the Tech Lead decides between I.4.d.c's rejected alternative (keep verdicts already reached on the open attempt), another 429-aware approach, or accepting it until Blocker 9, and logs the choice. Until then, the Alpha brief should say that a Retry that never resolves on a paraphrase-heavy test is T1, not a new bug.
- **Status:** open, owned by the Tech Lead. Not fixed in this PR.

## T2 (accepted risk): an undecided attempt still expires 60 minutes after it started
- **From:** `/code-review high`. `assessments.service.ts` 208 counts the TTL from `createdAt`, so a Retry after the hour gives 410 and the typed answers are lost. Reproduced in 1.4.
- **Justified:** brief 5 puts "keeping answers past the 60-minute expiry" out of scope, and tech section 5 accepts it.
- The reviewer's example is wrong: 12 right of 16 graded is 75%, which **fails** on `main` too, not "passed at 12 of 16".
- No action.

## T3 (nit, known): a 410 shows Retry in the app, and Retry 410s again
- **From:** `/code-review high` and dev F3. `AssessmentScreen.tsx` 88 to 99 treats every submit error alike.
- **Justified:** both 410s (expired, questions changed) are rare. The app copy is brief 5's Mac unit after #107, and `apps/mobile/src/api.ts` is a #107 file.
- Fold it into that unit.

## T4 (coverage gap, follow-up): no HTTP test for the undecided 503, or for a pass that carries ungraded answers
- **From:** `/code-review high` and dev F4. The one #107-file edit turned the only HTTP pass-with-ungraded case into a fail.
- **Justified for now:**
  - New HTTP tests in a #107 file are ruled out (brief 6, and the Lead's one-test exception).
  - With that fixture's 2 sampled items, a decided result with 1 ungraded can only be a fail.
  - Pass and fail serialise through the same `stored.items.map(toResult)`.
  - Over real HTTP I saw both paths: 503 in R1, R4 and R5, and a pass with 4 ungraded in R2.
- **Follow-up:** add both HTTP cases once #107 merges (dev 5). The Lead should carry it in the checkpoint.

## The Developer's pushback on review findings F2 to F6 (`dev.md` 3.2): I agree with all five
- **F2 (failures that don't clear hold the test open).** That is I.4.d.b as decided: any failure to judge is "ungraded". A missing key is a misconfiguration, and on `main` the same misconfiguration passes one-answer tests, which is worse. Forcing an answer to stay ungraded never helps a pass now, so it can't be exploited. "End an attempt after N undecided submits" is a PM idea, not a bug.
- **F3 (Retry loops on the new 410).** Same as T3.
- **F4 (no HTTP 503 test).** Same as T4.
- **F5 (a republish that deletes most of the sample shrinks `asked`).** That is I.4.d.b point 5 as decided. It needs an operator's republish mid-attempt, and it behaves the same on `main`. A minimum `asked` is a Tech Lead idea.
- **F6 (unaskable items in the results and the streak).** Unchanged from `main`, and tech 1.2 keeps it.

## The edit in `app.integration.spec.ts` (Lead's ruling)
- It is the **only** #107 file touched: the intersection of `gh pr diff 107 --name-only` and `gh pr diff 115 --name-only` is that one file.
- The diff is exactly the approved one: kana `'a'` becomes `'x'`, the expectation becomes `passed: false, correct: 0, total: 1`, and two comment lines are added.
- **It still proves its point (B.2.g P5).**
  - `total: 1`, not 2, proves the ungraded answer isn't counted as a miss.
  - The `scored` flags, the exact ungraded item shape and the flags on replay are all still asserted.
  - Counting the ungraded answer as a miss would fail both the `scored` and the `total` assertions.
- **It merges with #107.** At the true merge base `cf47d11` there are 0 conflicts, the test survives verbatim, and the merged tree passes.

---

# 4. Not verified
- **The app screen** for the undecided 503 and for Retry. There is no simulator on this server, and brief 6 gives it to the Alpha run. Checked only in the code (1.4).
- **The real Gemini free tier.** It was simulated with 15 calls per rolling minute, then 429. The real limiter may use a different window, but any per-minute cap below N blocks the same way, because every Retry resends all N.
- **The full `pnpm test` on the #107-merged tree.** Only the four affected suites ran, 126 of 126. #107 gets its own verification when it lands.
- **Item edited, not deleted,** live: checked in the code only (1.4).
- **The default branch.** Not touched, by instruction. Past passes earned through the loophole aren't counted (tech 3).

# 5. Left behind on `test-open-check-followup`
- **Learners:** `tst-cto-qa-r1-pr`, `r1-main`, `r2`, `r3`, `r4`, `r5`, `r6-{pr,main}-{a,b,c}`, `ft-pr`, `ft-main`, `ft2-pr`, `ttl`, `gone`, `part` and `conc` (all prefixed `tst-cto-qa-`), with their rows.
- **Direct writes, all to these learners' own rows:**
  - 6 `UserLessonSkip` rows for `r5`;
  - `createdAt` moved back 61 minutes on `ttl`'s attempt;
  - `itemIds` rewritten on `gone`'s and `part`'s attempts.
- No content row, and no other learner, was touched.
- **Worktrees:** `.claude/worktrees/cto-test` and `.claude/worktrees/cto-test-merge107`, both detached at `9f31a81` and clean. They can be removed.
