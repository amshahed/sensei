# Dev notes: an outage never decides a chapter test

Unit `chapter-test-outage`. Developer, 2026-11-28. PR **#115** (https://github.com/amshahed/sensei/pull/115), head `9f31a81`. Branch `feat/chapter-test-outage`, worktree `.claude/worktrees/chapter-test-outage`, from `origin/main` `459c007`.

# 0. The one PR #107 file this PR touches

**Lead ruling, 2026-11-28: approved.** One test in `apps/api/src/app.integration.spec.ts` may change, exactly as below: the kana is answered wrong, and the test expects `passed: false, correct: 0, total: 1`. Nothing else in that file or in any other #107 file changes. The ruling is also in `ops/journal.md` and the checkpoint. It is applied in commit `9f31a81`, and the diff equals the one proposed below.

What follows is the record of why the plan stopped here.


**`tech.md` doesn't work as written.** It says the change sits in four `assessments/` files and that `app.integration.spec.ts` (a PR #107 file) isn't needed. That's wrong: an **existing** HTTP test in that file pins the loophole, and it goes red under I.4.d.b.

- **The test:** `app.integration.spec.ts`, describe "an answer the grader could not judge, over HTTP (B.2.g)", case "a chapter test marks each result scored, so an ungraded one is not a miss (P5)" (lines 767 to 800 on `main`).
  - Grader down. Two sampled items: kana `a` answered right, `sushi` answered "raw fish rice" (ungraded).
  - It expects `201` and `passed: true, correct: 1, total: 1`. That's 1 right and 1 ungraded of 2: the F1 loophole, exactly like the service case the brief told us to rewrite.
  - Under I.4.d.b it's UNDECIDED, so the API now gives `503`. `pnpm test`: **1 failed, 1677 passed**, and this is the one.
- **Why the plan missed it.** The brief's note says "no HTTP tests in that file", meaning no new ones. Nobody grepped the file for existing assessment cases that depend on the old pass rule.
- **I didn't touch the file**, as instructed. I can't make CI green without it, and deleting or skipping the test would weaken a check.

## Recommendation (for the Tech Lead / Lead): allow a 3-line edit to that one test, in this PR

Rewrite it so the result is decided. Kana answered wrong instead of right, so it's 0 right and 1 ungraded of 2: short of 80% even if the ungraded answer were right, so FAILED (I.4.d.b point 2). The test keeps its B.2.g point: the ungraded answer is `scored: false`, it isn't counted as a miss (`total: 1`, not 2), and the replay keeps the flags.

```diff
@@ -768,14 +768,16 @@
     const user = 'user_b5_assessment';
     const started = (await post(user, '/chapters/ch-1/assessment', {}))
       .body as AssessmentStartDto;
+    // A wrong kana and an ungraded meaning: short of 80% even if the meaning
+    // were right, so the result is decided (I.4.d.b) and lists it as ungraded.
     const res = await post(user, `/assessments/${started.attemptId}/submit`, {
       answers: [
-        { itemId: kanaA.id, answer: 'a' },
+        { itemId: kanaA.id, answer: 'x' },
         { itemId: sushi.id, answer: 'raw fish rice' },
       ],
     });
     const body = res.body as AssessmentResultDto;
-    expect(body).toMatchObject({ passed: true, correct: 1, total: 1 });
+    expect(body).toMatchObject({ passed: false, correct: 0, total: 1 });
```

**Evidence it's safe against #107:**
- #107 (`4c75871`) doesn't touch this test's body. Its nearest hunks in the file are `@@ -700` (two lines added to this describe's `beforeAll`) and `@@ -800` (a new describe after this one closes).
- `git merge-file` of main's file, this edit and #107's file: **0 conflicts**. Done on scratchpad copies only.
- With this branch's service code, the edited file passes: **4 of 4** in that describe. Run from a temporary copy under `src/`, deleted straight after, never committed.

**Rejected:**
- **Wait for #107 to merge, then edit.** #107 is waiting on the Mac, and the checkpoint lists this fix as "before real learners".
- **Stack on #107.** It ties a server-side fix to a Mac-blocked PR, for an edit that merges cleanly anyway.
- **Add a 503 HTTP case as well.** That's a new HTTP test in a #107 file, which the brief rules out. The service spec covers the 503 path.

**After the ruling:** the edit was applied and nothing else changed. Section 3 has the results.

# 1. What changed

| File | Change |
|---|---|
| `apps/api/src/assessments/assessment-verdict.ts` | **New.** `AssessmentVerdict` and `assessmentVerdict({ right, ungraded, asked }, threshold)` exactly as in tech 1.1. `RangeError` when `asked < 1`. Same `1e-9` tolerance |
| `apps/api/src/assessments/assessment-verdict.spec.ts` | **New.** V1 (brute force over every completion, `asked` 1 to 20), V2, V3, the 11 named cases, and the `RangeError` |
| `apps/api/src/assessments/assessments.service.ts` | `GradedResult.asked` (internal). `submit()`: 410 if nothing can be asked, then the verdict, and on UNDECIDED one `ASSESSMENT_UNDECIDED` warn line plus the existing 503, all before the claim. `passed = verdict === 'PASSED'`. `seedUntested` gets `scored.map(itemId)`, and its parameter is renamed `gradedItemIds`. Doc comments on the threshold, `GradedResult.asked`, the 503 and `seedUntested` |
| `apps/api/src/assessments/assessments.service.spec.ts` | Two cases rewritten, 15 new cases (34 before, 49 now), one setup line (below) |
| `apps/api/src/app.integration.spec.ts` | The one test in section 0, by the Lead's ruling |

## Rewritten, not deleted (brief 6)
- "a fallback-graded miss (grader outage) is not held against the learner" is now "a fallback-graded miss that could still change the outcome gives no result, and nothing is written (I.4.d.b)". Same fixture (EXIT, 3 right and 1 ungraded of 4). Expects 503 and nothing written.
- "excludes answers the grader could not score from the total and FSRS" is now "an ungraded answer never helps a pass: 1 right and 1 ungraded of 2 is no result (I.4.d.b)". Same fixture. Expects 503 and nothing written.

## New cases: `describe('an outage never decides a test (I.4.d.b)')`
The fixture is as tech 6.3 describes: `m1` to `m22`, with `l1` = `m1` to `m4` and `l2` = `m5` to `m22`. `m1` to `m20` are sampled. Right is `sense <n>`, wrong is `''`, ungraded is `zzz`.
- **P1:** 1/0/19 SKIP gives 503 with nothing written (F1). 15/1/4 gives 503. SKIP and EXIT 16/0/4 pass, showing 16 of 16.
- **P4** (in the 16/0/4 case): the 4 `scored: false` results come in sampled order, and the first is checked field by field. The stored item equals the wire item, so no `asked` key leaks. Stored `total` is 16, with all 20 items.
- **P2:** 10/6/4 SKIP gives `passed: false, 10/16, skippedLessonIds ['l1']`, writes exactly the 10 right answers, and has no mark and no seed. 10/6/4 EXIT writes 10 Goods and 6 Agains and nothing for the 4 ungraded. 11/5/4 fails.
- **P3:** SKIP and EXIT 12/4/4 give 503 with nothing written, not even l1's skip, and the exact `ASSESSMENT_UNDECIDED attempt=att-1 kind=<k> asked=20 right=12 ungraded=4` line, with no answers in it. **Resubmit:** 11 listed plus 1 paraphrase, 4 wrong, 4 ungraded gives 503, with `gradeOpen` called 5 times and nothing written. Then the grader comes back and the identical body gives `passed: true, 16/20`, all scored, `gradeOpen` at 10 (the paraphrase is graded again, which pins I.4.d.c), one claim and one mark. **Unaskable:** `m17` to `m20` vanish (left out of both `item.findMany` and the lesson rows), and 13/0/3 passes with `total: 13`, the 4 vanished listed with an empty prompt, and the seed `m14`, `m15`, `m16`, `m21`, `m22`. All 20 vanish: 410, nothing written.
- **P5:** SKIP and EXIT 16/0/4 seed exactly `m17` to `m20` plus `m21` and `m22`, and record exactly `m1` to `m16`, all right.
- **P6:** 16/4/0 passes (16/20). 15/5/0 fails (15/20). The grader is never called.

## Every other existing case passes unedited
Only the one setup line below was added. All 67 cases in `src/assessments` pass.

# 2. Deviations from `tech.md`

1. **Branch name** `feat/chapter-test-outage`, not `fix/…`, as the Lead's task said.
2. **`streakRecord.mockClear()` in the shared `beforeEach`.** The streak mock lives outside `beforeEach` and builds up calls across cases. Without this line, "no streak call" can't be asserted per case. It changes no case. The K.3.f case clears it itself anyway.
3. **V1 uses an integer oracle** (`5n >= 4·asked`), not the function's own float comparison. That way the spec checks the `1e-9` tolerance at every boundary instead of repeating it. The production code keeps the float compare, as tech 1.5 says.
4. **The undecided log is `logger.warn`.** The plan named the line but not its level. It's a degraded outcome, not an error. `GRADING_DEGRADED`, logged at error, already marks the cause.
5. **An extra assertion beyond the plan:** the exact log line, which pins I.4.d.c point 2, counts only and no answers.

# 3. Verification

- **`pnpm typecheck && pnpm lint && pnpm test`:** green. 66 suites, **1678 of 1678** tests, after the section 0 edit.
- **Mutation runs** (tech 4.2), done locally and reverted with `git checkout`. Each turns specs red:
  - restore `correct / total >= 0.8` with only `total === 0` giving 503: 7 red;
  - seed `attempt.itemIds`: 3 red;
  - count unaskable as asked: 2 red;
  - move the UNDECIDED throw after the claim: 8 red.

## 3.1 Real API (tech 4.3), on `test-open-check-followup` only

**Setup**
- `describe_branch br-winter-poetry-baq6sbs4`: `default: false`, `primary: false`.
- The direct host (`-pooler` dropped) was passed only through `DATABASE_URL`, under `env -i`.
- A throwaway preload refused any other host and any pooler host (`DB_HOST_OK` at each boot). A scan of the scratchpad for the password prefix comes back empty.
- **Three instances, at once, on the same branch:**
  - PR build, grader off (`:3401`);
  - PR build, fake grader (`:3402`): the Tech Lead's spike as `HANG_MODE=good`, canned `Good`, counted;
  - `main` `459c007`, grader off (`:3403`, detached worktree `.claude/worktrees/cto-main`).
- The fake-grader instance stands in for "restart with the fake grader". The attempt lives in the database, so the identical body goes to a second process.
- **Dev-stub auth,** with fresh learners `tst-cto-dev-*`. Each passed chapters 1 and 2 (and 3 for R6) by skip-test in rōmaji, to open chapter 4 (or 5).
- **Answers:**
  - *right* is each item's first listed sense, checked with the build's `isListedMeaning`;
  - *wrong* is `""`;
  - *ungraded* is `"zzz"`.
  - The driver also checks every response: each right answer comes back `scored && correct`, and each wrong one `scored && !correct`.
- **The only direct write:** `UserLessonSkip` rows for chapter 4's 6 lessons, for `tst-cto-dev-r5`, to make its test an EXIT (as tech 4.3 R5 says).
- Driver, preload and logs are in `/tmp/claude-1000/-home-shahed-workspace-sensei/056c074b-2f0e-482e-8498-763615841331/scratchpad/cto-dev/`, never committed.

**Runs** (counts are right / wrong / ungraded, on chapter 4 skip-tests unless stated)

- **R1 (P1).** 1/0/19.
  - PR build: **503**, with `ASSESSMENT_UNDECIDED … asked=20 right=1 ungraded=19`.
  - Before and after the submit, identical: the attempt is `IN_PROGRESS`, `results` and `submittedAt` are null, there's no chapter 4 mark and no skips, and the mastery and StudyDay hashes are unchanged.
  - `main`: **`passed: true, 1/1`**. The chapter is marked passed, and only 6 mastery rows are added: 1 right plus 5 unsampled. The 19 ungraded words get no schedule, which is the P5 gap.
- **R2 (P1, P4, P5).** 16/0/4 gives `passed: true, correct 16, total 16`.
  - The 4 `scored: false` items carry a prompt, `answer: "zzz"` and `correctAnswer`.
  - The chapter is marked. No stored item has an `asked` key.
  - SQL: the 4 ungraded words have exactly the 5 unsampled words' schedule: stability 1.2931, difficulty 5.112, reps 1, state 2, 2 days. The 16 right words have 2.3065, 2.118 and 3 days.
- **R3 (P2, P4).** 10/6/4 gives `passed: false, 10/16`, which is 62.5%.
  - No chapter 4 mark.
  - Chapter 4 mastery rows only for the 10 right answers: no penalty, no seed.
- **R4 (P3).** 12/4/4 gives **503**, and the before and after snapshots are identical.
  - The identical body to the fake grader gives **201 `passed: true, 16/20`**, all scored, with **+4** grader fetches after boot.
  - A third submit replays it, with +0 fetches.
  - Then: `PASSED`, marked, 25 chapter 4 rows.
- **R5 (P3, EXIT).** The start response says `kind: EXIT`. 12/4/4 gives **503**, identical snapshots and no mark.
  - The fake grader gives **201 `passed: true, 16/20`**, with +4 fetches. The replay makes +0.
- **R6 (P6),** chapter 5, both builds. Every pair is identical in `passed`, `correct`, `total`, `skippedLessonIds`, chapter mark and mastery-row count:

  | Pattern | PR build | `main` |
  |---|---|---|
  | 20/0/0 | pass 20/20, 71 rows | pass 20/20, 71 rows |
  | 16/4/0 | pass 16/20, 71 rows | pass 16/20, 71 rows |
  | 15/5/0 | fail 15/20, 61 rows | fail 15/20, 61 rows |

**Left behind on the branch:** learners `tst-cto-dev-r1-pr`, `r1-main`, `r2`, `r3`, `r4`, `r5`, and `r6-{pr,main}-{a,b,c}`, with their rows. The Tester should use different learner IDs.

## 3.2 `/code-review high` on the PR diff

The review ran on branch `feat/chapter-test-outage`, not the main checkout. It reported 6 findings, plus 4 candidates it had checked and called "not a bug" or a nit. **No code change came out of it.** Each finding, with my answer:

**F1 (important): a free-tier rate-limit loop. Real. Sent back to the Tech Lead, not fixed here.**
- **The finding:** each resubmit grades every grader-bound answer again (I.4.d.c). With more than 15 grader-bound answers in one submit, the free tier's 15 requests a minute can never take them all.
  - Grader-bound means a meaning answer that isn't blank and isn't a listed meaning.
  - The calls fire within seconds (concurrency 4) and the Gemini client doesn't retry a 429, so at least N − 15 come back `rate_limited` on **every** submit, however long the learner waits.
  - If the graded right answers land in the undecided band (for 20 questions, right < 16 ≤ right + ungraded), every Retry is 503 until the 410 at 60 minutes.
  - On `main` the same submit gets a verdict, over the graded answers only.
- **Why this is new evidence:** I.4.d.c's stated cost is "an immediate Retry can be rate-limited again… The learner then needs another Retry a minute later". That's true for random 503s and timeouts. It's false for more than 15 grader-bound answers: no later Retry converges.
  - This fires the "revisit when" trigger I.4.d.c names, in a case it can predict, not just one it watches for. P3's "once grading works, I get a normal result" can't be delivered there on the free tier.
- **Why I didn't fix it:** the fix is I.4.d.c's rejected alternative: keep the verdicts already reached on the open attempt and grade only the rest. That's status-guarded writes to `IN_PROGRESS` rows and invalidation when answers change. It's a design change that belongs to the Tech Lead, not a quiet redesign inside this PR.
- **How likely:** it needs 16 or more paraphrased meanings in one test. Chapters 4 and 5 are vocabulary with listed meanings, so a learner would have to avoid them on purpose. Grammar-heavy chapters are likelier. I have no data on real answer mixes.
- **My recommendation:** merge this PR as it is. A pass on one judged answer that skips a chapter is the worse failure, and this PR closes it. Then have the Tech Lead decide before the Alpha run, which is on the free tier: do the rejected alternative, or accept the gap until Blocker 9 (the paid tier) lands.
- **Also folded in here:** two concurrent submits of one attempt send twice the grader calls. Nothing is written twice, since the claim is status-guarded, but it makes this loop likelier.

**F2 (important): "grading failures that don't clear" hold the test open. Pushed back: the premise contradicts the locked decision.**
- **The finding:** a missing grader key (`llm.enabled` false), or a `bad_response` one answer reliably triggers, counts as ungraded on every submit. So a test in the undecided band can't be decided.
- **Why that's the rule, not a bug:**
  - I.4.d.b and the brief deliberately treat any failure to judge as "couldn't be graded" ("Each promise holds for every way the grader can fail to judge").
  - They reject counting ungraded answers as misses, and they reject any verdict nobody judged.
  - Brief 6 asks the Alpha run to produce exactly this state with the grader key empty.
- **On the two causes:** a deployment without a key is a misconfiguration, not a learner path. A per-answer `bad_response` that repeats every time is speculative: the runtime grader isn't deterministic, and `GRADING_DEGRADED reason=bad_response` logs make it visible.
- **For the PM:** "end an attempt after N undecided submits" is a product idea. It isn't in this brief.

**F3 (nit): Retry loops on the new 410. Known, and no in-plan fix.**
- The attempt stays `IN_PROGRESS`, because `AssessmentStatus` has only `IN_PROGRESS`, `PASSED` and `FAILED`. Closing it needs a schema change (`schema.prisma` is in #107) or a false `FAILED`.
- The TTL 410 already behaves this way. On `main` this path was a 503, which looped the same way until expiry.
- The app copy that would tell a 410 from a 503 is brief 5's Mac copy unit, after #107.

**F4 (nit): no HTTP test covers the no-result 503. Real. A follow-up for after #107.**
- New HTTP tests in a #107 file are ruled out (brief 6, and the Lead's one-test exception).
- The service spec covers the path, and R1, R4 and R5 show 503 over real HTTP.
- **Follow-up once #107 merges:** add an HTTP case with a kana right and a meaning ungraded (expect 503 and the attempt still open), and a pass with ungraded answers that replays its flags.

**F5 (pre-existing): a republish that deletes most sampled items shrinks `asked`.**
- That's I.4.d.b point 5 as decided ("it isn't one of 'all its questions'"), and it's the same on `main`.
- It needs a republish mid-attempt that deletes most of the sample.
- Hardening it (a minimum `asked`, otherwise 410) is a Tech Lead call. It isn't in this brief.

**F6 (pre-existing): unaskable items appear in the results, and the streak counts them.**
- Unchanged from `main`. Tech 1.2 keeps the stored items and the streak call as they are.
- Leaving them out is a results-shape change, for the PM.

**The 4 candidates it checked:**
- **The 1e-9 tolerance:** not a bug. V1 checks every case up to 20 questions against an integer oracle.
- **The 503 copy:** brief 5's Mac copy unit.
- **Concurrent submits:** folded into F1 above.
- **A wider `RangeError` guard on `assessmentVerdict`** (inconsistent or negative counts): declined. The only caller builds all three counts from one array, so they're consistent by construction. Tech 1.1 specifies only `asked < 1`.

# 4. For the Tester

- **The 410 path** ("questions changed"). The mobile app shows any submit error the same way, so a learner sees "Couldn't submit" plus Retry, and Retry 410s again. They have to go Back and start again. That's as planned (tech 1.4), but it's worth seeing.
- **The `asked` flag** must never reach the wire or the stored JSON. The 16/0/4 case checks the stored item with `toEqual`. Check the R2 JSON on the branch too.
- **An item edited, not deleted, mid-attempt.** If it no longer yields a question, it's still in `item.findMany` and the lesson rows, but `recallQuestionFor` returns null. So it's unaskable at submit and filtered out of seeding by that same check. No new case covers it: the plan's fixture models a deletion.

# 5. For the Project Manager and Tech Lead (outside the plan)

- **Tech Lead, before the Alpha run:** review finding F1 (3.2). On the free tier, a test with more than 15 paraphrased meanings in the undecided band can't be decided by any Retry.
- **After #107 merges:** HTTP cases for the no-result 503 and for a pass with ungraded answers (F4).
- **PM ideas, not in any brief:**
  - end an attempt after N undecided submits (F2);
  - leave unaskable items out of the results and the streak count (F6);
  - a minimum `asked` before a pass (F5, Tech Lead).
