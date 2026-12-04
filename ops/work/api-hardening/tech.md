# Tech plan: api-hardening (L.6.a)

Written by the Tech Lead, 2026-12-04, against `main` at `893570c`. Brief: `ops/work/api-hardening/brief.md`. Technical decision: **L.6.b** in `decisions.md`.

---

# 0. What the code does today (read and measured, not assumed)

## 0.1 The build root

- `apps/api/tsconfig.json` has no `include` and no `rootDir`. `tsconfig.build.json` extends it and only adds `exclude` (`node_modules`, `test`, `dist`, `**/*spec.ts`, `src/testing`).
- With no `include`, TypeScript compiles every `.ts` under `apps/api` that isn't excluded. Outside `src/` that is exactly one file: `prisma/seed.ts` (`test/app.e2e-spec.ts` is excluded).
- With no `rootDir`, the output root is the common folder of all inputs, so `apps/api` itself. Hence `dist/src/main.js` and `dist/prisma/seed.js`.
- **Measured** (scratch `outDir`, main checkout untouched): `tsc -p` on today's build config emits `src/…` and `prisma/seed.js`. The same config plus `"include": ["src"]` and `"rootDir": "src"` emits the **same file set** as today's `dist/src/`, at `dist/`. Every emitted `.js` is byte-identical (only source-map paths differ).
- **Measured:** `nest build -p <that config>` then `node <out>/main.js` with no database boots ("listening") and `GET /health` is 200.
- `prisma/seed.ts` never runs from `dist`: `package.json` `"prisma": { "seed": "ts-node prisma/seed.ts" }`. Compiling it into the API is dead output.
- **`nest start` (used by `start`, `start:dev`, `start:debug`)** runs `dist/<sourceRoot>/main.js` if it exists, else `dist/main.js` (`@nestjs/cli` 11.0.23, `actions/start.action.js:113-115`). That is why `start:dev` works today and why it keeps working after the fix. `deleteOutDir: true` empties `dist` before every build, watch mode included (`build.action.js:78`), so a stale `dist/src/main.js` can't be picked up.
- **Everything else that reads the configs:**

| Consumer | Config it reads | Effect of changing only `tsconfig.build.json` |
|---|---|---|
| `nest build`, `nest start` | `tsconfig.build.json` (Nest default) | Output moves to `dist/main.js`; `start:dev`/`start:debug` fall back to it |
| `pnpm typecheck` (`tsc --noEmit -p tsconfig.json`) | `tsconfig.json` | None. `prisma/seed.ts` and `test/` stay type-checked |
| `db:seed` (`prisma db seed` → `ts-node prisma/seed.ts`) | `tsconfig.json` | None |
| `ingest:*`, `authoring:*` (`ts-node`) | `tsconfig.json` | None |
| Jest (`ts-jest`), `test:e2e` | `tsconfig.json` | None |
| ESLint (`projectService`) | nearest `tsconfig.json` | None |
| Turbo `build` outputs `dist/**` | n/a | None. The cache key includes `tsconfig.build.json`, so it rebuilds |
| CI (`.github/workflows/ci.yml`) | runs `pnpm build`, never runs `dist` | None (one assertion added, section 2) |
| Dockerfiles | none exist | n/a |
| README | no production steps | Gains them (section 2) |
| `ops/` | only historical test records say `node dist/src/main.js` (`22a-outline-gaps`, `check-explanation`, `answer-limits`) | Records stay as written. A gotcha line points future Testers to `dist/main.js` (task 9, after merge) |

- **`__dirname`-relative paths.** `authoring/outline-compiler.ts:38`, `authoring/corrections-log.ts:5`, `ingest/supplement.ts:58`, `ingest/vocab.ts:48` and `authoring/grader-check.ts:51` resolve data files from `__dirname`. None is imported by the served API (checked: only `src/testing/compiled-outline.ts` imports `authoring/`). Today their compiled copies sit one level too deep (`dist/src/authoring/…` resolves `../../data` to `apps/api/dist/data`). After the fix `dist/x/y.js` has the same depth as `src/x/y.ts`, so they would resolve correctly if ever run compiled. `japanese-tokenizer.ts` resolves kuromoji's dictionary through `require.resolve`, so it is layout-independent.

## 0.2 Every id the API reads from a request

Route params (all eight; there are no others, `grep @Param`):

| Route | Param | First use | NUL on `main` | U+0001 / DEL / U+0080 on `main` |
|---|---|---|---|---|
| `GET /lessons/:id` | `id` (id or slug) | `lesson.findFirst` (`lessons.service.ts:28`) | 500 | 404 |
| `POST /lessons/:id/complete` | `id` | `lesson.findFirst` (`:51`) | 500 | 404 |
| `POST /checks/:id/answer` | `id` | `check.findUnique` (`checks.service.ts:66`) | 500 (F5, measured) | 404 |
| `POST /reviews/:itemId/answer` | `itemId` | `item.findUnique` (`reviews.service.ts:49`) | 500 (F5, measured) | 404 |
| `POST /practice/sessions/:sessionId/answer` | `sessionId` | `practiceSession.findUnique` (`practice.service.ts:189`) | 500 | 404 |
| `POST /chapters/:chapterId/assessment` | `chapterId` | in memory (`assessments.service.ts:128`) | 404 | 404 |
| `POST /assessments/:attemptId/submit` | `attemptId` | `assessmentAttempt.findUnique` (`:219`) | 500 | 404 |
| `POST /placement/:attemptId/answer` | `attemptId` | `placementAttempt.findUnique` (`placement.service.ts:106`) | 500 | 404 |

A lone surrogate can't reach a route param: Express answers 400 `Failed to decode param` (F5, measured).

Body ids (exactly the five in P3; streak, reminders and onboarding bodies carry no ids):

| Route | Field | What happens on `main` |
|---|---|---|
| `POST /practice/sessions` | `scope.id` (module or chapter) | `chapter.findUnique` / `module.findUnique` (`practice.service.ts:267-272`): **500** on NUL or a lone surrogate |
| `POST /practice/sessions/:sessionId/answer` | `itemId` | in memory, `session.itemIds.includes` (`:196`): 400 (404 if the session doesn't exist) |
| `POST /placement/:attemptId/answer` | `itemId` | in memory (`placement.service.ts:116-124`): 400, but **409** if the attempt is already done |
| `POST /assessments/:attemptId/submit` | `answers[].itemId` | **Not refused at all.** `answers` becomes a map by itemId (`assessments.service.ts:240`); grading walks `attempt.itemIds` (`:250`). An unmatched itemId is silently dropped, its question is scored blank, and the attempt is **decided and written** (201) |
| `POST /curriculum/relocate` | `chapterId` | in memory (`curriculum.service.ts:72-74`): 404 |

## 0.3 Spikes run for this plan

Read-only Prisma lookups on the throwaway branch `test-open-check-followup` (`br-winter-poetry-baq6sbs4`, direct host `ep-small-firefly-bath9jbb`, `default: false`, `primary: false`; the script refused any other host). Scripts were in the scratchpad and aren't kept.

1. **Which characters crash a lookup.** `check.findUnique`, `chapter.findUnique`, `lesson.findFirst({ OR: [id, slug] })` and `item.findMany({ id: { in } })`, each with `a?b`:
   - **NUL:** `PrismaClientUnknownRequestError`, Postgres **22021** `invalid byte sequence for encoding "UTF8": 0x00`. A 500.
   - **Lone high or low surrogate:** `PrismaClientKnownRequestError` `InvalidArg` (`lone leading surrogate in hex escape`). Prisma refuses it before Postgres. A 500. Only body ids can carry one.
   - **U+0001, DEL, U+0080, tab:** no error, no row. A 404.
2. **No stored id would be refused.** Ids and slugs matching U+0001–0008, U+000E–001F, U+007F–0084 or U+0086–009F: Item 0 of 1,625, Lesson 0 of 108 (id or slug; none has whitespace either), Chapter 0 of 17, Module 0 of 1, Check 0 of 874, PracticeSession 0 of 16, AssessmentAttempt 0 of 425, PlacementAttempt 0 of 159. NUL and lone surrogates can't be stored at all. The branch has the same content as live (108 lessons, 874 checks, 1,625 items).

---

# 1. Approach

## 1.1 The build: fix the output root, keep the script

- `apps/api/tsconfig.build.json` gains `"include": ["src"]` and `"compilerOptions": { "rootDir": "./src" }`. `nest build` then writes `dist/main.js`, and `start:prod` (`node dist/main`) works **unchanged**.
- `rootDir` is explicit, not just implied by `include`: if a file under `src` ever imports something outside it, the build fails with TS6059 instead of silently moving `main.js` again.
- CI asserts the entry exists after `pnpm build` (`test -f apps/api/dist/main.js`), so the README's last step can't silently break again.
- **Rejected: change the script to `node dist/src/main`.** One line, but it keeps the fragility. The output root is inferred from whatever happens to be in the compile; delete or move `prisma/seed.ts` and the entry moves back to `dist/main.js`, breaking the script the other way. It also keeps dead `seed.js` in the deploy and leaves every compiled `__dirname` path one level off.
- **Rejected: `entryFile: "src/main"` in `nest-cli.json`.** It fixes `nest start` only, not `start:prod`, and has the same inferred-root fragility.
- **Rejected: moving `seed.ts` into `src/`.** It would ship a seed script in the API build and change `db:seed`.

## 1.2 What a malformed id is

**An id is malformed when it contains a character that `answerText` (H.2.g) drops**:
- a control character that isn't whitespace: Unicode Cc except U+0009–000D and U+0085, so U+0000–0008, U+000E–001F, U+007F–0084, U+0086–009F;
- or half of a surrogate pair on its own.

Why exactly this set:
- It is the brief's own definition ("the same family H.2.f drops from answers"), so one rule covers answers and ids.
- **Tab, LF, VT, FF, CR and NEL stay allowed.** They don't crash a lookup (measured: 404), and P4 says an unknown id "without control characters", in H.2.f's sense, is still a 404. Refusing all of Cc would turn those 404s into 400s for no gain.
- **Lone surrogates are added** for body ids. That goes slightly beyond the brief's wording, but it closes the same 500 (Prisma `InvalidArg`, measured) on `scope.id`, and no real id can contain one. In an address Express already refuses them first.

**One definition in code.** `common/answer-text.ts` exports `hasDroppedCharacter(text)`, built from the same two regex sources it already uses (`DROPPED_CONTROLS`, `LONE_SURROGATE`), as non-global copies so `.test` keeps no state. A unit test proves it agrees with `answerText` on every UTF-16 code unit.

## 1.3 Address ids: one global pipe, registered in `app.module.ts`

- New `common/request-id.ts` holds `RouteIdPipe`, a Nest pipe (code that checks or converts a handler argument before the handler runs).
- `app.module.ts` registers it: `providers: [{ provide: APP_PIPE, useClass: RouteIdPipe }]`. `APP_PIPE` applies it to every route in every module.
- It acts **only when `metadata.type === 'param'`** (a route param). Body, query and custom-decorator arguments (`@CurrentUserId()`) pass through untouched, so:
  - answers keep H.2.f's rule (control characters dropped, the answer graded);
  - onboarding's text (#107) is never looked at;
  - `?tz=` is never looked at.
- On a malformed param it throws `BadRequestException(malformedId(<param name>))`. Otherwise it returns the value exactly as given.
- Nest runs pipes after guards, so sign-in (and #107's age guard, once merged) still decide first. Nothing is read: the handler never runs.
- **Why `app.module.ts`:** the HTTP harness boots `AppModule` (`testing/http-app.ts`), so the guard is live in every HTTP spec. `main.ts`'s `useGlobalPipes` would be invisible to them. `auth.module.ts` is a #107 file.
- **Rejected:**
  - **Per-param pipes** (`@Param('id', IdPipe)` on eight handlers). Explicit, but the next route can forget it, and P2 says "every route that takes one".
  - **Middleware.** It runs before routing, so it doesn't have the decoded params. It would have to re-decode the raw path and would also refuse unknown paths that are a 404 today.
  - **A guard.** Guards are for who may call, and the global guards live in `auth.module.ts` (#107).
  - **`main.ts`'s `useGlobalPipes`.** Invisible to the harness.

## 1.4 Body ids: the controller that owns the body checks it

- `common/request-id.ts` also exports `assertWellFormedId(value, field)`, which throws the same 400.
- Each of the four controllers calls it **after** its existing shape guard and **before** the service:

| Controller | Call |
|---|---|
| `practice.controller.ts` `start` | `scope.id` when `kind` is `module` or `chapter` (`weakest` has no id and the controller already drops it) |
| `practice.controller.ts` `answer` | `itemId` |
| `placement.controller.ts` `answer` | `itemId` |
| `assessments.controller.ts` `submit` | each `answers[i].itemId`, field named `answers[i].itemId` |
| `curriculum.controller.ts` `relocate` | `chapterId` when it isn't `null` |

- This follows the existing pattern: hand-written type guards plus `BadRequestException` in controllers (H.2.g point 5).
- **Rejected: a global pipe that also inspects bodies.** A pipe doesn't know the route, so it would need a field-name rule (`*Id`), and it would see answers and onboarding's body (#107). L.6.a and H.2.g both rejected global body handling.
- **Rejected: checks in the services.** The controller check is already before any read, so the service specs needn't change, and the HTTP spec proves no write.

## 1.5 Every malformed id gets 400, including the ones refused in memory

The brief (3.2, third bullet) keeps whatever 4xx an in-memory match gives today. I refuse every malformed id with 400 instead. P2 and P3 allow "a bad request or not found", so no promise changes. Reasons:
- **The brief's premise is wrong for one field.** A chapter-test answer's itemId isn't refused today (section 0.2): a NUL itemId gives 201 and decides the attempt. P3's "nothing about the learner's progress changes" needs a check there anyway.
- **Placement isn't "400 or 404" either.** Once the attempt is done, a NUL itemId gets 409.
- **The global pipe changes `chapters/:chapterId/assessment` from 404 to 400 regardless.** Special-casing one param to keep its 404 would be worse than one rule.
- **One rule doesn't depend on service internals.** An in-memory match today can become a lookup tomorrow and bring the 500 back.
- **The cost is three calls**, and the Tester must exercise all five fields anyway.
- What changes: only requests with a malformed id, which no real client sends. Every clean id, known or unknown, behaves exactly as before (P4).

**The message.** `Malformed id: <field> contains a control character or an unpaired surrogate.`, where `<field>` is the route param's name (`id`, `itemId`, `sessionId`, `chapterId`, `attemptId`) or the body path (`scope.id`, `itemId`, `answers[3].itemId`, `chapterId`). It never echoes the id, like `ANSWER_TOO_LONG` never echoes the answer.

## 1.6 The README's production steps

A new section, **"Production build and start (API)"**, after Database:

```bash
pnpm install --frozen-lockfile
pnpm --filter @sensei/types build     # the API compiles and runs against the shared types' build
pnpm --filter api prisma:generate     # the Prisma client the API is compiled against
pnpm --filter api build               # apps/api/src → apps/api/dist
pnpm --filter api start:prod          # node dist/main, run from apps/api
```

Then, in short bullets:
- The database must already be migrated (`prisma:deploy`, the Database section above).
- Configuration comes from the environment, or from `apps/api/.env` if present, because `start:prod` runs in `apps/api`. Variables are listed in `apps/api/.env.example`: `DATABASE_URL`, `PORT` (default 3000), `CORS_ORIGIN`, `GEMINI_API_KEY`.
- **`CLERK_SECRET_KEY` (or `CLERK_JWT_KEY`) must be set on any API that others can reach.** Without either, the API runs in dev-stub mode (`auth/clerk.ts:25`): no sign-in, and anyone can act as any user through the `x-dev-user-id` header. A production section that leaves this out invites the worst mistake a first deploy could make, so it is one line here. Setting the keys on Railway stays with the deploy unit.
- Check: `curl http://localhost:3000/health`.

**Prerequisites line.** It says "Node >= 20", but `package.json` `engines` is `>=22.13`, pnpm 11 needs it, and CI uses 22. It becomes "Node >= 22.13 (CI uses Node 22)". A fresh copy on Node 20 would fail at `pnpm install`, so this is part of "works on a fresh copy".

The Railway line is not rewritten (brief 3.3).

## 1.7 The F4 comment (`assessments.service.ts:273-275`)

Today:

```ts
          // Over the limit (H.2.f): wrong and scored, like a blank answer, so
          // the test can still be decided (I.4.d.b). Nothing reads it: no
          // matcher, no grader, and it is never kept on the attempt.
```

Becomes, exactly:

```ts
          // Over the limit (H.2.f): wrong and scored, like a blank answer, so
          // the test can still be decided (I.4.d.b). Nothing reads it: no
          // matcher, no grader. It is never kept as a pending verdict
          // (I.4.d.d), and the decided attempt stores it cut to its first
          // 1,000 characters (code points).
```

Checked against the code: `keep: false` keeps it out of `keepPending` (`:480`). `answer` is `testAnswer`'s cut text, and `stored.items` writes it on the claim (`:364`).

---

# 2. Changes

| File | Change |
|---|---|
| `apps/api/tsconfig.build.json` | Add `"include": ["src"]` and `"compilerOptions": { "rootDir": "./src" }`. Keep `exclude` as is |
| `apps/api/src/common/answer-text.ts` | Export `hasDroppedCharacter(text: string): boolean`, from non-global copies of `DROPPED_CONTROLS` and `LONE_SURROGATE` (`new RegExp(X.source, 'u')`). No change to `answerText` |
| `apps/api/src/common/request-id.ts` (new) | `malformedId(field)`, `isMalformedId` (= `hasDroppedCharacter`), `assertWellFormedId(value, field)`, and `RouteIdPipe`. With `@Param()` and no name, the pipe checks each string value of the params object under its key; nothing in the codebase does that today, but it must not slip through |
| `apps/api/src/app.module.ts` | `providers: [{ provide: APP_PIPE, useClass: RouteIdPipe }]` |
| `apps/api/src/practice/practice.controller.ts` | `assertWellFormedId` on `scope.id` (module or chapter) and on `itemId` |
| `apps/api/src/placement/placement.controller.ts` | `assertWellFormedId(body.itemId, 'itemId')` |
| `apps/api/src/assessments/assessments.controller.ts` | Each `answers[i].itemId` |
| `apps/api/src/curriculum/curriculum.controller.ts` | `chapterId` when not `null` |
| `apps/api/src/assessments/assessments.service.ts` | Comment only (section 1.7) |
| `apps/api/src/testing/http-app.ts` | Small extension: every `find*` method of the fake rejects its `where` through `assertPostgresText`, as Postgres (22021) and Prisma (`InvalidArg`) do (section 5.3) |
| `apps/api/src/common/answer-text.spec.ts` | New cases for `hasDroppedCharacter` |
| `apps/api/src/common/request-id.spec.ts` (new) | Unit tests for the predicate, `assertWellFormedId` and the pipe |
| `apps/api/src/malformed-ids.integration.spec.ts` (new) | HTTP spec on the shared harness |
| `README.md` | Production section, Node prerequisite |
| `.github/workflows/ci.yml` | After `Build`: a step `test -f apps/api/dist/main.js` |

- **No #107 file is touched.** Checked against `gh pr view 107 --json files`: not `auth.module.ts`, `users.controller.ts`, `onboarding.*`, `schema.prisma`, migrations, `packages/types/src/index.ts` or `app.integration.spec.ts`.
- **No new dependency.** `APP_PIPE` is in `@nestjs/core`.
- **No contract change for valid requests.** No route, DTO or shared type changes. The only new response is the 400 for a malformed id.

# 3. Data

- **None.** No schema, migration, shared type or live-data change. Nothing to roll back but the PR.
- `dist` layout changes from `dist/src/main.js` to `dist/main.js`. Any local `dist` is rebuilt by the next build; `deleteOutDir` removes the old layout.
- The two spikes (section 0.3) only read, and only on the throwaway branch.

# 4. Promise map

| Promise | Implementation | Proven by |
|---|---|---|
| **P1** production start works from the README, dev start unchanged | `tsconfig.build.json` `include` + `rootDir`; README section and Node line; CI `test -f` | Developer: build, `dist/main.js` present, `dist/src` and `dist/prisma` absent, `start:prod`/`start:dev`/`start:debug` boot. CI step. **Tester:** fresh clone of the PR, README steps verbatim, `start:prod` serves health, a lesson and a typed check like `start:dev`; the same steps on `main` fail at `start:prod` (section 6.1) |
| **P2** malformed address id → 400, never 500, nothing changes | `RouteIdPipe` via `APP_PIPE` in `app.module.ts` | `request-id.spec.ts` (U1–U4); HTTP H1, H6; Tester section 6.2 on real Postgres, both builds, with row hashes |
| **P3** malformed body id → 400, never 500, nothing changes | `assertWellFormedId` in four controllers | HTTP H3, H6; Tester section 6.3, both builds |
| **P4** real ids unchanged; unknown clean ids still 404 | Same predicate as H.2.g; the pipe returns values untouched and ignores non-param arguments; spike 2 shows no stored id matches | `answer-text.spec.ts` (A1), U2, U3; HTTP H2, H4, H5; all existing suites green; Tester section 6.4 |
| F4 comment (no promise) | Section 1.7 | Tester reads the diff |

# 5. Test plan

## 5.1 Unit: `common/answer-text.spec.ts` (new cases)

- **A1.** For every UTF-16 code unit `c` from U+0000 to U+FFFF: `hasDroppedCharacter('x' + c + 'x') === (answerText('x' + c + 'x') !== 'x' + c + 'x')`. Plus a sample of astral pairs (emoji, U+10000, U+10FFFF), each `false`. This pins "one definition".
- **A2.** `hasDroppedCharacter` is stateless: calling it twice on the same malformed string gives `true` both times (guards against a `g` regex slipping in).

## 5.2 Unit: `common/request-id.spec.ts` (new)

- **U1. Refused:** every code point in U+0000–0008, U+000E–001F, U+007F–0084, U+0086–009F, alone and inside `ja:vocab:心`; a lone high and a lone low surrogate.
- **U2. Allowed:** tab, LF, VT, FF, CR, NEL, space, U+00A0, `😀`, the empty string, and real id shapes: `ja:vocab:心`, `ja:kana:a`, `cmwjts1nx00049os92oiramzi`, `foundation-ja-ch12-l04`.
- **U3. The pipe:**
  - `{ type: 'param', data: 'itemId' }` with `'a\u0000'` throws `BadRequestException`; the message is exactly `malformedId('itemId')` and doesn't contain the value;
  - a clean param is returned as the same value;
  - `type` `'body'`, `'query'` and `'custom'` with a NUL inside (as a string and inside an object) are returned as the same reference: answers, onboarding and `?tz=` are never refused by it;
  - `@Param()` with no name: an object whose second key holds a NUL is refused under that key's name.
- **U4.** `assertWellFormedId` throws the same 400 for a body field and returns nothing for a clean one.

## 5.3 HTTP: harness extension and new spec

**Harness extension (`testing/http-app.ts`).** After `fake` is built, wrap every method whose name starts with `find` on every model: run `assertPostgresText(args?.where)` and return a rejected promise on failure, then call the original. About ten lines, in one place.
- It reuses the existing helper (NUL and lone surrogates).
- A comment names the real errors: Postgres 22021 for NUL in a lookup, and Prisma `InvalidArg` for a lone surrogate (section 0.3).
- U+0001 and the other controls still read as "no row", as on Postgres.
- If an existing spec breaks because of this, that is a real NUL read and a finding. Don't relax the fake.

**New spec `src/malformed-ids.integration.spec.ts`.** It uses `memoryPrisma` and `bootHttpApp` and follows `answer-limits.integration.spec.ts`: a few kana and vocab items, one TYPED check, one describe per promise. Every refused request also asserts:
- `db.snapshot()` is unchanged;
- `llm.parseJson` and `http.streak.record` are not called;
- `res.body.message === malformedId(<field>)`.

| Case | Requests | Expected |
|---|---|---|
| **H1** (P2) | All eight routes, each with `%00`, `%01`, `%7F` and `%C2%80` inside an id (`chk-typed%00`, `ja:vocab:%E3%81%84%E3%81%AC%00`, …). Bodies are valid where the route takes one | 400 with the param's name |
| **H2** (P4, definition) | `%09` (tab) and `%C2%85` (NEL) inside an id on `/checks/:id/answer` and `/reviews/:itemId/answer` | 404, as before |
| **H3** (P3) | `POST /practice/sessions` with `scope` `chapter` and `module`, `id` = NUL, U+0001, lone high surrogate. Practice answer with `itemId` NUL on a seeded session. Placement answer `{ itemId: '\u0000', choices: null }` on any attempt id. A chapter test started over HTTP, then submitted with real answers plus one entry whose itemId has a NUL. Relocate `{ chapterId: '\u0000' }` | 400 with the body field's name. The chapter-test attempt is still `IN_PROGRESS` (`db.attempt(id).status`) |
| **H4** (P4) | A real typed check, right answer; a real review; a real practice-session answer; a chapter test started and submitted with real ids. Then unknown clean ids: `/checks/no-such-check/answer`, `/reviews/ja:vocab:none/answer`, `/practice/sessions/ps-none/answer`, `/assessments/att-none/submit`, `/chapters/ch-none/assessment` | 201 with the same verdicts as today; then 404 on each unknown id |
| **H5** (P4, answers untouched) | `POST /checks/chk-typed/answer` with `{ answer: 'いぬ\u0000' }` | 201, correct (H.2.f still applies) |

**H6. Red on `main`, recorded in `dev.md`.** With the `src` changes reverted, keeping only the harness extension and the new spec, run the spec and record which cases fail and how. Expected:
- `checks`, `reviews`, `practice/sessions/:id` and `assessments/:id` with `%00` give **500** (the fake's read refusal, the real failure mode);
- the chapter-test body case gives **201 and a decided attempt**;
- `chapters/:chapterId` gives 404;
- `%01` and the like give 404;
- `lessons`, `placement`, practice start and relocate give 500 for **any** id, because the harness has no `lesson`, `placementAttempt`, `chapter` or `module` model and stands in the curriculum without `relocate`. That proves nothing about NUL; the Tester's real-Postgres run is the evidence for those four.

Don't extend the harness to model lessons, placement, chapters or modules. That is more than this unit needs, and section 6 covers them on real Postgres.

## 5.4 Full verification

`pnpm typecheck && pnpm lint && pnpm test`, then `pnpm build` and `test -f apps/api/dist/main.js`. Existing suites (`answer-limits.integration.spec.ts`, `app.integration.spec.ts`, every unit spec) stay green unchanged. The global pipe runs under `app.integration.spec.ts` too, which sends no control-character ids (checked).

# 6. What the Tester compares against `main`

**Setup.**
- **Two fresh clones** of the public repo (`git clone https://github.com/amshahed/sensei`) in the Tester's scratchpad: one at the PR head, one at its merge base on `main`. No `node_modules`, no `dist`. Assert `test ! -e apps/api/.env` in both, so no live URL can be picked up.
- **Never run `start:prod` or `start:dev` in the main checkout.** It runs in `apps/api` and would load the live `.env`.
- **Database:** only `test-open-check-followup` (`br-winter-poetry-baq6sbs4`), direct host `ep-small-firefly-bath9jbb` (not the pooler). Check `list_branches` shows it non-default before any write, and assert the host in `DATABASE_URL` before every start. No other Neon branch is created, read or written.
- **Environment:**
  - `DATABASE_URL` set to the throwaway branch;
  - `PORT` chosen;
  - `CLERK_SECRET_KEY`, `CLERK_JWT_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY` and `VOYAGE_API_KEY` empty, for dev-stub auth and no paid calls.
  Setting environment variables is not an added README step.
- **Learners.** Use fresh `tst-ah-*` learners. A learner with learned items for practice can be one of the `tst-al-*` learners left on the branch by answer-limits, or built by answering checks. Placement needs a learner who has done the intake (`POST /onboarding/intake`, then `POST /placement`).
- **Before and after every refused request,** hash the learner's rows with a read-only query: `User`, `ItemMasteryState`, `LessonCompletion`, `PracticeSession`, `PracticeAttempt` (via its sessions), `AssessmentAttempt`, `PlacementAttempt`, `UserChapterMark`, `UserLessonSkip`, `StudyDay`.

## 6.1 P1, fresh clone

- **PR clone:** run the README's production block verbatim. Then:
  - `dist/main.js` exists and `dist/src` doesn't;
  - `GET /health` is 200;
  - `GET /lessons/<a live slug>` and `GET /lessons/<its id>` are 200;
  - a TYPED check with a fixed answer gets one right and one wrong answer.
- Stop it and run `pnpm --filter api start:dev` in the same clone, then `start:debug`. Each boots and gives the same health, lesson and verdicts. Multiple-choice options are shuffled per request (B.2.f), so compare lessons with options sorted.
- **`main` clone:** the same commands. `start:prod` fails with `Cannot find module '…/apps/api/dist/main'`. Record it. For the id runs below, start `main` with `node apps/api/dist/src/main.js` from `apps/api`.

## 6.2 P2, both builds

All eight routes, each with `%00` and `%01` in the id. One run also uses `%7F` and `%C2%80` on two routes.

| Expected | Routes |
|---|---|
| `main`: **500** on NUL | lessons ×2, checks, reviews, practice session, assessment submit, placement |
| `main`: 404 on NUL | `chapters/:chapterId/assessment` |
| `main`: 404 on `%01` | every route |
| PR: **400** `Malformed id: <param> …` | every route and character |

On every refused request, the learner's row hash is unchanged.

## 6.3 P3, both builds

| Field | `main` | PR |
|---|---|---|
| Practice start, `scope.id` NUL (chapter and module) | 500 | 400 |
| Practice start, `scope.id` `"\ud800"` (JSON escape) | 500 | 400 |
| Practice answer `itemId` NUL, real session | 400 | 400 |
| Placement answer `itemId` NUL, attempt in progress | 400 | 400 |
| Placement answer `itemId` NUL, attempt done | 409 | 400 |
| Chapter-test submit, one `answers[].itemId` with NUL, real attempt | **201 and the attempt decided** | 400, attempt still `IN_PROGRESS` |
| Relocate `chapterId` NUL | 404 | 400 |

Row hashes are unchanged on every PR-side refusal.

## 6.4 P4, both builds, identical responses

- **Real ids:** a lesson by id and by slug; a typed check, right and wrong; a review item; a chapter test start and submit; practice start on a real chapter and a real module, and one answer; a placement answer in order; relocate to a skipped chapter, if a learner has one.
- **Unknown clean ids:** 404 on every route that gave one before.
- **Tab** (`%09`) in an address id: 404 on both.

**Comment.** Read the diff at `assessments.service.ts:273-277` against section 1.7.

# 7. Risks

| Risk | What would show it | Mitigation |
|---|---|---|
| A future route param that is free text and could legitimately hold a control character | A 400 on it | No such route today. A URL path has no legitimate use for these characters. The pipe's comment states the rule |
| Something outside the repo runs `dist/src/main.js` | "Cannot find module" | Nothing in the repo or CI does (grep). Only historical test records mention it. Gotcha line after merge (task 9) |
| A `src` file later imports from outside `src` | TS6059 at build | Intended: it fails loudly instead of moving the entry |
| Making the fake's reads strict breaks an existing spec | A red suite | That would be a real NUL read, so a finding. Answers never reach a `where` today (checked) |
| The harness can't show `main`'s real 500 for lessons, placement, practice start or relocate | H6 shows a missing-fake error, not the NUL | Stated in H6. The Tester's real-Postgres run is the evidence |
| The README steps drift from reality later | A failed deploy | CI asserts `dist/main.js`. The steps themselves are proven once, by the Tester's fresh clone |
| Interplay with #107 | A merge conflict, or a refused id before the age check | No shared file. Pipes run after #107's global guard, so a learner with no age answer gets the age refusal first. Still never a 500 |
| A rare 400-vs-404 difference confuses a client | A hand-built request gets 400 instead of 404 | Only for malformed ids. The app never sends one |

# 8. Notes for the PM (the Lead relays; no promise changes)

- **Brief section 1, "already matched in memory and give a 400 or 404 today": wrong for a chapter-test answer's item.** On `main`, an unknown or NUL itemId in `answers[]` is silently ignored, its question is scored blank, and the attempt is decided (201, written). See `assessments.service.ts:240,250`. P3 needs a check there, which this plan adds.
- **Placement answer:** once the attempt is done, a NUL itemId gives 409, not 400 or 404.
- **Brief 3.2, third bullet ("that stays"):** this plan refuses every malformed id with 400, including the in-memory ones (section 1.5). P2 and P3 allow it, and nothing a learner sees changes. If the PM wants the old codes kept, the cost is per-route special cases in the pipe and the controllers.
- **"Possibly other control characters" (brief section 1):** measured. Only NUL crashes a lookup. U+0001, DEL, C1 and tab give "not found". So on `main` the U+0001 evidence is a 404, which becomes 400.
- **Lone surrogates in body ids** are a 500 on `main` for practice start (Prisma refuses them). They are refused too, under the same definition as H.2.g.
- **README:** one line warns that an API without the Clerk keys is in dev-stub mode. The Prerequisites line is corrected to Node ≥ 22.13.

# 9. Out of scope

- The deploy itself: Railway settings, migrations on deploy, CORS, the Railway README line, logging and the 413 log noise.
- `?tz=` on streak and reminders (not an id; the pipe ignores queries).
- Onboarding's text (#107).
- Answers (H.2.f), and NEL (L.6.a point 4).
- Tab, LF, VT, FF, CR and NEL inside ids: still 404, as today.
- Placement `choices` (answer values, matched in memory).
- The `x-dev-user-id` header: Node's HTTP parser already refuses control characters in header values.

# 10. Tasks (one Developer pass, in order)

1. **Build root.** Edit `apps/api/tsconfig.build.json` (section 2). Run `pnpm --filter api build`. Check `dist/main.js` exists and `dist/src`, `dist/prisma` and `dist/testing` don't. In the worktree (no `.env`, so no database), run `pnpm --filter api start:prod` with `PORT` set and the Clerk keys empty: "listening", and `curl /health` 200. Then `start:dev` and `start:debug`, each to "listening", then stop.
2. **CI.** Add the `test -f apps/api/dist/main.js` step after `Build` in `.github/workflows/ci.yml`.
3. **Predicate.** Add `hasDroppedCharacter` to `common/answer-text.ts`, with A1 and A2 in `answer-text.spec.ts`.
4. **`common/request-id.ts`** (`malformedId`, `isMalformedId`, `assertWellFormedId`, `RouteIdPipe`) and `request-id.spec.ts` (U1–U4).
5. **Register** `RouteIdPipe` as `APP_PIPE` in `app.module.ts`.
6. **Body ids** in the four controllers (section 1.4 table).
7. **Harness and HTTP spec.** Make the fake's `find*` reads strict in `testing/http-app.ts`, then write `malformed-ids.integration.spec.ts` (H1–H5). Run H6 (revert `src`, keep the harness and the spec) and record the result in `dev.md`.
8. **README and comment.** The production section and Node line (section 1.6). The F4 comment, exactly as in section 1.7.
9. **Verify and hand over.**
   - `pnpm typecheck && pnpm lint && pnpm test && pnpm build`. Run `/code-review high` on the diff.
   - Open the PR and write `dev.md`.
   - **After merge (Lead, not in the PR):** add to `ops/PROJECT.md` Gotchas: "The API's build entry is `apps/api/dist/main.js` (since api-hardening, L.6.b). Older test records say `dist/src/main.js`."
