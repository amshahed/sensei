# Dev: a kanji's reading is the one its lesson teaches

Developer, 2026-12-01. Branch `feat/kanji-taught-reading` from `origin/main` `cb0aa47`, worktree `.claude/worktrees/kanji-taught-reading`. Implements `tech.md` (G.4.k, G.4.l) in one PR.

PR: https://github.com/amshahed/sensei/pull/123

---

## 1. What changed

| File | Change |
|---|---|
| `apps/api/data/curriculum/kanji-supplement.json` | `readings`: the 41 taught kanji, as KANJIDIC2 writes them, exactly the tech.md 2.1 block. `meanings` and `words` unchanged |
| `apps/api/src/ingest/supplement.ts` | `KanjiSupplement.readings?`. Loader fills `raw.readings ?? {}`. `EMPTY_KANJI_SUPPLEMENT.readings = {}` |
| `apps/api/src/ingest/kanji.ts` | `buildKanjiItem`: `reading = readings[c] ?? kun[0] ?? on[0]`. Throws when the named reading isn't exactly one of the character's on or kun strings, and when a verb kanji's `readings` and `words` entries differ. `ingestKanji`: `readings` keys join the N5 membership check. Doc comments |
| `apps/api/src/recall/recall-question.ts` | `namedKanjiReading(raw)` (`kanjiReading(raw).label` folded with `toHiraganaChars`), with the doc comment on `LessonItemDto.reading`. `readingKey(s)` (`-`, `.`, `(`, `)` removed, folded to hiragana) |
| `apps/api/src/placement/placement-questions.ts` | `kanjiReadings: { verbs, others }`. Verb means declared `data.word_reading`. A verb with a bracketed reading goes to `verbs`; a non-verb without brackets goes to `others`; anything else to neither. KANJI question: answer `namedKanjiReading(item.reading)`; null if the stored reading isn't one of its own on/kun strings; null if verb-ness and brackets disagree; distractors from the matching pool, excluded and deduplicated by `readingKey`. `pickDistractors` gains `key` (default lower-case). `readingLabel` and `isKatakana` removed |
| `apps/api/src/placement/placement.service.ts` | The word-pool query selects `RECALLABLE_ITEM_SELECT` (= the old select plus `data: true`); the `data: null` override is gone |
| `apps/api/src/curriculum/curriculum.service.ts` | `loadKeyItems`: a `KANJI` key item sends `namedKanjiReading(item.reading)`; every other type as stored |
| `apps/api/src/ingest/__fixtures__/kanjidic2-n5.json` | New. 103 records, 37 KB, one per line. Extraction command in the header of `taught-reading.spec.ts` |
| `apps/api/src/placement/taught-reading.spec.ts` | New cross-cutting spec, 22 tests (section 3) |
| `kanji.spec.ts`, `recall-question.spec.ts`, `curriculum.service.spec.ts`, `placement-questions.spec.ts` | Additions only, except the one rewritten placement test (tech.md 2.1). `recall-question.spec.ts` also gains two names in its import list |

No migration, no dependency, no DTO shape change. None of PR #107's 18 files is touched (`comm` of `git diff --name-only origin/main` and `gh pr diff 107 --name-only` is empty).

## 2. Deviations from tech.md

1. **`RECALLABLE_ITEM_SELECT` instead of adding `data: true` by hand** (placement.service.ts). The resulting select is identical: id, type, display, reading, meaning, data. The kana pool query already uses it, so both pool queries now read the same.
2. **`pickDistractors` deduplicates by key for every caller, not only kanji.** With the default lower-case key, vocab meanings that differ only in case ("Eat", "eat") now count as one candidate. Before, they could both be offered, since exclusion was already case-insensitive but deduplication was by exact string. Kana are unaffected (lower-casing kana is a no-op). With no such pair in the pool, candidates, their order, and the draws consumed are identical, so a vocab question is the same for the same random stream. **There is no such pair:** `SELECT lower(trim(meaning)) … FROM "Item" WHERE type='VOCAB' … HAVING count(DISTINCT trim(meaning)) > 1` returns 0 rows on the branch, whose vocab rows are live's.
3. **The fixture is 37 KB, not 60 to 90.** It keeps only `{type, value}` and `{lang, value}` per reading and meaning, which are the fields `buildKanjiItem` reads. Faithfulness check: building all 103 items from the fixture and from the full `kanjidic2-en-3.6.2.json` with the committed supplement gives deeply equal results. The rows that change are exactly the 20 of 3.1.

Nothing else differs from the plan.

## 3. Tests

**`pnpm typecheck && pnpm lint && pnpm test`** at `3d213e5` and again at `ce6a4df`: green. API 68 suites, 1765 tests. No lint warnings. CI `verify` passed on `3d213e5`.

**Existing tests.** `git diff origin/main -- '*.spec.ts'` removes only these lines: the old title and three assertions of `placement-questions.spec.ts` "kanji: reading + meaning parts; distractor readings share the script…". It is rewritten as "…the reading is shown in hiragana, and no choice is another reading of the kanji in any script". Every other existing test is byte-identical.

**`taught-reading.spec.ts`** builds all 103 items with `buildKanjiItem(record, loadKanjiSupplement())` and uses `TAUGHT` (brief section 6), with 200 seeds (`mulberry32(1..200)`) for each taught kanji.
- Data: every stored reading is one of its own on/kun strings. The `readings` keys equal the outline spec's 41 `ja:kanji:*` ids. Every `words` entry equals its `readings` entry.
- P1: `namedKanjiReading` equals `TAUGHT` for all 41. Every draw is askable, its answer is `TAUGHT`, and every choice matches `^[ぁ-ゖ]+(\([ぁ-ゖ]+\))?$`. 校 is asked as こう.
- P2: for the 8 verbs, all four choices match `^[ぁ-ゖ]+\([ぁ-ゖ]+\)$`, and 食's answer is た(べる), never offering く(う). For the other 33, no choice contains `(`.
- P3: in every draw the four keys are distinct, and no wrong choice's key is one of the kanji's own readings. Named: 子/し, 小/こ, 生/しょう, 生/き, 一/ひと, 男/なん, 上/しょう, 二/じ, 女/め.
- P4: through `CurriculumService.loadKeyItems` with the 41 built rows, readings equal `TAUGHT`, with no `-` or `.`.
- P5: for all 103, `recallQuestionFor` and `recapBackFor` are equal with and without `readings`. `diffKanjiRows(with, without)` is exactly the 20 lines of 3.1.
- **Mutation check** (not committed): dropping `readingKey` from the kanji `pickDistractors` call fails 8 tests. Deleting 三 from `readings` fails 5.

## 4. Rehearsal on `test-open-check-followup` (`br-winter-poetry-baq6sbs4`)

**Setup**
- `describe_branch`: `Default: false`, not protected. The default branch is `br-little-cell-bariz1cz` (`main`).
- `get_connection_string` returned the pooler host. I dropped `-pooler`, giving direct host `ep-small-firefly-bath9jbb.c-8…`.
- The URL went only into `DATABASE_URL`, inline in each command under `env -i`.
  - A preload (`db-guard.js`, scratchpad) refuses any other host. Every run printed `DB_HOST_OK ep-small-firefly-bath9jbb.c-8.eu-central-1.aws.neon.tech`.
  - The live `.env` host is `ep-royal-night-baymfkxg…`, so a mistaken run would have been refused.
- Commands ran from the worktree, which has no `.env`, with `--source <main>/apps/api/data/sources/kanjidic2-en-3.6.2.json`.
- No secret is in any file or log. `grep -r npg_` over the scratchpad and the worktree finds only two old prose lines in `exact-meaning-grading` that describe running that grep.

| Step | Result |
|---|---|
| 1 Backup + hash | 103 rows saved (scratchpad `kanji-rows-before-branch.json`). Hash `e90e65bd3ee98a01850fa87c50a1aab3` (expected). Invariant 0. Branch: 0 placement attempts, 108 lessons, 79 users |
| 2 Dry run | Exactly 20 `reading` lines, then `20 of 103 N5 kanji rows would change; nothing written`. `diff` against the 3.1 table (sorted) is empty |
| 3 Apply | `upserted 103 N5 kanji from 10384 total characters` |
| 4 Dry run again | `0 of 103 N5 kanji rows would change` |
| 5 Invariant | 0. **`H_after = 184a498e83ad2d8fe8687906addc14fc`** |
| 6 Rollback (3.5 SQL) | 20 rows updated (RETURNING listed the 20 ids). Hash back to `e90e65bd3ee98a01850fa87c50a1aab3` |
| 7 Re-apply | Dry run listed 20 again, apply, dry run 0. Hash `184a498e83ad2d8fe8687906addc14fc` = `H_after`, invariant 0 |

**The branch is left applied, at `184a498e83ad2d8fe8687906addc14fc`.**

I never wrote to the default branch. A read-only hash query against it was denied by the session's permission classifier, and I did not work around it. So I can't confirm live still hashes `e90e65bd…`. The Lead's 3.6 step 1 checks that anyway.

## 5. Branch-API runs (PR build `3d213e5`, port 3711, dev-stub auth; `ce6a4df` changes only a spec and a comment)

The API ran from `dist/` with `CLERK_SECRET_KEY`, `CLERK_JWT_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY` and `VOYAGE_API_KEY` empty, under `env -i` plus the guard. The fresh users `ktr-outline`, `ktr-p-01` to `ktr-p-40` and `ktr-e2e` didn't exist before (0 `ktr-%` users).

**P4: `GET /curriculum` as `ktr-outline`.** 10 kanji lessons and 41 kanji key items, 0 mismatches against `TAUGHT`:
- Kanji: person, big, small: 人 ひと, 大 だい, 小 しょう
- Kanji: mother, father, child: 母 はは, 父 ちち, 子 こ, 女 おんな, 男 おとこ
- Kanji: what, name, now: 何 なん, 名 な, 今 いま
- Kanji: numbers 1 to 5: 一 いち, 二 に, 三 さん, 四 し, 五 ご
- Kanji: numbers 6 to 10: 六 ろく, 七 しち, 八 はち, 九 きゅう, 十 じゅう
- Kanji: book and study: 本 ほん, 学 がく, 校 こう, 生 せい
- Kanji: up, down, in, out: 上 うえ, 下 した, 中 なか, 外 そと
- Kanji: eat, drink, read, write: 食 た(べる), 飲 の(む), 読 よ(む), 書 か(く)
- Kanji: go, come, see, hear: 行 い(く), 来 く(る), 見 み(る), 聞 き(く)
- Kanji: time and day: 時 じ, 間 かん, 日 ひ, 分 ふん

**P1 to P3: 40 learners** (`POST /onboarding/intake` with `FAIR_AMOUNT`, then `POST /placement`). 1,360 questions, 173 of them kanji. A read-only node script over the stored `PlacementAttempt.questions` found:
- 40 of the 41 kanji asked (下 wasn't sampled). 校 was asked 5 times. 29 verb questions.
- **P1 failures 0, P2 failures 0, P3 failures 0.** These are the same checks as the Jest spec, run on the stored answers. P3 uses each kanji's live on/kun readings.
- Samples:
  - 食: answer `た(べる)`, choices `か(く) み(る) た(べる) く(る)`.
  - 三: answer `さん`, choices `くに かん あまつ さん`.

**End to end: `ktr-e2e`.** 34 questions: 10 kana, 14 vocab, 10 kanji.
- Every kanji reading was answered from brief section 6, not the database: 母 はは, 子 こ, 名 な, 五 ご, 八 はち, 学 がく, 下 した, 外 そと, 食 た(べる), 日 ひ.
- Meanings and the other questions were answered from the stored answers.
- Result: `COMPLETED`, 34/34, **0 misses**, `startChapter: null`, 17 chapters skipped. The last chapter asked was position 17. `User.currentChapterId` is null.

**P5 shape.** `ktr-e2e`'s kana and vocab questions keep the old shapes:
- `KANA | Which hiragana/katakana is read "…"? | display null | 1 part | 4 choices`
- `VOCAB | What does this word mean? | display string | 1 part | 4 choices`

## 6. `/code-review high` on #123 (at `3d213e5`)

No blocking bugs. Five nits:

| # | Finding | Outcome |
|---|---|---|
| 1 | A verb kanji in `words` but missing from `readings` is stored with `kun[0]` (食 → く.う), and the ingest only checks when both keys are set | **Pushed back.** tech.md 1.1 scopes the ingest guard to "both set", and the CI test *every verb kanji's reading is its verb* covers the missing case. Mutation: deleting `readings.食` fails 7 named tests, including that one and the outline-coverage test. Defaulting the reading to the verb, or throwing, would also break two existing `kanji.spec.ts` tests that the plan keeps byte-identical ("records the verb … leaving its reading column alone", and the words-only ingest literals) |
| 2 | The ingest accepts a non-verb reading with okurigana (高: たか.い), which placement then can never ask | **Pushed back on the ingest rule, and fixed a weakness it exposed.** CI catches this: any taught kanji placement can't ask fails P1's *every draw asks it*. Mutation: `readings.小 = "ちい.さい"` fails 4 named tests. But that check used to call `expect` at module load, so it would have crashed the suite rather than failing a test. **Fixed in `ce6a4df`:** unasked draws are counted inside the P1 test, and 校's check can no longer pass vacuously. Refusing okurigana in the ingest would pre-empt a product question (how placement asks an adjective kanji taught as たか(い)), so I sent it to the PM (section 8) instead |
| 3 | Until the live ingest runs, the new code meets the old rows: 小, 学 and 生 (stored with okurigana, not declared verbs) drop out of placement, 食 is asked as く(う), and the outline shows ちい(さい) and まな(ぶ) | **No code change; a note for the Lead.** There is no deployed API, so this state exists only between the merge and the 3.6 apply. **It is also the state tech.md 3.5 calls "still a valid state"** (code stays, data rolled back). That is true but incomplete: in that state those three kanji aren't asked, and 食 keeps today's wrong answer. Apply 3.6 right after the merge, and if the data is ever rolled back, know that it costs three placement kanji |
| 4 | The pool query now also loads every vocab row's `data` | **Pushed back.** tech.md 1.3 accepted this explicitly: "about 200 KB, once per placement start (once per learner)", with no change to the query count. Measured on the branch, vocab `data` is 209,374 bytes over 1,380 rows, and kanji `data` is 16,617 bytes. Splitting it by type would add a query, which the plan avoided because of the fake in #107's off-limits `app.integration.spec.ts` |
| 5 | A kanji with no on/kun data is no longer askable in placement, though Reviews still fall back to its stored reading | **Deliberate (tech.md 1.3 guard); comment added in `ce6a4df`.** An unverifiable reading must not become a right answer. All 103 kanji have readings |

After the fixes: `pnpm typecheck && pnpm lint && pnpm test` green at `ce6a4df` (1765 API tests).

## 7. For the Tester to look at hard

- **Deviation 2** (key-based deduplication for vocab). It is a no-op on today's data (0 case-only pairs on the branch), but it does change the function's contract for vocab.
- **The guard** `ownReadings.includes(stored)` is an exact match on the raw stored string. A row with stray whitespace in `reading` is therefore not asked. That is intended: the hard constraint is a verbatim KANJIDIC2 string.
- **Pools include every kanji's named reading,** even one whose row would fail the guard. The guard protects the right answer only, as tech.md 1.3 specifies. With the ingest guard in place, no such row can exist.
- **Verb questions are 4 of 8 taught verbs** (tech.md risk table, accepted).
- **`LessonItemDto.reading`** now carries `イチ`, `た.べる` and so on for the 20 rows. No screen shows it. See the `namedKanjiReading` doc comment.

## 8. Ideas outside the plan (for the PM)

- **Adjective kanji have no placement format under G.4.k.** Placement's choices are either all verbs, `た(べる)`, or contain no okurigana at all. A future lesson that teaches 高 through 高い (たか(い)) would leave 高 unaskable, and CI would fail until the PM decides how it is asked: declared like the verbs, or by its on reading. Today no taught kanji is affected.
