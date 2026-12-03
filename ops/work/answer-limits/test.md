# Test: no answer crashes Sensei

Unit `answer-limits` (H.2.f, H.2.g). Tester, 2026-12-03. PR **#128**, branch `feat/answer-limits`.

# Verdict: PASS on `0f4e13f`

Exact commit: `0f4e13f288aa440083136ac956ebaba3948c35b2`. A new commit voids this verdict.

- Every promise, P1 to P6, holds on the real API and the throwaway database, on the PR build.
- Each crash case was sent to a `main` build too: same request, same database, same fake grader. `main` gives a 500 (or stays stuck open) where the PR build gives a 400 or a decided result.
- P4 used lesson 120's real self-introduction from the branch's lesson rows. The grader got byte-identical input from both builds, kana and rōmaji.
- P6 fuzz: 221 values on all five surfaces, 1,378 single-answer requests and 105 chapter-test submits. No 500, no hang.
- I.4.d.d still holds with cleaned answers: a Retry reuses the kept verdicts whether or not it repeats the NUL, and an over-limit answer is never kept (section 3.2).
- **No blocking finding.**
  - F1 (NEL is never trimmed) is backlog and not a regression: `main` behaves the same.
  - F4 (a misleading comment on the new branch) is backlog, comment only.
  - F2 and F3 are Low and justified in section 4.
  - F5 (a NUL in a URL id) predates this PR and is already on the PM backlog; this run adds evidence to it.
- Section 5 lists corrections to the plan's and the Developer's notes. None is a defect in this PR.

---

# 1. Setup

- **Builds.** Two worktrees, both detached, set up per `ops/PROJECT.md`, each with `dist` built from source (`pnpm --filter api build`):
  - PR: `.claude/worktrees/test-answer-limits` at `0f4e13f`;
  - baseline: `.claude/worktrees/test-al-main` at `0d4480b` (`origin/main`; the only commits after the merge base `52cd6e9` are ops files).
- **Database:** only `test-open-check-followup` (`br-winter-poetry-baq6sbs4`). `list_branches` showed it `default: false`, `primary: false`, and the default as `br-little-cell-bariz1cz`, before any write.
  - The Neon MCP gave the pooler URL. I dropped `-pooler`, and the direct URL went only into the API processes' environment (`env -i`, one launch command per start). It is in no file and no log.
  - My preload refuses to boot unless the host is `ep-small-firefly-bath9jbb.*` and not a pooler. I proved it refuses no URL, another host and the pooler host (exit 97). All instances printed `DB_HOST_OK ep-small-firefly-bath9jbb`.
  - Neither worktree has an `.env`, and I didn't use `apps/api/.env` at all: no real key was needed (next point).
- **Grader: a fake at `fetch`, no real Gemini call.** `GEMINI_API_KEY` was a dummy string, so the real SDK ran and its HTTPS call was answered by my preload.
  - It answers `Good`, or `Again` for `NOPEMARK`, or **HTTP 429** for `FAILMARK` (so that answer comes back ungraded).
  - It counts calls and writes, to its own file, a sha256 of the learner text and of the whole grader prompt. Never the text.
- **Instances:**

  | Port | Build | Grader |
  |---|---|---|
  | 3711 | PR | fake |
  | 3712 | PR | off (empty key) |
  | 3721 | `main` | fake |

- **Auth:** dev stub (`CLERK_SECRET_KEY` and `CLERK_JWT_KEY` empty), learners by `x-dev-user-id`.
- **Driver:** HTTP only. Right answers come from the PR build's own `recallQuestionFor`, `isListedMeaning` and `asksGrader` on the branch's item rows, and the driver refuses any answer that wouldn't route as intended (listed meaning, paraphrase, reading).
- **Content on the branch:** 108 lessons, 874 checks. Lesson 120 is `foundation-ja-ch17-l07`. Its open check `cmwsgmdy5000t9offc0gvukvy` has the 80-character kana exemplar (the only open typed check). Typed check used: `cmwjtrqfp000a9ol6cq22zsk0` (たんじょうび, birthday). Items: 猫 (cat), 山 (やま), and chapters 4 (20 meaning questions), 9 (18 questions, 5 kanji readings).
- **Learners I created** (all on the throwaway branch, left as they are): 34, every id `tst-al-*`.
  - Through the API: `tst-al-s-pr`, `tst-al-s-main`, `tst-al-fz-s`.
  - By SQL (a user row plus `PASSED_ASSESSMENT` marks on chapters 1 to 3, or 1 to 8; lesson completions for exit tests), as R6's run did: `tst-al-c4a-pr`, `-c4a-main`, `-c4n-pr`, `-c4h-pr`, `-c4l-pr`, `-c4x-main`, `-a3-pr`, `-rt1-pr`, `-rt2-pr`, `-rt3-pr`, `-ex-pr`, `-fz4-1` to `-6`, `-c9a-pr`, `-c9a-main`, `-c9n-pr`, `-c9n-main`, `-fz9-1` to `-6`, `-fzx-1` to `-4`.
- All three API processes were stopped at the end.

# 2. Commands

| Command | Result |
|---|---|
| `pnpm typecheck && pnpm lint && pnpm test` on `0f4e13f` | Green. The first run was replayed from turbo's shared worktree cache, so I re-ran with `--force`: **0 cached**, typecheck 4/4, lint 1/1, API **70 suites, 1,873 tests** |
| The same API suite on `main` (`0d4480b`) | 68 suites, 1,765 tests. So +2 suites, +108 tests |
| `pnpm --filter api build`, both builds | Green. PR `dist` has `common/answer-text.js` and no `testing/`. Neither build has `dist/main.js` (section 5) |
| CI on `0f4e13f` (`gh pr checks 128`, `gh run view 47217423661`) | `verify` **success**, run `headSha` = `0f4e13f`. GitHub: `MERGEABLE`, `CLEAN`. Head re-checked at the end: unchanged |
| #107 overlap: `gh pr diff 128 --name-only` vs `gh pr view 107 --json files` | **No file in common** (15 vs 18 files). None of `packages/types`, `schema.prisma`, `app.integration.spec.ts`, `apps/mobile` is in the diff |
| Trial merge of #107's head `4c75871` onto `0f4e13f` (scratch worktree, `--no-commit`, removed after) | Clean (`app.integration.spec.ts` auto-merged). Typecheck green, `answer-limits.integration.spec.ts` **49/49**, full API suite **73 suites, 1,896 tests** |
| Code-point sweep (tech.md section 6): every BMP code point plus 10,817 astral ones (every 97th), alone, as `ね?こ` and as `ka?`, through the PR's `answerText`, then `typedAnswersMatch` with the real kuromoji | **229,059 inputs, 0 throws.** Control without `answerText`: 3,075 throws, exactly U+0000 (3) and the 1,024 high surrogates (3,072), the two classes spike 2 found. Every `answerText` output is well-formed and NUL-free. 1,000 code points of `a`, `n`, `ka`, `kyaー`, `tsu` match in 2 to 25 ms |
| `answerText`, `testAnswer` and `singleAnswer` from the PR's `dist` against my own unit-by-unit reference of H.2.g 1.1 to 1.3 (no regex shared), on 20,000 seeded random strings weighted toward controls, surrogates and 900 to 1,200 units | **0 mismatches** in cleaning, in the cut and in the limit decision |
| `/code-review high` on #128 | No blocking bug: section 4.1 |

# 3. Promises

| Promise | Status | How I checked (real API, throwaway branch) |
|---|---|---|
| **P1** Over 1,000 on a single answer is refused, with the limit, not echoed; nothing graded or counted | **Kept** | 4 shapes × 6 routes (open check, typed check, meaning and kanji reviews, meaning and kanji practice): `'ZQMARK'+'a'×995` (1,001), `'a'×3600`, `'😀'×1001`, `'a'×1001`+50 NULs. **All 24: 400**, message exactly `This answer is too long: an answer can be at most 1,000 characters.`, grader +0, no response contains the answer. SQL before and after: `tst-al-s-pr`'s mastery (2 rows, md5 `9d22…`), StudyDay (`34e2…`), practice attempts (0) and `updatedAt` **identical**. On `main` the same 24 gave 201 with grader +1 on each meaning route, wrote 2 mastery rows, 2 practice attempts and StudyDay credit, and gave 500 on 4 |
| **P2** One over-limit chapter-test answer is wrong without grading; the rest decides; ≤ 1,000 kept | **Kept** | Skip-test ch4, one meaning answer `'x'×6000`, 19 listed: PR **201, 19/20 passed**, that item `correct: false, scored: true`, returned at 1,000, grader +0. `main`: 201 20/20, grader +1 (the 6,000 went to the grader), 6,000 returned. SQL max stored answer: PR **1,000**, `main` 6,000. Skip-test ch9, a kanji reading answer `'a'×3600`: PR 201 17/18, stored 1,000; `main` **500**, and **500 again** at 6,000, attempt left `IN_PROGRESS`. **Exit test** ch4 (`kind: EXIT`) with one 6,000 answer: PR 201 19/20, stored 1,000. **A3 on the real API** (grader off, 12 listed, 4 blank, 1 over-limit, 3 paraphrases): **201 FAILED 12/17, not 503**, marks unchanged |
| **P3** Controls and broken surrogates are ignored; a chapter test with them decides | **Kept** | Single answers, PR vs `main`: `やま`+NUL, `\ud800やま`, `や`+NUL+`ま` on the kanji review and practice: **201 right vs 500**. `たんじょうび`+NUL and `\ud800tanjoubi` on the typed check: 201 right vs 500. `tanjoubi`+BEL: 201 right vs 201 wrong. `\udc00やま`: 201 right vs 201 wrong. `cat`+NUL+U+0001+DEL on a meaning review and practice: 201 right on both, grader +0 (doesn't separate the builds, as tech.md says). Open check `hello`+NUL+` world`: the PR grader got exactly `hello world` (sha match); `\ud83d\u0000\ude00` reached it as `😀`. Chapter tests: one paraphrase with a NUL, a lone high or a lone low surrogate (R6's shape, 5 paraphrases): PR **201 20/20, grader +5** (the 5 real paraphrases), stored well-formed with no NUL. `main`: **500 after grader +5**, each time on the same open attempt (22P05 for NUL, a Prisma error for both surrogates). Ch9 with NUL, high and low surrogates in three kanji readings: PR 201 18/18 right; `main` 500 |
| **P4** ≤ 1,000 graded exactly as before, incl. exactly 1,000 and lesson 120 | **Kept** | Lesson 120's exemplar from the branch, sent as the answer to its open check: kana (80), rōmaji (144), a longer rōmaji introduction (384), and a three-line version. Same verdict on both builds, and the **sha256 of the whole grader prompt is identical** on PR and `main` for each. Exactly 1,000 code points of `a`, `😀` and `ka` on all 6 routes: 201, the same verdict on both builds, identical grader input. `'  '+'a'×1000+NUL×50+'\n'`: 201, grader got 1,000. Typed check `たんじょうび`, `tanjoubi`, `tanjobi`: same verdicts on both. The full existing suite is green |
| **P5** Non-text answer on checks and reviews: 400 "must be text"; missing answer blank | **Kept** (F2, F3) | `5`, `true`, `["dog"]`, `{}` as `answer` on the open check, typed check and both reviews: PR **400** `Body must be { "answer"?: string, "guessed"?: boolean }.` (checks) or `Body must be { "answer"?: string }.` (reviews), grader +0; `main` **500** on all 16. Body `{}` and `{"answer":null}`: 201 blank, wrong, on both. Body `[]`, `["x"]`: PR 400, `main` 201 blank. `text/plain` body: PR 400, `main` 500. **No body at all**: PR 400, `main` 500 (F3). Malformed JSON, `null`, `"cat"`: 400 from the body parser on both |
| **P6** Nothing in an answer causes a 500 on the five surfaces | **Kept** | Section 3.1 |

## 3.1 P6: the fuzz run (PR build, fake grader)

- **The values (221):** `''`, `' '`; 999, 1,000, 1,001, 3,600 and 6,000 code points of each of `a`, `n`, `ka`, `kyaー`, `tsu`, `あ`, `ン`, `😀`, `é`, `e`+U+0301 and full-width `ａ`; `\u0000`×5000, `\ud800`×5000, `\udc00`×5000, a lone high, a lone low, a valid pair; every Cc code point alone and as `ka?ka` (130 values, NEL and the kept whitespace included); and mixes: `'a'×999`+NUL×100+😀, pairs ×1000 and ×1001, a pair split by NUL ×500, `ka`+NEL ×400, ZWSP, BOM ×1001, U+FFFE/U+FFFF, an RLO, LS/PS, 「ねこ」, `e`+5,000 combining marks, family and flag emoji, kanji ×1000, mixed scripts, JSON-, HTML- and SQL-looking text, and a prompt-injection line.
- **Single answers:** every value on all 6 routes: **1,326 requests: 1,092 × 201, 234 × 400, 0 × 500.** Every status matches my own independent count of the cleaned length (201 at ≤ 1,000, 400 above). Slowest 538 ms.
- **Odd bodies** on the 4 check and review routes: `answer` 0, `1e999`, an array nested 20,000 deep, 5,000 strings, duplicate `answer` keys: 400. `__proto__` and `constructor` keys, urlencoded `answer=cat`: 201. Urlencoded `answer[a]=1`: 400. None 500.
- **Near and over the body cap** (4 routes each): `'a'×99000` and `'あ'×33000` (about 99 KB): **400** `ANSWER_TOO_LONG` in 1 to 3 ms. `'\u0000'×16000` (96 KB of JSON): 201, blank, wrong. **Over the cap, `'a'×110000`: `413 {"statusCode":413,"message":"request entity too large"}`.**
- **Chapter tests:** every value went through a **kanji reading** slot in a ch9 **skip-test** (45 submits) and a ch9 **exit test** (45), and through a **meaning** slot in a ch4 skip-test (14). All **201**. Every returned answer is ≤ 1,000 code points, well-formed and NUL-free. Slowest 1.97 s.
  - One ch4 submit got a **413**. My packer measured the body in UTF-16 units, not bytes, so it went over the cap. That was my driver's fault. I re-ran its 15 values with byte packing: 2 submits, both 201.
- **Logs** (both PR instances): the only errors are the 5 `PayloadTooLargeError`s (413s), 19 `GRADING_DEGRADED reason=rate_limited` from my FAILMARK 429s (5+5+5+4, exactly as sent) and 4 `ASSESSMENT_UNDECIDED` warnings. No 500, no `ASSESSMENT_PENDING_SAVE_FAILED`. The marker `ZQMARK`, sent in over-limit, NUL and kept answers, appears in **no** log line.

## 3.2 I.4.d.d: a Retry still reuses kept verdicts with a cleaned answer

PR build, fake grader, ch4 skip-tests. TK*nn* tags the question in the grader's log; `!` is a FAILMARK 429.

| Learner | Submit | Result | Grader calls |
|---|---|---|---|
| `tst-al-rt1-pr` | 1: 15 paraphrases each **+ NUL**, 5 FAILMARK | **503**. SQL: `pending` holds 15 entries, TK00 to TK14, cleaned, no NUL (the jsonb save succeeded, which Postgres refuses with one) | 20 (15 ok, 5 `!`) |
| | 2: **identical** raw body | 503 | **+5, TK15 to 19 `!` only**: the 15 NUL answers reused |
| | 3: FAILMARK dropped, NULs kept | **201 20/20** | +5, TK15 to 19 |
| `tst-al-rt2-pr` | 1: as rt1 | 503, `pending` 15 | 20 |
| | 2: the 15 sent **without** the NUL | **201 20/20** | **+5 only**: cleaned-equal answers reused |
| `tst-al-rt3-pr` | 1: 15 + NUL, **one over-limit** (`ZQMARK`+1,200), 4 FAILMARK | 503. `pending` holds 15, TK00 to TK14: **not** the over-limit answer | **19**: the over-limit one never asked |
| | 2: FAILMARK dropped | **201 19/20 passed**, the over-limit item wrong, stored 1,000 | +4 |
| | replay, any body | 201, same | +0 |

Every 201's items have exactly `answer, correct, correctAnswer, itemId, prompt, scored`, as on `main`. No internal field leaks.

# 4. Findings

Severity: Blocking / Low / backlog.

**F1 (backlog). NEL (U+0085) is kept, but nothing trims it, so it isn't treated as the line break the brief means.** `common/answer-text.ts:23` keeps NEL by design (H.2.g 1.1, "tab and line breaks are not included"). JS `trim()` and `\s` don't count U+0085 as whitespace, so `answerText` (`:40`), `normalizeAnswer` and the Japanese matcher leave it in.
- **Scenario 1, a right reading marked wrong:** `tanjoubi`+NEL on the typed check, NEL+`やま` on the kanji review and practice: **201 wrong**. The same answers with a trailing LF are right. Measured on both builds.
- **Scenario 2, an invisible answer reaches the grader:** `{"answer":"\u0085"}` on a meaning review, practice item or open check: 201 with **grader +1** (fuzz, "NEL only" and "ctl U+0085"). A blank answer never reaches the grader. NEL at either end also counts toward the limit, though brief 3.1 says edge spaces don't.
- **Not affected:** a meaning answer with NEL around it. `cat`+NEL is a listed meaning (201 right, grader +0, both builds), because `isListedMeaning` compares letters and digits only. So `dev.md` section 8 nit 1's example (`dog`+NEL "misses the listed meaning and goes to the grader") is wrong. So is the review's (section 4.1). The real cases are reading, kana and multiple-choice answers, and NEL-only answers.
- **Not a regression:** `main` gives exactly the same results in every case above. P4 ("graded exactly as before") holds *because* of this. Nothing crashes, and phone keyboards type LF, not NEL. It needs a hand-built request or an odd paste.
- **Recommendation:** after this merge, the Tech Lead decides H.2.g 1.1's NEL rule. One line in `answerText` (NEL to a space before `trim()`) fixes both scenarios, plus a unit case. Not worth a round now.

**F2 (Low, justified). P5's message is the developer-facing `Body must be { "answer"?: string, … }`, not "an answer must be text".**
- It does say the answer is a string, in the house style practice and chapter tests already use (tech.md 1.4 fixes this text).
- The app never shows a server message (`ApiError` carries the status only), so the learner-facing wording belongs to the later mobile unit.
- I count P5's "tells me an answer must be text" as met for the sender of a hand-built request.

**F3 (Low, justified). A request with no body at all is now a 400, though P5 says "a missing answer is still treated as blank".**
- On `main` it was a 500 (`body.answer` of undefined), so nothing that worked changes.
- `{}` and `{"answer":null}` stay blank (201) on both builds: that is P5's "missing answer".
- The app always sends a JSON object with `Content-Type: application/json` (`apps/mobile/src/api.ts:92`, `:137`, `:156`), so a bodyless request is hand-built only.

**F4 (backlog). A comment says the over-limit answer "is never kept on the attempt", but its first 1,000 characters are stored.** `assessments/assessments.service.ts:275`.
- In I.4.d.d's vocabulary "kept" means a kept verdict in `pending`, and that part is true (`keep: false`; `rt3` above). But the cut text is in `results.items[].answer` once the test is decided, as P2 intends (SQL: 1,000 stored).
- A reader could take the comment to mean nothing is stored. Change it to "never kept as a pending verdict; stored cut to 1,000". Comment only, no behaviour.

**F5 (pre-existing, already on the PM backlog). A NUL in a URL id is a 500.** `reviews/reviews.service.ts:49`, `checks/checks.service.ts:66`.
- `POST /reviews/%00/answer` and `POST /checks/%00/answer` with `{"answer":"dog"}`: **500 on both builds** (Postgres refuses NUL in the id lookup).
- It isn't an answer, so it is outside P6 and this brief. tech.md section 9 and the checkpoint's backlog already list it.
- **New evidence for that backlog item:** a lone surrogate in a URL id is **not** a 500. `POST /reviews/%ED%A0%80/answer` gives **400** `Failed to decode param` on both builds, because a lone surrogate can't be valid percent-encoded UTF-8. So the fix only needs the NUL (control-character) half.

No other finding.

## 4.1 `/code-review high`

Run on PR #128 at `0f4e13f`. **No blocking bug.** It checked the cleaning order, code-point counting, the code-point-safe cut, the over-limit branch (scored wrong, never graded, never in `pending`), the controller guards and the build exclude. It found no CLAUDE.md rule broken. Its four points:

| # | Point | Severity | Disposition |
|---|---|---|---|
| 1 | NEL is kept but never trimmed. Its example: `dog`+NEL on a meaning review is marked wrong via `exactMatch` | nit | **True in general, wrong in its example.** Meaning answers go through `isListedMeaning`, which ignores NEL: `cat`+NEL is right on both builds. I measured the real cases (reading, kana, NEL-only): **F1** |
| 2 | The comment at `assessments.service.ts:275` says the answer is never kept on the attempt | nit | True: **F4** |
| 3 | A NUL in `:itemId` / `:id` / `:sessionId` gives a 500 | pre-existing | Confirmed for NUL, and a lone surrogate gives a 400: **F5**. Already on the backlog |
| 4 | A >1,000 answer on a lesson's open check shows "Couldn't reach the grader" in the app | nit | **Accepted in the brief** (sections 1 and 5). The mobile unit after #107 (`maxLength` 1,000 and the server's reason) is already on the PM backlog. No real answer comes near it: the longest expected is 80 |

# 5. Corrections to the plan and notes (no defect in this PR)

- **`main`'s overflow threshold is route-dependent, and higher than tech.md's table assumed for two routes.** On `main`'s built `dist`, `'a'×3600` and `'a'×3750` gave **201** (no crash) on the typed check and the kanji review, which crash at `'a'×4000`. Kanji **practice** crashed at 3,600 (`RangeError`), as did the chapter test's reading answer. So tech.md's "3,600 is a 500 on every reading path" holds for practice and chapter tests only. The 1,000 limit is far below every threshold, and 1,000 code points of the worst shapes match in under 25 ms.
- **`dist/main.js` doesn't exist on either build** (`nest build` writes `dist/src/main.js`). This confirms `dev.md` section 7. It predates this PR and is already on the PM backlog before any deploy.
- **The 413 is logged by Nest as `ERROR [ExceptionsHandler] PayloadTooLargeError`** with a stack and no body text. That is log noise for a client error, also on `main`. No action in this unit.

# 6. Not verified

- **The real Gemini grader.** I used a fake at `fetch`, so I made no free-tier calls and kept the grader input comparable byte for byte. The PR changes no grading code: only what text reaches it. P4's evidence is that both builds send an identical prompt, which is stronger than comparing two non-deterministic real verdicts.
- **The app.** Out of scope (brief section 5). I read `apps/mobile/src/api.ts` only, to confirm F3's premise.
- **Mutations.** `dev.md` lists M1 to M8 all red. I didn't re-run them: the real-API before-and-after on `main` separates the builds on every promise that the mutations target.
