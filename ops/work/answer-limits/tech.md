# Tech plan: answer-limits (H.2.f)

Written by the Tech Lead, 2026-12-03, against `main` at `9cc0453`. Brief: `ops/work/answer-limits/brief.md`. Technical decision: **H.2.g** in `decisions.md`.

---

# 0. What the code does today (read and measured, not assumed)

**The four answer routes**

| Route | Type check today | Where the answer goes |
|---|---|---|
| `POST /checks/:id/answer` | None: `body.answer ?? ''` (`checks.controller.ts:17`) | `ChecksService.grade` → closed: `WritingEvalService.exactMatch` (wanakana + kuromoji) or `exactMatch`; open: the grader, **untrimmed** |
| `POST /reviews/:itemId/answer` | None: `body.answer ?? ''` (`reviews.controller.ts:27`) | `RecallGraderService.grade` (trims) |
| `POST /practice/sessions/:id/answer` | `isAnswerRequest`: 400 `Body must be { "itemId": string, "answer": string }.` | `RecallGraderService.grade` |
| `POST /assessments/:id/submit` | `isSubmitRequest`: 400 `Body must be { "answers": [...] }.` | `AssessmentsService.submit`: `.trim()`, `asksGrader`, `keptVerdict`, `recall.grade`; the answer is stored in `results` (jsonb) on the claim and in `pending` (I.4.d.d) |

There is no `ValidationPipe` or class-validator. Validation is a hand-written type guard in the controller plus `BadRequestException('Body must be …')`.

**Spikes run for this plan** (scratch only; nothing committed, no live data touched)

1. **wanakana's stack overflow, by input shape.** `normalizeJapanese` (wanakana `toHiragana`) at the default stack first throws at:
   - **3,750** code points of plain `a` or `n`, the worst case;
   - 5,000 of `kyaー`, and 6,251 of `kya` or `tsu`;
   - never below 20,000 for emoji, `é` (combining marks) or katakana.

   With the stack cut to 700 KB the worst case is 2,500, and at 500 KB (half) it is **1,797**. A 1,000-code-point limit keeps at least 1.8 times clear even on half the stack. The overflow needs a long *unbroken run of rōmaji*, and a code-point limit bounds that run.
2. **Every BMP code point through the real matcher.** I ran `typedAnswersMatch` with the real kuromoji tokenizer on each code point alone, as `ね?こ` and as `ka?`, and on a sample of astral code points.
   - Exactly two things throw: **U+0000** and **U+D800–U+DBFF** (a lone high surrogate). Both are kuromoji `TypeError`s (`ViterbiBuilder.build`, `DoubleArray.commonPrefixSearch`).
   - So **a NUL is a 500 on every typed-reading path today**, not only at the chapter-test save: lesson typed checks, and kanji reading questions in reviews, practice and chapter tests. The brief understated this; the fix is the same.
3. **Postgres jsonb, by read-only `SELECT` on `test-open-check-followup`** (`br-winter-poetry-baq6sbs4`, confirmed `default: false`).
   - `\u0000` is refused (22P05, "cannot be converted to text").
   - A lone high **and** a lone low surrogate are both refused (22P02, "Unicode low surrogate must follow a high surrogate").
   - `\u0001`, `\u007f`, `\u0085` and a valid pair (😀) are accepted.
4. **Timing.** The full matcher takes 7 to 48 ms at 1,000 code points of each shape tested.

**The brief's unpaired-surrogate claim is confirmed.**
- In a chapter test, either kind of lone surrogate fails the claim's `results` write: Postgres refuses it. Prisma's engine may refuse it first; I didn't isolate which layer does, and either way the submit fails with a 500.
- A lone high surrogate also crashes kuromoji, so it is a 500 on reading questions everywhere.
- A lone low surrogate in a single answer is not a 500 today. It is graded as text, and on a meaning question it reaches Gemini as `\udc00`.
- The Tester confirms the 500s over HTTP on `main` (section 6).

**The brief's mobile claim is confirmed** (read only, no mobile change planned).
- `RecallCard.tsx` (reviews and practice) turns any 4xx into `failed = 'skip'`. It shows "This item can't be checked right now." with a **Skip** button, and `onNext(null)`. `ReviewSession` then counts nothing.
- `LessonPlayer.tsx` shows "Couldn't reach the grader — tap Retry." on any error and keeps the box editable.
- The app never reads the server's message: `ApiError` carries only the status.

---

# 1. Approach

One small module, `apps/api/src/common/answer-text.ts`, decides what text an answer is and whether it is too long. Every answer surface runs it **first**, before anything else reads the answer. Each surface then applies the brief's policy:
- **a single answer** (lesson check, review, practice) over the limit is refused with a 400;
- **a chapter-test answer** over the limit is scored wrong and stored cut to the limit.

Type checking stays where it already is, in the controllers. Checks and reviews gain the same kind of guard that practice and chapter tests already have.

## 1.1 What an answer's text is

In this order:
1. **Drop control characters that aren't whitespace.** These are Unicode general category Cc minus the White_Space ones: U+0000–U+0008, U+000E–U+001F, U+007F–U+0084 and U+0086–U+009F.
   - **Kept:** tab, LF, VT, FF, CR and NEL (U+0009–U+000D, U+0085). These are the brief's "tab and line breaks", in Unicode's own terms. None of them crashes anything (spike 2 and 3), and today's trimming and space-collapsing already handle them.
2. **Then drop every lone surrogate**, high or low.
   - It must run after step 1: a control character between the two halves of a pair is removed first, and the pair rejoins.
   - The result is always well-formed UTF-16.
3. **Then trim** (JS `trim()`), as every surface but the lesson's open check already does.
4. **Zero-width and formatting characters (Cf), noncharacters, 「」: untouched** (brief 3.4 and 5).

This order makes the brief's "spaces at either end and the characters in 3.4 don't count" literal. For example, a NUL followed by spaces at the end leaves no trailing space behind.

## 1.2 What a "character" is

**One Unicode code point.** It is what `for (const c of text)` iterates over a well-formed string.
- Each letter, kana, kanji, space and punctuation mark counts as one. So does an emoji that is a single code point (😀), though it is two UTF-16 units.
- **Counted after steps 1 to 3**, so a dropped character or edge whitespace never counts. That is brief 3.1.
- **Rejected: UTF-16 units** (`String.length`). An emoji would count as two, against the brief.
- **Rejected: grapheme clusters** (`Intl.Segmenter`). One "character" can carry unbounded combining marks. A grapheme limit would let 50,000 marks through as one character, back to the matcher and to the grader, which is what the limit exists to stop.
- **The one narrow gap from the brief's wording:** an emoji built from several code points counts as several. That includes a flag (2), a skin tone (2) and a family (up to 7). It can't affect any real answer, since the longest expected is 80. It is a note for the PM, not a change to a promise (section 8).

## 1.3 The policies, per surface

**Single answers: `ChecksService.grade`, `ReviewsService.grade`, `PracticeService.answer`.**
- The first statement is `const answer = singleAnswer(raw)`, before any database read. So an over-limit answer touches nothing: no 404 lookup, no grader, no mastery, no practice claim and no streak.
- If the text is over 1,000 code points, the call throws `BadRequestException(ANSWER_TOO_LONG)`.
- Otherwise it returns the cleaned, trimmed text, and the rest of the method is unchanged.

**Chapter tests and skip-tests: `AssessmentsService.submit`, per sampled item.** This replaces `const answer = (answers.get(itemId) ?? '').trim();` with:
1. `const { text: answer, tooLong } = testAnswer(answers.get(itemId) ?? '')`. The text is cleaned, trimmed and, if too long, cut to its first 1,000 code points.
2. **An unaskable item** (`!question`) is unchanged. It stores `answer`, which is already clean and cut.
3. **If `tooLong`**, return the blank-answer shape at once:
   - `correct: false, scored: true, asked: true, keep: false, reused: false`, with no `rating`;
   - `prompt` and `correctAnswer` set from the question, as usual.

   `asksGrader`, `keptVerdict`, `recall.grade` (and with it wanakana, kuromoji and the grader) are never reached.
4. Otherwise the code is unchanged: `asksGrader(question, answer)`, `keptVerdict(kept, itemId, question, answer)`, `this.grade(question, answer)`.

## 1.4 The points the PM and the Lead asked me to settle

**Cleaning versus I.4.d.d's kept-verdict comparison.**
- Cleaning runs before `asksGrader` and `keptVerdict`, and `keepPending` stores `g.answer`, which is the cleaned, trimmed text.
- So the comparison always sees cleaned text on both sides. A Retry of the same body cleans to the same text and reuses the verdict. So does a Retry that differs only by dropped characters, and that is correct, because the grader was asked about the same visible text.

**A stored answer from before this change that holds a NUL.** It can't exist.
- `keepPending` writes jsonb, and Postgres refuses `\u0000` and every lone surrogate (spike 3). That save is best-effort, so it logged `ASSESSMENT_PENDING_SAVE_FAILED` and stored nothing. R6 saw exactly that.
- The claim's write fails the same way, so no decided attempt holds one either.
- A kept answer *can* hold one of the other dropped controls (`\u0001` and so on), but only from a hand-built request. After deploy it no longer matches its cleaned Retry, so that one answer is asked again: one extra grader call, never a wrong verdict.
- Open attempts expire within an hour (`ASSESSMENT_TTL_MS`), so the window closes an hour after deploy. No data repair is needed.

**An over-limit chapter-test answer.**
- It never reaches wanakana, kuromoji, `isListedMeaning` or the grader (the `tooLong` branch above).
- It is `scored: true, correct: false`. So it is one of `asked` and of `scored`, and never `ungraded`: `assessmentVerdict` can always decide on it (I.4.d.b).
- `keep: false`, so it is never written to `pending`.
- Its stored and returned `answer` is at most 1,000 code points.
- Like a blank answer, it is an FSRS Again on an exit test and costs nothing on a failed skip-test. G.4.d's kanji rule applies to it as to any miss.

**The limit is checked after trimming and cleaning.** This is brief 3.1, section 1.1.

**Status and body shape (P1, P5).**
- **400**, Nest's default body: `{ "statusCode": 400, "message": "...", "error": "Bad Request" }`.
- **P1's message** is exactly `This answer is too long: an answer can be at most 1,000 characters.` It never contains the answer.
- **P5's message**, in the style practice and chapter tests use:
  - checks: `Body must be { "answer"?: string, "guessed"?: boolean }.`;
  - reviews: `Body must be { "answer"?: string }.`
- The status is 400, not 413 or 422. It matches the existing refusals, and the app treats any 4xx alike (`isPermanent`).

**Non-string answers on checks and reviews.**
- An exported guard in each controller, `isCheckAnswerBody` and `isReviewAnswerBody`, is built as `practice.controller.ts` builds `isAnswerRequest`. It passes when the body is an object and `answer` is absent, `null` or a string.
- **Absent and `null` stay blank**, as `?? ''` does today, so P5's "a missing answer is still treated as blank" holds.
- **Refused:** `5`, `true`, `["dog"]` and `{}` as the answer, and a body that is an array.
- `guessed` keeps its existing reading: only `true` counts as guessed, and anything else means not guessed. That is not a crash, so it is out of scope.

## 1.5 Options rejected

- **A global pipe or interceptor that cleans every string in every body.** It would also touch onboarding's free text, which is a #107 file and the brief's section 5. It can't express "refuse here, mark wrong there". And it hides the rule from the code that grades.
- **class-validator DTOs with a `ValidationPipe`.** That is a new dependency and a new pattern for one field. The codebase uses hand-written guards.
- **Applying the limit in the controllers.** Then the service specs, where the grading seams are already mocked, couldn't prove "nothing is read, graded or counted". And the chapter-test policy has to live in the service anyway, so the rule would be split across two layers.
- **Cleaning inside `RecallGraderService.grade`.** That is too late for I.4.d.d: `asksGrader`, `keptVerdict` and the `pending` save all read the answer before `recall.grade` does. It also misses the lesson check path.
- **`String.prototype.toWellFormed()`** replaces a lone surrogate with U+FFFD. The brief says drop it, and U+FFFD would be one more visible character the learner never typed.
- **Making the converter crash-proof.** The brief already rejected it (3.1). The limit makes it unnecessary: section 0, spike 1.

---

# 2. Changes

| File | Change |
|---|---|
| `apps/api/src/common/answer-text.ts` (**new**) | `ANSWER_MAX_CHARS = 1000`; `ANSWER_TOO_LONG` (the message); `answerText(raw)` (1.1); `exceedsAnswerLimit(text)` (code points, with an early exit, and a fast path when `text.length <= 1000`); `testAnswer(raw): { text, tooLong }` (cut by code points, never `slice`); `singleAnswer(raw): string` (throws `BadRequestException(ANSWER_TOO_LONG)`). Pure, apart from the Nest exception. About 60 lines with comments |
| `apps/api/src/common/answer-text.spec.ts` (**new**) | Unit cases U1 to U9 (section 5.1) |
| `apps/api/src/checks/checks.controller.ts` | `@Body() body: unknown` + `isCheckAnswerBody`, and the 400 (1.4). `guessed: body.guessed === true` unchanged |
| `apps/api/src/reviews/reviews.controller.ts` | `@Body() body: unknown` + `isReviewAnswerBody`, and the 400 |
| `apps/api/src/checks/checks.service.ts` | First statement of `grade`: `const text = singleAnswer(answer)`, and `text` replaces `answer` below. Nothing else. An open check's grader input is now trimmed, like every other surface's (section 8) |
| `apps/api/src/reviews/reviews.service.ts` | First line of `grade`: `singleAnswer` |
| `apps/api/src/practice/practice.service.ts` | First line of `answer`: `singleAnswer` on the request's `answer`, before the session lookup |
| `apps/api/src/assessments/assessments.service.ts` | `testAnswer` and the `tooLong` branch in `submit` (1.3). One doc line on `GradedResult` or the branch citing H.2.f |
| `apps/api/src/checks/checks.service.spec.ts`, `reviews/reviews.service.spec.ts`, `practice/practice.service.spec.ts`, `assessments/assessments.service.spec.ts` | New cases only (section 5.2). No existing case edited |
| `apps/api/src/testing/http-app.ts` (**new**) | The small shared HTTP harness (section 5.3) |
| `apps/api/src/answer-limits.integration.spec.ts` (**new**) | HTTP cases H1 to H8 (section 5.3) |
| `apps/api/tsconfig.build.json` | Add `"src/testing"` to `exclude`. The new harness imports `@nestjs/testing` and `supertest` (dev dependencies), and no app code imports from `src/testing` today (checked). Spec-only helpers then stay out of `dist` |

- **Not touched:** every PR #107 file (the Lead's list), `packages/types`, `schema.prisma`, `app.integration.spec.ts` and all of `apps/mobile`.
- **Contracts:** no DTO, route or shared type changes. The only new wire behaviour is two kinds of 400 on checks and reviews and one on practice: P1 and P5.
- **New dependencies:** none.

---

# 3. Data

- **No schema, migration, shared-type or live-data change.**
- **Rows written differently from now on:**
  - an `AssessmentAttempt.results` answer is clean and at most 1,000 code points;
  - a `pending` answer is clean.

  Both are ordinary values of the existing jsonb column.
- **Existing rows are not touched or read differently.** A decided attempt replays as stored (`storedResult`). The edge case of an open attempt's `pending` is in 1.4.
- **Rollback:** revert the PR. Old code reads every row written meanwhile. Truncated answers are not restorable, and the brief says that isn't needed (H.2.f "How to reverse").
- **Database proof:** only the Tester's real-API runs on `test-open-check-followup` (section 6). The test learners are its own; nothing touches the default branch.

---

# 4. Promise map

| Promise | Implementation | Proved by |
|---|---|---|
| **P1** Single answer over 1,000 is refused with the limit, the answer isn't echoed, nothing is graded or counted | `singleAnswer` first in the three services (1.3), the message (1.4) | U5, U6; C1, R1, PR1; H1, H2; Tester T-P1 |
| **P2** One over-limit chapter-test answer is wrong, not graded; the rest is graded and decided; result and stored attempt hold ≤ 1,000 | `testAnswer` + `tooLong` branch (1.3) | U4, U7; A1 to A4, A6; H4; Tester T-P2 |
| **P3** Control characters and broken surrogates are ignored; a chapter test with them is decided | `answerText` first on every surface (1.1); its output is always jsonb-safe and kuromoji-safe (spikes 2 and 3) | U1 to U3, U8, U9; C3, R2, A5, A7; H3, H5; Tester T-P3 |
| **P4** Every answer ≤ 1,000 is graded exactly as before, including exactly 1,000 and lesson 120's kana and rōmaji | The rule is a no-op for clean text ≤ 1,000 apart from trimming. Exactly 1,000 passes, the limit is strict `>`, and it is measured after cleaning | Existing suites unchanged and green; U5; C2, C4, R3; H6; Tester T-P4 |
| **P5** A non-text answer on checks or reviews gets 400 "must be text"; a missing answer is blank | `isCheckAnswerBody` and `isReviewAnswerBody` (1.4) | H7; Tester T-P5 |
| **P6** Nothing in an answer causes a 500 on the five surfaces | 1.1 removes the only two code points that crash the matcher (spike 2) and the only ones jsonb refuses (spike 3). 1.2 and 1.3 keep every run under the overflow (spike 1). 1.4 removes the non-string crash | H8 (fuzz); Tester T-P6 (fuzz on the real API, and the code-point sweep re-run) |

---

# 5. Test plan

## 5.1 Unit: `common/answer-text.spec.ts` (new, pure)

- **U1** Each dropped control (U+0000, 0001, 0008, 000E, 001F, 007F, 0080, 0084, 0086, 009F) is removed. Tab, LF, VT, FF, CR and NEL are kept.
- **U2** A lone high surrogate and a lone low surrogate are removed, at the start, middle and end. A valid pair (😀) is kept. `"\ud83d\u0000\ude00"` becomes `"😀"` (the pair rejoins).
- **U3** Property, seeded (`mulberry32` from `testing/random.ts`, so no new dependency). On 2,000 random strings of random UTF-16 units, weighted toward controls and surrogates:
  - the output `isWellFormed()`;
  - it contains no dropped code point;
  - it equals the input with exactly those removed, then trimmed.
- **U4** Cutting: `testAnswer('😀'.repeat(1001))` gives 1,000 code points, 2,000 units, and is well-formed. It is never cut between the halves of a pair.
- **U5** Boundaries for `exceedsAnswerLimit` and `singleAnswer`:
  - `'a'×1000` is accepted;
  - `'a'×1001` is refused;
  - `'😀'×1000` is accepted (2,000 units);
  - `'😀'×1001` is refused;
  - `'  ' + 'a'×1000 + '\n'` is accepted;
  - `'a'×1000 + '\u0000'×50` is accepted;
  - `'\ud800'×5000 + 'a'×10` is accepted, as `'a'×10`.
- **U6** `singleAnswer` throws `BadRequestException`. Its `message` equals `ANSWER_TOO_LONG`, contains `1,000`, and doesn't contain a marker placed in the answer.
- **U7** `testAnswer` on `'x'×6000` gives `tooLong: true` and 1,000 `x`. On 1,000 it gives `tooLong: false` and the same text.
- **U8** Untouched: U+200B, U+FEFF, U+FFFF, 「ねこ」 and `é` come back exactly as given.
- **U9** Only controls (`'\u0000\u0001'`) give `''`, a blank answer.

## 5.2 Unit: existing service specs (new cases only)

**`checks.service.spec.ts`**
- **C1** 1,001 code points on an open check gives `BadRequestException(ANSWER_TOO_LONG)`. `check.findUnique`, `gradeOpen`, `recordCheckResult` and `seedInferred` are never called.
- **C2** Exactly 1,000 code points (and the same with 50 NULs and edge spaces added) on an open check: `gradeOpen` is called once with exactly the 1,000-code-point text.
- **C3** In the existing real-`WritingEvalService` block (kuromoji loaded, about line 418), a closed TYPED check whose answer is ねこ, answered `ねこ\u0000` or `\ud800neko`, gives `correct: true`. **On `main` this throws `TypeError`**, so the case is red before the fix.
- **C4** In the same block, `'a'×1000` on a closed TYPED check gives `correct: false` with no throw.

**`reviews.service.spec.ts`**
- **R1** 1,001 gives the 400 shape. No `item.findUnique`, no `recall` call, no mastery write and no `streak.record`.
- **R2** `dog\u0000\u0007` on a meaning item whose meaning is `dog` gives correct, with the grader never called (P3's own example).
- **R3** 1,000 code points on a meaning paraphrase: the grader is called with that text.

**`practice.service.spec.ts`**
- **PR1** 1,001 gives the 400. No session lookup, no `practiceAttempt.createMany`, no FSRS write and no streak.
- **PR2** A NUL inside a listed meaning gives correct and `counted: true`.

**`assessments.service.spec.ts`**, in a new `describe('answers over the limit, and invisible characters (H.2.f)')`:
- **A1** 19 right plus one meaning answer of `'x'×1001`: decided. That item is `correct: false, scored: true`, and `gradeOpen` isn't called for it. Stored and returned `answer` are 1,000 code points.
- **A2** An over-limit answer to a **reading** question: the `WritingEvalService.exactMatch` spy and the grader are never called for it.
- **A3** **Wrong, not ungraded**, where the difference changes the verdict. 12 right, 4 wrong, 1 over-limit, 3 ungraded (grader fallback, unscored) out of 20 gives **FAILED** (201): (12 + 3) / 20 = 75%. If the over-limit answer were counted ungraded, (12 + 4) / 20 = 80% would be UNDECIDED (503). This is the case that pins "scored-wrong, so I.4.d.b can still decide".
- **A4** Over-limit answers of about 3,600 and about 6,000 code points in the same test: both are wrong and both are stored at 1,000. No throw.
- **A5** **I.4.d.d with cleaning.** Submit 1 is undecided, and a paraphrase sent as `in my own words\u0000` is kept in `pending` as `in my own words`, with no NUL in the saved JSON. Submit 2 with the identical raw body **reuses** it, with `gradeOpen` not called for it. Submit 3, on a fresh attempt, sends it without the NUL after an undecided submit with it, and also reuses it.
- **A6** An over-limit answer is never in `pending`, even on an undecided submit.
- **A7** A lone surrogate in a meaning answer: the grader receives the text without it, and the stored `answer` `isWellFormed()`.
- **A8** An over-limit answer to an **unaskable** item is stored cut to 1,000 (`asked: false` as today).

## 5.3 HTTP: new harness and new spec

**`apps/api/src/testing/http-app.ts`** (new, about 150 lines, shared). The existing harness lives only inside `app.integration.spec.ts`, which is a #107 file, so it gets neither imported nor edited.
- **`bootHttpApp({ prisma, llm, overrides })`**
  - `Test.createTestingModule({ imports: [AppModule] })` with `PrismaService` and `LLM_CLIENT` overridden;
  - `StreakService` and `CurriculumService` are replaced by small stubs. Streak is a `record` jest.fn, so H1 can assert "not counted". Curriculum is a fixed one-chapter state with `assessment: true`;
  - returns `{ app, as(user) }` (supertest `post`/`get`), plus `close()`.
- **`memoryPrisma({ items, checks, lessonItems })`**, an in-memory fake covering only what the four answer routes touch:
  - `check.findUnique`; `item.findUnique` and `findMany`; `lessonItem.findMany`;
  - `itemMasteryState`: `findUnique`, `findFirst`, `findMany`, `upsert`, `createMany`;
  - `user`: `upsert`, `findUnique`, `updateMany`;
  - `practiceSession`: `create`, `findUnique`; `practiceAttempt.createMany`;
  - `assessmentAttempt`: `create`, `findUnique`, `updateMany`;
  - `userChapterMark.upsert`; `userLessonSkip.createMany`; `$transaction`.
  - `seedPracticeSession(...)` and `snapshot()`: all written rows as JSON, for "nothing written" assertions.
- **Postgres's text rule.** Every write walks its `data` and rejects, as Postgres does (spike 3), any string that contains U+0000 or isn't well-formed. The error names 22P05 or 22P02. A regression that stores a raw answer then shows up as a 500 in this spec, not only on a real database.
- **After #107.** Learners are seeded as user rows with `ageAnswer: 'ADULT'`. On `main` that field is ignored. Once #107 merges, its global `AgeGuard` reads `user.findUnique({ select: { ageAnswer } })`, and the fake returns the seeded row. So the spec passes on either side of #107 without importing `AgeGateService`, which doesn't exist on `main`.

**`apps/api/src/answer-limits.integration.spec.ts`** (new). The fixtures:
- a kana item;
- a vocab item `ja:vocab:いぬ` with meaning `dog`;
- a kanji item `ja:kanji:山` with on サン and kun やま;
- a closed TYPED check whose answer is いぬ, an open check (no `answer`, with an exemplar) and a MULTIPLE_CHOICE check;
- an enabled `LlmClient` whose `parseJson` is a jest.fn that answers `Good`.

The cases:
- **H1 (P1)** On checks (open and TYPED), reviews (meaning and kanji reading) and practice: `'a'×1001` gives **400** with `message === ANSWER_TOO_LONG`, and the body doesn't contain the answer. `parseJson` is called 0 times, `streak.record` 0 times, and `snapshot()` is unchanged.
- **H2 (P1, P4)** The same routes with `'a'×1000` and `'😀'×1000` give **201** with a normal verdict. This is the overflow margin inside a real Nest request stack.
- **H3 (P3)**
  - `やま\u0000` on the kanji review, and `いぬ\u0000` and `\ud800inu` on the TYPED check, give 201 `correct: true`;
  - `dog\u0000\u0001\u007f` on the vocab review gives 201 `correct: true`, with `parseJson` not called.
- **H4 (P2)** A chapter test (start over HTTP) with one meaning answer of `'x'×6000`, one reading answer of `'a'×3600` and the rest right: 201 decided. Both items are `correct: false, scored: true`. `parseJson` is not called for either. Every stored and returned `answer` is ≤ 1,000 code points.
- **H5 (P3)** A chapter test with a NUL in one paraphrase and a lone low surrogate in another: 201 decided. This is the fake's 22P05/22P02 rule; on `main` it is a 500.
- **H6 (P4)** A representative self-introduction on the open check: 80 kana characters, and its rōmaji form (about 145 characters). Any text of those lengths will do. The live lesson 120 text is the Tester's (T-P4), because published lessons are gitignored. Both give 201, and `parseJson` receives exactly the sent text.
- **H7 (P5)**
  - `5`, `true`, `["dog"]` and `{}` as `answer` on checks and on reviews give **400**, with the "Body must be" message;
  - an array body gives 400;
  - `{}` and `{ "answer": null }` give 201, graded as blank.
- **H8 (P6)** A fuzz table, every value on all five surfaces, gives a status below 500 and no hang. The five are a lesson check, a review, practice, a skip-test answer, and an exit-test answer (flip the curriculum stub's lessons-done set). The values:
  - `''`, `' '`;
  - each length 999, 1,000, 1,001, 3,600 and 6,000 of `a`, `ka`, `あ`, `😀`, `é`;
  - `'\u0000'×5000`, `'\ud800'×5000`, `'\udc00'`, `'𐀀'` (a valid pair);
  - every dropped control alone;
  - mixes of the above;
  - one answer just under the 100 KB body cap.

  Plus one body **over** the cap, which expects **413** (body-parser's own status, passed through by Nest). If Nest returns another non-500 4xx, the Developer pins what it returns and records it in `dev.md`. A 500 is a finding.

## 5.4 What red looks like on `main`

Run the new specs against `main`'s source, with the new files copied onto a `main` checkout and the code changes left out:
- U5, U6 and the rest of `answer-text.spec` don't compile (no module). That is expected.
- C3, H3 and H5 fail on the crashes; H1 and H7 get 201s and 500s; H4 gets a 500.

This is the Developer's before-and-after evidence for `dev.md`.

---

# 6. What the Tester compares against `main`

Use the `chapter-test-retry/test.md` 1.1 recipe:
- two builds, `main` (merge base) and the PR head, each with `dist` built from source;
- the database is only `test-open-check-followup` (`br-winter-poetry-baq6sbs4`): direct URL, env-only, and a host-refusing preload;
- a fake Gemini at `fetch` that counts calls and records a hash of each request's learner text in its own file;
- dev-stub auth, and fresh learners `tst-al-*`.

Kanji reading questions sit in chapter 11 onward (`ch11-l04`). Reach them by skip-tests with the grader off, or by direct mark writes to the Tester's own learners, as R6's run did for `q4`.

| Case | `main` (expected) | PR |
|---|---|---|
| **T-P1** `'a'×1001` on lesson 120's open check, a typed reading check, a review (meaning and kanji reading) and practice | Open check and meaning: 201, grader +1. Reading: 201 (short of the crash) | **400** `ANSWER_TOO_LONG`, grader +0. Mastery, `ItemMasteryState`, `StudyDay` and `PracticeAttempt` md5s unchanged |
| `'a'×3600` on the same routes | **500** on every reading path (wanakana) | 400 |
| `'a'×1000` on the same routes | 201 | 201, the same verdict as `main` |
| **T-P2** A chapter test (and a skip-test) with one meaning answer of 6,000, others right | 201, grader +1 for it, 6,000 stored | 201 decided, that item wrong, grader +0 for it. SQL: max `length(answer)` in `results->'items'` ≤ 1,000 |
| The same with one **reading** answer of 3,600 | **500** | 201 decided |
| A3's shape on the real API, grader **off**: 12 listed meanings, 4 wrong, 1 over-limit, 3 paraphrases (ungraded) | n/a (the over-limit answer goes to the grader on `main`) | 201 FAILED, not 503 |
| **T-P3** `やま` + NUL on a kanji reading review; `いぬ` + NUL on a typed check | **500** (kuromoji) | 201, right |
| `dog` + NUL + `\u0001` + `\u007f` on a review of a vocab item meaning "dog" | 201, right: a listed meaning ignores non-letters, **so this case doesn't separate the builds** | 201, right |
| A chapter test with a NUL in one paraphrase (R6) | **500** after every grader call | 201 decided, with grader calls only for real paraphrases |
| A chapter test with a lone high, then a lone low, surrogate in a paraphrase | **500** (save refused) | 201 decided, stored text well-formed |
| A lone high surrogate on a reading review | **500** | 201 |
| **T-P4** The lesson 120 self-introduction, kana and rōmaji, on the open check | 201 | 201. The fake's hash of the learner text is identical to `main`'s |
| **T-P5** `5`, `true`, `["dog"]`, `{}` on checks and reviews | **500** | **400** "Body must be …" |
| No `answer`; `answer: null` | 201 blank, wrong | The same |
| **T-P6** H8's fuzz list on all five surfaces | Not needed (known 500s) | **No 500 and no hang.** API logs contain no answer text (grep a marker) |

**Also re-run these:**
- `pnpm typecheck && pnpm lint && pnpm test` and `pnpm build`.
- The section 0 code-point sweep, against the PR's `answerText` followed by `typedAnswersMatch` (one-off script, not committed). It should give 0 throwing code points.
- **A trial merge** of #107's head (`4c75871`) onto the PR head in a scratch worktree, then run `answer-limits.integration.spec.ts` there. It should be green, which proves the `ageAnswer: 'ADULT'` seeding (risk 7.4).

**Mutations, each red as stated:**

| Mutation | Red |
|---|---|
| M1: remove `testAnswer` from `submit` (back to `.trim()`) | A1 to A8, H4, H5 |
| M2: count `text.length` (UTF-16 units) instead of code points | U5 (`'😀'×1000`), H2 |
| M3: check the limit before cleaning | U5 (`+ '\u0000'×50`) |
| M4: score the `tooLong` branch `scored: false` | A3 |
| M5: compare `keptVerdict` on the raw (uncleaned) answer | A5 |
| M6: cut with `.slice(0, 1000)` | U4 |
| M7: drop the two controller guards | H7 |
| M8: drop lone surrogates before controls | U2 (`\ud83d\u0000\ude00`), U3 |

---

# 7. Risks

1. **A real answer refused.**
   - No live check expects more than 80 characters (brief, all 874 checks), and the limit sits 12 times above that.
   - **Shows as:** a 400 on `/checks` in API logs from a real learner. The lesson screen would show the misleading "Couldn't reach the grader" until the mobile unit. That gap is accepted in the brief.
2. **The overflow inside a deeper stack than measured.**
   - The worst case is 1,000 against 3,750 at the default stack, and against 1,797 at half the stack (spike 1). H2 runs 1,000 inside a real Nest request.
   - **Shows as:** a `RangeError` 500 at or under 1,000 in H2 or in the Tester's runs.
3. **A crash input outside the sweep.**
   - The BMP sweep is exhaustive for one code point in context, and astral code points were sampled.
   - Multi-code-point sequences are covered only by the fuzz and by U3.
   - **Shows as:** a non-`RangeError` 500 on a reading path in H8 or T-P6.
4. **Merge order with PR #107.**
   - #107 adds a global age guard. The new spec's learners are seeded `ageAnswer: 'ADULT'`, so it passes on either side, and the Tester checks that with a trial merge.
   - Neither PR edits the other's files, so there are no conflicts.
   - **Shows as:** 403s in the new spec after #107 merges.
5. **The `pending` comparison across deploy.** At most one extra grader call per hand-built answer with a dropped control, for an hour (1.4).
6. **Edge whitespace no longer reaches the grader on an open lesson check** (section 8). The grader sees the same visible answer.
   - **Shows as:** nothing a learner can see. The T-P4 hash comparison covers the realistic case.
7. **NUL in a URL id** (`/reviews/%00/answer`, `/checks/%00/answer`): probably a 500 at the database (Postgres text refuses NUL). It isn't an answer, so it is out of this brief. **Logged for the PM's backlog** (section 9).
8. **Nest's response to an over-cap body.** Expected 413 by reading Nest's `BaseExceptionFilter`, which passes an http-errors status through. H8 pins it.

---

# 8. Notes for the PM (no promise changes; the Lead relays)

- **"Every emoji counts as one."** It does for a single-code-point emoji. A flag, a skin tone or a family emoji counts as its code points (2 to 7). Counting graphemes instead would let one "character" carry unbounded combining marks back into the matcher and the grader (1.2). No real answer is affected.
- **"Tab and line breaks are not included"** is implemented as Unicode's whitespace controls: tab, LF, VT, FF, CR and NEL are kept, and every other control character is dropped.
- **The brief understated the NUL problem.** NUL, and a lone high surrogate, crash the tokenizer on every typed-reading path (lesson typed checks, and kanji reading questions in reviews, practice and chapter tests), not only the chapter-test save (spike 2). The plan fixes both. **P3's evidence row:** "dog + NUL marked right" on a review of a vocab item already passes on `main`. The Tester separates the builds with reading questions and chapter tests (section 6).
- **An open lesson check now sends the grader the answer trimmed**, as reviews, practice and chapter tests already do. This applies brief 3.1's "spaces at either end don't count" on every surface, and it stops paying for padding.
- **For the later mobile unit:** React Native's `maxLength` counts UTF-16 units, so a 1,000 limit in the app is never looser than the server's code-point limit. The app can never send an answer that passes its box but is refused by the server.

# 9. Out of scope (new backlog items for the PM)

- **NUL or a lone surrogate in a URL id or `itemId` field.** It probably gives a 500 at the database lookup on `/reviews/:itemId`, `/checks/:id` and `/assessments/:id/submit`. Practice's body `itemId` is safe: it is checked against the session first. Low: hand-built requests only. Fix with one id guard.
- Everything in the brief's section 5.

---

# 10. Tasks (one Developer pass, in order)

1. **`common/answer-text.ts` + `answer-text.spec.ts`** (U1 to U9). The message text is exactly as in 1.4.
2. **Controllers:** `isCheckAnswerBody` and `isReviewAnswerBody`, the two 400s, and `@Body() body: unknown`.
3. **Services:** `singleAnswer` as the first statement in `ChecksService.grade`, `ReviewsService.grade` and `PracticeService.answer`. Add C1 to C4, R1 to R3 and PR1 to PR2. C3 must be red on `main` first: record that in `dev.md`.
4. **`AssessmentsService.submit`:** `testAnswer` and the `tooLong` branch, exactly as in 1.3. Add A1 to A8.
5. **`testing/http-app.ts` + `answer-limits.integration.spec.ts`** (H1 to H8), and the `tsconfig.build.json` exclude. Check that `pnpm build` passes and that `node dist/main.js` boots.
6. **Verify:** `pnpm typecheck && pnpm lint && pnpm test`, `pnpm build`, `/code-review high`, the section 5.4 red-on-`main` evidence, and the trial merge with `4c75871` (risk 4).
7. **Write `dev.md`.**
