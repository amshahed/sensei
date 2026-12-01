# Tech plan: a kanji's reading is the one its lesson teaches

Unit `kanji-taught-reading`. Written by the Tech Lead, 2026-12-01, against `brief.md` (P1 to P5, G.4.k) and the code at `main` `9a779bc`. The technical decision is logged as **G.4.l** in `decisions.md`.

**No overlap with PR #107.** None of its 18 files is touched (`gh pr diff 107 --name-only`, checked 2026-12-01). In particular: no change to `packages/types`, `app.integration.spec.ts`, `onboarding/*`, `schema.prisma` or `apps/mobile`. The server proofs *call* `POST /onboarding/intake` but don't change it.

**One Developer pass, one PR.** No migration and no new dependency. One content update to 20 rows, applied by the existing kanji ingest.

---

# 0. What the code and data are today (verified 2026-12-01)

**Who reads a kanji's `Item.reading`**

| Reader | Use | Shown to a learner? |
|---|---|---|
| `placement-questions.ts` `buildPools` and the `KANJI` case | Right answer, and the distractor pool. Pools are split by script (katakana and hiragana) | Yes |
| `curriculum.service.ts:208` `loadKeyItems` | The outline's `reading`, sent as stored | Yes (`CurriculumScreen.tsx:321`) |
| `lesson.mapper.ts:111` `mapLessonItem` | `LessonItemDto.reading`, sent as stored | **No.** The app only reads `reading` on teach example blocks (checked `apps/mobile/src`) |
| `recall-question.ts` `kanjiReadings` | Fallback when a kanji has no on or kun readings | No. All 103 kanji have some, so it never fires |
| Authoring (`lesson-prompter`, `skeleton-prompter`, `outline-compiler`) | None for kanji. Prompts use meanings, and `compile()` skips kanji ids | n/a |

Reviews, practice, chapter tests (`recallQuestionFor`) and the recap card (`recapBackFor`) read `data.on_readings`, `data.kun_readings` and `data.word_reading`, never `Item.reading`. So changing `Item.reading` can't move them (P5).

**Live data** (read-only queries, Neon default branch and `test-open-check-followup`)
- 103 `KANJI` rows. 41 of them are lesson targets, exactly the 41 in brief section 6, and exactly the 41 `ja:kanji:*` ids in `foundation-ja-beta.json`.
- Every kanji's `reading` is today one of its own `on_readings` or `kun_readings`: 0 rows violate it (the section 3.4 query).
- The kanji rows hash identically on both branches (`md5 … = e90e65bd3ee98a01850fa87c50a1aab3`, the section 3.4 query). The throwaway branch has 108 lessons, G.4.g applied, 0 placement attempts. Live has 0 placement attempts and 1 user.
- The kanji ingest is an upsert of all 103 rows, so a fix stored only in the database is lost on a re-import (G.4.g).

**Spike ($0, local KANJIDIC2 3.6.2, throwaway script)**
- **Every taught reading is a KANJIDIC2 reading.** Each of the 41 matches a verbatim on or kun string. Four have two spellings: 子 `こ`/`-こ`, 何 `なん`/`なん-`, 名 `な`/`-な`, 上 `うえ`/`-うえ`. The supplement names the unmarked one, so no prefix or suffix use is chosen.
- **Only 20 rows change in the data.** 校 is already stored as `コウ`, its taught reading. Its fix (こう, and becoming askable) comes from code alone. So the dry run must list 20 rows, while brief section 6 counts 21 changes on screen.
- **Distractor pools**, built from all 103 kanji with the taught readings applied:
  - 8 verbs, all taught. Each verb question has 7 candidates.
  - 77 bare readings. Each non-verb question has 73 to 75 candidates.
  - 18 untaught kanji whose first reading has okurigana (高 `たか.い`, 休 `やす.む`, 一's old `ひと.つ` type) are left out of both pools (section 1.4).
- **Cross-script collisions.** After everything is folded to hiragana, the "never another reading of this kanji" rule (P3) removes these real collisions:
  - 子/し, 小/こ, 生/しょう and き, 一/ひと (the brief's four);
  - 男/なん, 上/しょう, 二/じ and 女/め (found by the spike).

---

# 1. Approach

## 1.1 The taught reading lives in the kanji supplement and the ingest writes it to `Item.reading` (P1, P2, P4)

- `kanji-supplement.json` gains `readings`: kanji → the KANJIDIC2 reading its lesson teaches, **as KANJIDIC2 writes it** (section 2.1 has all 41).
- `buildKanjiItem` sets `reading = readings[c] ?? kun[0] ?? on[0]`. The `kun[0] ?? on[0]` fallback is today's rule, so the 62 untaught kanji are unchanged. It throws when:
  - **the named reading isn't one of that character's KANJIDIC2 on or kun strings** (exact string match). This is the hard constraint enforced in code: the supplement can only choose among canonical readings, as G.4.g's meaning and word checks do;
  - **a verb kanji's named reading isn't its verb.** When `words[c]` and `readings[c]` are both set, they must be equal (G.4.k point 3);
  - `ingestKanji` already throws on a supplement key outside the N5 set. `readings` keys join that check.
- **A CI test enforces coverage.** The keys of `readings` must equal the kanji in the committed outline spec, and every `words` entry must have an equal `readings` entry. A future kanji lesson can't ship without the PM's choice of reading being written down, and a stale entry can't linger.
- **It survives a re-import**, because the re-import applies it. This is G.4.g's pattern, and the same one that already holds 校's meaning.
- **Rejected:**
  - **A one-off SQL update.** The next re-import silently undoes it.
  - **Deriving the reading from published lessons** (the checks' answers). Published lessons and drafts are gitignored, so CI can't see them. Linking a check to a kanji is ambiguous (several checks mix words and kanji), and a republish would silently change placement. The PM's table is the decision. The supplement records it, and a test pins it.
  - **A new `data.taught_reading` key, leaving `Item.reading` as KANJIDIC2's first.** Every reader of a kanji's `Item.reading` is one of the "one named reading" places. Leaving the column wrong invites the next reader to use it. G.4.g set `Item.meaning` directly for 校, so this follows that precedent.
  - **A map of taught readings in code.** Kanji knowledge would be split between code and data, and `Item.reading` would still say く.う for 食.
  - **Storing the display form (`いち`, `た(べる)`) in `Item.reading`.** Today every kanji's `reading` is a verbatim KANJIDIC2 string, and section 3.4's query checks that for all 103 rows. The display form would break that invariant, weaken the hard-constraint check to "matches after normalising", and put presentation into canonical data. Normalising all 103 rows would change 80-odd rows instead of 20.

## 1.2 One formatter shows a kanji's named reading (P1, P4)

- `recall-question.ts` gains `namedKanjiReading(raw: string | null): string | null`: `kanjiReading(raw).label` folded to hiragana with the existing `toHiraganaChars`. For example `イチ` → `いち`, `た.べる` → `た(べる)`, `ひと-` → `ひと`, `コウ` → `こう`.
  - It is the only place that turns a stored kanji reading into what a learner sees.
  - Placement's private `readingLabel` is replaced by it.
- It also gains `readingKey(s)`: `-`, `.`, `(`, `)` removed, folded to hiragana. Two readings are "the same" when their keys are equal (`ショウ`, `しょう`; `た.べる`, `た(べる)`).
- **Outline:** `loadKeyItems` sends `namedKanjiReading(item.reading)` for a `KANJI` item. Every other type is sent as stored, as today. `type` is already selected.
- **`LessonItemDto.reading` is left as stored.** The app doesn't show it, and no promise covers it. Its raw string changes for the 20 rows (for example `ひと-` becomes `イチ`), which is still a KANJIDIC2 string, as now. Any future screen that shows it uses `namedKanjiReading`, and the helper's doc comment says so.

## 1.3 Placement: verbs among verbs, bare readings among bare readings, compared across scripts (P1, P2, P3)

- **Pools.** `DistractorPools.kanjiReadings` changes from `{ katakana, hiragana }` to `{ verbs, others }`, built from **all** kanji items, as today:
  - a kanji with `data.word_reading` (a verb, G.4.f) goes to `verbs` as its named reading (`た(べる)`);
  - any other kanji whose named reading has no okurigana goes to `others` (`いち`, `しゅう`, `えき`);
  - any other kanji whose reading has okurigana goes to neither (section 1.4).
- **A kanji question:**
  - **The answer** is `namedKanjiReading(item.reading)`.
  - **The pool** is `verbs` for a verb kanji and `others` for every other kanji. A verb kanji whose answer has no brackets, or a non-verb whose answer has brackets, is not asked (null). With the supplement in place, neither happens.
  - **Guard:** a kanji whose `item.reading` isn't one of its own stored on or kun strings is not asked (null). That is the hard constraint checked again where the answer is built, so a hand-edited row can't put an invented reading into placement.
  - **Exclusions:** distractors are picked by `readingKey`, excluding the answer's key and the key of every one of the kanji's own on and kun readings. Candidates are deduplicated by key. `pickDistractors` gains an optional `key` function, whose default (lower-case) keeps kana and vocab exactly as they are.
  - **The meaning part** is unchanged.
- **The service.** `placement.service.ts` adds `data: true` to the select of its existing vocab and kanji pool query, and stops replacing `data` with `null`. That is about 200 KB, once per placement start (once per learner). The number of queries is unchanged, so the `app.integration.spec.ts` fake (off limits) needs nothing.
- **Rejected:**
  - **Pools from the 41 taught kanji only.** Every wrong choice would be a reading the course teaches for another kanji. A learner who knows chapters 8 to 11 could rule out two or three of the four choices in chapters 12 to 15 and guess the rest, and a lucky guess skips a chapter (I.4.f). Today's pool is all 103 kanji, so the same breadth is kept.
  - **Classifying untaught okurigana readings as verbs by their ending.** That is a linguistic heuristic: `ひと.つ` ends like a verb and is a counter, and `なか.ば` is a noun. It breaks the canonical-data constraint. Only the supplement's declared verbs are verbs.
  - **Keeping the script split.** G.4.k point 2 rejects katakana, and the split is why 校 was never asked.

## 1.4 What is deliberately not changed

- `recallQuestionFor`, `recapBackFor`, `kanjiReadings` and `kanjiWord`, so typed questions and the recap card stay as they are (P5).
- Kana and vocab questions, `samplePlacement`, `placementOutcome`, the budget and tiers (P5).
- The 62 untaught kanji keep KANJIDIC2's first reading in the data. They appear only as wrong choices, in hiragana.
- `lesson.mapper.ts` (1.2), all app code, and every shared type.

---

# 2. Changes

## 2.1 Files

| File | Change |
|---|---|
| `apps/api/data/curriculum/kanji-supplement.json` | Add `readings` (below). `meanings` and `words` are unchanged |
| `apps/api/src/ingest/supplement.ts` | `KanjiSupplement.readings?: Record<string, string>`. It is optional so that existing spec literals still typecheck. The loader always fills it (`raw.readings ?? {}`), and `EMPTY_KANJI_SUPPLEMENT` gets `readings: {}` |
| `apps/api/src/ingest/kanji.ts` | `buildKanjiItem`: the reading rule and two guards (1.1). `ingestKanji`: `readings` keys join the N5 membership check. Doc comments updated |
| `apps/api/src/recall/recall-question.ts` | Add `namedKanjiReading` and `readingKey` (1.2) |
| `apps/api/src/placement/placement-questions.ts` | Pools `{ verbs, others }`, the `KANJI` case, the guard, and `pickDistractors`' `key` parameter (1.3) |
| `apps/api/src/placement/placement.service.ts` | `data: true` on the pool query, no `data: null` override, comment updated |
| `apps/api/src/curriculum/curriculum.service.ts` | `KANJI` key items send `namedKanjiReading(item.reading)` |
| `apps/api/src/ingest/__fixtures__/kanjidic2-n5.json` | **New.** The 103 N5 records (old JLPT 4), copied verbatim from `kanjidic2-en-3.6.2.json`. Only the fields `buildKanjiItem` reads are kept: `literal`, `misc.strokeCounts`, `misc.jlptLevel`, and `readingMeaning.groups[]` with `ja_on`/`ja_kun` readings and `en` meanings. About 60 to 90 KB. The extraction command goes in the spec header, as the existing sample fixture's does |
| `apps/api/src/placement/taught-reading.spec.ts` | **New.** The cross-cutting spec (section 4) |
| `apps/api/src/ingest/kanji.spec.ts` | New tests only, in a new `describe`. No existing line changes |
| `apps/api/src/recall/recall-question.spec.ts` | New tests only |
| `apps/api/src/placement/placement-questions.spec.ts` | New tests, and **one existing test rewritten** (below) |
| `apps/api/src/curriculum/curriculum.service.spec.ts` | One new test. The existing key-item test is unchanged |

**`readings`** (KANJIDIC2 strings, in lesson order):

```json
"readings": {
  "人": "ひと", "大": "ダイ", "小": "ショウ",
  "母": "はは", "父": "ちち", "子": "こ", "女": "おんな", "男": "おとこ",
  "何": "なん", "名": "な", "今": "いま",
  "一": "イチ", "二": "ニ", "三": "サン", "四": "シ", "五": "ゴ",
  "六": "ロク", "七": "シチ", "八": "ハチ", "九": "キュウ", "十": "ジュウ",
  "本": "ホン", "学": "ガク", "校": "コウ", "生": "セイ",
  "上": "うえ", "下": "した", "中": "なか", "外": "そと",
  "食": "た.べる", "飲": "の.む", "読": "よ.む", "書": "か.く",
  "行": "い.く", "来": "く.る", "見": "み.る", "聞": "き.く",
  "時": "ジ", "間": "カン", "日": "ひ", "分": "フン"
}
```

**The one rewritten test.** `placement-questions.spec.ts:162`, "kanji: reading + meaning parts; distractor readings share the script and are not its own", asserts that the answer is `ショク` and that every choice is katakana. G.4.k point 2 overturns exactly that. It is rewritten as "the reading is shown in hiragana, and no choice is another reading of the kanji in any script", keeping the parts and meaning assertions. **Every other existing placement, review, practice, recap, assessment and curriculum test stays byte-identical and green.** The Tester checks this with `git diff --stat`, and the diff of that spec must touch only that test plus additions.

## 2.2 Contracts

- **No DTO shape changes.** `PlacementQuestionDto` and `CurriculumKeyItemDto` carry the same fields. Only the strings in `parts[0].choices` and `keyItems[].reading` change.
- `DistractorPools` is internal to `placement/`.
- **New exports:** `namedKanjiReading` and `readingKey` from `recall/recall-question.ts`.
- **No new dependency.**

---

# 3. Data

## 3.1 What changes

- **No schema change, no migration.**
- **One content update.** `Item.reading` changes on exactly 20 `KANJI` rows, each to another of that row's own KANJIDIC2 readings:

  | id | before | after |
  |---|---|---|
  | `ja:kanji:大` | `おお-` | `ダイ` |
  | `ja:kanji:小` | `ちい.さい` | `ショウ` |
  | `ja:kanji:何` | `なに` | `なん` |
  | `ja:kanji:一` | `ひと-` | `イチ` |
  | `ja:kanji:二` | `ふた` | `ニ` |
  | `ja:kanji:三` | `み` | `サン` |
  | `ja:kanji:四` | `よ` | `シ` |
  | `ja:kanji:五` | `いつ` | `ゴ` |
  | `ja:kanji:六` | `む` | `ロク` |
  | `ja:kanji:七` | `なな` | `シチ` |
  | `ja:kanji:八` | `や` | `ハチ` |
  | `ja:kanji:九` | `ここの` | `キュウ` |
  | `ja:kanji:十` | `とお` | `ジュウ` |
  | `ja:kanji:本` | `もと` | `ホン` |
  | `ja:kanji:学` | `まな.ぶ` | `ガク` |
  | `ja:kanji:生` | `い.きる` | `セイ` |
  | `ja:kanji:食` | `く.う` | `た.べる` |
  | `ja:kanji:時` | `とき` | `ジ` |
  | `ja:kanji:間` | `あいだ` | `カン` |
  | `ja:kanji:分` | `わ.ける` | `フン` |

## 3.2 Is it additive?

**No. It is a reversible update, the same class as G.4.g's 校 meaning.** It goes ahead without the founder because:
- **The value is canonical data.** Each new value is a string in the same row's `data.on_readings` or `data.kun_readings`, and the ingest refuses anything else.
- **The old value is never lost.** It stays in KANJIDIC2, it is re-derived by the ingest without `readings`, and it is in a committed backup.
- **Nothing else is touched.** No learner row, no ID, no `data` key, and no other column.
- **No derived data needs repair.** `PlacementAttempt.questions` stores each attempt's own answers, so any attempt keeps working. Live has 0 attempts, and the outline is computed per request.

The Lead confirms this classification before the live apply, as for G.4.g. If the Lead disagrees, it goes on the stop list. Nothing else in this plan changes.

## 3.3 Rehearsal on `test-open-check-followup` (`br-winter-poetry-baq6sbs4`), by the Developer before the PR is ready

The Developer uses the branch's **direct** (non-pooler) URL from the Neon MCP `get_connection_string`, kept in the environment only and never written to a file. The ingest commands run from the worktree with `--source <main checkout>/apps/api/data/sources/kanjidic2-en-3.6.2.json`. Every output goes into `dev.md`.

1. **Backup.** Save the 103-row `SELECT id, reading FROM "Item" WHERE type = 'KANJI' ORDER BY id` (scratchpad), and run the 3.4 hash query. Expect `e90e65bd3ee98a01850fa87c50a1aab3`.
2. **Dry run.** `ingest:items kanji --dry-run`. **It must print exactly the 20 lines of 3.1**, each `ja:kanji:X  reading: "before" → "after"`, then `20 of 103 N5 kanji rows would change`. Anything else means stop and go back to the Tech Lead.
3. **Apply.** The same command without `--dry-run`.
4. **Re-run the dry run.** Expect `0 of 103`. This proves a re-import keeps the fix.
5. **Invariant.** The 3.4 KANJIDIC2 query must return 0. Record the new hash `H_after`.
6. **Rollback rehearsal.** Run the 3.5 SQL. The hash must return to `e90e65bd…`.
7. **Re-apply** (step 3). The hash must equal `H_after`. Leave the branch in this state for the Tester.

## 3.4 Queries

```sql
-- Hash of every kanji row (before: e90e65bd3ee98a01850fa87c50a1aab3)
SELECT md5(string_agg(id || '|' || display || '|' || coalesce(reading,'') || '|' || coalesce(meaning,'') || '|' || data::text, E'\n' ORDER BY id))
FROM "Item" WHERE type = 'KANJI';

-- The hard constraint on stored data: must be 0
SELECT count(*) FROM "Item" i
WHERE i.type = 'KANJI' AND NOT EXISTS (
  SELECT 1 FROM jsonb_array_elements_text((i.data->'on_readings') || (i.data->'kun_readings')) AS r(v)
  WHERE r.v = i.reading);
```

## 3.5 Rollback

- **Preferred: remove the `readings` block (revert that commit) and re-run the kanji ingest.** This re-derives `kun[0] ?? on[0]` exactly, and its dry run lists the same 20 rows in reverse.
- **Or one SQL statement** (the 3.1 "before" column), rehearsed in 3.3 step 6:

  ```sql
  UPDATE "Item" AS i SET reading = v.reading
  FROM (VALUES
    ('ja:kanji:大','おお-'), ('ja:kanji:小','ちい.さい'), ('ja:kanji:何','なに'),
    ('ja:kanji:一','ひと-'), ('ja:kanji:二','ふた'), ('ja:kanji:三','み'),
    ('ja:kanji:四','よ'), ('ja:kanji:五','いつ'), ('ja:kanji:六','む'),
    ('ja:kanji:七','なな'), ('ja:kanji:八','や'), ('ja:kanji:九','ここの'),
    ('ja:kanji:十','とお'), ('ja:kanji:本','もと'), ('ja:kanji:学','まな.ぶ'),
    ('ja:kanji:生','い.きる'), ('ja:kanji:食','く.う'), ('ja:kanji:時','とき'),
    ('ja:kanji:間','あいだ'), ('ja:kanji:分','わ.ける')
  ) AS v(id, reading)
  WHERE i.id = v.id;
  ```

  Expect `UPDATE 20`. `updatedAt` isn't restored, and nothing reads it for kanji.
- **The code can stay** while the data is rolled back. The new code then shows KANJIDIC2's first readings in hiragana, without marks, which is still a valid state.

## 3.6 Live apply (the Lead, after merge, from the main checkout on `main`)

There is no deployed API (Railway isn't provisioned). So the only order that matters is merge first, then apply. The apply follows the same seven steps as 3.3 against the default branch, except:
- **Step 1:** the backup is committed as `ops/work/kanji-taught-reading/kanji-rows-before.json` with the state sync.
- **Step 6:** the rollback is not rehearsed again.
- **The command** is `pnpm --filter api ingest:items kanji --source ./data/sources/kanjidic2-en-3.6.2.json [--dry-run]`.
- **Results** are recorded in `ops/journal.md`.

**Stop condition:** a dry run that lists anything other than the 20 lines.

---

# 4. Promise map

**Test locations**
- **Jest:** `pnpm test` in CI.
- **Branch-API:** the PR build's API run locally with dev-stub auth (`CLERK_SECRET_KEY` and `CLERK_JWT_KEY` empty) against `test-open-check-followup` after 3.3. Each fresh learner gets its own `x-dev-user-id`. Requests, SQL and counts go in `test.md`.
- **Branch-SQL:** read-only queries on the same branch.

**The cross-cutting spec** `placement/taught-reading.spec.ts` builds all 103 items with `buildKanjiItem(record, loadKanjiSupplement())` from `kanjidic2-n5.json`, the same path the ingest takes. It holds brief section 6's "after" column as a literal table (`TAUGHT`):

```text
人 ひと, 大 だい, 小 しょう, 母 はは, 父 ちち, 子 こ, 女 おんな, 男 おとこ, 何 なん, 名 な, 今 いま,
一 いち, 二 に, 三 さん, 四 し, 五 ご, 六 ろく, 七 しち, 八 はち, 九 きゅう, 十 じゅう,
本 ほん, 学 がく, 校 こう, 生 せい, 上 うえ, 下 した, 中 なか, 外 そと,
食 た(べる), 飲 の(む), 読 よ(む), 書 か(く), 行 い(く), 来 く(る), 見 み(る), 聞 き(く),
時 じ, 間 かん, 分 ふん, 日 ひ
```

Pools come from `buildPools` over all 103 items. Placement draws use `mulberry32`, 200 seeds per kanji.

| Promise | Implementation | Proof |
|---|---|---|
| **P1** the right reading is the taught one, in hiragana; 校 is asked | 1.1 supplement and ingest; 1.2 `namedKanjiReading`; 1.3 answer; script split removed | **Jest** (taught-reading): (a) `namedKanjiReading(item.reading)` equals `TAUGHT` for all 41; (b) for each of the 41 and every draw, `placementQuestionFor` returns a question, the reading part's answer equals `TAUGHT`, and every choice matches `^[ぁ-ゖ]+(\([ぁ-ゖ]+\))?$`; (c) 校 is askable. **Jest** (kanji.spec): the readings override; a reading that isn't KANJIDIC2 (`イッ`) throws; a verb whose reading and word differ throws; a non-N5 `readings` key is refused before writing. **Jest** (taught-reading): every one of the 103 built readings is one of its own on or kun strings; `readings` keys equal the outline spec's 41 kanji; every `words` entry equals its `readings` entry. **Branch-API:** 40 fresh learners (intake `FAIR_AMOUNT`, then `POST /placement`); for every stored `KANJI` question, `parts[0].answer` equals `TAUGHT`. At least 20 kanji questions are needed; start more learners if fewer. **Branch-API, end to end:** one fresh learner answers every kanji question's reading from brief section 6 (never from the database), and the meaning and other questions from the stored answers. Expect no miss and `startChapterId` past chapter 15, or null |
| **P2** a verb kanji's answer is its verb; for a verb, all four choices are verbs written the same way; for any other kanji, none is | 1.3 `verbs` and `others` pools; verb defined by `data.word_reading`; ingest equality guard | **Jest** (taught-reading): for the 8 verb kanji, all 4 choices match `^[ぁ-ゖ]+\([ぁ-ゖ]+\)$` and 食's answer is `た(べる)`, never `く(う)`; for the other 33, no choice contains `(`. **Jest** (placement-questions): pool and question cases on the spec's own fixtures. **Branch-API:** the same two checks over every stored `KANJI` question |
| **P3** no wrong choice is another reading of the same kanji, in any script | 1.2 `readingKey`; 1.3 exclusion and deduplication by key | **Jest** (taught-reading): for each of the 41 and every draw, no distractor's key equals the key of any of the kanji's on or kun readings or the answer, and the 4 keys are distinct. Named cases: 子 never offers し, 小 never こ, 生 never しょう, 一 never ひと, 男 never なん, 上 never しょう, 二 never じ, 女 never め. **Jest** (recall-question): `readingKey` folds `ショウ`, `しょう`, `た.べる`, `た(べる)` and `こ-`. **Branch-API:** the same key check over every stored question, done in SQL or a node script over the attempts |
| **P4** the outline shows the taught reading in hiragana, with no `-` or `.` | 1.2, `curriculum.service.ts` | **Jest** (curriculum.service.spec, new test): `KANJI` rows stored as `イチ`, `た.べる` and `ひと-` are served as `いち`, `た(べる)` and `ひと`, and a `VOCAB` row is served as stored. **Jest** (taught-reading): all 41 outline readings equal `TAUGHT` and contain no `-` or `.`. **Branch-API:** `curl -H 'x-dev-user-id: ktr-outline' localhost:3000/curriculum`. "Kanji: numbers 1 to 5" lists 一 いち, 二 に, 三 さん, 四 し, 五 ご. "Kanji: eat, drink, read, write" lists 食 た(べる), 飲 の(む), 読 よ(む), 書 か(く). All 10 kanji lessons' readings are compared with `TAUGHT` |
| **P5** nothing else changes | 1.4: no change to recall, recap, kana or vocab questions, sampling, outcome or DTOs | **Jest:** every existing review, practice, assessment, recap, placement (except the one rewritten test, 2.1) and curriculum test is unedited and green. **Jest** (taught-reading): for all 103 items, `recallQuestionFor` and `recapBackFor` give equal results with and without `readings`, so typed answers and recap cards are identical. **Jest** (taught-reading): `diffKanjiRows(with readings, without)` lists exactly the 20 rows of 3.1, field `reading` only (meanings and `data` unchanged). **Rehearsal:** the dry run shows the same 20 lines on real rows (3.3). **Branch-API:** one fresh learner's kana and vocab questions have the same shape as before (prompt, display, 4 choices) |

**Already true and not re-proved:** attempts taken before the change keep their own stored questions. Live has 0 attempts.

---

# 5. Risks

| Risk | What would show it | Mitigation |
|---|---|---|
| Live rows drifted from KANJIDIC2 3.6.2 plus the supplement, so the apply touches more than 20 rows | The dry run lists anything but the 20 lines | Stop condition in 3.3 and 3.6. Hashes on both branches were equal on 2026-12-01 |
| The fixture isn't faithful to KANJIDIC2 | The Jest tests pass but the live dry run disagrees | Taken verbatim by a documented command. The dry run on real rows is the cross-check: 20 lines that match the Jest diff |
| A future kanji lesson ships without a taught reading | CI fails the coverage test | The intended outcome. The PM adds the entry. The ingest refuses anything that isn't KANJIDIC2 |
| Verb questions are easy to guess: only 8 declared verbs | A verb choice set is 4 of 8 taught verbs | Accepted. The brief's own example (た(べる) の(む) よ(む) か(く)) is this. Widening needs a canonical verb classification, which doesn't exist (1.3, rejected). Revisit when more verbs are taught |
| A wrong choice that is a real but obscure reading (`あまつ`, `よろず`) | Seen in placement | Harmless. It is a real KANJIDIC2 reading, and today's pool already includes them, in katakana or hiragana |
| `LessonItemDto.reading` now carries `イチ` where the outline says `いち` | A future screen shows it raw | Not shown today. The `namedKanjiReading` doc comment names it, and it is recorded here |
| #107 merges before this PR, so `AgeGuard` refuses fresh dev users | 403 on `/curriculum` or `/placement` in Branch-API runs | Each fresh learner first posts `{"answer":"ADULT"}` to `POST /onboarding/age` (the #107 contract). The branch already has its migration. No code change here |
| Which of two taught readings leads (し or よん for 四, しち or なな for 七) | A native speaker's sample | A content question, not a technical one: brief section 7, Blocker 6. Changing one is a one-line supplement edit plus the ingest |

---

# 6. Tasks (one Developer pass, in this order)

1. **Fixture.** Extract `__fixtures__/kanjidic2-n5.json` (2.1). Put the command in the new spec's header.
2. **Supplement and ingest.** Add `readings` (2.1), the type and loader change, and the two guards in `buildKanjiItem`. Add `readings` to the N5 check. New `kanji.spec.ts` tests.
3. **Formatter.** Add `namedKanjiReading` and `readingKey`, with tests.
4. **Placement.** Pools, the kanji question, the guard, and the `key` parameter. Add `data: true` to the service query. Rewrite the one test, then add new tests.
5. **Outline.** `curriculum.service.ts`, plus one new test.
6. **Cross-cutting spec** `placement/taught-reading.spec.ts` (section 4).
7. **Verify.** Run `pnpm typecheck && pnpm lint && pnpm test`. Confirm `git diff --stat main` touches none of #107's files.
8. **Rehearsal** on `test-open-check-followup` (3.3), then the Branch-API runs for P1 to P5. Record everything in `dev.md`.
9. **Open the PR.** Run `/code-review high` on it, as PROJECT.md requires. The live apply (3.6) is the Lead's, after merge.
