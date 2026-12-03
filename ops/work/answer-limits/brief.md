# Brief: no answer crashes Sensei

Unit `answer-limits`. Written by the Project Manager, 2026-12-03. From the PM backlog: "Before real learners, bundle the two 500s" (the long writing answer, `22a-outline-gaps/dev.md` N4, and the NUL byte, `chapter-test-retry/test.md` R6). It runs on the server while PR #107 waits for the Mac.

"Answer" in this brief means anything a learner types and sends for grading: a lesson check, a review, a practice item, or a chapter test or skip-test. Placement is multiple choice and is not included.

---

# 1. Problem

Sensei trusts whatever arrives as an answer. Some answers crash it, and an answer of any length goes to the AI grader whole.

**Evidence (checked on `main` at `24fa180`, 2026-12-03)**
- **A long typed answer crashes grading.**
  - The step that turns rōmaji into kana before a reading is compared runs out of stack on long text.
  - Measured in a bare Node process: it fails at **about 3,500 characters** of plain rōmaji (3,515 `a`s) and about 4,700 of `ka`. Inside a request it will fail a little sooner.
  - The backlog's "about 6,000 characters" (unit 22a, N4) was an overestimate. The real threshold is a few pasted paragraphs.
  - Affected: a lesson's typed check, and every reading question in reviews, practice and chapter tests. Each one returns a server error (500).
- **A NUL byte (the invisible character code 0) makes a chapter test undecidable** (`chapter-test-retry/test.md` R6).
  - The database refuses to save text containing it, so the submit fails with a 500 on `main` today.
  - It fails *after* the grader has been asked about every answer that needs it: 20 calls on each submit in R6's test. The test stays open until it expires.
  - A broken half of a two-part character (an unpaired surrogate, in Unicode terms) very probably does the same. The Tester confirms it on `main` first.
- **A lesson check or a review accepts any kind of value as the answer.**
  - `{"answer": 5}` or `{"answer": ["dog"]}` crashes grading with a 500 (read from the code; the Tester confirms on `main`).
  - Practice and chapter tests already refuse these with a 400 and a message.
- **Nothing limits length anywhere.**
  - None of the app's four answer boxes has a limit, so a paste goes through as it is.
  - On the server, a meaning or open answer goes to the grader in full, up to the server's request size cap of about 100 KB. Once billing is on (Blocker 9), that is paid for by the token.
- **What the learner sees today on a 500.**
  - Lessons, reviews and practice: "Couldn't reach the grader — tap Retry". The Retry can never succeed with the same text.
  - Chapter test: "Couldn't submit your answers", with a Retry that can never succeed.
- **The longest answer this course expects is 80 characters.** That is lesson 120's self-introduction in kana, or about 145 characters typed in rōmaji. I measured all 874 live checks. The next longest is 36.

**Who hits it.** A real learner only by pasting a long or odd text. Anyone signed in can hit it with a hand-built request. Before real learners because a server that crashes on known inputs, and grades any amount of junk at our cost, is an avoidable risk.

**Honest scope of the gain.** In today's app, most of this is invisible to a learner:
- reviews and practice change from a dead-end Retry to "This item can't be checked right now" with a Skip, because the review card already treats a refusal that way;
- a chapter test with one pasted answer now reaches a result;
- lessons look the same.

The main value is on the server: no crash, no grading spent on junk, and no test stuck open. The app-side half is a later mobile unit (section 5).

**Why this unit, now.** It is the only backlog item that must land before real learners and can be done now:
- it touches none of PR #107's files;
- it can be proven on the server alone.

The other before-real-learners items either wait for #107 (the no-result HTTP cases, `age-confirmation` F1) or for Gemini billing (B1). The rest of the backlog has no learner impact until content that isn't taught yet, an Android build or the audio wave.

# 2. Users and use cases

- **Absolute beginner, lesson 120.** Writes a longer self-introduction than the example, in rōmaji, a few hundred characters. It must be graded exactly as today. The limit must never touch an answer someone actually wrote.
- **Tired learner in a review, on the phone.** Pastes the wrong thing into the box: a copied message, or a paragraph from a web page. Nothing should count against them, and they should be able to move on.
- **Returning learner on a skip-test.** One of their 20 answers is a stray paste. The other 19 must still decide the test.
- **Someone signed in, sending hand-built requests.** Sends NUL bytes, huge answers or the wrong kinds of value. They get a refusal or a normal verdict, never a crash, and they never make Sensei pay to grade junk.

# 3. Decisions

## 3.1 The limit is 1,000 characters

- Every letter, kana, kanji, space, punctuation mark or emoji counts as one. Spaces at either end and the characters in 3.4 don't count.
- **Why 1,000:**
  - It is 12 times the longest answer the course expects, and about 7 times that answer typed in rōmaji.
  - The one place that invites long answers is lesson 120's open self-introduction, and the lesson screen's refusal message is misleading today ("Couldn't reach the grader"). So the limit must sit well clear of anything a beginner writes.
  - It is about 3.5 times below the crash, so nothing near the limit comes close to it.
  - A 1,000-character answer is a few hundred tokens for the grader. That is cheap, even on a paid tier.
- **Rejected:**
  - **500.** That is safe today, but a keen learner's rōmaji self-introduction could get near it, and the lesson screen would then show "Couldn't reach the grader".
  - **3,000 or more.** Too close to the crash, and it pays the grader for pages of junk.
  - **No limit, only a crash-proof converter.** That still sends any paste to the grader and stores it in a chapter test.
- One number, applied to every answer surface. It can be raised for a future writing track, with a new entry.

## 3.2 A single answer over the limit is refused, not graded

- This covers a lesson check, a review and a practice item.
- Sensei says the answer is too long and gives the limit. Nothing is graded or counted, and the grader isn't asked.
- **Why:** a paste accident shouldn't become a miss on the learner's review schedule. Reviews and practice already offer Skip on a refusal, without counting anything. In a lesson, the box stays editable.
- **Rejected:**
  - **Cut the answer to 1,000 characters and grade that.** That grades text the learner didn't send as a whole.
  - **Count it as a miss.** A stray paste then costs a review.

## 3.3 In a chapter test, an answer over the limit counts as wrong, and the rest is graded

- It is treated like a blank answer: wrong, scored, and the grader isn't asked. The other answers are graded and the test is decided as usual.
- The result and the saved attempt keep only the first 1,000 characters of it.
- **Why:**
  - A test is submitted as one batch.
  - Refusing the batch would leave the learner on "Couldn't submit your answers" with a Retry that can never succeed. One stray paste would block a 20-question test.
  - No real answer to a chapter-test question comes near 1,000 characters: the longest is a word's meaning, under 40.
- **Rejected:**
  - **Refuse the whole submit.** That gives the dead end above, until a mobile change.
  - **Mark it "couldn't grade".** That label is for our outages (B.2.g). Under I.4.d.b, an ungraded answer can keep a test open, and this one would never be graded, so the test could never be decided.
  - **Keep the whole text.** It is junk, it is echoed back to the app, and R4 of `chapter-test-retry` already notes that stored answer text is a privacy consideration.

## 3.4 Control characters are ignored, not refused

- **Control characters** are non-printing codes such as NUL, which no keyboard types. Tab and line breaks are not included.
- Control characters, and a broken half of a two-part character, are dropped before anything else looks at the answer. The answer is then graded on its visible text.
- **Why:**
  - The learner can't see these characters, so a refusal that names them is useless to the learner.
  - The visible text is what they meant.
  - Dropping them also fixes R6 at its source: the chapter test saves, and the grader isn't asked 20 questions for a save that fails.
- **Rejected:**
  - **Refuse with a 400**, R6's own suggestion. It is fine for a hand-built request, but if one ever arrives in a paste, the learner is stuck on something invisible.
  - **Fix only the chapter-test save.** Matching and the grader would still see the junk, and the next place that stores an answer would break the same way.
- **Not included:** zero-width spaces and other invisible formatting characters. They don't crash anything. Whether they should be ignored when answers are compared is a matching question (section 5).

## 3.5 An answer that isn't text is refused everywhere

- A lesson check and a review now refuse a number, a list or an object with a message saying the answer must be text, as practice and chapter tests already do.
- **Unchanged:** a missing answer is still a blank answer, as today.
- **Why:** one rule on every surface. Today's 500 tells the sender nothing.

Logged as **H.2.f** in `decisions.md`.

# 4. Promises

Each promise is for the person sending the answer: the learner, or whoever builds the request.

- **P1.** If I send a lesson check, review or practice answer longer than 1,000 characters, Sensei tells me it's too long and how long an answer can be, without repeating my answer back. Nothing is graded or counted, and no grading is used.
- **P2.** If one answer in my chapter test or skip-test is longer than 1,000 characters, that question counts as wrong, like a blank answer, without using any grading. The rest of my test is graded and decided as usual. Neither my result nor my saved test holds more than the first 1,000 characters of that answer.
- **P3.** An answer containing control characters (such as NUL) or a broken half of a two-part character is graded on the rest of its text, as if they weren't there. A chapter test with such an answer reaches its normal result.
- **P4.** Every answer of 1,000 characters or fewer is graded exactly as before. That includes one of exactly 1,000 characters, and lesson 120's self-introduction in kana and in rōmaji.
- **P5.** If a lesson check or review answer isn't text (a number, a list, an object), Sensei tells me an answer must be text, and nothing is graded or counted. A missing answer is still treated as blank.
- **P6.** Nothing I put in an answer, of any length or content, makes Sensei fail with a server error on a lesson check, review, practice item, chapter test or skip-test.

**How a Tester can check each one on the server.** This is acceptance evidence, not a test plan:

| Promise | What counts as evidence |
|---|---|
| P1 | Over HTTP on each of the three surfaces: 1,001 characters is refused with a message naming the limit, while 1,000 is accepted. The grader's call count doesn't move. Mastery, schedule and practice rows are unchanged |
| P2 | A chapter test and a skip-test with one answer of 1,001 or more characters (including ~3,600 and ~6,000) give a normal decided result. That question is wrong, and the grader count excludes it. The stored attempt and the response hold at most 1,000 characters of that answer |
| P3 | `dog` plus NUL plus other control characters, on a meaning question whose listed meaning is "dog", is marked right. A chapter test with a NUL in one answer returns a decided result on the PR build where `main` gives a 500. The same goes for an unpaired surrogate, once `main` is shown to fail on it |
| P4 | Existing suites stay green. A 1,000-character rōmaji answer on a reading question gets a normal verdict on every surface. The 80-character kana self-introduction and its rōmaji form are graded as on `main` |
| P5 | `5`, `true`, `["dog"]` and `{}` as the answer on a lesson check and a review give a 400 with a message, where `main` gives a 500. A body with no `answer` behaves as on `main` |
| P6 | A fuzz list on all four surfaces, sent against the PR build: the lengths and characters above, combinations of them, and a body near the server's size cap. It gives no 500 and no hang |

# 5. Out of scope

- **Anything in the app.** That includes a 1,000-character limit on the four answer boxes, and showing Sensei's reason on a refusal. Today a lesson shows "Couldn't reach the grader — tap Retry", and reviews and practice show "This item can't be checked right now". These changes need on-screen proof, and `apps/mobile/src/api.ts` is a #107 file. **New mobile unit after #107 merges.**
- **Onboarding's free-text answers.** Those are #107 files. Fold them into the same rule after it merges.
- **Placement.** It is multiple choice and stores no answer text. A 500 found there would be a finding for a new unit.
- **Zero-width spaces, and Japanese quote brackets 「」 around an answer.** Neither crashes anything. Today `「ねこ」` doesn't match `ねこ` (H.2.c drops 、。,.!?！？ only). That is a matching question, and there's no evidence a learner types them.
- **Rate limits on grading, and prompt-injection hardening of the grader.** These come before a public launch (Blocker 4), not here.
- **Any schema, migration, shared-type or live-data change.** None is needed.

# 6. Constraints from the Lead (2026-12-03)

- Touch none of PR #107's files (`gh pr view 107 --json files`). In particular:
  - new HTTP tests go in a **new** spec file, not `app.integration.spec.ts`;
  - `packages/types` and `schema.prisma` stay as they are.
- Provable on the server: unit and HTTP tests, curl against a local API, a throwaway Neon branch if any database proof is needed. The existing `test-open-check-followup` branch already has chapter-test learners.
- Small: one tight fix.
