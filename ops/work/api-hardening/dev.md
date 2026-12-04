# Dev: api-hardening (L.6.a, L.6.b)

Written by the Developer, 2026-12-04. Plan: `tech.md` (L.6.b), section 10, tasks 1 to 9 done in order. Branch `feat/api-hardening` in `.claude/worktrees/api-hardening`, from `main` at `8ed8022`.

PR: [#133](https://github.com/amshahed/sensei/pull/133), head `5c9ea09`. Not merged.

---

# 1. What changed

| Commit | What |
|---|---|
| `f014c7a` | `apps/api/tsconfig.build.json`: `"include": ["src"]`, `"rootDir": "./src"`, and `"tsBuildInfoFile": "./dist/tsconfig.build.tsbuildinfo"` (deviation 1). `nest build` writes `dist/main.js`; `start:prod` (`node dist/main`) is unchanged and now starts |
| `d0b9963` | `common/answer-text.ts`: `hasDroppedCharacter`, from non-global copies of `DROPPED_CONTROLS` and `LONE_SURROGATE`. `answer-text.spec.ts`: A1 (every UTF-16 unit agrees with `answerText`, plus three astral pairs), A2 (stateless) |
| `1c9a409` | `common/request-id.ts` (new): `malformedId`, `isMalformedId`, `assertWellFormedId`, `RouteIdPipe`. `request-id.spec.ts` (new): U1 to U4 |
| `83e20e8` | `app.module.ts`: `providers: [{ provide: APP_PIPE, useClass: RouteIdPipe }]` |
| `8348837` | `assertWellFormedId` in four controllers: practice `scope.id` (module or chapter) and `itemId`, placement `itemId`, each chapter-test `answers[i].itemId`, relocate `chapterId` when not `null`. Each after the existing shape guard, before the service |
| `c04bb63` | `testing/http-app.ts`: every `find*` read of the fake runs `assertPostgresText(args?.where)` and rejects, as Postgres (22021) and Prisma (`InvalidArg`) do |
| `ccf23f8` | `malformed-ids.integration.spec.ts` (new): H1 to H5 |
| `3ab61ee` | `README.md`: "Production build and start (API)" after Database, exactly the section 1.6 block and bullets; Prerequisites line becomes "Node >= 22.13 (CI uses Node 22)" |
| `7b7be1e` | `assessments.service.ts`: the F4 comment, word for word as section 1.7 |
| `e04e4b6` | Review finding 3: the fake checks the `where` of every method (upserts and updates too), not only `find*` |
| `5c9ea09` | Review finding 4: the README points to `.env.example` for every variable; the four named are "the main ones" |
| `333cf16` | **Not on the PR** (deviation 2): `.github/workflows/ci.yml`, step "API build entry exists" (`test -f apps/api/dist/main.js`) after Build. Kept on the local branch `feat/api-hardening-ci` in the worktree |

- **No #107 file touched** (checked against `gh pr view 107 --json files`): not `auth.module.ts`, `app.integration.spec.ts`, onboarding, users, `schema.prisma`, migrations or `packages/types`. No new dependency, no data change.
- Changed files: `tsconfig.build.json`, `answer-text.ts` and spec, `request-id.ts` and spec, `app.module.ts`, four controllers, `assessments.service.ts` (comment), `testing/http-app.ts`, the new HTTP spec, `README.md`.

# 2. Deviations from tech.md

1. **`tsBuildInfoFile` added to `tsconfig.build.json`. Lead-approved mid-task (2026-12-04).** The plan's config, applied exactly as written, broke every build after the first. Each later `nest build` exits 0 and leaves `dist` empty, so `start:dev` fails with `MODULE_NOT_FOUND`.
   - **Cause.** `tsconfig.json` has `incremental: true`. TypeScript places the build-info file at `outDir/<config name>.tsbuildinfo` when `rootDir` is unset (on `main`: `dist/tsconfig.build.tsbuildinfo`, wiped by `deleteOutDir`). With an explicit `rootDir` it is placed relative to `rootDir`, here `apps/api/tsconfig.build.tsbuildinfo`, outside `dist`. It survives `deleteOutDir`, tsc sees nothing changed, and nothing is emitted into the emptied `dist`.
   - **Reproduced** in the worktree: build 1 gave `dist/main.js`; build 2 exited 0 with no `dist`; `start:dev` gave `Error: Cannot find module '…/apps/api/dist/main'`. Deleting the stray file made the next build work and the one after fail again.
   - **Fix:** `"tsBuildInfoFile": "./dist/tsconfig.build.tsbuildinfo"`, exactly `main`'s location today. The design (`include` plus explicit `rootDir`) is unchanged. `*.tsbuildinfo` is gitignored (`.gitignore:8`), the stray file was deleted, and none is committed.
   - Section 0.1's measurement used one build into a scratch `outDir`, which can't show this. No CI double-build is needed (Lead): CI always builds from a fresh clone.
2. **The CI step (task 2) is not on the PR.** GitHub refused the push: `refusing to allow an OAuth App to create or update workflow .github/workflows/ci.yml without workflow scope`. The server's gh token has `repo`, `gist` and `read:org`. Adding `workflow` needs an interactive `gh auth refresh -h github.com -s workflow` by the founder (stop list item 1). The commit is ready as `333cf16` on the local branch `feat/api-hardening-ci`. Once the scope exists, `git cherry-pick 333cf16` onto the PR branch (or onto `main` after merge), or add the 4-line step in the GitHub web UI. P1's evidence doesn't depend on it: the step only stops a later regression. The Lead was told mid-task.
3. **Task 1's check "`dist/prisma` absent" can't hold, and doesn't need to.** `dist/prisma/` is the compiled `src/prisma/` (`PrismaService`, `PrismaModule`, `prisma-errors`). What must be absent is the old seed output, `dist/prisma/seed.js`, and it is. `dist/src` and `dist/testing` are absent too.
4. **`RouteIdPipe` also checks each string in an array param** (an Express 5 splat, `*path`). No route has one today; a one-line helper keeps "every route param" true if one is added. U3 has a case.
5. **H6 kept `common/request-id.ts` and `answer-text.ts`.** The spec imports `malformedId`, so without them nothing compiles. Reverted to `main` for H6: `app.module.ts` and the four controllers, which are everything that wires the checks in. The run is `main`'s behaviour with two unused library files.
6. **H1 starts a real chapter test** for the `assessments/:attemptId/submit` row, so the malformed id is a real attempt id plus the control character. Placement uses `pl-1`: the fake has no placement model, and the pipe refuses before any read.
7. **H3's chapter-test case puts the NUL entry at index 1** among the real answers, so the field name `answers[1].itemId` is checked, not just `answers[0]`.

# 3. Verification

| Check | Result |
|---|---|
| `pnpm typecheck && pnpm lint && pnpm test && pnpm build` | Green on `7b7be1e`, and again on `5c9ea09`. API **72 suites, 1,986 tests** (`main`: 70 and 1,873; +113: 87 in `request-id.spec.ts`, 21 HTTP, 5 in `answer-text.spec.ts`). Mobile typecheck green (it has no lint or test task) |
| `apps/api/dist/main.js` after `pnpm build` | Present. `dist/src`, `dist/prisma/seed.js`, `dist/testing` absent |
| Existing HTTP specs with the strict fake reads | `answer-limits.integration.spec.ts` and `app.integration.spec.ts`: 104 of 104 green, unchanged |
| Trial merge with #107's head `4c75871` (temporary detached worktree, removed after) | On `7b7be1e` and again on `5c9ea09`: merges cleanly, no conflict. New spec 21 of 21; full API suite **75 suites, 2,009 tests** green; API typecheck and lint green; build gives `dist/main.js`. No file overlap with #107 (`git diff --name-only` against its file list) |
| CI on the PR | `verify` green on `7b7be1e` (1m32s) and on `5c9ea09` (1m33s) |

# 4. Before and after (evidence)

## 4.1 The build (task 1), in the worktree, no `.env`, no `DATABASE_URL`, Clerk keys empty

Re-run exactly this to check deviation 1 (the Lead's ask):

```text
pnpm --filter api build #1: exit 0 ; dist/main.js present
pnpm --filter api build #2: exit 0 ; dist/main.js present
dist/src absent
dist/prisma/seed.js absent
dist/testing absent
no stray apps/api/tsconfig.build.tsbuildinfo
--- start:dev
$ nest start --watch
[2:40:42 AM] Found 0 errors. Watching for file changes.
[api] listening on http://localhost:3919
GET /health: {"status":"ok","service":"sensei-api",…} [200]
--- start:debug
$ nest start --debug --watch
[2:41:05 AM] Found 0 errors. Watching for file changes.
Debugger listening on ws://<inspector>
[api] listening on http://localhost:3920
GET /health: {"status":"ok","service":"sensei-api",…} [200]
```

- `start:dev` runs `node --enable-source-maps …/apps/api/dist/main`, Nest's fallback when `dist/src/main.js` doesn't exist (tech.md 0.1).
- **The same sequence with the plan's config as written** (before deviation 1): build #2 exit 0 with no `dist`, and `start:dev` gave `MODULE_NOT_FOUND`.

`start:prod` on the PR head `7b7be1e`, after two builds, port 3921:

```text
$ node dist/main
[api] listening on http://localhost:3921
GET /health -> 200
POST /checks/chk%00/answer -> 400 "Malformed id: id contains a control character or an unpaired surrogate."
POST /reviews/ja:vocab:x%01/answer -> 400 "Malformed id: itemId …"
POST /assessments/att%7F/submit -> 400 "Malformed id: attemptId …"
POST /placement/pl%C2%80/answer -> 400 "Malformed id: attemptId …"
POST /chapters/ch%00/assessment -> 400 "Malformed id: chapterId …"
POST /lessons/l%00/complete -> 400 "Malformed id: id …"
GET /lessons/l%00 -> 400 "Malformed id: id …"
POST /practice/sessions {"scope":{"kind":"chapter","id":"c\u0000"}} -> 400 "Malformed id: scope.id …"
POST /curriculum/relocate {"chapterId":"\ud800"} -> 400 "Malformed id: chapterId …"
```

These are refused before any read, so they work with no database. Real-Postgres runs (lessons, a typed check, the 500s on `main`) are the Tester's, per tech.md section 6. I ran none, and touched no Neon branch.

## 4.2 H6: the new spec on `main`'s wiring

`app.module.ts` and the four controllers checked out from `origin/main`, with the harness extension and the spec kept (deviation 5). **11 failed, 10 passed** (21), on `ccf23f8` and again with `e04e4b6`'s wider harness check. The ten that pass are P4's (H2, H4, H5), as they should on `main`. Every P2 and P3 case is red:

| Case | `main` |
|---|---|
| H1, all four characters | Red at the first route, lessons: **500** (`TypeError: Cannot read properties of undefined (reading 'findFirst')`, no lesson model in the fake) |
| H3 practice start, `scope.id` NUL, U+0001, lone high (×2 kinds) | **500** (no chapter/module model) |
| H3 practice answer `itemId` NUL | 400, but `Item ja:vocab:いぬ\u0000 isn't part of this practice session.` (message mismatch) |
| H3 placement answer `itemId` NUL | **500** (no placement model) |
| H3 chapter test, `answers[1].itemId` NUL | **201, and the attempt is PASSED** (decided, written) |
| H3 relocate `chapterId` NUL | **500** (`this.curriculum.relocate is not a function`) |

The H1 loop stops at its first route, so a temporary probe (not committed, deleted) sent every request and recorded each status on `main`'s wiring:

| Route | NUL | U+0001 | DEL | U+0080 |
|---|---|---|---|---|
| `GET /lessons/:id` | 500* | 500* | 500* | 500* |
| `POST /lessons/:id/complete` | 500* | 500* | 500* | 500* |
| `POST /checks/:id/answer` | **500** | 404 | 404 | 404 |
| `POST /reviews/:itemId/answer` | **500** | 404 | 404 | 404 |
| `POST /practice/sessions/:sessionId/answer` | **500** | 404 | 404 | 404 |
| `POST /chapters/:chapterId/assessment` | 404 | 404 | 404 | 404 |
| `POST /assessments/:attemptId/submit` | **500** | 404 | 404 | 404 |
| `POST /placement/:attemptId/answer` | 500* | 500* | 500* | 500* |

`*` no model in the fake: a 500 for any id, which proves nothing about NUL (tech.md H6). The four bold 500s are the fake's read refusal (`Error: 22P05`) at the lookups the plan names: `checks.service.ts:66`, `reviews.service.ts:49`, `practice.service.ts:189`, `assessments.service.ts:219`. H2 (tab, NEL) is 404 on `main` and on the branch. Every row is exactly what tech.md H6 expected.

# 5. For the Tester

- **Deviation 1 first.** In your fresh clone, run `pnpm --filter api build` twice and check `dist/main.js` after each, then `start:dev`. Then `ls apps/api/*.tsbuildinfo` should find nothing. The README block builds once, so it alone can't catch this.
- **The CI step isn't in the PR** (deviation 2). Don't look for it in the diff. The CI run on the PR has no "API build entry exists" step.
- **Never start the API in the main checkout** (`apps/api/.env` there is live). Every run above was in the worktree, which has no `.env`. I asserted that before each start.
- **The 404 messages on `main` echo the raw id, control character and all** (`Check not found: chk-typed\u0001`). On the branch those requests are a 400 that never echoes the id. A clean unknown id still gets the old 404 with its id, unchanged (P4).
- **Pipe order with #107:** pipes run after guards, so on the trial merge a learner without an age answer gets #107's refusal first. The harness's `seedUser` sets `ageAnswer: 'ADULT'`, which is why the trial merge stays green.
- **The fake's reads are now strict.** If a later spec breaks because a read gets a NUL, that is a real lookup that would 500 on Postgres, not a harness bug.
- **Tab, LF, VT, FF, CR and NEL in an id are allowed by design** (tech.md 1.2): still 404.

# 6. Not done, or done differently

- The CI step: deviation 2.
- No real-Postgres run: optional for me, and the Tester's per tech.md section 6. No Neon branch was touched.
- `ops/PROJECT.md` gotcha (task 10.9, after merge): the Lead's.

# 7. Outside the plan (for the PM)

- **Every 404 for an id echoes the id**, so an id with a control character or a very long id comes back in the message. Harmless today: the app never shows them, and malformed ids now stop at the 400. Logged only.
- **The server's gh token lacks `workflow` scope**, so no agent on the server can change `.github/workflows/`. Any future CI change needs the founder's `gh auth refresh -s workflow`, or the Mac.
- **A chapter-test submit with a clean `answers[].itemId` that isn't on the attempt is still accepted** (review finding 1, pre-existing; tech.md section 8 already notes it). The entry is dropped, that question is scored blank, and the attempt is decided. Only a hand-built request can do it, and only to the sender's own test. Refusing it would change how clean ids behave, which L.6.a's P4 keeps as before. If the PM wants it, it is a small unit: a 400 when any `answers[].itemId` (or a duplicate) isn't in `attempt.itemIds`, before grading.

# 8. Code review (`/code-review high`)

Run on `7b7be1e` (`feat/api-hardening`). **No blocking bug.** It confirmed the pipe, the five body checks, the non-global regexes, the build config and the README match the plan, and that no #107 file is touched. Four findings:

| # | Finding | Severity | What I did |
|---|---|---|---|
| 1 | A chapter-test submit with clean unknown `answers[].itemId`s is accepted and the attempt decided | Pre-existing | **Pushed back: out of scope.** L.6.a covers malformed ids, and P4 keeps clean ids as they were. It was already raised to the PM in tech.md section 8. Logged in section 7 with the fix shape |
| 2 | The CI step isn't on the branch | Nit | **Already deviation 2.** A credential block, not a code choice. The commit is ready on `feat/api-hardening-ci`, and the Lead was told |
| 3 | The fake's strictness covers only `find*`; a NUL in an `upsert`/`update` `where` would pass on the fake but 500 on Postgres | Nit | **Fixed** (`e04e4b6`). Every model method now checks `args?.where`. Methods without a `where` (`create`, `createMany`) are unaffected. All three HTTP specs and the full suite stay green, and H6 is unchanged |
| 4 | The README names four variables, which reads as the whole list | Nit | **Fixed** (`5c9ea09`). It says every variable is in `.env.example` and the four are the main ones. The plan's content is unchanged; only the wording is |

# 9. PR

[#133](https://github.com/amshahed/sensei/pull/133) `fix(api): production start works; malformed ids get a 400 (L.6.a, L.6.b)`, base `main`, head `5c9ea09`. The body maps P1 to P4 to evidence. Not merged.
