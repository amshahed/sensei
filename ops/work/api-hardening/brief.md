# Brief: the API is ready for its first deploy

Unit `api-hardening`. Written by the Project Manager, 2026-12-03, on `main` at `2b53af9`. From the PM backlog: the `start:prod` item ("before any deploy, Blocker 4"), the URL-id NUL item (`answer-limits/test.md` F5) and the stale comment (`answer-limits/test.md` F4). It runs on the server while PR #107 waits for the Mac.

Decision logged as **L.6.a** in `decisions.md`.

---

# 1. Problem

Two things stand between today's API and a deploy that behaves well.

**1. The production start command doesn't start the API.**
- `apps/api/package.json` has `"start:prod": "node dist/main"`.
- The build writes the entry point to `dist/src/main.js`, not `dist/main.js`. I checked it myself on `2b53af9`: compiling `tsconfig.build.json` into a scratch folder emits `src/main.js` and `prisma/seed.js`. `prisma/seed.ts` sits outside `src`, so the compiler roots the output one level up.
- So `pnpm --filter api start:prod` fails with "module not found". Two agents have reported it independently (`answer-limits/dev.md` section 7, `answer-limits/test.md` section 5).
- The README's Quickstart and Deployment sections never say how to build and start the API for production. Whoever runs the first deploy (Blocker 4, Railway) would find this out from a failed deploy.

**2. A malformed id makes the API fail with a server error (500).**
- `POST /reviews/%00/answer` and `POST /checks/%00/answer` give a **500** on `main` (`answer-limits/test.md` F5, measured). Postgres refuses a NUL (the invisible character code 0) in the lookup.
- Read from the code, the same holds wherever an id from the request goes straight to a database lookup:
  - in the address: a lesson (`GET /lessons/:id`, `POST /lessons/:id/complete`), a lesson check, a review item, a practice session, a chapter test attempt, a placement attempt;
  - in the body: the module or chapter a practice drill covers (`practice.service.ts:268`).
- Other ids are already matched in memory and give a 400 or 404 today: the chapter in `relocate` and in starting a chapter test, a practice answer's item, a placement answer's item, and a chapter-test answer's item. The Tester confirms these rather than taking my reading.
- A broken half of a two-part character (a lone surrogate) in an address id is already a 400 (F5). Only NUL, and possibly other control characters, gets through.
- **Who hits it:** nobody using the app. The app only sends ids the server gave it. Anyone signed in can do it with a hand-built request.
- **Why it matters anyway:** once the API is deployed, a 500 is the signal that something is really broken. Anyone signed in can produce them at will today. H.2.f already set the rule that nothing in an answer causes a server error; an id should be held to the same rule.

**3. A misleading comment** (housekeeping, no promise). `assessments.service.ts:275` says an over-limit chapter-test answer "is never kept on the attempt". Its first 1,000 characters are stored, as H.2.f intends. A reader could take the comment to mean nothing is stored.

**Honest scope of the gain.** No learner sees any of this change. The value is on the operator's side:
- the first deploy starts instead of failing on its first command;
- after the deploy, server errors mean real faults.

**Why this unit, now.**
- The production start is the only backlog item that must land before a deploy and can be done now.
- It touches none of PR #107's files and can be proven entirely on the server.
- The rest of the server backlog either waits for #107, waits for a founder blocker (Azure, Gemini billing, Railway), or affects only words and lessons that aren't taught yet. **After this unit, I see no server item worth a unit's cost until #107 merges or a founder blocker clears.** The Lead should pause server units then.

# 2. Users and use cases

- **The operator, at the first deploy.** Whoever deploys the API once Railway exists (Blocker 4): the Lead, or the founder. Follows the README to build the API and start it for production, and needs it to come up and serve learners on the first try.
- **Someone signed in, sending hand-built requests.** Puts a NUL or another control character into an id, in the address or the body. Gets a refusal, never a crash, and changes nothing.
- **The learner, indirectly.** Uses the app exactly as before. Every real id, and every answer, behaves as it does today.

# 3. Decisions

## 3.1 One unit: production start, malformed ids and the stale comment

- Each item has its own promise (section 4), except the comment, which has no user-visible effect. The Tester checks the comment by reading the diff.
- All three fit one Developer pass: a build or script fix plus a README section, an id check, and a comment.
- **Rejected:** a separate unit per item. Each would cost a Tech Lead, Developer and Tester run for a one-line change.

## 3.2 A malformed id is refused as a client error, never a server error

- **A malformed id** is one that contains a control character (a non-printing code such as NUL; the same family H.2.f drops from answers).
- **Where Sensei checks the id itself, it refuses it as a bad request (400).** That matches what a lone surrogate in an address already gets.
- **Where an id is already matched in memory and refused as "not found" (404) or a bad request (400), that stays.** The promise is that it's never a server error and nothing changes, not one particular status code. This keeps the fix as small as the crash needs.
- **Nothing changes for the learner's data.** No attempt, review schedule, mastery or progress row is written or read further.
- **Every real id behaves exactly as before.** An id that doesn't exist is still "not found".
- **Rejected:**
  - **"Not found" (404) for every malformed id.** It is truthful, since such an id can't exist, but it hides a malformed request and differs from the lone-surrogate 400 that already exists.
  - **Dropping the control characters and looking up what's left.** Answers get this (H.2.f), because a learner meant the visible text. An id has no "meant": `abc` plus NUL could turn into a different real id.
  - **A blanket refusal of any request with a NUL anywhere in its body.** Answers keep their H.2.f rule (control characters dropped, the answer graded), and onboarding's text is a #107 file.

## 3.3 The README says how to build and start the API for production

- The operator should not need to know about `dist/src`. The README gets the production build and start steps, and they work on a fresh copy of the code.
- **Rejected:** fixing only the script. The first deploy would still have to rediscover the build order (shared types, Prisma client, then the API).
- The README's Railway line ("root `apps/api`") is not rewritten here. It probably can't see the shared types package, but that belongs to the deploy unit, which proves it on Railway itself (section 5).

## 3.4 NEL is not in this unit (`answer-limits/test.md` F1)

- NEL (U+0085, a line-break code from old text encodings) isn't trimmed, so a right reading or kana answer with NEL at either end is marked wrong, and an answer of only NEL goes to the grader.
- **Declined, as an accepted cost.**
  - No keyboard types it, and a browser paste almost never produces it: browsers read the old Western encoding's byte 0x85 as "…", not as NEL.
  - Nothing crashes, and `main` behaves the same.
  - Any other short junk answer already reaches the grader, so a NEL-only answer adds no cost risk.
  - Including it would change a grading rule (H.2.g 1.1) and add a before-and-after grading comparison on four surfaces to the Tester's run, for no learner gain. The Lead reached the same view from the code review (journal, 2026-12-03).
- **Reopen only with evidence:** a stored learner answer containing U+0085, or an Alpha finding.

# 4. Promises

- **P1.** When I follow the README to build Sensei's API and start it for production, on a fresh copy of the code, it starts, answers its health check, serves a lesson, and grades a typed answer to a lesson check the same way the development build does. Starting it for development still works as before.
- **P2.** If a request's address names a lesson, lesson check, review item, practice session, chapter test, placement attempt or chapter by an id containing a control character such as NUL, Sensei refuses it as a bad request or as not found. It never fails with a server error, and nothing about the learner's progress changes.
- **P3.** The same holds for an id sent inside a request: the module or chapter a practice drill covers, a practice answer's item, a placement answer's item, a chapter-test answer's item, and the chapter to move back to.
- **P4.** Every real id behaves exactly as before: a valid one gets the same response as before, and one that doesn't exist is still "not found".

**How a Tester can check each one on the server.** This is acceptance evidence, not a test plan:

| Promise | What counts as evidence |
|---|---|
| P1 | In a fresh worktree of the PR, the README's production steps run as written, with no step added. `start:prod` comes up on a chosen port. `GET /health` is 200. With dev-stub auth, a lesson loads and a typed answer to one of its checks gets the same verdict as on `start:dev`. On `main`, `start:prod` fails |
| P2 | NUL in each address id, on every route that takes one: a 400 or 404, never a 500. `main` gives a 500 on the ones that reach the database. Database rows for the learner are unchanged. One other control character (for example U+0001) gives the same result |
| P3 | NUL in each body id listed: a 400 or 404, never a 500. The practice drill's module or chapter is the one expected to change from 500 on `main` |
| P4 | Existing suites stay green. A real lesson, check, review item and chapter still work over HTTP. An unknown id, without control characters, is still a 404 on the routes that gave 404 before |

The housekeeping comment (section 1, item 3) is checked in the diff: it must say the over-limit answer is never kept as a pending verdict and is stored cut to 1,000 characters.

# 5. Out of scope

- **The deploy itself.** Railway setup, its build and start settings, environment variables, CORS, migrations on deploy, and the README's Railway line all belong to the deploy unit, after Blocker 4.
- **Control characters in fields that aren't ids.**
  - The `?tz=` time zone on streak and reminders: not measured. A server error found there is a finding for the backlog, not for this unit.
  - Onboarding's text: #107's files.
  - Answers: H.2.f already covers them.
- **NEL in answers** (section 3.4).
- **The 413 "payload too large" log noise** (`answer-limits/test.md` section 5). It is a client error that Nest logs with a stack. It's worth a look in the deploy unit, alongside logging generally.
- **Anything in the app.** Nothing here is visible to a learner.
- **Any schema, migration, shared-type or live-data change.** None is needed.
- **Rate limits and abuse protection.** These come before a public launch, not here.

# 6. Constraints from the Lead (2026-12-03)

- Touch none of PR #107's files (`gh pr view 107 --json files`). In particular:
  - Sensei's global sign-in guard is registered in `apps/api/src/auth/auth.module.ts`, which is a #107 file. Nothing new is registered there;
  - new HTTP tests go in a **new** spec file, using the shared harness `apps/api/src/testing/http-app.ts`, not `app.integration.spec.ts`;
  - `packages/types`, `schema.prisma` and the migrations stay as they are.
- Provable on the server: unit and HTTP tests, a local production build, curl against a local API.
  - **The shared harness can't show the crash.** It runs on an in-memory stand-in for the database, which accepts a NUL. The 500-before and the no-500-after need a real Postgres. A request refused before any lookup reads nothing, but a request on `main` reaches the lookup. Use a throwaway Neon branch, as earlier units did, or a test learner.
- Small: one Developer pass.
