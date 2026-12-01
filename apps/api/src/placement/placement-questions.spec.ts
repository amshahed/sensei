import {
  buildPools,
  PLACEMENT_BUDGET,
  type PlacementItem,
  placementOutcome,
  placementQuestionFor,
  placementTierFor,
  samplePlacement,
  toQuestionDto,
} from './placement-questions';
import { mulberry32 } from '../testing/random';

/** Deterministic "random": cycles through a fixed sequence. */
function seq(...values: number[]) {
  let i = 0;
  return () => values[i++ % values.length];
}
const first = () => 0;

const kana = (display: string, romaji: string, script = 'hiragana') =>
  ({
    id: `ja:kana:${display}`,
    type: 'KANA',
    display,
    reading: display,
    meaning: null,
    data: { romaji, script },
  }) satisfies PlacementItem;
const vocab = (display: string, meaning: string, senses: string[] = []) =>
  ({
    id: `ja:vocab:${display}`,
    type: 'VOCAB',
    display,
    reading: display,
    meaning,
    data: { senses: [meaning, ...senses] },
  }) satisfies PlacementItem;
const kanji = (
  display: string,
  reading: string,
  meaning: string,
  on: string[] = [],
  kun: string[] = [],
) =>
  ({
    id: `ja:kanji:${display}`,
    type: 'KANJI',
    display,
    reading,
    meaning,
    data: { on_readings: on, kun_readings: kun, meanings: [meaning] },
  }) satisfies PlacementItem;

const hiragana = [
  kana('あ', 'a'),
  kana('い', 'i'),
  kana('う', 'u'),
  kana('え', 'e'),
  kana('お', 'o'),
];
const words = [
  vocab('食べる', 'to eat', ['to live on']),
  vocab('飲む', 'to drink'),
  vocab('寝る', 'to sleep'),
  vocab('歩く', 'to walk'),
  vocab('生きる', 'to live on'), // a sense of 食べる: never a distractor for it
];
const kanjis = [
  kanji('食', 'ショク', 'eat', ['ショク', 'ジキ'], ['た.べる']),
  kanji('飲', 'イン', 'drink', ['イン'], ['の.む']),
  kanji('週', 'シュウ', 'week', ['シュウ']),
  kanji('駅', 'エキ', 'station', ['エキ']),
  kanji('父', 'ちち', 'father', ['フ'], ['ちち']),
  kanji('一', 'ひと-', 'one', ['イチ'], ['ひと-', 'ひと.つ']),
  kanji('二', 'ふた', 'two', ['ニ'], ['ふた']),
  kanji('三', 'み', 'three', ['サン'], ['み']),
];
const pools = buildPools([
  ...hiragana,
  kana('ア', 'a', 'katakana'),
  ...words,
  ...kanjis,
]);

describe('placementTierFor (I.3.d routing)', () => {
  it('routes by prior experience', () => {
    expect(placementTierFor('NONE')).toBeNull();
    expect(placementTierFor(null)).toBeNull();
    expect(placementTierFor('SOME_KANA')).toBe('KANA');
    expect(placementTierFor('FAIR_AMOUNT')).toBe('FULL');
    expect(placementTierFor('REFRESHER')).toBe('FULL');
  });
});

describe('placementQuestionFor (I.4.b formats)', () => {
  it('kana: names the script, offers same-script characters with other sounds', () => {
    const q = placementQuestionFor(hiragana[0], 'c1', pools, first)!;
    expect(q.prompt).toBe('Which hiragana is read “a”?');
    expect(q.display).toBeNull();
    const [part] = q.parts;
    expect(part.answer).toBe('あ');
    expect(part.choices).toHaveLength(4);
    expect(part.choices).toContain('あ');
    // ア shares the sound but is katakana: never offered for a hiragana question.
    expect(part.choices).not.toContain('ア');
  });

  it('kana: the answer lands in every slot, so position is no cue (B.2.e, P8)', () => {
    const random = mulberry32(2026);
    const slots = [0, 0, 0, 0];
    for (let n = 0; n < 200; n++) {
      const [part] = placementQuestionFor(
        hiragana[0],
        'c1',
        pools,
        random,
      )!.parts;
      slots[part.choices.indexOf(part.answer)]++;
    }
    for (const count of slots) {
      expect(count).toBeGreaterThanOrEqual(20);
      expect(count).toBeLessThanOrEqual(80);
    }
  });

  it('kana: sound-alikes are never distractors (を is pronounced "o")', () => {
    const withWo = buildPools([...hiragana, kana('を', 'wo')]);
    for (let r = 0; r < 1; r += 0.05) {
      const o = placementQuestionFor(hiragana[4], 'c1', withWo, () => r)!;
      expect(o.parts[0].choices).not.toContain('を');
      const wo = placementQuestionFor(kana('を', 'wo'), 'c1', withWo, () => r)!;
      expect(wo.parts[0].choices).not.toContain('お');
    }
  });

  it('vocab: the meaning, with distractors that are not also its senses', () => {
    for (let r = 0; r < 1; r += 0.1) {
      const q = placementQuestionFor(words[0], 'c1', pools, () => r)!;
      expect(q.display).toBe('食べる');
      expect(q.parts[0].answer).toBe('to eat');
      expect(q.parts[0].choices).not.toContain('to live on');
      expect(new Set(q.parts[0].choices).size).toBe(4);
    }
  });

  it('vocab: a word spelled with kanji is shown in kana (G.4.c)', () => {
    const q = placementQuestionFor(
      { ...words[0], reading: 'たべる' },
      'c1',
      pools,
      first,
    )!;
    expect(q.display).toBe('たべる');
  });

  it('kanji: the kanji itself is still shown, since tests check prior knowledge (G.4.d)', () => {
    expect(placementQuestionFor(kanjis[0], 'c1', pools, first)!.display).toBe(
      kanjis[0].display,
    );
  });

  it('kanji: reading + meaning parts; the reading is shown in hiragana, and no choice is another reading of the kanji in any script', () => {
    const q = placementQuestionFor(kanjis[0], 'c1', pools, first)!;
    expect(q.parts.map((p) => p.label)).toEqual(['Reading', 'Meaning']);
    const [reading, meaning] = q.parts;
    expect(reading.answer).toBe('しょく');
    expect(reading.choices.every((c) => /^[ぁ-ゖ]+$/.test(c))).toBe(true);
    for (const own of ['ジキ', 'じき', 'た(べる)', 'たべる']) {
      expect(reading.choices).not.toContain(own);
    }
    expect(meaning.answer).toBe('eat');
  });

  it('kanji: KANJIDIC2 markers are resolved in the shown reading', () => {
    const q = placementQuestionFor(kanjis[5], 'c1', pools, first)!;
    expect(q.parts[0].answer).toBe('ひと');
    expect(q.parts[0].choices).not.toContain('ひと(つ)');
  });

  it('null when there is nothing fair to ask', () => {
    const grammar = {
      ...vocab('は', 'topic marker'),
      type: 'GRAMMAR' as const,
    };
    expect(placementQuestionFor(grammar, 'c1', pools, first)).toBeNull();
    expect(
      placementQuestionFor({ ...hiragana[0], data: {} }, 'c1', pools, first),
    ).toBeNull();
    // Too few distractors.
    const thin = buildPools(hiragana.slice(0, 3));
    expect(placementQuestionFor(hiragana[0], 'c1', thin, first)).toBeNull();
  });

  it('the learner-facing DTO carries no answers or chapter', () => {
    const q = placementQuestionFor(kanjis[0], 'c1', pools, first)!;
    const dto = toQuestionDto(q);
    expect(JSON.stringify(dto)).not.toContain('"answer"');
    expect(dto).not.toHaveProperty('chapterId');
  });
});

describe('samplePlacement (course order, I.4.f)', () => {
  const chapters = [
    { id: 'c1', items: hiragana },
    { id: 'c2', items: [words[0], kanjis[0], words[1]] },
    { id: 'c3', items: [kanjis[1], words[2]] },
  ];

  it('takes up to 2 askable items per chapter, in course and teaching order', () => {
    const qs = samplePlacement(chapters, 'FULL', pools, seq(0.9, 0.1, 0.5));
    const byChapter = qs.map((q) => q.chapterId);
    expect(byChapter).toEqual(['c1', 'c1', 'c2', 'c2', 'c3', 'c3']);
    // Within a chapter, picks keep teaching order.
    const c1 = qs.filter((q) => q.chapterId === 'c1').map((q) => q.itemId);
    const order = hiragana.map((h) => h.id);
    expect(order.indexOf(c1[0])).toBeLessThan(order.indexOf(c1[1]));
  });

  it('the kana tier asks kana only', () => {
    const qs = samplePlacement(chapters, 'KANA', pools, first);
    expect(qs.every((q) => q.type === 'KANA')).toBe(true);
    expect(qs).toHaveLength(2);
  });

  it('the kana quiz covers only the leading run of kana-only chapters', () => {
    // hiragana, then vocab, then katakana: acing kana must not skip the vocab.
    const qs = samplePlacement(
      [
        { id: 'hira', items: hiragana },
        { id: 'words', items: [words[0], words[1]] },
        {
          id: 'kata',
          items: [kana('ア', 'a', 'katakana'), kana('イ', 'i', 'katakana')],
        },
      ],
      'KANA',
      pools,
      first,
    );
    expect(new Set(qs.map((q) => q.chapterId))).toEqual(new Set(['hira']));
  });

  it('stops at the tier budget', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      id: `c${i}`,
      items: hiragana,
    }));
    expect(samplePlacement(many, 'KANA', pools, first)).toHaveLength(
      PLACEMENT_BUDGET.KANA,
    );
    expect(samplePlacement(many, 'FULL', pools, first)).toHaveLength(
      PLACEMENT_BUDGET.FULL,
    );
  });

  it('skips items it cannot ask and chapters with nothing askable', () => {
    const qs = samplePlacement(
      [
        { id: 'g', items: [{ ...words[0], type: 'GRAMMAR' as const }] },
        { id: 'c1', items: [{ ...hiragana[0], data: {} }, hiragana[1]] },
      ],
      'FULL',
      pools,
      first,
    );
    expect(qs.map((q) => q.itemId)).toEqual(['ja:kana:い']);
  });
});

describe('placementOutcome (first-miss rule, I.4.f)', () => {
  const chapters = ['c1', 'c2', 'c3', 'c4'];
  const qs = [
    { chapterId: 'c1' },
    { chapterId: 'c1' },
    { chapterId: 'c2' },
    { chapterId: 'c3' },
  ];
  const ok = { correct: true };
  const miss = { correct: false };

  it('starts at the chapter of the first miss; earlier chapters are skipped', () => {
    expect(placementOutcome(chapters, qs, [ok, ok, ok, miss])).toEqual({
      startChapterId: 'c3',
      skippedChapterIds: ['c1', 'c2'],
    });
  });

  it('a miss in the first chapter skips nothing', () => {
    expect(placementOutcome(chapters, qs, [ok, miss])).toEqual({
      startChapterId: 'c1',
      skippedChapterIds: [],
    });
  });

  it('no miss: starts after the last chapter the quiz reached', () => {
    expect(placementOutcome(chapters, qs, [ok, ok, ok, ok])).toEqual({
      startChapterId: 'c4',
      skippedChapterIds: ['c1', 'c2', 'c3'],
    });
  });

  it('chapters the quiz never sampled before the miss are skipped too', () => {
    expect(
      placementOutcome(
        chapters,
        [{ chapterId: 'c1' }, { chapterId: 'c4' }],
        [ok, miss],
      ),
    ).toEqual({ startChapterId: 'c4', skippedChapterIds: ['c1', 'c2', 'c3'] });
  });

  it('placing past everything leaves no start chapter', () => {
    expect(placementOutcome(['c1'], [{ chapterId: 'c1' }], [ok])).toEqual({
      startChapterId: null,
      skippedChapterIds: ['c1'],
    });
  });

  it('nothing asked, or the missed chapter is gone: start at the beginning', () => {
    expect(placementOutcome(chapters, [], [])).toEqual({
      startChapterId: 'c1',
      skippedChapterIds: [],
    });
    expect(placementOutcome(chapters, [{ chapterId: 'gone' }], [miss])).toEqual(
      { startChapterId: 'c1', skippedChapterIds: [] },
    );
  });
});

describe('kanji: the reading its lesson teaches (G.4.k)', () => {
  /** A kanji taught inside its verb: the supplement declares `word_reading`. */
  const verb = (...args: Parameters<typeof kanji>) => {
    const k = kanji(...args);
    return { ...k, data: { ...k.data, word_reading: k.reading } };
  };
  // Readings as KANJIDIC2 3.6.2 writes them.
  const shi = kanji('四', 'シ', 'four', ['シ'], ['よ', 'よ.つ', 'よっ.つ']);
  const ko = kanji(
    '子',
    'こ',
    'child',
    ['シ', 'ス', 'ツ'],
    ['こ', '-こ', 'ね'],
  );
  const shou = kanji(
    '小',
    'ショウ',
    'little',
    ['ショウ'],
    ['ちい.さい', 'こ-', 'お-', 'さ-'],
  );
  const kou = kanji('校', 'コウ', 'school', ['コウ', 'キョウ']);
  const taka = kanji('高', 'たか.い', 'tall', ['コウ'], ['たか.い', 'たか']);
  const taberu = verb(
    '食',
    'た.べる',
    'eat',
    ['ショク', 'ジキ'],
    ['く.う', 'く.らう', 'た.べる', 'は.む'],
  );
  const verbs = [
    taberu,
    verb('飲', 'の.む', 'drink', ['イン', 'オン'], ['の.む', '-の.み']),
    verb('読', 'よ.む', 'read', ['ドク', 'トク', 'トウ'], ['よ.む', '-よ.み']),
    verb('書', 'か.く', 'write', ['ショ'], ['か.く', '-が.き', '-がき']),
  ];
  const others = [
    ...kanjis.filter((k) => !'食飲'.includes(k.display)),
    shi,
    ko,
    shou,
    kou,
  ];
  const taught = buildPools([...others, taka, ...verbs]);
  const draws = (item: PlacementItem, n = 200) => {
    const random = mulberry32(item.display.codePointAt(0)!);
    return Array.from(
      { length: n },
      () => placementQuestionFor(item, 'c1', taught, random)!.parts[0],
    );
  };

  it('pools: declared verbs with verbs, other readings without okurigana with others, in hiragana', () => {
    expect([...taught.kanjiReadings.verbs].sort()).toEqual(
      ['か(く)', 'た(べる)', 'の(む)', 'よ(む)'].sort(),
    );
    expect(taught.kanjiReadings.others).toEqual(
      expect.arrayContaining(['しゅう', 'ひと', 'し', 'こ', 'しょう', 'こう']),
    );
    // 高's たか(い) is not a declared verb, so it is in neither pool.
    expect(taught.kanjiReadings.others).not.toContain('たか(い)');
    expect(taught.kanjiReadings.others.every((r) => !r.includes('('))).toBe(
      true,
    );
  });

  it('a verb kanji is answered by its verb, among verbs only: 食 is た(べる), never く(う)', () => {
    for (const part of draws(taberu)) {
      expect(part.answer).toBe('た(べる)');
      expect(part.choices).toHaveLength(4);
      for (const c of part.choices) expect(c).toMatch(/^[ぁ-ゖ]+\([ぁ-ゖ]+\)$/);
      expect(part.choices).not.toContain('く(う)');
    }
  });

  it('any other kanji has no verb among its choices', () => {
    for (const item of [shi, ko, shou, kou, ...kanjis.slice(2)]) {
      for (const part of draws(item)) {
        expect(part.choices.every((c) => /^[ぁ-ゖ]+$/.test(c))).toBe(true);
      }
    }
  });

  it('no choice is another reading of the kanji, in either script', () => {
    // 子 is read シ, the reading 四 is taught by.
    for (const part of draws(ko)) {
      expect(part.answer).toBe('こ');
      expect(part.choices).not.toContain('し');
    }
    // 小 is read こ-, the reading 子 is taught by.
    for (const part of draws(shou)) {
      expect(part.answer).toBe('しょう');
      expect(part.choices).not.toContain('こ');
    }
    for (const part of draws(shi)) {
      expect(part.answer).toBe('し');
      expect(new Set(part.choices).size).toBe(4);
    }
  });

  it('校, stored in katakana, is asked as こう', () => {
    const [part] = placementQuestionFor(kou, 'c1', taught, first)!.parts;
    expect(part.answer).toBe('こう');
  });

  it('is not asked when the stored reading is not one of its own KANJIDIC2 readings', () => {
    expect(
      placementQuestionFor({ ...shi, reading: 'よん' }, 'c1', taught, first),
    ).toBeNull();
    expect(
      placementQuestionFor({ ...shi, reading: null }, 'c1', taught, first),
    ).toBeNull();
  });

  it('is not asked when its reading and its verb disagree', () => {
    // A declared verb whose reading has no okurigana.
    expect(
      placementQuestionFor(
        { ...taberu, reading: 'ショク' },
        'c1',
        taught,
        first,
      ),
    ).toBeNull();
    // An undeclared kanji whose reading has okurigana.
    expect(placementQuestionFor(taka, 'c1', taught, first)).toBeNull();
  });

  it('a verb kanji with fewer than three other verbs is not asked', () => {
    const thin = buildPools([...others, ...verbs.slice(0, 3)]);
    expect(placementQuestionFor(taberu, 'c1', thin, first)).toBeNull();
  });
});
