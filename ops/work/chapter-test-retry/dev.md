# Dev notes: a retried chapter test reaches a result on the free grading tier

Unit `chapter-test-retry`. Developer, 2026-12-01. PR **#119** (https://github.com/amshahed/sensei/pull/119), head `b29feb9`. Branch `feat/chapter-test-retry`, worktree `.claude/worktrees/chapter-test-retry`, from `origin/main` `eef1a24` (code identical to the plan's `f47cba1`: only `ops/` files differ).

# 1. What changed

| File | Change |
|---|---|
| `apps/api/src/recall/recall-grader.service.ts` | Exported `asksGrader(question, rawAnswer)`: a non-blank `meaning` answer that isn't a listed meaning (tech 1.2). `grade()` uses it in the `meaning` branch in place of its inline listed check. Pure refactor |
| `apps/api/src/recall/recall-grader.service.spec.ts` | New `describe('asksGrader …')`, 7 cases (task 1). Existing cases unedited; only the import line changed |
| `apps/api/src/assessments/assessment-pending.ts` | **New.** `PendingGrade`, `PendingResults`, `readPending`, `keptVerdict` (tech 1.3), doc comments cite I.4.d.d |
| `apps/api/src/assessments/assessment-pending.spec.ts` | **New.** 24 cases (task 2) |
| `apps/api/src/assessments/assessments.service.ts` | `submit()` per tech 1.1: reads `pending`, reuses a kept verdict inside the `mapLimit` callback before `this.grade()`, and on UNDECIDED calls `keepPending()` before the unchanged `ASSESSMENT_UNDECIDED` line and 503. `GradedResult` gains internal `keep` and `reused`. `keepPending()` maps field by field, saves only if a **new** grader verdict exists, guarded on `IN_PROGRESS`, best-effort. Doc comments on `StoredResults` and the UNDECIDED branch updated |
| `apps/api/src/assessments/assessments.service.spec.ts` | One case rewritten, helpers `trackRow`, `pendingOn`, `claims`, `expectNoOutcome` added to the outage describe, and the new describe with C1 to C9 (15 cases). Every other case unedited |

**No PR #107 file is touched.** `gh pr diff 107 --name-only` checked on 2026-12-01 against the six files above: no overlap. No `schema.prisma`, migration, `packages/types`, `app.integration.spec.ts`, `auth/`, `onboarding/`, `users/` or `apps/mobile` change.

## The rewritten case
- Was: "the same answers submitted again once grading works get a result, from a fresh grading of every answer" (pinned I.4.d.c point 3).
- Now: "the same answers submitted again once grading works get a result, and the paraphrase the grader already judged isn't asked again (I.4.d.d)". Same fixture and grader mock, plus `trackRow`.
  - After submit 1: 5 `gradeOpen` calls, one `attemptUpdateMany` (the save) holding exactly `m12`, no outcome.
  - After submit 2: `passed: true, 16/20`, **9** calls in all (not 10), two `attemptUpdateMany` calls (save, then claim), one claim, one mark.
- `git diff origin/main` on the spec: the only removed lines are from this case.

## New cases (`describe('on the free tier, a retry keeps the verdicts already reached (I.4.d.d)')`)
- Free-tier fake: `quota` granted calls (15) answer `Easy`, or `Again` for an answer starting `nope`; past the quota, the fallback miss. `minutePasses()` resets it.
- **C1** (SKIP and EXIT): 20 paraphrases. 503, 20 calls, one save of exactly 15 entries (each checked field by field, rating `Easy`), no outcome. A minute later: `passed: true, 20/20`, +5 calls exactly for the 5 not saved, one claim whose `results` has no `pending`, row `PASSED`, one mark, 20 FSRS writes all `Rating.Easy`. A replay makes +0 calls.
- **C2** (T1's N = 16): 16 paraphrases and 4 blanks. 503 with 16 calls and 15 kept, then `16/20` with +1.
- **C3**: 15 right paraphrases and 5 `nope`. 503 (20 calls, 15 kept), then `passed: false, 15/20` with +5, row `FAILED`, no mark, FSRS only for the 15 right (no penalty on a failed skip-test).
- **C4**: an immediate Retry with no quota gives 503 with +5 calls, no second save, `pending` deep-equal to before, no outcome. Then a minute later decided with +5.
- **C5**: one kept answer changed: +6 calls, exactly the changed answer plus the 5 left.
- **C6** (two cases): `expected` changed, or `prompt` changed, on a kept item: +6 calls, that item plus the 5 left.
- **C7**: a kept item vanishes: `passed: true, 19/19`, the item listed with an empty prompt and `scored: false`, 25 calls (5 new), never written to FSRS.
- **C8** (three cases): `'x'`, `{ pending: 'x' }`, and an entry with `rating: 9` (and `correct: false`) on the open row: all 20 graded, `20/20`.
- **C9** (three cases): the save's `where` is exactly `{ id, status: 'IN_PROGRESS' }`, `data` has only `results`, `results` has only `pending`, 15 exact entries (no blanks, no rate-limited answer). `count: 0` still gives 503 with no outcome. A rejected save gives 503, logs exactly `ASSESSMENT_PENDING_SAVE_FAILED attempt=att-1 error=Error`, and no logged text contains the answer (the thrown message deliberately includes one).

# 2. Deviations from `tech.md`

1. **The failure log carries the error's kind, not its message.** Tech 1.1 says "log `ASSESSMENT_PENDING_SAVE_FAILED attempt=<id>` with the error and no answers". A Prisma validation error's message prints the call's arguments, which here are the learner's answers, so `String(err)` can't promise "no answers". The line logs `error=<class>` (plus `:<code>` for a `PrismaClientKnownRequestError`) through a small `errorKind()` in the same file. C9 pins it. If the Tech Lead wants the message for connection errors, that needs a redaction rule, not `String(err)`.
2. **`expectNoOutcome` sits next to the row helper** in the outage describe, not inside the new describe, because the rewritten case (in the outer describe) needs it too. Same definition as tech 4.1.
3. **Reuse is also gated on `asksGrader`** (`viaGrader ? keptVerdict(...) : undefined`). With the same prompt, expected answer and answer, `asksGrader` gives the same result, so this changes nothing reachable. It means a kept verdict can only ever stand in for an answer that would go to the grader, which is what I.4.d.d point 3 says.
4. **Real-API runs were run by me** (the Lead asked for them before the PR). Tech 4.3 assigns them to the Tester, who should still run their own.

None of these changes behaviour the plan specifies.

# 3. Verification

## 3.1 Commands

| Command | Result |
|---|---|
| `pnpm typecheck && pnpm lint && pnpm test` (worktree) | Green. 67 suites, **1724 of 1724** |
| `pnpm --filter api exec jest src/assessments src/recall` | 8 suites, 220 of 220 |
| Before the rewrite, with the service change only | **1 failed, 204 passed**: exactly the I.4.d.c resubmit case, as tech 4.1 predicts. Every other existing case, including `expectNothingWritten` users, passed unedited |
| Mutations (tech 4.2), each applied, run on `src/assessments src/recall`, reverted; `git status` clean after | 1 ignore `pending`: **10 red**. 2 reuse on `itemId` alone: **3 red** (C5, C6 ×2). 3 no status guard on the save: **1 red** (C9). 4 keep every scored verdict: **7 red** (incl. F1 repro and 12/4/4). 5 drop `rating` from reused: **2 red** (C1 ×2). 6 `asksGrader` always false: **43 red** |
| CI `verify` | success on `1156235` and on `b8228b2`. GitHub reports `MERGEABLE`, `CLEAN` |
| `/code-review high` on PR #119 | 3 nits, none blocking. All fixed in `b8228b2` (comments only). See section 3.3 |

## 3.2 Real API (tech 4.3), run by the Developer

**Setup.**
- Only `test-open-check-followup` (`br-winter-poetry-baq6sbs4`). `describe_branch` gave `default: false`, `primary: false` before any write.
- The direct URL (pooler dropped) went only into `DATABASE_URL`, in the launch command, under `env -i`. It is in no file or log. My preload refuses any other host and any pooler host. All four instances printed `DB_HOST_OK ep-small-firefly-bath9jbb.c-…`.
- Builds: PR head `1156235`; `main` `eef1a24` in a build-only worktree `.claude/worktrees/ctr-main` (code identical to `f47cba1`).

  | Port | Build | Grader |
  |---|---|---|
  | 3601 | PR | `rl15`: 15 answers per rolling 60 s, else HTTP 429 (no slot used). A body containing `NOPEMARK` answers `Again` and uses a slot |
  | 3602 | PR | off (`GEMINI_API_KEY` empty) |
  | 3603 | PR | `good` |
  | 3604 | `main` | `good` |

- Dev-stub auth. Ten fresh learners `tst-ctr-dev-{q1,q2,q3,q4,q6,q7,q8a,q8b,q8c,q8d}` (none existed), each passed chapters 1 to 3 by skip-test. For Q4 only, chapter 4's 6 lessons were inserted as skipped for `tst-ctr-dev-q4` (as the Tester did for R5), so the start said `kind: EXIT`.
- Answers: *paraphrase* = `in my words <first sense>`, checked not listed with the build's `isListedMeaning`; *Again* = `NOPEMARK <first sense>`; *right* = first listed sense; *blank* = `""`; *ungraded* = `zzz` with the grader off.
- Every chapter 4 test had 20 meaning questions. Each first submit on 3601 ran in a fresh minute. Scripts and logs are in the scratchpad `ctr-dev/`, never committed.

**Runs** (chapter 4; fetches counted from the instance log):

| Run | Submit | Result | Fetches |
|---|---|---|---|
| **Q1** P20 | 1 (10:13:49) | **503**, `right=15 ungraded=5`. Row: `IN_PROGRESS`, `results` keys = `pending` only, 15 entries, keys exactly `answer,correct,expected,itemId,prompt,rating`, all right, rating 3. Marks, skips, mastery and StudyDay hashes identical to before | 15 ok, 5 × 429 |
| **Q5** (same attempt, +12 s) | 2 | **503** again. `pending` hash `2af96df5` unchanged, no second save | 0 ok, **5 × 429** |
| **Q1** | 3 (10:20:24) | **201 `passed: true, 20/20`**, all scored. Stored `results` keys `items,total,skippedLessonIds`, no `pending`. 4 marks, 25 chapter-4 mastery rows | **+5** ok |
| Q1 replay | 4 | 201, same | +0 |
| **Q2** P16 B4 | 1 | **503**, `right=15 ungraded=1` | 15 ok, 1 × 429 |
| | 2 | **201 `passed: true, 16/20`** | **+1** |
| **Q3** P15 A5 | 1 | **503**, `right=15 ungraded=5`; `pending` 15, all right | 15 ok, 5 × 429 |
| | 2 | **201 `passed: false, 15/20`**. `FAILED`, no mark (3), **15** chapter-4 mastery rows: no penalty, no seeding | **+5**, all Again |
| **Q4** EXIT P20 | 1 | **503**, kind EXIT; skips still 6, hashes identical | 15 ok, 5 × 429 |
| | 2 | **201 `kind: EXIT`, `passed: true, 20/20`** | **+5** |
| **Q6** P20 | 1 | **503**; `pending` held `ja:vocab:友達` (answer 0) | 15 ok, 5 × 429 |
| | changed answer 0 to `roughly speaking friend` (not listed), then 2 | **201 `20/20`** | **+6** (the changed one plus the 5) |
| **Q7** rollback | 1 on PR `rl15` | **503**, `pending` 15 | 15 ok, 5 × 429 |
| | identical body to **`main`** `good` | **201 `20/20`**: `main` ignores `pending` and regrades all. Stored shape normal, no `pending`, 4 marks, 25 rows | **+20** |
| | replay on `main`, then on PR | 201, same result on both | +0, +0 |
| **Q8a** 1/0/19, grader off | 1 | **503**, `right=1 ungraded=19`. `results` still **null**; every hash identical to before | 0 |
| **Q8b** 16/0/4 | 1 | **201 `16/16`**, 4 listed `scored: false`, 25 rows | 0 |
| **Q8c** 10/6/4 | 1 | **201 `passed: false, 10/16`**, no mark, 10 chapter-4 rows | 0 |
| **Q8d** 12/4/4 | 1 off | **503**, `right=12 ungraded=4` | 0 |
| | identical body to PR `good` | **201 `16/20`**; replay +0 | **+4** |

- Wire keys and stored item keys are exactly `answer, correct, correctAnswer, itemId, prompt, scored` on every 201. No `pending`, `keep` or `reused` anywhere.
- The 3601 log has 7 `ASSESSMENT_UNDECIDED` lines (Q1 twice, then Q2, Q3, Q4, Q6, Q7 once each), 31 `GRADING_DEGRADED reason=rate_limited` lines (one per 429), and **0** `ASSESSMENT_PENDING_SAVE_FAILED`.
- `grep` for `in my words`, `NOPEMARK`, `roughly speaking` across all four logs: **0** hits, so no answers in logs.

**Left behind:** the ten `tst-ctr-dev-*` learners and their rows (`AssessmentAttempt`, marks, mastery, StudyDay, and q4's 6 `UserLessonSkip` rows), on the throwaway branch only. Nothing else touched. All four instances stopped. The build-only worktree `.claude/worktrees/ctr-main` (detached `eef1a24`) is left for the Tester's Q7. Remove it with `git worktree remove --force .claude/worktrees/ctr-main` when done.


## 3.3 `/code-review high` findings

1. **A kept verdict can come from the grader's exact-match fallback, not the AI** (nit). True, and intended: tech 1.2 keeps it ("deterministic, so keeping it is harmless"). The cost is that a Retry reuses the fallback's `Good`, where re-asking might get the AI's `Easy`. That only happens for an answer equal to a whole multi-sense meaning string, typed while the grader is down. **Fixed the doc comments** on `PendingGrade` and `GradedResult.keep`, which said "the AI grader reached". Behaviour unchanged. Requiring `gradedBy: 'ai'` would mean widening `RecallGrade`, which Reviews and Practice share, against the plan.
2. **Two concurrent undecided submits: the last save wins** (nit). True, and accepted in tech section 5 ("Performance only: the lost verdicts are asked again"). **Fixed by documenting it** on `keepPending`. A merge-on-save would need a read-modify-write transaction for a quota-only gain.
3. **`expectNothingWritten`'s doc comment is stale** (nit). True. **Reworded** to say it holds when there is no grader verdict to keep. Its assertions are unchanged, so every existing case still uses it as written.

Full suite after the fixes: green, 67 suites, 1724 tests.

## 3.4 Tester finding R1 (fixed in `b29feb9`, test only)

- Added **C10** to the free-tier describe in `assessments.service.spec.ts`, from `test.md` R1. With 5 calls a minute, `pending` grows 5, 10 (holding the first 5), 15, and the fourth submit passes `20/20` with `gradeOpen` called 20 + 15 + 10 + 5 = 50 times. R1 wrote "5 + 15 + 10 + 5", but the first submit also calls the grader for the 15 rate-limited answers, so it makes 20 calls.
- **Red/green.** Without the mutation: 221 of 221 pass. With X5 (`g.keep && !g.reused && …` in `keepPending`), C10 is the only failure: "Expected length: 10, Received length: 5" on the second save. Reverted; `git diff` of the service is clean.
- Full suite: green, 67 suites, 1725 tests. No code change, and no #107 file.

# 4. For the Tester: look hard at

- **The pending save is the only new write.** C9 and the spec diff show it's guarded. On the real API, check that the 503 snapshots differ only in `results`.
- **Order dependence in the free-tier specs.** Which 15 answers get a slot depends on `mapLimit` call order. The specs derive "the 5 left" from what was saved rather than assuming m16 to m20, except C3, which needs the 5 `nope` answers to be the rate-limited ones (as the real Q3 does). If C3's submit 1 were decided, the test fails loudly rather than passing wrongly.
- **Q7 (rollback).** `main` ignores `pending` on an open row and overwrites it on its claim.
- **`asksGrader` refactor** affects Reviews and Practice through `RecallGraderService.grade()`. Their specs pass unedited (full suite green).

# 5. Ideas outside the plan (for the Project Manager)

- None that change scope. One observation: the `schema.prisma` doc comment on `AssessmentAttempt.results` doesn't mention `pending` (tech section 5 already lists this as an optional touch-up after #107 merges).
