# Test: api-hardening (L.6.a, L.6.b), PR #133

Written by the Tester, 2026-12-04. A fresh agent that did not write the code. Judged against `brief.md` (P1 to P4) and `tech.md` section 6, not against `dev.md`.

## Verdict: PASS on `5c9ea09`

- Applies to commit **`5c9ea0988592b2798c4584566e628fe3c2e098e5`** (`feat/api-hardening`, PR #133) only. A new commit voids it.
- Every promise is met with evidence from real runs: a fresh clone from GitHub, the README's production steps as written, and real Postgres on the throwaway branch `test-open-check-followup` (`br-winter-poetry-baq6sbs4`).
- No blocking finding. F1 (CI guard not on the PR) is justified by Blocker 15. The rest are backlog notes.

## Promises

| Promise | Status | How I checked |
|---|---|---|
| **P1** README production steps work on a fresh copy; start, health, lesson, typed check same as dev; dev start still works | **Met** | Fresh `gh repo clone` at `5c9ea09`, the README block run verbatim (no step added, only env vars). Build run 4 times, `dist/main.js` present after each. `start:prod` on the throwaway DB: health 200, lesson 200 by slug and id (same body), typed check right, wrong and NUL-in-answer verdicts. **37 of 37** P1/P4 responses identical between `start:prod` and `start:dev` (status plus body, ids/timestamps/shuffles masked). `start:debug` boots and grades. On `main`, `start:prod` exits 1 with `Cannot find module …/apps/api/dist/main` |
| **P2** a control character in an address id is a 400 or 404, never a 500, nothing changes | **Met** | 32 requests on PR `start:prod`: all 9 route shapes (8 routes; lessons by id and by slug) with NUL and U+0001, plus DEL, U+0080, U+001F and a lone surrogate on three routes, plus NUL-only ids. **All 400.** Learner-row hash unchanged. On `main` the same NUL requests gave **500** on 8 of 9 (404 on chapter-test start) |
| **P3** the same for body ids | **Met** | 18 requests: practice `scope.id` (chapter and module; NUL, U+0001, both lone surrogates, NUL-only), practice answer `itemId`, placement `itemId` (in progress and done), chapter-test `answers[1].itemId`, relocate `chapterId`. **All 400.** Hash unchanged; the chapter-test attempt stays `IN_PROGRESS`. On `main`: practice start **500** on 7 of 9 (the two U+0001 cases were 404), chapter test **201 with the attempt decided `FAILED`**, placement done **409** |
| **P4** real ids unchanged; clean unknown ids still 404 | **Met** | 37 requests (real lesson, typed check right/wrong, answer with NUL, lesson complete, practice start chapter/module/weakest, practice answer, review, relocate null / not-skipped / to a skipped chapter and back, chapter test start and submit blank and all-right, 11 clean unknown ids, tab and NEL in ids, a 5,000-character id): **identical on `main`, PR `start:prod` and PR `start:dev`**. Full suite green |
| Stale comment (brief 1.3, `answer-limits` F4; no promise) | **Met** | Diff at `assessments.service.ts:275-277` is word for word `tech.md` 1.7, and true to the code (below) |

## Evidence

### Setup and safety

- Worktrees: PR `.claude/worktrees/test-api-hardening` (detached `5c9ea09`), baseline `.claude/worktrees/test-ah-main` (`57848be`; after `8ed8022` only ops files). Both set up with `pnpm install --offline --frozen-lockfile`, types build, `prisma:generate`. Neither has an `.env`.
- Fresh clone: `gh repo clone amshahed/sensei` into the scratchpad, `git checkout 5c9ea09`, no `node_modules`, no `dist`, no `.env`. Removed at the end.
- Database: `list_branches` showed `test-open-check-followup` = `br-winter-poetry-baq6sbs4`, `default: false`, `primary: false` (default is `br-little-cell-bariz1cz`). The connection string came from the Neon MCP; I used the branch's direct host `ep-small-firefly-bath9jbb` (not the pooler). Every API start went through a wrapper that refused any other host, any checkout with an `.env`, and the main checkout. The URL was passed only in the process environment, never written to a file.
- Environment for every start: `CLERK_SECRET_KEY`, `CLERK_JWT_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `VOYAGE_API_KEY`, `DEV_USER_ID` empty (dev-stub auth, no paid calls; the log confirms "AI grading disabled"). No grader call was needed: the TYPED check used (`cmwi1y0ks000b9o9u9fyr89uo`, answer かぎ) is closed and graded locally.
- No `start*` script was run in the main checkout. The default branch was never connected to.

### Full verification (PR build)

`pnpm typecheck --force && pnpm lint --force && pnpm test --force` in the PR worktree. The first run without `--force` was all turbo cache hits, so I discarded it.
- typecheck 4/4, lint 1/1, test 2/2 tasks, **0 cached**. API **72 suites, 1,986 tests**, all green. The ERROR lines in the log are the existing deliberate db-down cases.
- CI on `5c9ea09`: `gh pr checks 133` → `verify pass 1m33s`.
- Trial merge with #107's head `4c75871` (in my scratch clone, `git merge --no-commit`): clean (only `app.integration.spec.ts` auto-merged). Uncached typecheck, lint, test: **75 suites, 2,009 tests** green; `pnpm --filter api build` gives `dist/main.js`.

### P1: fresh clone, README as written

```text
$ pnpm install --frozen-lockfile                 Done
$ pnpm --filter @sensei/types build              exit 0
$ pnpm --filter api prisma:generate              exit 0
$ pnpm --filter api build   (#1)                 exit 0; dist/main.js present
    dist/src, dist/prisma/seed.js, dist/testing absent; dist/tsconfig.build.tsbuildinfo inside dist
$ pnpm --filter api build   (#2)                 exit 0; dist/main.js present (32 entries)
$ pnpm --filter api build   (#3)                 dist/main.js present; no apps/api/*.tsbuildinfo
$ pnpm --filter api start:prod   (PORT=3931, throwaway DB)
    $ node dist/main
    [api] listening on http://localhost:3931
    GET /health -> 200
```

- **Dev-mode check (deviation 1):** `start:dev` then ran `node --enable-source-maps …/apps/api/dist/main` (Nest's fallback), listened, and answered. `start:debug`: "Found 0 errors", debugger up, `[api] listening`, health 200, lesson 200, typed check graded, NUL id 400. After the watch builds, `dist/main.js` was still present and no stray `apps/api/*.tsbuildinfo` existed. A fourth `pnpm --filter api build` then `start:prod` again also worked.
- **Prod vs dev, same verdicts:** fresh learners per run (`tst-ah-pr2-*` on `start:prod`, `tst-ah-prdev2-*` on `start:dev`). 37 responses compared by status and an MD5 of the body with new row ids, timestamps, shuffled choices and chapter-test question order masked: **37 identical, 0 different**. Typed check: `kagi` correct, `かぎ` correct, `kaki` wrong, `かぎ`+NUL correct, `ka`+U+0001+`gi` correct, each with the same `correctAnswer`, `explanation` and `answerForms`.
- **`main`:** in the baseline worktree, `pnpm --filter api build` writes `dist/src/main.js` and `dist/prisma/seed.js`, no `dist/main.js`. `pnpm start:prod` → `Error: Cannot find module '/home/shahed/workspace/sensei/.claude/worktrees/test-ah-main/apps/api/dist/main'`, exit 1. For the comparison runs `main` was started with `node dist/src/main.js` from `apps/api`.
- No ERROR line in any PR server log (prod twice, dev, debug).

### P2 and P3: every refused request, `main` → PR

Same requests, same shapes, each build with its own learners (`tst-ah-main-p2`/`p3`, `tst-ah-pr-p2`/`p3`, each owning a real practice session, an in-progress chapter test and a placement attempt). Ids are the learner's real ids with the character appended.

| Request | `main` | PR |
|---|---|---|
| `GET /lessons/<id>` NUL; `GET /lessons/<slug>` NUL; `POST /lessons/<id>/complete` NUL | 500, 500, 500 | 400 `id` |
| `POST /checks/<id>/answer` NUL; NUL-only id | 500, 500 | 400 `id` |
| `POST /reviews/<itemId>/answer` NUL; NUL-only id | 500, 500 | 400 `itemId` |
| `POST /practice/sessions/<id>/answer` NUL | 500 | 400 `sessionId` |
| `POST /chapters/<id>/assessment` NUL | 404 (`Chapter not found: …\u0000`) | 400 `chapterId` |
| `POST /assessments/<id>/submit` NUL | 500 | 400 `attemptId` |
| `POST /placement/<id>/answer` NUL | 500 | 400 `attemptId` |
| All 9 route shapes with U+0001 | 404 | 400 |
| check, practice answer, placement with DEL, U+0080, U+001F | 404 | 400 |
| check, practice answer, placement with `%ED%A0%80` (lone high surrogate) | 400 `Failed to decode param` (Express) | same |
| Practice start `scope.id` NUL (chapter, module), NUL-only | 500, 500, 500 | 400 `scope.id` |
| Practice start `scope.id` U+0001 (chapter, module) | 404, 404 | 400 `scope.id` |
| Practice start `scope.id` lone high, lone low surrogate (chapter, module) | 500 ×4 | 400 `scope.id` |
| Practice answer `itemId` NUL, U+0001 (real session) | 400 (message echoes the id) | 400 `itemId` |
| Placement answer `itemId` NUL, U+0001, in progress | 400 `Answer the placement questions in order.` | 400 `itemId` |
| Placement answer `itemId` NUL, **attempt done** | **409** `Placement is already done.` | 400 `itemId` |
| Chapter-test submit, real answers plus `answers[1].itemId` with NUL | **201, attempt `FAILED` (decided and written)** | 400 `answers[1].itemId`, attempt `IN_PROGRESS` |
| Relocate `chapterId` NUL; ch1+U+0001; ch1+lone low surrogate | 404, 404, 404 | 400 `chapterId` |

- **Totals, 50 requests:** PR **50 × 400, no 500**. `main`: 17 × 500, 1 × 201 (decided), 1 × 409, 24 × 404, 7 × 400.
- Every PR 400 except the three Express decode errors reads exactly `Malformed id: <field> contains a control character or an unpaired surrogate.` None echoes the id.
- **`main`'s 17 server errors, from its log:** 13 × `PrismaClientUnknownRequestError` with Postgres `22021 invalid byte sequence for encoding "UTF8": 0x00`, and 4 × `PrismaClientKnownRequestError` `InvalidArg` (`lone leading/trailing surrogate in hex escape`). That is exactly the 17 × 500, so every one is the real crash, not a harness artefact.

### Rows unchanged (read-only SQL on the throwaway branch)

One query hashes every row of every `tst-ah-*` learner in `User`, `ItemMasteryState`, `LessonCompletion`, `PracticeSession`, `PracticeAttempt` (via sessions), `AssessmentAttempt`, `PlacementAttempt`, `UserChapterMark`, `UserLessonSkip` and `StudyDay` (MD5 of `to_jsonb` rows), plus global row counts of those tables.

| Point | Hash | Global counts |
|---|---|---|
| Before anything | `2c9f4539…` (no rows) | `User=294 IMS=7142 LC=27 PS=16 PA=64 AA=425 PL=159 UCM=720 ULS=58 SD=115` |
| PR, after setup | `c1a11979…` | `User=296 … AA=427 PL=161 …` |
| PR, after the 49 P2/P3 refusals incl. the chapter test | **`c1a11979…`** (same) | same; both PR attempts `IN_PROGRESS` |
| PR, after the real placement answer | `dc29f2a4…` | |
| PR, after the NUL itemId on the finished placement | **`dc29f2a4…`** (same) | |
| `main`, after setup | `cfd2ab61…` | |
| `main`, after the same P2/P3 batch without the chapter test | `cfd2ab61…` (same: every one failed before a write) | |
| `main`, after the chapter-test NUL submit | attempt `cmx8emkaq000f3397wvx5bdx8` → `FAILED`, `correctCount 0`, submitted | |

### P4 detail (identical on all three builds)

- Lesson by slug and by id: 200, same body. Lesson complete: 201.
- Typed check: right ×2, wrong, NUL-in-answer right, U+0001-in-answer right.
- Practice start on chapter 4 and on the module: 201 with 鍵. Practice start `weakest` with a NUL `id` in the body: 201 (no id is used, the controller drops it; same on `main`). Practice answer `key`: correct. Item not in the session: 400, same message.
- Review `ja:vocab:鍵` with `key`: correct.
- Relocate `null`: 201. To a chapter not skipped: 400, same message. A learner who passed chapter 1's skip test (15/15): relocate to it 201 `relocated: true`, back to `null` 201.
- Chapter test start: 201. Submit blank: 201, `passed false, 0/15`. Submit all right: 201, `passed true, 15/15`.
- Clean unknown ids, 404 with the old message on all three: lesson, lesson complete, check, review item, practice session, chapter (test start), attempt (submit), placement attempt, chapter and module (practice start), chapter (relocate).
- Tab in a check id and a lesson slug, NEL in a review id: 404. A 5,000-character clean id: 404.

### Things the guard must not touch

- **Answer text (H.2.f):** `かぎ`+NUL on the typed check is graded correct on PR and `main` (P4 table). The pipe ignores `body`, `query` and `custom` arguments (`request-id.ts:49`), and U3 pins it.
- **Onboarding (#107):** no #107 file in the diff. `gh pr diff 133 --name-only` (14 files) against `gh pr view 107 --json files` (18 files): **no overlap**. Intake still works on PR (`POST /onboarding/intake` 201 in setup).
- **`?tz=`:** `GET /streak?tz=Europe/London%00` and `GET /reminders?tz=…%00`: 200 on both builds, same body. The pipe never sees queries. No backlog item from this.
- **`x-dev-user-id`** (out of scope, tech.md 9): Node 22's own parser answers 400 to NUL, U+0001 and DEL in a header value before any app code (checked with a raw socket against a bare `http` server). Tab passes, as before.

### Code read

- `RouteIdPipe` (`common/request-id.ts`): acts only on `type === 'param'`, returns the value unchanged, handles a bare `@Param()` and splat arrays. Registered once as `APP_PIPE` in `app.module.ts:44`. Guards still run first, so sign-in (and #107's age guard after merge) decides before the 400.
- `hasDroppedCharacter` (`answer-text.ts:44-55`): non-global `u` copies of the two existing patterns, so `.test` is stateless. A1 checks all 65,536 UTF-16 units against `answerText`.
- Body checks: after each shape guard and before the service in all four controllers (`practice.controller.ts:73,96`, `placement.controller.ts:57`, `assessments.controller.ts:59`, `curriculum.controller.ts:51`). Only route params and these five fields carry ids (`grep @Param|@Body|@Query` on every controller).
- `tsconfig.build.json`: `include ["src"]`, `rootDir ./src`, `tsBuildInfoFile ./dist/…`. The build-info file lives in `dist`, so `deleteOutDir` removes it with the output, which is why builds 2 to 4 still emit.
- Harness (`testing/http-app.ts:325-346`): every model method given a `where` rejects NUL and lone surrogates, as Postgres and Prisma do. Test-only.
- **F4 comment** (`assessments.service.ts:273-277`) is word for word tech.md 1.7. It is true: the over-limit branch returns `keep: false`, so `keepPending` (`:482`) never keeps it, and `answer` is `testAnswer`'s text cut to 1,000 code points (`:257`, `answer-text.ts:87-93`), which the decided attempt stores (`:362`).
- **README:** the production block is what I ran. The cross-reference to `prisma:deploy` points at the Database section (`README.md:55`). `PORT` defaults to 3000 (`main.ts`). `start:prod` runs in `apps/api`, where `ConfigModule` reads `.env`. Node ≥ 22.13 matches `package.json` `engines` and CI's Node 22. The **dev-stub warning is accurate**: `isClerkEnabled()` (`auth/clerk.ts:25`) is false only when both keys are empty or whitespace, and then `auth.guard.ts:42-44` takes the user id from `x-dev-user-id` with no check. Every request in this run acted as an arbitrary `tst-ah-*` user exactly that way. "Every variable is listed in `.env.example`" holds for the served API's configuration. The only unlisted names are authoring-CLI ones (`EDITOR`, `VISUAL`, `INIT_CWD`, `LLM_CRITIC_MODEL`) and `NODE_ENV`, which only switches grading off under Jest.
- No README, script or config outside `ops/` and `decisions.md` still names `dist/src/main`.

## Findings

| # | Severity | Where | Finding | Status |
|---|---|---|---|---|
| F1 | Low | `.github/workflows/ci.yml` (not in PR) | The CI guard `test -f apps/api/dist/main.js` from tech.md section 2 isn't on the PR (dev.md deviation 2), so nothing stops a later change from moving the entry again. P1 itself is proven by this run. | **Justified:** GitHub refused the push without `workflow` scope, a founder credential (Blocker 15). The commit is ready as `333cf16` on `feat/api-hardening-ci`. Not blocking |
| F2 | backlog | Express param decoding (pre-existing, `main` too) | A lone surrogate in an address id is Express's 400 `Failed to decode param '<raw id>%ED%A0%80'`, which echoes the raw id. Same family as dev.md section 7's note that 404 messages echo ids. Not a 500, nothing written. | Pre-existing, outside L.6.a. Logged only |

| F3 | backlog | `README.md:72` | The comment says the API "compiles and runs against the shared types' build". It only compiles against it: every `@sensei/types` import in `apps/api/src` is type-only, and no compiled file in `dist` requires `@sensei/types` (grep of a fresh build). The step itself is needed. Harmless, but the deploy unit could wrongly think `packages/types/dist` must ship. | Open, nit. Fix the wording in the deploy unit, which rewrites the deploy docs anyway. Not blocking |
| F4 | backlog | `apps/api/src/testing/http-app.ts:325-329` vs `:51,54` | The new comment says a `where` with NUL fails as Postgres `22021` and a lone surrogate as Prisma `InvalidArg` (both true: `main`'s log shows exactly those). The existing helper it calls throws `22P05` and `22P02` messages, written for writes. Someone debugging a red spec sees a code the comment doesn't mention. Test-only. | Open, nit. Not blocking |

### Code review (`/code-review high` on PR #133)

No blocking bug. Four nits; I re-checked each:
- **README "runs against"** (`README.md:72`): real. F3.
- **Harness comment vs thrown codes** (`http-app.ts:325-329`): real. F4.
- **"`RouteIdPipe` … so a new route can't forget it"** (`request-id.ts:39-41`), because a future body id still needs a manual `assertWellFormedId`: **not a finding.** The docstring's first sentence scopes it to "a malformed id in the URL path", and for path params the claim is true. Per-controller body checks are the plan's deliberate choice (tech.md 1.4, L.6.b rejected a body pipe because it would see answers and onboarding). The risk is noted for whoever adds the next body id.
- **No clean-id passthrough case for lessons and placement in the HTTP spec**: **not a finding.** The harness has no lesson or placement model (tech.md H6), U2 pins a slug (`foundation-ja-ch12-l04`) and a cuid as allowed (`request-id.spec.ts:67-68`), and this run proved real lessons by slug and id, lesson complete and a placement answer over real Postgres on all three builds.

It also confirmed the pipe covers every path id, the five body checks, the build config and `__dirname` depths, and that the stricter fake doesn't break `answer-limits.integration.spec.ts`.

## Not verified

- **The CI step** (F1): not on the PR, so not run.
- **Clerk mode:** every run used dev-stub auth, as the brief asks. The pipe runs after guards whatever the mode, so a signed-in request reaches it the same way. Not exercised with a real token.
- **Railway deploy:** out of scope (brief section 5).

## Test data left on `test-open-check-followup`

Left as is. 20 learners: `tst-ah-main-{ct2,l,p2,p3,sk}`, `tst-ah-pr-{ct2,l,p2,p3,sk}`, `tst-ah-pr2-{ct2,l,sk}`, `tst-ah-prdbg-l`, `tst-ah-prdev-{ct2,l,sk}`, `tst-ah-prdev2-{ct2,l,sk}`. `tst-ah-pr-tz` and `tst-ah-main-tz` made no row. Their attempts, sessions, placements, marks and mastery rows are theirs only. No other learner was written.

## Cleanup

- Every API process I started is stopped (no listener on 3931 to 3934, no `dist/main` process).
- **The scratch clone is not removed.** This machine's rules (`~/.claude/MACHINE.md`) forbid `rm -rf` without the founder's explicit yes, and an agent can't receive that. It sits in the session scratchpad (wiped with the session), holds no `.env` and no secret, and is mid-way through the #107 trial merge (`git merge --no-commit`, never committed or pushed). To remove it: `rm -rf /tmp/claude-1000/-home-shahed-workspace-sensei/056c074b-2f0e-482e-8498-763615841331/scratchpad/fresh`.
- The two test worktrees are as they were set up, plus build output (`dist`, gitignored; the baseline's from the `main` build). No code edited in either. Nothing pushed, nothing committed.
