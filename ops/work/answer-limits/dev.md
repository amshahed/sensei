# Dev: answer-limits (H.2.f, H.2.g)

Written by the Developer, 2026-12-03. Plan: `tech.md` (H.2.g), section 10, done in order. Branch `feat/answer-limits` in `.claude/worktrees/answer-limits`, from `main` at `52cd6e9`.

PR: [#128](https://github.com/amshahed/sensei/pull/128), head `0f4e13f`. Not merged.

---

# 1. What changed

| Commit | What |
|---|---|
| `f58d05d` | `common/answer-text.ts` (new): `ANSWER_MAX_CHARS`, `ANSWER_TOO_LONG`, `answerText`, `exceedsAnswerLimit`, `testAnswer`, `singleAnswer`. `answer-text.spec.ts`: U1 to U9 |
| `bf86dfc` | `isCheckAnswerBody`, `isReviewAnswerBody` and the two "Body must be" 400s; `@Body() body: unknown` on both routes |
| `d2cb00e` | `singleAnswer` first in `ChecksService.grade`, `ReviewsService.grade`, `PracticeService.answer`. C1 to C4, R1 to R3, PR1, PR2 |
| `fb5a08f` | `AssessmentsService.submit`: `testAnswer` and the `tooLong` branch, exactly as 1.3. A1 to A8 |
| `4612f68` | `testing/http-app.ts` (new harness), `answer-limits.integration.spec.ts` (H1 to H8), `"src/testing"` excluded in `tsconfig.build.json` |
| `0f4e13f` | Review nit: `ANSWER_TOO_LONG` is built from `ANSWER_MAX_CHARS`. The text is unchanged, and a test pins it word for word |

- **No #107 file touched**, and nothing in `packages/types`, `schema.prisma`, `app.integration.spec.ts` or `apps/mobile`. No new dependency, no data change.
- In each service the parameter is renamed `rawAnswer` and the first line is `const answer = singleAnswer(rawAnswer)`, so the rest of each method is byte-for-byte as before.

# 2. Deviations from tech.md (all small; no design change)

1. **The control-character pattern** is `/(?![\t\n\v\f\r\u0085])\p{Cc}/gu`, not a list of literal ranges. It is the same set (Cc minus tab, LF, VT, FF, CR, NEL). A literal-range regex needs an `eslint-disable no-control-regex`; this doesn't. U1 checks each listed code point, and U3 checks 2,000 random strings against an independent unit-by-unit reference of the plan's ranges.
2. **U8 tests U+FEFF inside text** (`ね﻿こ`). JS `trim()` removes U+FEFF at either end, as every surface's trim already did before this change; cleaning itself leaves it alone.
3. **A2's spy** is on `RecallGraderService.prototype.grade`, not on `WritingEvalService.exactMatch`. The spec's `WritingEvalService` is an inline `useValue` that can't be spied without rebuilding the module. In `submit` every matcher call goes through `recall.grade`, so "never called for that item" is the same proof. A2 checks the 19 calls it does get are all the other answers.
4. **A1 to A8 live in their own describe inside `describe('submit')`**, with small local helpers (`openAttempt`, `storedAnswer`, `pendingOf`). The outage block's helpers are scoped to that block.
5. **A6 is stricter than written.** With the grader mock first used, M1 left A6 green (the long answer went to the fallback, which is never kept). A6 now has the AI judge it, so without the `tooLong` branch it would be kept. M1 then reds all eight.
6. **Harness shape.** `memoryPrisma({ items, checks, lessonItemIds })` builds the one chapter's lesson rows itself. `bootHttpApp({ db, llm })` has no `overrides` (nothing needed it) and returns `{ app, streak, lessonsDone, as, close }`. Beyond the plan's `seedPracticeSession` and `snapshot`, it has `seedUser` (called by `as()`, which seeds an `ageAnswer: 'ADULT'` row) and `attempt(id)` to read stored results.
7. **H1 and H2 cover six routes**: the open and typed checks, a meaning and a kanji reading review, and a meaning and a kanji reading practice item.
8. **H7 adds two cases**: a multiple-choice check alongside the typed one, and **no body at all** (see 4.2).
9. **H8**: in a chapter test the fuzz value goes into both the reading answer (山) and the meaning answer (いぬ), except the near-cap value, which goes into one (two copies are over the cap). The over-cap body is **413**, as the plan expected: `{"statusCode":413,"message":"request entity too large"}`.
10. **The section 5.4 red run** copied `answer-text.ts` itself onto `main` along with the tests, so the service and HTTP specs compile. Without it every spec that imports `ANSWER_TOO_LONG` fails to compile and nothing runs. The services, controllers and `tsconfig.build.json` stayed as on `main`.

# 3. Verification

| Check | Result |
|---|---|
| `pnpm typecheck && pnpm lint && pnpm test` | Green on `4612f68`, and again on `0f4e13f`. API **70 suites, 1,873 tests** (`main`: 68 and 1,765; +108: 40 unit, 49 HTTP, 6 checks, 3 reviews, 2 practice, 8 assessments). Mobile typecheck green |
| `pnpm build` | Green. `dist` has no `testing/`, and has `common/answer-text.js` |
| `node dist/src/main.js` | Boots ("listening") with no database configured. curl: 1,005 characters on `/checks/any/answer` and `/reviews/any/answer` give 400 `ANSWER_TOO_LONG`; `{"answer":5}` and no body give 400 "Body must be". Stopped after |
| Section 5.4 red on `main` | 48 of the new tests fail on `main`'s code (section 4) |
| Trial merge with #107 (`4c75871`) | Clean merge. Merged tree: typecheck green, `answer-limits.integration.spec.ts` 49 of 49, full API suite 73 suites, 1,896 tests green. With `seedUser` disabled, 42 of 49 fail with 403, so the adult seeding is what carries it (risk 4). Throwaway worktree removed |
| Mutations | M1 (back to `.trim()`): A1 to A8 red. M4 (`scored: false`): A1 to A4 red, A3 included. M5 (raw answer in `keptVerdict`): A5 red. M6 (`.slice(0, 1000)`): U4 red. M8 (surrogates before controls): U2 and U3 red. M2, M3, M7: see section 6 |
| `/code-review high` | No blocking finding (it ran the specs: 321 green). Four nits: one fixed, three answered below (section 8) |

# 4. Before and after (evidence)

## 4.1 C3 on `main`'s service code

Both C3 cases throw in kuromoji, as spike 2 found:
- `ねこ\u0000`: `TypeError: Cannot read properties of undefined (reading 'length')` at `ViterbiBuilder.build` (`ViterbiBuilder.js:53`).
- `\ud800neko`: `TypeError: Cannot read properties of null (reading 'length')` at `DoubleArray.commonPrefixSearch` (`doublearray.js:559`).

## 4.2 The same requests on `main` and on the branch

Run through the new harness (real AppModule, real kuromoji and wanakana, the fake that refuses what Postgres refuses) with a grader that answers Good.

| Request | `main` | Branch |
|---|---|---|
| Open check, `'a'×1001` | 201, grader +1 | **400** `ANSWER_TOO_LONG`, grader +0 |
| Typed check, `'a'×1001` | 201 wrong | **400** |
| Typed check, kanji review, kanji practice: `'a'×3600` | **500** (wanakana) | **400** |
| Meaning review, `'a'×1001` | 201, grader +1 | **400**, grader +0 |
| Typed check, `'a'×1000` | 201 wrong | 201 wrong |
| Typed check, `いぬ` + NUL; `\ud800inu` | **500** (kuromoji) | 201 right |
| Kanji review, `やま` + NUL | **500** | 201 right |
| Meaning review, `dog` + NUL, U+0001, DEL | 201 right | 201 right (doesn't separate the builds, as tech.md says) |
| Chapter test, NUL, a lone high or a lone low surrogate in a paraphrase | **500**, after grader +1 | 201 decided, grader +1 |
| Chapter test, meaning answer `'x'×6000` | 201, grader +1, 6,000 stored | 201 decided, that item wrong, grader +0 |
| Chapter test, reading answer `'a'×3600` | **500** | 201 decided, that item wrong |
| Check or review, `answer` 5, `true`, `["dog"]`, `{}` | **500** | **400** "Body must be …" |
| Typed check, an array body | 201 (blank, wrong) | **400** |
| Typed check, `{}` or `{"answer":null}` | 201 blank, wrong | The same |
| Check or review, **no body at all** | **500** | **400** "Body must be …" |

Inside a Nest request on this machine, wanakana already overflows at 3,600 `a`s, below spike 1's 3,750 in a bare process. 1,000 stays well clear (H2 runs it on every route).

# 5. For the Tester

- **No body at all was a 500 on `main`** for `/checks/:id/answer` and `/reviews/:itemId/answer`. Express 5 leaves `req.body` undefined when nothing is sent, and `body.answer` threw. It is now the P5 400. Practice and chapter tests already gave 400 there. A body of `{}` is still a blank answer, as P5 says.
- **An array body on checks and reviews** was a 201 blank answer on `main`; it is now 400, as tech.md 1.4 lists.
- **An open lesson check's grader input is now trimmed** (tech.md section 8). T-P4's hash comparison covers it.
- **NEL (U+0085) is kept, as planned, but JS `trim()` doesn't strip it at the ends.** It crashes nothing (the fuzz has `'ka\u0085'×400`), so an answer of only NELs is a non-blank answer that is graded wrong.
- **The 413 is logged by Nest** as `ERROR [ExceptionsHandler] PayloadTooLargeError: request entity too large` with a stack and no body text. T-P6's log grep should find no marker there.
- **Lesson 120's real text** was not available (published lessons are gitignored). H6 uses an 80-character kana self-introduction and its 136-character rōmaji. T-P4 should use the live text.
- `dist` builds to `dist/src/main.js`, on `main` too (section 7).

# 6. Not done, or done differently

- **Every mutation in tech.md section 6 was run**, each in a throwaway worktree or restored at once, and each is red as the plan states:
  - M2 (count UTF-16 units): U5 `'😀'×1000` and H2 `'😀'×1000`;
  - M3 (limit before cleaning): U5's three cleaned cases (edge spaces, 50 NULs, 5,000 lone surrogates);
  - M7 (no controller guards): 18 HTTP cases, H7's;
  - M1, M4, M5, M6 and M8 as in section 3.
- **The Tester's real-API runs** (section 6 of tech.md, on `test-open-check-followup`) are not done here. I touched no database of any kind.
- **The code-point sweep re-run** (section 6, "Also re-run") is the Tester's. U3 and H8 cover it in the suite, not exhaustively.

# 7. Outside the plan (for the PM)

- **`start:prod` points at `dist/main`, but the build writes `dist/src/main.js`** (on `main` as well: `prisma/seed.ts` is in the compile, so the output root is `apps/api`). `pnpm start:prod` would fail. Not touched here; it matters before any deploy (Railway, Blocker list).
- The URL-id guard (tech.md section 9) is already on the backlog.

# 8. Code review (`/code-review high`)

No correctness bug. Four nits:

1. **NEL (U+0085) is kept, but JS `trim()` and `\s` don't treat it as whitespace**, so `dog\u0085` misses the listed meaning and goes to the grader, and an answer of only NEL isn't blank. **True, and not changed.** tech.md 1.1 keeps NEL on purpose, as one of the brief's "line breaks", and its behaviour is exactly as on `main`: no crash, no regression, and no keyboard types it. Its reason ("today's trimming and space-collapsing already handle them") is wrong for NEL alone. Dropping NEL, or turning it into a space before trimming, would change the H.2.g 1.1 rule, so **it is the Tech Lead's call**, not mine. It is a one-line change if wanted.
2. **The message wrote `1,000` separately from the constant.** Fixed in `0f4e13f`. The text is unchanged.
3. **`guessed` isn't validated, but the message names it as a boolean.** Not changed. tech.md 1.4 rules this out of scope: only `true` counts, as before, and a non-boolean `guessed` isn't a crash. The message describes the contract the app follows.
4. **P5 says "an answer must be text", but the 400 says `Body must be { "answer"?: string, … }`.** Not changed. tech.md 1.4 fixes this text, in the style the practice and chapter-test refusals already use, and it says the answer is a string. The app never shows a server message today (`ApiError` carries the status only), so the learner-facing wording is the later mobile unit's. **Tester:** P5's evidence row asks for "a 400 with a message", and this is that message.
