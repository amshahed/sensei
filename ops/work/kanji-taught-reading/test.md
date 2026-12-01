# Test: a kanji's reading is the one its lesson teaches

Tester, 2026-12-01. PR #123, branch `feat/kanji-taught-reading`.

# Verdict: PASS

- **Commit:** `ce6a4df1dcdb2d422aeee146aa8132ee77022e9e`, on top of `main` `cb0aa47` (merge base = current `main`).
- **Condition for the live apply (tech.md 3.6):** run it right after the merge and before any Alpha run or other use of placement. The interim state is acceptable (section 4) but is not the promised state.
- **Branch left applied:** `test-open-check-followup` (`br-winter-poetry-baq6sbs4`) at hash **`184a498e83ad2d8fe8687906addc14fc`**, invariant 0.
- No finding blocks merge. Every finding is justified in section 5.

---

# 1. Setup

- Own detached worktrees: `.claude/worktrees/tester-ktr` at `ce6a4df` and `.claude/worktrees/tester-ktr-main` at `cb0aa47` (the `main` baseline). Neither has an `.env`. Both are still in place and clean; remove with `git worktree remove .claude/worktrees/tester-ktr` and `git worktree remove .claude/worktrees/tester-ktr-main`.
- **Database:** `describe_branch` on `br-winter-poetry-baq6sbs4`: name `test-open-check-followup`, `Default: false`, not protected. Confirmed before any write.
- The URL came from `get_connection_string` (pooler host). I used the direct host `ep-small-firefly-bath9jbb.c-8…`. It was passed only as an inline `DATABASE_URL` under `env -i`, and never written to a file.
- **Host guard.** A preload (scratchpad `db-guard.js`) exits 97 unless the host is the branch's.
  - It refused a missing URL and the live host `ep-royal-night-baymfkxg…`. I checked both before use.
  - Every ingest, query and API process printed `DB_HOST_OK ep-small-firefly-bath9jbb…`.
- MCP writes to the branch: the rollback SQL and the seeding of fresh `tkr-` learners (mastery rows, a chapter pointer, chapter marks), each with an explicit `branch_id`.
- Never connected to the default branch. Never touched `test-age-confirmation`. Created or deleted no Neon branch.
- **Secret sweep:** `grep -r npg_` over the scratchpad, my worktrees and `ops/` finds only three prose lines that describe running that grep (`exact-meaning-grading/dev.md:82`, `exact-meaning-grading/test.md:38`, `kanji-taught-reading/dev.md:58`). No credential is in any file.
- **Test data on the branch:** 140 fresh `tkr-*` users (0 existed before), with their placement attempts, mastery rows, chapter marks and 16 assessment attempts. No other user or content row was touched, except the kanji rows during the rehearsal.

# 2. Evidence

## 2.1 Verification commands

| Command | Result |
|---|---|
| `pnpm typecheck && pnpm lint && pnpm test` | Green, but turbo replayed the cache ("FULL TURBO"), so it doesn't count |
| The same with `--force` (0 cached) | typecheck 4/4, lint clean, **API 68 suites, 1765 tests passed**, exit 0 |
| CI `verify` on `ce6a4df` | success (check run `head_sha` = `ce6a4df`) |
| `git diff cb0aa47 -- '*.spec.ts'` removed lines | Only the planned rewrite: the old title and three assertions of `placement-questions.spec.ts` "kanji: reading + meaning parts…". Every other existing test is byte-identical |
| Overlap with PR #107 | `comm -12` of both PRs' file lists: 0 files |
| **#107 merged onto `ce6a4df`** (scratch worktree, `--no-commit`, no conflicts) | `tsc --noEmit` clean; **71 suites, 1788 tests passed**. No interaction. Worktree removed afterwards |
| Fixture faithfulness | All 103 items built from `__fixtures__/kanjidic2-n5.json` deep-equal those built from the full `kanjidic2-en-3.6.2.json`, with the committed supplement and in the same order |

## 2.2 Code review

`/code-review high 123` ran on the PR. It reported two "important" findings and four nits. I verified each one; dispositions are in section 5 (F2 to F6). None is a steady-state bug.

## 2.3 Readers of `Item.reading`, checked independently

- `grep -rn "\.reading\b"` over `apps/api/src`, excluding specs.
- Besides the plan's table:
  - `lesson-prompter.ts:76` and `skeleton-prompter.ts:107` are VOCAB only.
  - `learner-surface.ts:15` is VOCAB only.
  - `ingest/refs/tatoeba.ts:87` skips KANJI.
  - `authoring/outline-compiler.ts compile()` skips kanji ids.
- **The plan's reader table is complete.**
- Mobile shows `reading` only in `CurriculumScreen.tsx:321` (outline key items) and on teach example blocks. Nothing shows `LessonItemDto.reading`.

# 3. Rehearsal and the hard constraint (on the branch, my own hash checks)

## 3.1 Apply, rollback, re-apply

| # | Step | Result |
|---|---|---|
| 0 | Starting state (the Developer's) | Hash `184a498e…`, invariant 0. Dry run: `0 of 103` |
| 1 | **Rollback A**: tech.md 3.5 SQL via MCP, `RETURNING i.id` | 20 ids returned. Hash **`e90e65bd3ee98a01850fa87c50a1aab3`**, invariant 0 |
| 2 | Dry run (PR code) | **Exactly 20 lines**, then `20 of 103 N5 kanji rows would change; nothing written`. Sorted `diff` against the tech.md 3.1 table (extracted mechanically from tech.md) is **empty** |
| 3 | Bad supplement entries (section 3.2) | All refused. Hash still `e90e65bd…`; the newest kanji `updatedAt` is unchanged (23:03:49.963Z, the Developer's run) |
| — | Old-state runs | `main` build (today) and PR build (interim) exercised here (section 4, section 6) |
| 4 | **Apply #1** (`ingest:items kanji --source …`) | `upserted 103`. Hash **`184a498e…`**, invariant 0, `Item` count 1625 unchanged. Dry run `0 of 103` |
| 4b | Field diff of all 103 rows, old vs new | `reading` changed on 20 rows; `display`, `meaning` and `data` changed on **0** |
| 5 | **Rollback B** (tech.md's *preferred* path: `readings` block removed in my worktree, ingest re-run) | Dry run lists the same 20 rows **reversed** (diff against the reversed 3.1 table is empty). Apply. Hash back to **`e90e65bd…`** |
| 6 | **Re-apply #2** (committed supplement, file restored with `git checkout`) | Dry run = 3.1 (20 lines), apply. Hash **`184a498e…`**, invariant 0. Dry run `0 of 103` |

**Final state: `184a498e83ad2d8fe8687906addc14fc`.** It equals the Developer's `H_after`. 8 verb rows; 0 where `reading` ≠ `data.word_reading`; 0 untrimmed readings.

## 3.2 The ingest refuses a reading that isn't the kanji's own

Each entry was put into my worktree's `kanji-supplement.json` and run with `--dry-run` and then for real against the branch. I used kanji late in KANJIDIC2 file order (六 at index 101, 来 at index 99), so a partial write before the throw would have changed the hash.

| Entry | `--dry-run` | apply | Message |
|---|---|---|---|
| `六: "ろく"` (taught reading, wrong script) | exit 1 | exit 1 | `"ろく" isn't a KANJIDIC2 reading of 六 (ロク, リク, む, む.つ, むっ.つ, むい)` |
| `六: "ロッ"` (invented) | exit 1 | exit 1 | `"ロッ" isn't a KANJIDIC2 reading of 六 (…)` |
| `来: "ライ"` (real reading, not its verb) | exit 1 | exit 1 | `来 is taught in the verb "く.る", so its reading must be that verb, not "ライ"` |
| `猫: "ねこ"` (not N5) | exit 1 | exit 1 | `kanji-supplement names 1 character(s) that aren't N5 kanji in this file: 猫` |

- Hash unchanged at `e90e65bd…` after all eight runs.
- `ingestKanji` builds and validates all 103 items before its first upsert (`kanji.ts:216`), so no bad entry can partly write.
- The worktree was restored and verified clean (`git status` empty).

**Every shown reading is canonical (real placements after the apply).**
- All 183 right answers are one of the asked kanji's own KANJIDIC2 readings.
- All 549 wrong choices are the canonical stored reading of some kanji row.
- Script: `canon.js` (scratchpad), which recomputes from the rows' `on_readings` and `kun_readings`.

# 4. The interim state (new code, old rows)

Measured with the PR build against the branch rolled back to `e90e65bd…`, which equals live as of the plan.

| | Today (`main` build, old rows) | Interim (PR build, old rows) |
|---|---|---|
| Outline | `ひと-`, `ちい.さい`, `まな.ぶ`, `コウ`, `く.う` | ひと, ちい(さい), まな(ぶ), こう, く(う): marks gone, readings still the dictionary's |
| Placement, 30 learners each | 1020 questions; 70 kanji answers wrong against the brief, across 20 of the 21 kanji (八 not sampled); 校 asked as `コウ` with katakana choices | 1020 questions; the changed kanji still answered with the old reading, in hiragana (15 seen; 六 not sampled); 校 = こう |
| Unaskable taught kanji (100 seeded draws each, the build's own compiled code) | none | **小 学 生 分** (0/100) |
| Quiz length, per-chapter picks | 34; 2 per chapter × 17 | 34; 2 per chapter × 17 (unchanged) |

**Judgment: acceptable, with the apply right after the merge.**
- **Nothing gets worse for a learner.** Every kanji asked in the interim has the same answer as today, minus the katakana. The four that drop out (小 ちい(さい), 学 まな(ぶ), 生 い(きる), 分 わ(ける)) are all answered *wrongly* today. 校 goes from コウ to the right こう.
- **Nobody can meet it.** There is no deployed API (Railway isn't provisioned). Live has 1 dev user and 0 placement attempts. Any attempt started in the interim keeps its own stored questions.
- **If the live apply hits its stop condition and is postponed,** leaving the code merged is still safe for the same reasons.
- **The reverse order is worse.** With the data applied before the merge, `main`'s code asks イチ/ダイ/ショウ in katakana among katakana choices (22 katakana readings). Merge first, then apply, as tech.md 3.6 says.
- `dev.md` §6 #3 and the code review name 3 dropped kanji; it is 4 (F1).

# 5. Findings

| # | Severity | Where | Scenario | Status |
|---|---|---|---|---|
| F1 | Low (docs) | `dev.md` §6 #3; tech.md 3.5 "still a valid state"; G.4.l "Reverse" | With the code merged and rows old (the interim, or a data-only rollback), **four** taught kanji stop being askable in placement (小 学 生 分), not three. 食 is asked as く(う) among verbs, and the other 15 changed kanji keep their old answers in hiragana. "Still a valid state" is true only in the sense of section 4: no worse than today | **Justified, no code change.** The Lead should record "4 kanji" in the journal with the apply. If the data is ever rolled back while the code stays, those 4 aren't asked |
| F2 | Low (hardening; code review "important" #1) | `placement-questions.ts:236`, `:125` | A verb kanji's answer is checked for brackets, not against its `data.word_reading`. A row with `reading = く.う` and `word_reading = た.べる` asks 食 as く(う), and puts く(う) in the verbs pool | **Justified.** That row exists only in the interim, where it is today's live behaviour (no regression), or after a hand edit. The ingest, the only writer, throws when both entries are set and differ. CI fails if a verb lacks its `readings` entry (F3). The applied branch has 0 mismatches over 8 verbs. Optional hardening for a later unit: return null when `readingKey(stored) !== readingKey(word_reading)` |
| F3 | Low (code review "important" #2 = Developer pushback 1) | `kanji.ts:104-113` | A verb in `words` but not in `readings` is stored with `kun[0]` without an ingest error | **Justified; pushback upheld.** Mutation (deleting `readings.食`) fails 7 named tests, including "the supplement names a reading for exactly the kanji the outline teaches" and "every verb kanji's reading is its verb". So it can't merge. The fallback is pinned by `kanji.spec.ts:162` ("…leaving its reading column alone"), which is already on `main` and which the plan keeps byte-identical. Live applies run from `main` after merge |
| F4 | Info (code review nit) | `placement-questions.ts:123-128` | `buildPools` doesn't apply the canonical-reading guard to distractors, so a hand-edited invented reading could appear as a wrong choice | **Justified.** The ingest refuses non-canonical readings (section 3.2). The invariant query is part of the apply runbook. 549 of 549 real distractors are canonical (section 3.2) |
| F5 | Info (code review nit = Developer pushback 4) | `placement.service.ts:251` | Each placement start also loads every vocab row's `data` | **Justified; pushback upheld.** 209,374 bytes of vocab `data` (1,380 rows), once per learner. `POST /placement` timings are indistinguishable: `main` 0.20–0.46 s, PR 0.18–0.40 s (6 each). Splitting would add a query the off-limits #107 fake would need to know about |
| F6 | Info (code review nit) | `placement-questions.ts:233` | An exact match on the untrimmed stored reading skips a row with stray whitespace | **Justified.** Intended (`dev.md` §7): the constraint is a verbatim KANJIDIC2 string. 0 untrimmed kanji readings on the branch; the ingest writes verbatim strings |
| F7 | Info (docs) | brief §1 "A side effect", §8; tech.md 1.3; G.4.l "Why" | "校 is never asked" today is false. On `main` with live-identical rows, the katakana pool has 4 entries, so 校 is askable in 100/100 draws and was asked as `コウ` (with katakana choices) in my 30-learner baseline | **No action on the PR.** The outcome (こう, asked) is right either way. The PM can note it in the brief; the decision log is append-only |

**The Developer's pushbacks** (`dev.md` §6): #1 upheld (F3), #2 upheld, #4 upheld (F5).
- **#2:** setting `readings.小 = "ちい.さい"` (canonical, okurigana, not a verb) fails 4 named tests. One is "every draw asks it…", which counts unaskable draws independently of the `TAUGHT` literal. The suite still loads, so the `ce6a4df` fix (no `expect` at module load) holds.
- Leaving adjectives to the PM (`dev.md` §8) is right. Refusing okurigana in the ingest would decide a product question.

# 6. Promises

| Promise | Status | How I checked |
|---|---|---|
| **P1** the taught reading, in hiragana; 校 is asked | **Delivered** | Placement: 40 fresh learners (`FAIR_AMOUNT`) on the PR build, applied rows: 1,360 questions, 183 kanji, **41 of 41 taught kanji asked**. My own script (`analyze.js`: brief §6 typed in, its own script folding and the rows' own readings) found 0 answers ≠ brief, 0 non-hiragana choices. 100/100 seeded draws askable for all 41 with the PR's compiled code. **End to end:** 5 fresh learners answered every kanji reading from brief §6 (never from the database) and everything else from the stored key: 25 kanji answers over 22 distinct kanji, **all 5 `COMPLETED` 34/34, `startChapter: null`, 17 chapters skipped**. Control: a learner answering 大 with the old `おお` finds it isn't offered (choices だい いま みみ きゅう); off-list answers get 400 |
| **P2** a verb kanji's answer is its verb; verbs among verbs only | **Delivered** | 25 verb questions: all 4 choices bracketed, 食 = た(べる). For the other kanji, 0 choices with `(`. Pools: 8 verbs, 77 others |
| **P3** no wrong choice is another reading of the kanji, in any script | **Delivered** | 0 of 183 questions offer a choice whose script-folded key is one of the asked kanji's on/kun readings or its answer, and all 4 keys are distinct in every question |
| **P4** outline: taught reading, hiragana, no `-` or `.` | **Delivered** | `GET /curriculum` as `tkr-outline-pr-new`: 41 kanji key items, **0 mismatches** against brief §6, no `-`, `.` or katakana. "Kanji: numbers 1 to 5" lists 一 いち, 二 に, 三 さん, 四 し, 五 ご; "Kanji: eat, drink, read, write" lists 食 た(べる), 飲 の(む), 読 よ(む), 書 か(く). Against `main` on old rows: 28 kanji key items differ (21 readings plus 7 verbs changing notation only), 13 kanji and **all 377 non-kanji key items identical** |
| **P5** nothing else changes | **Delivered** | Compared `main` build on old rows (today) with the PR build on applied rows (after merge and apply), both over HTTP. **Reviews:** 41 kanji due (seeded fresh learners): `display` and `prompt` identical, e.g. 食 → `Type the reading of 「食べる」`. 143 typed answers graded (taught, old dictionary reading, first on reading in katakana, and a wrong answer per kanji): `correct` and `correctAnswer` **identical**, 0 unscored. ひと for 一 is still accepted, and くう for 食 is still wrong (G.4.f). **Recap card:** 41 `recap` strings from `GET /lessons/:id` identical (一: `イチ・イツ・ひと・ひと(つ)`). **Chapter tests:** 8 kanji chapters, a fresh learner at each frontier. 32 kanji prompts sampled by both are identical with the same expected answers, and the taught reading is accepted for 36/36. **Practice** (both builds on applied rows, so the code change alone): the same 14 items, prompts identical, 32 grades identical. **Placement kana and vocab:** both builds' compiled `placementQuestionFor` over all 277 real kana/vocab targets × 30 seeds: **8,310 draws byte-identical**, and the vocab and kana pools are equal. So Deviation 2 (key-based dedup) changes nothing on real data. Quiz length 34 and 2 per chapter are unchanged. The only other difference is `LessonItemDto.reading` on 20 rows (e.g. `おお-` → `ダイ`), which the plan predicted and no screen shows |

**Content cross-check.** The published checks on the branch ask いち に さん し ご, ろく しち はち きゅう じゅう, ほん, がくせい, がっこう, なん, the native readings for 上 下 中 外 and 母 父 子 女 男, じかん, ひ, and the verbs. They agree with brief §6's taught column. 大 and 小 are taught by example only (no reading check), as the brief says.

# 7. Not verified

- **Live (default branch) hash.** Not queried: I was told not to touch live. tech.md 3.6 step 1 checks it (`e90e65bd…` expected), and the dry run's stop condition (anything but the 20 lines) covers drift.
- **The app on a device.** No simulator or Chrome on this server. No app code changed. `CurriculumScreen.tsx:321` renders the served string as is, and the served strings are verified above.
- **#107 at runtime** (AgeGuard on fresh users). Proven by tests only: the merged tree is green (71 suites).
- **Whether し and しち are the readings a native speaker would lead with** (brief §7, Blocker 6). Content, out of scope.

# 8. Reproduction scripts (scratchpad, not committed)

`db-guard.js` (host guard), `q.js` (one query, JSON out), `drive.mjs` (placements), `analyze.js` (P1 to P3 over stored attempts), `askable.js` (askability per build), `canon.js` (canonical shown readings), `outline-kanji.js`, `p5.mjs` (reviews, recap, lessons), `ct.mjs` (chapter tests), `practice.mjs`, `kv-same.js` (kana and vocab byte-identity), `e2e.mjs`. All are in the session scratchpad, which may be wiped. The commands and results above are the record.
