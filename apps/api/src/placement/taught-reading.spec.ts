/**
 * A kanji's one named reading is the one its lesson teaches (G.4.k, G.4.l),
 * proved on all 103 N5 kanji as the ingest builds them: placement's right
 * answers and choices, the outline's reading line, and nothing else moved.
 *
 * `__fixtures__/kanjidic2-n5.json` is the 103 old-JLPT-4 records of
 * jmdict-simplified kanjidic2-en-3.6.2, values verbatim, keeping only the
 * fields buildKanjiItem reads. Regenerate it from apps/api with:
 *
 *   node -e '
 *   const fs = require("fs");
 *   const { characters } = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
 *   const n5 = characters.filter((c) => c.misc.jlptLevel === 4).map((c) => ({
 *     literal: c.literal,
 *     misc: { strokeCounts: c.misc.strokeCounts, jlptLevel: c.misc.jlptLevel },
 *     readingMeaning: { groups: (c.readingMeaning?.groups ?? []).map((g) => ({
 *       readings: g.readings.filter((r) => r.type === "ja_on" || r.type === "ja_kun")
 *         .map(({ type, value }) => ({ type, value })),
 *       meanings: g.meanings.filter((m) => m.lang === "en")
 *         .map(({ lang, value }) => ({ lang, value })),
 *     })) },
 *   }));
 *   fs.writeFileSync(process.argv[2],
 *     "[\n" + n5.map((c) => "  " + JSON.stringify(c)).join(",\n") + "\n]\n");
 *   ' data/sources/kanjidic2-en-3.6.2.json src/ingest/__fixtures__/kanjidic2-n5.json
 */
import * as fs from 'fs';
import * as path from 'path';
import { loadOutlineSpec, outlineItemIds } from '../authoring/outline-compiler';
import { CurriculumService } from '../curriculum/curriculum.service';
import {
  buildKanjiItem,
  diffKanjiRows,
  type Kd2Character,
} from '../ingest/kanji';
import { loadKanjiSupplement } from '../ingest/supplement';
import {
  dataStrings,
  namedKanjiReading,
  readingKey,
  recallQuestionFor,
  recapBackFor,
} from '../recall/recall-question';
import { mulberry32 } from '../testing/random';
import {
  buildPools,
  type PlacementItem,
  placementQuestionFor,
} from './placement-questions';

/** Brief section 6, "Taught (both, after)": what every learner is shown. */
const TAUGHT: Record<string, string> = {
  人: 'ひと',
  大: 'だい',
  小: 'しょう',
  母: 'はは',
  父: 'ちち',
  子: 'こ',
  女: 'おんな',
  男: 'おとこ',
  何: 'なん',
  名: 'な',
  今: 'いま',
  一: 'いち',
  二: 'に',
  三: 'さん',
  四: 'し',
  五: 'ご',
  六: 'ろく',
  七: 'しち',
  八: 'はち',
  九: 'きゅう',
  十: 'じゅう',
  本: 'ほん',
  学: 'がく',
  校: 'こう',
  生: 'せい',
  上: 'うえ',
  下: 'した',
  中: 'なか',
  外: 'そと',
  食: 'た(べる)',
  飲: 'の(む)',
  読: 'よ(む)',
  書: 'か(く)',
  行: 'い(く)',
  来: 'く(る)',
  見: 'み(る)',
  聞: 'き(く)',
  時: 'じ',
  間: 'かん',
  分: 'ふん',
  日: 'ひ',
};
const VERBS = [...'食飲読書行来見聞'];

/** tech.md 3.1: the stored readings the live apply changes, and nothing else. */
const CHANGED: Array<[string, string, string]> = [
  ['大', 'おお-', 'ダイ'],
  ['小', 'ちい.さい', 'ショウ'],
  ['何', 'なに', 'なん'],
  ['一', 'ひと-', 'イチ'],
  ['二', 'ふた', 'ニ'],
  ['三', 'み', 'サン'],
  ['四', 'よ', 'シ'],
  ['五', 'いつ', 'ゴ'],
  ['六', 'む', 'ロク'],
  ['七', 'なな', 'シチ'],
  ['八', 'や', 'ハチ'],
  ['九', 'ここの', 'キュウ'],
  ['十', 'とお', 'ジュウ'],
  ['本', 'もと', 'ホン'],
  ['学', 'まな.ぶ', 'ガク'],
  ['生', 'い.きる', 'セイ'],
  ['食', 'く.う', 'た.べる'],
  ['時', 'とき', 'ジ'],
  ['間', 'あいだ', 'カン'],
  ['分', 'わ.ける', 'フン'],
];

const records = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, '../ingest/__fixtures__/kanjidic2-n5.json'),
    'utf-8',
  ),
) as Kd2Character[];
const supplement = loadKanjiSupplement();
/** The 103 rows the ingest writes, and the rows it wrote before G.4.l. */
const items = records.map((r) => buildKanjiItem(r, supplement));
const before = records.map((r) =>
  buildKanjiItem(r, { ...supplement, readings: {} }),
);
const byChar = new Map<string, PlacementItem>(items.map((i) => [i.display, i]));
const pools = buildPools(items);
const taught = Object.keys(TAUGHT);
const ownReadings = (item: PlacementItem) => [
  ...dataStrings(item.data, 'on_readings'),
  ...dataStrings(item.data, 'kun_readings'),
];

/** 200 placement questions for a kanji, one per seed (null: not asked). */
const DRAWS = 200;
const questions = new Map(
  taught.map((c) => [
    c,
    Array.from({ length: DRAWS }, (_, seed) =>
      placementQuestionFor(byChar.get(c)!, 'c', pools, mulberry32(seed + 1)),
    ),
  ]),
);
/** The reading part of each question that was asked. */
const parts = new Map(
  [...questions].map(([c, qs]) => [
    c,
    qs.flatMap((q) => (q ? [q.parts[0]] : [])),
  ]),
);

describe('the data: one taught reading per taught kanji (G.4.l)', () => {
  it('the fixture is the 103 N5 kanji, and the taught ones are its 41', () => {
    expect(items).toHaveLength(103);
    expect(taught).toHaveLength(41);
    for (const c of taught) expect(byChar.has(c)).toBe(true);
  });

  it("every one of the 103 stored readings is one of the kanji's own KANJIDIC2 strings", () => {
    for (const item of items) {
      expect(ownReadings(item)).toContain(item.reading);
    }
  });

  it('the supplement names a reading for exactly the kanji the outline teaches', () => {
    const outline = outlineItemIds(loadOutlineSpec())
      .filter((id) => id.startsWith('ja:kanji:'))
      .map((id) => id.slice('ja:kanji:'.length));
    expect(Object.keys(supplement.readings ?? {}).sort()).toEqual(
      [...outline].sort(),
    );
    expect([...outline].sort()).toEqual([...taught].sort());
  });

  it("every verb kanji's reading is its verb", () => {
    expect(Object.keys(supplement.words).sort()).toEqual([...VERBS].sort());
    for (const [char, word] of Object.entries(supplement.words)) {
      expect(supplement.readings?.[char]).toBe(word);
    }
  });
});

describe('P1: placement asks for the taught reading, in hiragana', () => {
  it('names every taught kanji by its taught reading', () => {
    for (const c of taught) {
      expect([c, namedKanjiReading(byChar.get(c)!.reading)]).toEqual([
        c,
        TAUGHT[c],
      ]);
    }
  });

  it('every draw asks it, with the taught reading as the answer and every choice in hiragana', () => {
    for (const [c, qs] of questions) {
      expect([c, qs.filter((q) => q === null).length]).toEqual([c, 0]);
    }
    for (const [c, draws] of parts) {
      for (const part of draws) {
        expect([c, part.answer]).toEqual([c, TAUGHT[c]]);
        for (const choice of part.choices) {
          expect(choice).toMatch(/^[ぁ-ゖ]+(\([ぁ-ゖ]+\))?$/);
        }
      }
    }
  });

  it('asks 校, as こう', () => {
    expect(parts.get('校')!.map((p) => p.answer)).toEqual(
      Array<string>(DRAWS).fill('こう'),
    );
  });
});

describe('P2: a verb kanji is answered by its verb, among verbs only', () => {
  it('for the 8 verb kanji, all four choices are verbs; 食 is た(べる), never く(う)', () => {
    for (const c of VERBS) {
      for (const part of parts.get(c)!) {
        expect(part.choices).toHaveLength(4);
        for (const choice of part.choices) {
          expect(choice).toMatch(/^[ぁ-ゖ]+\([ぁ-ゖ]+\)$/);
        }
      }
    }
    for (const part of parts.get('食')!) {
      expect(part.answer).toBe('た(べる)');
      expect(part.choices).not.toContain('く(う)');
    }
  });

  it('for the other 33, no choice is a verb', () => {
    const others = taught.filter((c) => !VERBS.includes(c));
    expect(others).toHaveLength(33);
    for (const c of others) {
      for (const part of parts.get(c)!) {
        expect(part.choices.filter((choice) => choice.includes('('))).toEqual(
          [],
        );
      }
    }
  });
});

describe('P3: no wrong choice is another reading of the same kanji', () => {
  it('in any script: four different readings, none of them one of its own', () => {
    for (const [c, draws] of parts) {
      const own = new Set(
        [...ownReadings(byChar.get(c)!), TAUGHT[c]].map(readingKey),
      );
      for (const part of draws) {
        const keys = part.choices.map(readingKey);
        expect(new Set(keys).size).toBe(4);
        const wrong = part.choices.filter((choice) => choice !== part.answer);
        expect(wrong.filter((choice) => own.has(readingKey(choice)))).toEqual(
          [],
        );
      }
    }
  });

  it.each([
    ['子', 'し'],
    ['小', 'こ'],
    ['生', 'しょう'],
    ['生', 'き'],
    ['一', 'ひと'],
    ['男', 'なん'],
    ['上', 'しょう'],
    ['二', 'じ'],
    ['女', 'め'],
  ])('%s never offers %s', (c, reading) => {
    for (const part of parts.get(c)!) {
      expect(part.choices).not.toContain(reading);
    }
  });
});

describe('P4: the outline names the taught reading, in hiragana, with no marks', () => {
  it('all 41 kanji key items', async () => {
    const rows = taught.map((c) => ({ lessonId: 'l', item: byChar.get(c)! }));
    const service = new CurriculumService(
      { lessonItem: { findMany: () => Promise.resolve(rows) } } as never,
      {} as never,
    ) as unknown as {
      loadKeyItems(): Promise<Map<string, Array<{ reading: string | null }>>>;
    };
    const readings = (await service.loadKeyItems())
      .get('l')!
      .map((k) => k.reading);
    expect(readings).toEqual(taught.map((c) => TAUGHT[c]));
    for (const r of readings) expect(r).not.toMatch(/[-.]/);
  });
});

describe('P5: nothing else changes', () => {
  it('typed questions and recap cards are the same for all 103 kanji', () => {
    items.forEach((item, i) => {
      expect(recallQuestionFor(item)).toEqual(recallQuestionFor(before[i]));
      expect(recapBackFor(item)).toEqual(recapBackFor(before[i]));
    });
  });

  it('the ingest changes exactly the 20 readings of tech.md 3.1, and no other field', () => {
    expect(diffKanjiRows(items, before).sort()).toEqual(
      CHANGED.map(
        ([c, from, to]) =>
          `ja:kanji:${c}  reading: ${JSON.stringify(from)} → ${JSON.stringify(to)}`,
      ).sort(),
    );
  });
});
