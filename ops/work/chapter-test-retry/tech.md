# Tech plan: a retried chapter test reaches a result on the free grading tier

Unit `chapter-test-retry`. Written by the Tech Lead, 2026-12-01, against `brief.md` (P1, which keeps `chapter-test-outage` P3), `chapter-test-outage/test.md` T1, `decisions.md` I.4.d.b and I.4.d.c, and the code at `main` `f47cba1`. The decision is logged as **I.4.d.d**, which amends I.4.d.c point 3. One Developer pass, one PR, API only.

**PR #107 overlap: none.** Every file below is outside `gh pr diff 107 --name-only` (checked 2026-12-01). The plan doesn't touch `schema.prisma` or any migration, `packages/types`, `app.integration.spec.ts`, `auth/`, `onboarding/`, `users/` or `apps/mobile`.

---

# 0. What the code does today (verified)

- **Every submit grades every answer.** `AssessmentsService.submit()` (`assessments.service.ts` 192) sends each sampled item through `RecallGraderService.grade()` with `mapLimit` (4 at a time). On UNDECIDED (269 to 279) it logs `ASSESSMENT_UNDECIDED` and throws 503 before any write. Nothing from that submit survives. That is I.4.d.c point 3.
- **Which answers reach the AI grader** (`recall-grader.service.ts` 56 to 101): only a non-blank `meaning` answer that isn't a listed meaning (G.4.h). Kana, readings, blanks and listed meanings are decided locally, need no quota, and are always `scored: true`.
- **A 429 falls back at once** (`gemini-llm-client.ts` 54, `rate_limited`), and the fallback's exact match says "wrong", so the answer is `scored: false` (ungraded).
- **The loop (T1, reproduced by the Tester):** with N answers bound for the grader and 15 calls a minute, each submit gets 15 verdicts and N − 15 ungraded. With N > 15, every Retry starts from zero, so a strong learner gets 503 until the 410 at 60 minutes.
- **`AssessmentAttempt.results` (`Json?`) is null on every open attempt.** It is written only by the claim (314) and by `start()`'s auto-pass (169), both of which also set a final status. It is read only by `storedResult()`, which runs only when `status !== 'IN_PROGRESS'` (205, 333). No other code in `apps/api/src` reads `AssessmentAttempt` (grep).
- **The HTTP fake in `app.integration.spec.ts`** (304 to 330) implements `assessmentAttempt.updateMany` with the status guard, so a guarded write to an open attempt works there unchanged. Its one assessment-outage case runs with the grader down, so it is unaffected.

**Spike:** none needed. Nothing here is technically uncertain. The free-tier fake the Tester built for T1 (`/tmp/claude-1000/-home-shahed-workspace-sensei/056c074b-2f0e-482e-8498-763615841331/scratchpad/cto-test/preload.cjs`, `GRADER_MODE=rl15`; scratch, never committed, may be wiped) already models the limit: 15 granted calls per rolling 60 s, every other call HTTP 429, and a 429 doesn't use a slot.

---

# 1. Approach

## 1.1 Keep the grader's verdicts on the open attempt, and ask it only about the rest

This is I.4.d.c's rejected alternative, as its revisit trigger said.

**On an undecided submit:**
- For every answer that had to go to the grader **and** got a verdict, keep `{ itemId, prompt, expected, answer, correct, rating }`.
  - `rating` is the FSRS grade the AI gave, so a later FSRS write uses it unchanged.
- Save the kept verdicts as `results = { pending: [...] }` with one guarded update: `assessmentAttempt.updateMany({ where: { id, status: 'IN_PROGRESS' }, data: { results: { pending } } })`.
  - Save only if this submit produced at least one **new** grader verdict. A submit with the grader fully down writes nothing, exactly as today, apart from the rare exemplar match in 1.2.
  - **Best-effort.** If the save throws, log `ASSESSMENT_PENDING_SAVE_FAILED attempt=<id>` with the error and no answers, then throw the usual 503. The only cost is that the next Retry asks again.
  - If `count` is 0, a concurrent submit decided the attempt. Throw the usual 503 anyway, and the app's Retry replays the stored result.
- Then log `ASSESSMENT_UNDECIDED` unchanged, and throw the unchanged 503.

**On every submit, before grading:**
- Read the kept verdicts from `attempt.results` defensively (1.3).
- For each askable item, reuse a kept verdict only if the grader would be asked **exactly the same thing**: same `itemId`, same `prompt`, same `expected` (the grader's exemplar), and the same trimmed learner answer.
  - A reused verdict becomes a normal `GradedResult`: `scored: true`, the kept `correct` and `rating`, with `prompt` and `correctAnswer` from the current question.
  - Otherwise grade as today.
- Everything after grading is unchanged: the 410, the verdict, the claim, FSRS, seeding, partial-pass skips, the streak and the response.
- The deciding submit's claim overwrites `results` with the normal `StoredResults` in its existing guarded update. A decided row looks exactly as today, with no `pending` key.

**What `pending` holds after each save:** the grader verdicts for the answers in the most recent submit, both new and reused. A kept verdict whose answer or question changed is dropped, and so is an item that can no longer be asked.

## 1.2 Only answers that went to the grader are kept

- One shared predicate, exported from `recall-grader.service.ts`:

  ```ts
  /** True when grading this answer asks the AI grader (G.4.h): a non-blank meaning answer that isn't a listed meaning. */
  export function asksGrader(question: RecallQuestion, rawAnswer: string): boolean;
  ```

- `RecallGraderService.grade()` uses it in its `meaning` branch in place of its inline listed check, so the routing has one definition. This is a pure refactor: Reviews and Practice behave exactly as before, and their specs pass unedited.
- In `submit()`, a fresh result is kept when `asksGrader(question, answer) && result.scored`.
  - That includes the rare fallback exact match on the exemplar: an answer equal to a multi-sense meaning string, such as `x; y`, typed while the grader is down. It is deterministic, so keeping it is harmless, but it is the one case where a grader-down submit writes `pending`.
- **Why not keep every scored verdict:**
  - Local checks cost no quota.
  - Recomputing them keeps them current against content.
  - It means one write per undecided submit instead of only when the grader judged something.
  - It keeps every existing undecided spec true as written. Their answers are listed meanings, blanks and `zzz` with the grader down, so nothing is kept and nothing is written.

## 1.3 `assessment-pending.ts`, a pure helper

A new file next to `assessment-sample.ts` and `assessment-verdict.ts`, the pattern for the engine's pure helpers.

```ts
export type PendingGrade = {
  itemId: string; prompt: string; expected: string; answer: string;
  correct: boolean; rating: Grade;
};
/** `AssessmentAttempt.results` while the attempt is IN_PROGRESS (I.4.d.d). */
export type PendingResults = { pending: PendingGrade[] };

/** Kept verdicts by item. Anything that isn't a well-formed PendingResults gives none. */
export function readPending(results: Prisma.JsonValue | null): Map<string, PendingGrade>;

/** The kept verdict for this item, if it was reached on this exact question and answer. */
export function keptVerdict(
  kept: ReadonlyMap<string, PendingGrade>,
  itemId: string,
  question: { prompt: string; expected: string },
  answer: string,
): PendingGrade | undefined;
```

**`readPending` validation:**
- Each entry is checked on its own.
  - The four strings must be strings, and `correct` must be a boolean.
  - `rating` must be an integer from `Rating.Again` to `Rating.Easy`.
- A bad entry is dropped, not the whole set.
- `null`, a decided `StoredResults`, an array, or `pending` that isn't an array all give an empty map.
- If an item appears twice, the last entry wins.

## 1.4 What this delivers (P1)

- **Each Retry gets closer.** A verdict the grader reached is never asked again for the same answer. So the answers still waiting can only shrink, by however many the grader answers on that Retry.
  - A Retry with no quota left asks only about the answers still waiting. It changes nothing, and loses nothing.
- **Within the hour.** On 15 calls a minute with at most 20 questions, the first submit judges 15. A Retry a minute or more later asks about at most 5, so it is decided.
  - With any per-minute quota Q of at least 1, it takes at most ⌈N / Q⌉ minute-spaced Retries. That is at most 20 minutes for N ≤ 20.
- **The same rules.** `assessmentVerdict` and everything after it are untouched. Only where a verdict comes from changes: from this submit or from an earlier one on the same answer.
- **Fairer, as a side effect.** Under I.4.d.c, a Retry could re-roll an AI verdict on an unchanged answer. Now each answer gets one verdict per attempt. A changed answer is judged afresh, as today.
- **Quota.** A Retry spends only what is still unjudged, not N calls. That also leaves more of the minute for Reviews and Practice on the same key (T1's side effect).

## 1.5 Rejected options

- **Retrying the grader on 429 before answering** (in the Gemini client or `GradingService`). I.4.d.b rejected the server waiting. A per-minute window also outlasts the 12 s grading cap.
- **An in-memory cache keyed by attempt.** It is lost on restart or deploy, wrong with more than one API instance, and needs its own eviction. The attempt row already exists, is per learner and expires with the attempt.
- **A new column or table** (`pendingGrades Json?`, or a grade row per answer). It needs `schema.prisma` and a migration, which are PR #107 files, for no gain over a nullable column that is unused while the attempt is open.
- **Keeping every scored verdict, including local ones.** See 1.2.
- **Duplicating the listed-meaning check inside `assessments/`.** Two copies of G.4.h's routing would drift. If the recall grader gained a new path to the AI, the copy wouldn't keep its verdicts, and retries would silently stop converging.
- **The client sending back earlier verdicts.** The client could tamper with them.
- **A rate limiter (token bucket) in front of the grader.** It saves quota but doesn't make a retry converge without kept verdicts. It isn't needed for P1.

## 1.6 For the Project Manager (no scope change)

- I.4.d.b point 3 says "Nothing is recorded until a submit is decided", followed by its list: no chapter mark, no lesson skips, no FSRS writes. This plan reads that as **course state**, as the list defines it.
- Kept verdicts sit on the open attempt row, which no screen, review, practice queue or progress view reads. Nothing in the course changes, so outage P3 holds as written.
- If the PM reads point 3 as "no write of any kind", this plan conflicts with it and comes back to me.

---

# 2. Changes

| File | Change |
|---|---|
| `apps/api/src/recall/recall-grader.service.ts` | Export `asksGrader(question, answer)` (1.2). `grade()` uses it in the `meaning` branch. No behaviour change |
| `apps/api/src/recall/recall-grader.service.spec.ts` | New cases for `asksGrader` (task 1). Existing cases unedited |
| `apps/api/src/assessments/assessment-pending.ts` | **New.** `PendingGrade`, `PendingResults`, `readPending`, `keptVerdict` (1.3), with a doc comment citing I.4.d.d |
| `apps/api/src/assessments/assessment-pending.spec.ts` | **New.** Task 2 |
| `apps/api/src/assessments/assessments.service.ts` | `submit()` per 1.1. Two internal fields on `GradedResult`, never stored or sent: `keep` (a grader verdict worth keeping) and `reused` (it came from `pending`). Doc comments: `StoredResults` ("once decided; while open, `results` may hold `PendingResults`"), the UNDECIDED comment (I.4.d.d replaces "a resubmit grades every answer again") |
| `apps/api/src/assessments/assessments.service.spec.ts` | One case rewritten and one describe added (task 4). One mock-setup helper. Every other case unedited |

- **Contracts:** none change. DTOs, routes and status codes are the same, and the stored shape of a **decided** attempt is the same. The only new shape is `results` on an **open** attempt (section 3).
- **New dependencies:** none.
- **Logs:** `ASSESSMENT_UNDECIDED` is unchanged, and its `ungraded=` count falling across submits is the convergence signal. There is one new error line, `ASSESSMENT_PENDING_SAVE_FAILED`.

---

# 3. Data

- **No schema change, no migration, no backfill.** `schema.prisma` is untouched.
- **What is written differently:** after an undecided submit in which the grader judged at least one answer, the open attempt's `results` holds
  ```json
  { "pending": [ { "itemId": "…", "prompt": "…", "expected": "…", "answer": "…", "correct": true, "rating": 3 } ] }
  ```
  - Today that column is always null on an open attempt.
  - Nothing else changes: `status`, `correctCount` and `submittedAt` stay as they are, and nothing is written to marks, skips, mastery, StudyDay or the user.
- **Additive: yes, in effect.**
  - No column, table, type or constraint changes. Only rows that are still `IN_PROGRESS` are written, and only in a nullable column that both old and new code ignore while the attempt is open.
  - The deciding submit overwrites it with the normal `StoredResults`, so decided rows are exactly as today.
  - No existing data is altered or removed.
- **Retention:** an attempt that expires open keeps its `pending` answers, like a decided attempt keeps its answers today, and it is deleted with the user (cascade). The answer text is no new kind of data. Answer length is unbounded, as it is today.
- **Tested on:** only the throwaway branch `test-open-check-followup` (`br-winter-poetry-baq6sbs4`), in the Tester's runs (4.3). Agents neither create nor delete branches. Deploying is code only.
- **Rollback:** revert the PR. No data repair is needed.
  - Old code never reads `results` on an open attempt (`storedResult` only runs on decided rows). It regrades every answer and overwrites `results` on the claim.
  - Run **Q7** proves this: an attempt holding `pending` is submitted to a `main` build.
  - Clearing leftover `pending` from expired attempts isn't needed. If it were ever wanted, `UPDATE "AssessmentAttempt" SET results = NULL WHERE status = 'IN_PROGRESS'` changes live data, which is on the stop list, and it isn't planned.

---

# 4. Promise map

Unit tests run in `pnpm test`. The Q runs are the Tester's, on the PR build against the throwaway branch, with dev-stub auth.

## 4.1 Implementation and proof

Jest case names refer to task 4. "No outcome" means no claim (no `attemptUpdateMany` call whose `data` has `status`), and no `userChapterMark.upsert`, `user.updateMany`, `userLessonSkip.createMany`, `recordCheckResult`, `seedInferred` or streak call.

| Promise | Implementation | Unit test (Jest) | Real API (Tester, 4.3) |
|---|---|---|---|
| **P1** On the free tier, each Retry of the same answers gets closer, and within the hour gives a normal pass or "Not this time", by the outage rules | 1.1 keep and reuse, 1.2 `asksGrader`, 1.3 helper. Verdict and everything after it untouched | **C1** (SKIP and EXIT): 20 paraphrases, quota 15. Submit 1 gives 503 and 20 `gradeOpen` calls, one pending save of exactly the 15 judged, no outcome. A minute passes. Submit 2 (identical body) gives `passed: true, 20/20` with **+5** calls, exactly for the 5 items missing from the save, one claim with no `pending` key in `data.results`, and FSRS gets the kept AI ratings (`Easy`). **C2** (T1's N = 16): 16 paraphrases and 4 blanks give 503, then `passed: true, 16/20` with **+1** call. **C3** ("Not this time"): 15 right paraphrases and 5 the AI calls wrong give 503, then `passed: false, 15/20` with +5 calls, no mark, and on SKIP only the 15 right answers written (no penalty). **C4** (no quota left): submit 2 at once gives 503 with +5 calls (only the ungraded), no second save and no outcome. Then submit 3 is decided with +5. **C5** changed answer: only that item is asked again. **C6** changed question (`expected` or `prompt`): only that item is asked again. **C7** a kept item that vanished counts as unaskable, and its kept verdict is ignored. **C8** malformed `results` on an open attempt: every answer is graded as today. **C9** the save is guarded (`where: { id, status: 'IN_PROGRESS' }`, `data` is exactly `{ results: { pending } }`). `count: 0` still gives 503. A rejected save gives 503 and logs `ASSESSMENT_PENDING_SAVE_FAILED` with no answers. **Rewritten resubmit case:** 9 calls, not 10. **Pure:** `assessment-pending.spec.ts` and `asksGrader` cases | **Q1** T1 replayed (20 paraphrases): 503, then at +65 s 201 `passed: true, 20/20` with exactly +5 fetches. **Q2** N = 16: 503, then 201 `16/20` with +1. **Q3** 15 right and 5 "Again": 503, then 201 `passed: false, 15/20`. **Q4** Q1 on an EXIT test. **Q5** an immediate Retry: 503 with only 5 fetches (all 429) and `pending` unchanged, then decided after the window. **Q6** one changed answer is fetched again. **Q8** the outage runs again |
| **Outage P1 to P6 unchanged** (brief) | `assessmentVerdict`, the throw before any outcome write, seeding and partial pass are all untouched. A grader-down submit keeps nothing (bar 1.2's exemplar match), so it writes nothing | Every existing case in `assessments.service.spec.ts`, including all of `describe('an outage never decides a test (I.4.d.b)')`, passes **unedited**. The one exception is the resubmit case that pinned I.4.d.c (task 4). `assessment-verdict.spec.ts` is untouched. Recall, reviews and practice specs pass unedited | **Q8** (grader off): 1/0/19 gives 503 with `results` still **null**. 16/0/4 passes with 16/16. 10/6/4 gives "Not this time" at 10/16. 12/4/4 gives 503, then with the fake `good` grader 16/20. **Q1 to Q5:** before and after snapshots of marks, skips, mastery and StudyDay are identical across every 503 |

## 4.2 Verification commands

- From the worktree: `pnpm typecheck && pnpm lint && pnpm test`.
- Targeted: `pnpm --filter api exec jest src/assessments src/recall src/reviews src/practice`.
- **Mutation runs** (Tester). Each must turn a named test red:
  1. ignore `pending` (never reuse): C1 to C4 and the rewritten case;
  2. reuse on `itemId` alone: C5 and C6;
  3. drop the status guard from the save: C9;
  4. keep every scored verdict, not only `asksGrader` ones: the existing 12/4/4 and F1-repro cases (their `expectNothingWritten` sees an `updateMany`);
  5. drop `rating` from reused verdicts (derive it from `correct`): C1's FSRS assertion (`Easy` versus `Good`);
  6. `asksGrader` always false: the recall `asksGrader` cases and C1 (nothing kept).

## 4.3 Tester's real-API runs (only on `br-winter-poetry-baq6sbs4`)

**Setup**, as in `chapter-test-outage/test.md` 1.1:
- The direct URL goes in `DATABASE_URL` only, under `env -i`. The preload refuses any other host and any pooler host.
- Dev-stub auth. Fresh learners `tst-ctr-*`, each of whom passes chapters 1 to 3 by skip-test to open chapter 4 (and 5 if needed).

**Instances**, from the Tester's scratch `preload.cjs`, never committed:

| Build | Grader mode |
|---|---|
| PR | `rl15`, plus one addition: when the request body contains `AGAIN_MARKER` (for example `nope`), answer `{"rating":"Again","feedback":"No."}`. It still uses a slot |
| PR | off (`GEMINI_API_KEY` empty) |
| PR | `good` |
| `main` `f47cba1` | `good` (for Q7) |

- The boot model check uses one `rl15` slot. Wait 60 s after boot, or count it.

**Answers:**
- *Paraphrase:* an answer the build's `isListedMeaning` rejects for that item, so it goes to the grader.
- *Wrong:* `""`.
- *Ungraded:* `zzz` with the grader off.
- *Again:* a paraphrase containing the marker.

**Snapshots** before and after each 503, as T1 did:
- the attempt's `status`, `correctCount`, `submittedAt`, and `results` (now expected to hold `pending`);
- hashes of chapter marks, lesson skips, mastery rows and StudyDay rows.

**Runs** (chapter 4 skip-tests unless stated, `rl15` instance unless stated):
- **Q1:** 20 paraphrases.
  - Submit 1: 503, log `right=15 ungraded=5`, 15 ok and 5 × 429. `results.pending` has 15 entries, and nothing else changed.
  - At +65 s, the identical body: 201 `passed: true, 20/20`, exactly +5 fetches, all ok. Stored `results` is the normal shape with no `pending`, 25 chapter-4 mastery rows.
  - A replay makes +0 fetches.
- **Q2:** 16 paraphrases and 4 blanks: 503 (`right=15 ungraded=1`), then 201 `16/20` with +1.
- **Q3:** paraphrases on the first 15 sampled items and the marker on the last 5.
  - Submit 1: 503 (expect `right=15 ungraded=5`).
  - Then 201 `passed: false, 15/20`. No mark, and no mastery rows for the 5 (no penalty on a failed skip-test).
  - If submit 1 is already decided, put the markers later in the order and repeat.
- **Q4:** Q1 on an EXIT test, with chapter 4's lessons skipped for that learner as `chapter-test-outage` R5 did. The start response says `kind: EXIT`.
- **Q5:** after Q1's first 503, resubmit at once: 503, exactly 5 fetches, all 429, and the `pending` hash unchanged. After the window: 201 with +5.
- **Q6:** after a first 503, change one kept paraphrase to another non-listed one. After the window: +6 fetches (that item plus the 5), then a result.
- **Q7 (rollback):** leave an attempt undecided on the PR `rl15` instance (`pending` present). Send the identical body to the `main` `good` instance.
  - 201 with the right verdict, +20 fetches (`main` ignores `pending`), and `results` overwritten with the normal shape.
  - Replays on both builds match.
- **Q8 (outage promises):** on the PR build with the grader off: 1/0/19, 16/0/4, 10/6/4, and 12/4/4, then the same 12/4/4 body to the `good` instance. Expect the outcomes in 4.1. After each grader-off 503, `results` is still null.

**Leave behind:** the `tst-ctr-*` learners and their rows, listed in `test.md`. Touch nothing else.

---

# 5. Risks

| Risk | What would show it | Mitigation |
|---|---|---|
| `pending` leaks into a decided result or onto the wire | A `pending` key in stored `results` or a response | The claim writes a fresh `StoredResults`. `storedResult` reads only decided rows. C1 asserts that the claim's `data.results` has no `pending`. Q1 checks the stored shape |
| A kept verdict goes stale after a content edit mid-attempt | A result judged against an old meaning | It is reused only if `prompt` and `expected` match (C6). Local checks are never kept |
| Two concurrent undecided submits overwrite each other's `pending` | More fetches than expected on the next Retry | Performance only: the lost verdicts are asked again. The save is guarded, so a claim is never overwritten |
| The save fails | `ASSESSMENT_PENDING_SAVE_FAILED` | Still a 503. The next Retry asks again (C9) |
| Gemini's real limiter differs from the fake (fixed window, 429s counted, a daily cap) | `ASSESSMENT_UNDECIDED` not falling across submits | Each Retry sends only what is unjudged, so any window that resets converges. A daily cap is a full outage, which is outage P3 and Blocker 9 |
| The `asksGrader` refactor changes Reviews or Practice grading | A recall, reviews or practice spec goes red | A pure refactor. Those specs pass unedited (task 5). Mutation 6 |
| The `results` doc comment in `schema.prisma` ("written on submit") doesn't mention `pending` | — | It isn't false, and it is a #107 file. The shape is documented in `assessment-pending.ts`. Optional touch-up after #107 merges |
| The Alpha run hits a full outage, not a partial one | 503 until 410 | Unchanged outage P3, and out of this brief |

---

# 6. Tasks (one Developer pass, one PR)

Worktree `.claude/worktrees/chapter-test-retry`, branch `feat/chapter-test-retry`, set up per `ops/PROJECT.md`.

1. **`asksGrader`** in `recall-grader.service.ts`, used by `grade()` (1.2).
   - Add a `describe('asksGrader')` to `recall-grader.service.spec.ts`:
     - false for blank and for whitespace;
     - false for `romaji` and `reading`;
     - false for a listed meaning (`'hello'` on the existing `konnichiwa` fixture);
     - true for a paraphrase (`'hi'`) and for the whole `'x; y'` string on the `xy` fixture.
   - Every existing case passes unedited.
2. **`assessment-pending.ts` and its spec** (1.3).
   - `readPending`:
     - gives an empty map for `null`, `{}`, `[]`, `'x'`, a decided `StoredResults`, and `{ pending: 'x' }`;
     - keeps the good entries and drops each malformed one: each field of the wrong type, and `rating` 0, 5, 2.5 or `'3'`;
     - lets the last duplicate win.
   - `keptVerdict`:
     - returns the entry for an exact match;
     - returns undefined when the answer, the prompt or the expected answer differs, or the item is unknown.
3. **`assessments.service.ts`** per 1.1 and the doc comments in section 2.
   - The reuse sits inside the existing `mapLimit` callback, before `this.grade()`.
   - The save sits between computing UNDECIDED and the existing `ASSESSMENT_UNDECIDED` warn line.
   - Map the kept entries field by field from `GradedResult`, so `keep` and `reused` never reach the JSON.
4. **`assessments.service.spec.ts`.**
   - **Rewrite, don't delete:** "the same answers submitted again once grading works get a result, from a fresh grading of every answer" becomes "…, and the paraphrase the grader already judged isn't asked again (I.4.d.d)". Same fixture and grader mock, plus the stateful row helper below, so submit 2 sees the save.
     - After submit 1: one `attemptUpdateMany` call, the pending save, with one entry for `m12` (the paraphrase). No outcome.
     - After submit 2: `gradeOpen` has been called **9** times in all, not 10. There are two `attemptUpdateMany` calls, the save and then the claim, and one mark.
   - **Stateful attempt row helper,** added at the top of `describe('an outage never decides a test (I.4.d.b)')` so the rewritten case and the new describe both use it: `attemptUpdateMany` merges `data` into a row object, honouring `where.status`, and `attemptFindUnique` returns that row. Then a pending save is seen by the next submit, and a claim makes it replay. Existing cases there keep their own mocks and don't call it.
   - **New `describe('on the free tier, a retry keeps the verdicts already reached (I.4.d.d)')`,** nested in the outage describe to reuse `setUp`, `m`, `ids`, `written` and the row helper:
     - **Free-tier fake:** `gradeOpen` grants `quota` calls (15). A granted call answers `aiGrade(true, { rating: 'Easy' })`, or `aiGrade(false)` when the answer starts with `nope`. Past the quota it answers the fallback miss (`gradedBy: 'fallback', rating: 'Again'`). "A minute passes" resets `quota` to 15.
     - **Paraphrase** for `m<n>` is `own words <n>`. It is not `sense <n>`, so it goes to the grader.
     - A local `expectNoOutcome()` (section 4.1's definition).
     - **Cases C1 to C9** exactly as in 4.1.
   - Every other existing case passes **unedited**, including the shared `expectNothingWritten`. If one doesn't, stop and explain why in `dev.md`. That would be an outage-promise regression, not a test to adjust.
5. **`pnpm typecheck && pnpm lint && pnpm test`** green. Run `/code-review high` on the diff. Open the PR. Write `dev.md` in the work unit listing the rewritten case, every new case, the files touched (confirming none is a #107 file), and any deviation from this plan.

**Not in the Developer's pass:**
- the Q runs and the mutation runs (Tester);
- the app's "no result" copy, and HTTP cases in `app.integration.spec.ts` (brief, out of scope, after #107);
- any cleanup of `pending` on expired attempts (section 3).
