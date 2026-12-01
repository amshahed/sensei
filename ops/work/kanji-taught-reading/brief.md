# Brief: a kanji's reading is the one its lesson teaches

Unit `kanji-taught-reading`. Written by the Project Manager, 2026-12-01. From the PM backlog line "Placement asks for 食's reading with く(う) as the answer" (`authoring-polish/tech.md` section 5). Checking all 41 live kanji showed that 食 is one of 21. The unit runs on the server while PR #107 waits for the Mac.

"Reading" here means how a kanji is pronounced, written in kana. Most kanji have several readings. A lesson teaches one of them, through the words that use it.

---

# 1. Problem

Two places in the app name **one** reading for a kanji:
- the placement quiz, which asks for "the reading and meaning of this kanji";
- the course outline, which lists each lesson's key items with a reading under each.

Both take that reading from the dictionary data (KANJIDIC2), which gives the native Japanese reading first. The lessons mostly teach a different one, so 21 of the 41 kanji are asked or shown with a reading the course never teaches.

**Evidence** (live Neon rows and the published lessons, 2026-12-01)
- **Numbers.** Lesson `ch11-l04` teaches 一 二 三 四 五 as いち に さん し ご, and its checks ask for exactly those. Placement's right answers are ひと, ふた, み, よ and いつ. Lesson `ch11-l05` teaches ろく しち はち きゅう じゅう, but placement expects む, なな, や, ここの and とお.
- **Other kanji.** 本 is taught ほん and asked as もと. 学 (がく) is asked as まな(ぶ), 生 (せい) as い(きる), 大 (だい) as おお and 小 (しょう) as ちい(さい). 時 (じ) is asked as とき, 間 (かん) as あいだ, 分 (ふん) as わ(ける), and 食 (た(べる)) as く(う).
- **The learner's own readings are never on offer.** Placement keeps every other reading of a kanji out of the choices. A learner who knows 三 is さん sees four choices, and none of them is さん.
- **One miss ends placement.** Under the first-miss rule (I.4.f), the first wrong answer or "I don't know" ends the quiz, and the learner starts at that chapter.
  - A returning learner who knows exactly what this course teaches will very likely be stopped by one of these questions.
  - Estimate, for a learner who answers "I don't know" rather than guess (I.4.f offers it so nobody has to guess): placement asks 2 random items per chapter. Counting each chapter's askable words and kanji from the published lessons, about 1 learner in 4 is stopped in chapter 8, the first kanji chapter. About 2 in 3 are stopped by chapter 11. About 9 in 10 meet at least one such question before chapter 15 ends.
  - Each is placed earlier than they should be and has to take skip-tests to get back. That is the drop-off I.4.f was written to prevent.
- **Dictionary notation reaches every learner.** The outline shows the stored string as it is.
  - Tapping "Kanji: numbers 1 to 5" lists 一 `ひと-`, 二 `ふた`, 三 `み`, 四 `よ`, 五 `いつ`.
  - "Kanji: person, big, small" lists 大 `おお-` and 小 `ちい.さい`. "Kanji: book and study" lists 学 `まな.ぶ` and 校 `コウ`.
  - The hyphens and dots are KANJIDIC2 markup. The lessons never use them.
  - Code: `curriculum.service.ts:208` sends `item.reading` as stored, and `CurriculumScreen.tsx:321` shows it.
- **It already breaks a locked decision.** G.4.f says that wherever the app asks for a verb kanji's reading, it asks for the verb the lesson taught. G.4.g point 3 left placement out to keep that unit small. The Tech Lead flagged 食 to the PM at the time.
- **A side effect.** 校 is the only kanji whose stored reading is in katakana (コウ). Placement draws wrong answers in the same script and finds no other katakana reading, so 校 is never asked at all.

**Not affected.** Reviews, practice and chapter tests ask for a typed reading and accept every reading of the kanji, so the taught one is always accepted there. Verb kanji follow G.4.f. The lesson recap card lists every reading.

# 2. Users and use cases

- **Returning learner (primary).** Learned kana and some kanji years ago, or with another course, and chose "a fair amount" or "refresher" at signup. Takes placement once, in the signup session. Needs every kanji question to ask for the reading they'd have learned, or placement puts them chapters too early on day one.
  - This is one of the two Alpha personas.
- **Any learner browsing the outline.** Opens a kanji lesson in the outline to see what it covers, before or after taking it. Needs to see いち next to 一, as the lesson says, not `ひと-`.

# 3. Decisions

## 3.1 The reading named for a kanji is the one its lesson teaches

- **Rule:** use the reading the kanji's own lesson asks for in its checks. If the checks never ask, use the one its Teach states.
- **It must also be a real reading.** It has to be one of the kanji's KANJIDIC2 readings. All 41 in section 6 are (checked against live rows on 2026-12-01).
  - The lesson decides which reading. The dictionary vouches that it is a reading at all.
  - That keeps correctness on canonical data, which is a hard constraint.
- **Where a lesson teaches two readings,** the rule picks the one its checks ask for:
  - 何 → なん (Teach names なん and なに; check q2 asks なん);
  - 七 → しち (Teach also mentions なな; check q4 asks しち);
  - 四 → し (Teach also mentions よん; check q7 asks し).
- **Rejected:**
  - **The dictionary's first reading** (today). It is the native reading by convention, not the one the course teaches.
  - **Always the Chinese-derived reading.** That is wrong for 上 下 中 外 母 父, which are taught by their native readings.
  - **Accepting several right answers.** A multiple-choice question has one right answer, and "pick any reading" makes the distractors (wrong choices) unfair.
  - **Asking "which of these is a reading of 三".** The right answer could still be one the course never taught.

## 3.2 Written in hiragana, the way the lessons write it

- 校 is shown as こう, 一 as いち. No katakana for Chinese-derived readings, and no dictionary marks (`-`, `.`).
- **Rejected:** **katakana for Chinese-derived readings** (dictionary convention). The lessons never show it. It would also give the answer away by script unless the wrong choices were split by script again, which is why 校 can't be asked today.

## 3.3 A verb kanji keeps its bare kanji in placement, and each choice shows its verb

- Placement shows 食 and offers た(べる), の(む), よ(む), か(く). The part in brackets is the verb's kana ending, so each choice names the whole verb.
- **For a verb kanji, all four choices are verbs. For any other kanji, none of them is.** Otherwise the brackets would point to the answer.
- **This narrows G.4.f point 2 for placement.** G.4.f shows 「食べる」 in typed reviews, so the learner knows which verb is meant. In multiple choice, showing 食べる would give the answer away by its ending: only たべる ends in べる. Bare 食 with whole-verb choices gives the same information without the giveaway.
- **Rejected:**
  - **Showing 食べる with whole-word choices** (たべる, のむ, …). The ending gives it away.
  - **Showing 食べる and asking for the kanji part** (た, の, よ, か). G.4.f rejected the bare stem.

## 3.4 The outline shows the same reading

- The outline lists each kanji with its taught reading, as in 3.2. A verb kanji is listed with its bracketed verb, as in 3.3: 食 た(べる).
- **Rejected:** **listing the verb (食べる) as the item.** The outline and the recap card use the same name for an item, and G.4.g chose to keep that name as the bare kanji.

## 3.5 What doesn't change

- Reviews, practice and chapter tests still accept every reading of a kanji, and verb kanji still follow G.4.f.
- The lesson recap card still lists every reading.
- Each kanji's meaning is unchanged. G.4.f checked all 41, and only 校 differed.
- Placement's vocabulary and kana questions, its length, its order and the first-miss rule are unchanged.
- Placements already taken are not redone. Only the dev user exists.

## 3.6 Log entry

- G.4.k is appended to `decisions.md`. It amends G.4.f point 2 for placement, G.4.g point 3 and the kanji example in I.4.b.

## 3.7 Why this unit, and not the other backlog items

The Lead asked whether anything unblocked is worth a unit before the Alpha run or real learners. This is: placement is the returning learner's first screen after signup. The other candidates:

- **Answers containing a NUL byte get a 500** (`chapter-test-retry/test.md` R6). Only a hand-built request can send one, because the app's keyboard can't. Not worth a unit before Alpha. Before real learners, bundle it with the roughly 6,000-character writing answer that also causes a 500, as one input-limits unit.
- **Republishing lesson 20.** The gate objects to と, の and みて in its passage. The lesson's next block glosses them and says they come later. Lesson 18 teaches the typing rule for long vowels, and since `check-explanation` the app shows the rōmaji answer. Nothing a learner meets in it is wrong, so it stays live as it is.
- **Lesson 39's typed-reading flag.** Already done. After the 38/39 swap (F.1.c), the katakana sounds lesson is 38 and carries `typedReading: true` in `foundation-ja-beta.json`. The backlog line is stale.

# 4. Promises

- **P1.** In placement, the right reading for every kanji is the one its lesson teaches, written in hiragana as the lesson writes it.
  - 三 is さん, 本 is ほん, 学 is がく, 大 is だい, 時 is じ, 校 is こう.
  - If I know every reading this course teaches, I can answer every kanji reading question without guessing.
- **P2.** In placement, a kanji taught inside a verb has its verb as the right reading. 食 is た(べる), never く(う).
  - For such a kanji, all four reading choices are verbs written the same way. For any other kanji, none of them is.
- **P3.** In placement, none of the wrong reading choices is another reading of the same kanji. 子 never offers し, 小 never offers こ, 生 never offers しょう, and 一 never offers ひと.
- **P4.** In the course outline, every kanji's reading is the one its lesson teaches, in hiragana, with no `-` or `.` in it.
  - "Kanji: numbers 1 to 5" lists 一 いち, 二 に, 三 さん, 四 し, 五 ご.
  - "Kanji: eat, drink, read, write" lists 食 た(べる).
- **P5.** Nothing else changes.
  - Reviews, practice and chapter tests accept the same readings as before.
  - The recap card is the same.
  - Placement's vocabulary and kana questions, its length and the place it starts me are decided as before.

# 5. Out of scope

- **The recap card**, which lists every reading (B.3.a). It shows Chinese-derived readings in katakana, for example 一's card reads イチ・イツ・ひと・ひと(つ). A learner who can read katakana can follow it, and it names no single reading as "the" one.
- **Kanji meanings** in placement or the outline.
- **Typed reading questions** in reviews, practice and chapter tests.
- **Redoing placements already taken**, or placement attempts in progress. Those keep the questions they were given.
- **Editing any lesson.**
- **Any app screen change.** Placement and the outline already show whatever reading they receive.
- **Choosing between equally taught readings** beyond the rule in 3.1 (よん or し for 四). See section 7.

# 6. The taught readings (content)

Checked against the published lessons and against each kanji's KANJIDIC2 readings in the live rows, 2026-12-01. **Bold** marks the 21 that change.

| Lesson | Kanji | Placement today | Outline today | Taught (both, after) | Where the lesson teaches it |
|---|---|---|---|---|---|
| ch08-l09 | 人 | ひと | ひと | ひと | example; q2 |
| | **大** | おお | `おお-` | だい | example |
| | **小** | ちい(さい) | `ちい.さい` | しょう | example |
| ch09-l04 | 母 父 子 女 男 | はは ちち こ おんな おとこ | same | same | q2 to q10 |
| ch10-l06 | **何** | なに | なに | なん | q2 (Teach names both) |
| | 名 今 | な いま | same | same | q4, q6 |
| ch11-l04 | **一 二 三 四 五** | ひと ふた み よ いつ | `ひと-` ふた み よ いつ | いち に さん し ご | q1, q3, q5, q7, q9 |
| ch11-l05 | **六 七 八 九 十** | む なな や ここの とお | same | ろく しち はち きゅう じゅう | q2, q4, q6, q8, q10 |
| ch12-l05 | **本 学 校 生** | もと まな(ぶ) (never asked) い(きる) | もと `まな.ぶ` コウ `い.きる` | ほん がく こう せい | Teach; q7, q8 |
| ch13-l05 | 上 下 中 外 | うえ した なか そと | same | same | q2, q4, q6, q8 |
| ch14-l10 | **食** | く(う) | `く.う` | た(べる) | examples; G.4.f |
| | 飲 読 書 | の(む) よ(む) か(く) | `の.む` `よ.む` `か.く` | の(む) よ(む) か(く) | examples; G.4.f |
| ch14-l11 | 行 来 見 聞 | い(く) く(る) み(る) き(く) | `い.く` `く.る` `み.る` `き.く` | い(く) く(る) み(る) き(く) | examples; G.4.f |
| ch15-l08 | **時 間 分** | とき あいだ わ(ける) | とき あいだ `わ.ける` | じ かん ふん | Teach |
| | 日 | ひ | ひ | ひ | q6 ("on its own") |

The outline's verb readings change form only (`く.る` to く(る)). That is P4's "no `.`", not a new reading.

# 7. What I can't verify

- **Whether these are the readings a native speaker would lead with,** especially し or よん for 四, and しち or なな for 七. I picked them by what each lesson's checks ask, not by naturalness, and I'm not a Japanese expert. All are real readings (KANJIDIC2). The native-speaker sample (Blocker 6) should look at the four numbers with two readings. No founder action is needed for this unit.

# 8. Notes

**For the Tech Lead**
- **PR #107's files are off limits:**
  - `packages/types/src/index.ts`, so no change to any response's shape. Nothing here needs one: placement already sends a display and choices, and the outline already sends a reading.
  - `apps/api/src/app.integration.spec.ts`, so no HTTP tests in that file.
  - `apps/api/src/onboarding/*` and `apps/mobile/src/api.ts`.
- **There is a precedent for a data fix that survives a re-import:** G.4.g's kanji supplement and ingest, used for 校's meaning and the verb readings. Its check that a verb reading must be a KANJIDIC2 reading carries over to section 6's table. Whether to use it is your call.
- **Same reading in different scripts.** Once the right answers are hiragana, the "never another reading of this kanji" rule (P3) has to compare across scripts. There are real collisions: 子 (シ) against し, 小 (こ-) against こ, 生 (ショウ) against しょう, 来 (こ) against こ.
- **Who reads a kanji's stored reading today:** placement, `curriculum.service.ts:208` (the outline), `lesson.mapper.ts:111` (the lesson's item list, which the app doesn't show), and the `kanjiReadings` fallback, which is used only when a kanji has no readings listed. Check the authoring readers too.
- **校 becomes askable in placement.** Expect it in sampled questions from chapter 12.
- **Server proof is possible for every promise:**
  - Jest over all 41 live kanji rows for P1 to P3, with section 6 as the expected table.
  - `GET` the outline for P4.
  - On a throwaway Neon branch, start placement for a "fair amount" user and read the stored right answers from the attempt row.
  - P5: the existing review, recap and placement specs stay green, and none is edited.

**For the Alpha run**
- As the returning learner, choose "a fair amount" at signup and answer every kanji question with the course's reading. You should reach the end, or miss only for a real reason.
- Open two kanji lessons in the outline (numbers, and eat/drink/read/write) and compare their readings with section 6.
