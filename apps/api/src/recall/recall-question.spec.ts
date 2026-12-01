import {
  kanjiReadings,
  kanjiWord,
  namedKanjiReading,
  readingKey,
  recapBackFor,
  type RecallableItem,
  recallQuestionFor,
} from './recall-question';

const item = (over: Partial<RecallableItem>): RecallableItem => ({
  type: 'VOCAB',
  display: '',
  reading: null,
  meaning: null,
  data: {},
  ...over,
});

describe('recallQuestionFor', () => {
  it('kana → rōmaji from data, plain exact match', () => {
    expect(
      recallQuestionFor(
        item({
          type: 'KANA',
          display: 'あ',
          reading: 'あ',
          data: { romaji: 'a' },
        }),
      ),
    ).toEqual({
      display: 'あ',
      prompt: 'Type the rōmaji for 「あ」',
      expected: 'a',
      accepted: ['a'],
      check: 'romaji',
    });
  });

  it('kana without rōmaji is not quizzable (its reading is the prompt)', () => {
    expect(
      recallQuestionFor(item({ type: 'KANA', display: 'あ', reading: 'あ' })),
    ).toBeNull();
  });

  it('vocab with kanji is shown in kana and asks its meaning (G.4.c)', () => {
    expect(
      recallQuestionFor(
        item({ display: '猫', reading: 'ねこ', meaning: 'cat' }),
      ),
    ).toEqual({
      display: 'ねこ',
      prompt: 'What does 「ねこ」 mean?',
      expected: 'cat',
      accepted: ['cat'],
      check: 'meaning',
    });
  });

  it('never asks a reading for a word, and a word with no meaning is not quizzable', () => {
    expect(
      recallQuestionFor(item({ display: '猫', reading: 'ねこ' })),
    ).toBeNull();
  });

  it('adds context to the words kana display makes identical', () => {
    const prompt = (display: string, reading: string) =>
      recallQuestionFor(item({ display, reading, meaning: 'x' }))?.prompt;
    expect(prompt('さん', 'さん')).toBe(
      'What does 「さん」 mean after a name?',
    );
    expect(prompt('三', 'さん')).toBe('What does 「さん」 mean as a number?');
    expect(prompt('二', 'に')).toBe('What does 「に」 mean as a number?');
    expect(
      recallQuestionFor(item({ type: 'GRAMMAR', display: 'に', meaning: 'x' }))
        ?.prompt,
    ).toBe('What does 「に」 mean?');
  });

  it('grammar prompts use the learner surface', () => {
    const prompt = (display: string) =>
      recallQuestionFor(item({ type: 'GRAMMAR', display, meaning: 'x' }))
        ?.prompt;
    expect(prompt('stem +たいです')).toBe('What does 「〜たいです」 mean?');
    expect(prompt('～ましょう')).toBe('What does 「～ましょう」 mean?');
  });

  it('kana-only vocab asks for the meaning; null without one', () => {
    expect(
      recallQuestionFor(
        item({ display: 'すし', reading: 'すし', meaning: 'sushi' }),
      ),
    ).toEqual({
      display: 'すし',
      prompt: 'What does 「すし」 mean?',
      expected: 'sushi',
      accepted: ['sushi'],
      check: 'meaning',
    });
    expect(
      recallQuestionFor(item({ display: 'すし', reading: 'すし' })),
    ).toBeNull();
  });

  it('grammar → meaning; a shell without one is not quizzable', () => {
    expect(
      recallQuestionFor(
        item({
          type: 'GRAMMAR',
          display: 'です',
          meaning: 'to be (polite copula)',
        }),
      ),
    ).toMatchObject({ expected: 'to be (polite copula)', check: 'meaning' });
    expect(
      recallQuestionFor(item({ type: 'GRAMMAR', display: 'です' })),
    ).toBeNull();
  });
});

describe('recapBackFor (the lesson recap card)', () => {
  it('gives a kana its rōmaji, never the kana again', () => {
    expect(
      recapBackFor(
        item({
          type: 'KANA',
          display: 'あ',
          reading: 'あ',
          data: { romaji: 'a' },
        }),
      ),
    ).toBe('a');
  });

  it('gives a word its meaning, even when its data has a rōmaji', () => {
    expect(
      recapBackFor(
        item({
          display: 'かぎ',
          reading: 'かぎ',
          meaning: 'key',
          data: { romaji: 'kagi' },
        }),
      ),
    ).toBe('key');
  });

  it('gives a grammar point its meaning', () => {
    expect(
      recapBackFor(
        item({ type: 'GRAMMAR', display: 'に', meaning: 'marks where' }),
      ),
    ).toBe('marks where');
  });

  it('gives a kanji its meaning, then its readings with no KANJIDIC markers', () => {
    const back = recapBackFor(
      item({
        type: 'KANJI',
        display: '一',
        reading: 'ひと-',
        meaning: 'one',
        data: {
          on_readings: ['イチ', 'イツ'],
          kun_readings: ['ひと-', 'ひと.つ'],
        },
      }),
    );
    expect(back).toBe('one\nイチ・イツ・ひと・ひと(つ)');
    expect(back).not.toMatch(/[-.]/);
  });

  it('is null for a shell with nothing to show', () => {
    expect(recapBackFor(item({ display: 'かぎ', meaning: ' ' }))).toBeNull();
    expect(recapBackFor(item({ type: 'GRAMMAR', display: 'に' }))).toBeNull();
    expect(
      recapBackFor(item({ type: 'KANA', display: 'あ', reading: 'あ' })),
    ).toBeNull();
    expect(recapBackFor(item({ type: 'KANJI', display: '一' }))).toBeNull();
  });

  it('shows a kanji with readings and no meaning yet', () => {
    expect(
      recapBackFor(item({ type: 'KANJI', display: '日', reading: 'ひ' })),
    ).toBe('ひ');
  });
});

describe('kanji readings (KANJIDIC2 markers)', () => {
  const ichi = item({
    type: 'KANJI',
    display: '一',
    reading: 'ひと-',
    meaning: 'one',
    data: { on_readings: ['イチ', 'イツ'], kun_readings: ['ひと-', 'ひと.つ'] },
  });

  it('accepts every on/kun reading, with "-" dropped and "." joined to its okurigana', () => {
    expect(kanjiReadings(ichi)).toEqual({
      accepted: ['イチ', 'イツ', 'ひと', 'ひとつ'],
      shown: 'イチ・イツ・ひと・ひと(つ)',
    });
  });

  it('never accepts the bare stem of an okurigana reading (生: い.きる ≠ い)', () => {
    const sei = item({
      type: 'KANJI',
      display: '生',
      reading: 'い.きる',
      data: { on_readings: ['セイ'], kun_readings: ['い.きる', 'う.まれる'] },
    });
    expect(kanjiReadings(sei)).toEqual({
      accepted: ['セイ', 'いきる', 'うまれる'],
      shown: 'セイ・い(きる)・う(まれる)',
    });
  });

  it('asks for "a reading" and accepts any of them', () => {
    expect(recallQuestionFor(ichi)).toEqual({
      display: '一',
      prompt: 'Type a reading for 「一」',
      expected: 'イチ・イツ・ひと・ひと(つ)',
      accepted: ['イチ', 'イツ', 'ひと', 'ひとつ'],
      check: 'reading',
    });
  });

  it('falls back to the item reading when the data has none; null with nothing', () => {
    expect(
      recallQuestionFor(item({ type: 'KANJI', display: '日', reading: 'ひ' })),
    ).toMatchObject({ accepted: ['ひ'], expected: 'ひ' });
    expect(
      recallQuestionFor(item({ type: 'KANJI', display: '日' })),
    ).toBeNull();
  });
});

describe('a verb kanji is asked through its verb (G.4.f, P2)', () => {
  const taberu = item({
    type: 'KANJI',
    display: '食',
    reading: 'く.う',
    meaning: 'eat',
    data: {
      on_readings: ['ショク', 'ジキ'],
      kun_readings: ['く.う', 'く.らう', 'た.べる', 'は.む'],
      word_reading: 'た.べる',
    },
  });
  const kuru = item({
    type: 'KANJI',
    display: '来',
    reading: 'く.る',
    meaning: 'come',
    data: {
      on_readings: ['ライ', 'タイ'],
      kun_readings: ['く.る', 'きた.る', 'きた.す'],
      word_reading: 'く.る',
    },
  });

  it('shows the whole word and accepts only its reading', () => {
    expect(recallQuestionFor(taberu)).toEqual({
      display: '食べる',
      prompt: 'Type the reading of 「食べる」',
      expected: 'たべる',
      accepted: ['たべる'],
      check: 'reading',
    });
    expect(recallQuestionFor(kuru)).toMatchObject({
      display: '来る',
      prompt: 'Type the reading of 「来る」',
      accepted: ['くる'],
    });
  });

  it('kanjiWord splits the word reading into the shown word and its answer', () => {
    expect(kanjiWord(taberu)).toEqual({ display: '食べる', answer: 'たべる' });
    expect(
      kanjiWord(item({ type: 'KANJI', display: '日', data: {} })),
    ).toBeNull();
    // A reading without okurigana makes no word (the ingest refuses one too).
    expect(
      kanjiWord(
        item({ type: 'KANJI', display: '日', data: { word_reading: 'ひ' } }),
      ),
    ).toBeNull();
  });

  it('leaves every other kanji as it was, including the bare-stem rule', () => {
    const kou = item({
      type: 'KANJI',
      display: '校',
      reading: 'コウ',
      meaning: 'school',
      data: { on_readings: ['コウ', 'キョウ'], kun_readings: [] },
    });
    expect(recallQuestionFor(kou)).toEqual({
      display: '校',
      prompt: 'Type a reading for 「校」',
      expected: 'コウ・キョウ',
      accepted: ['コウ', 'キョウ'],
      check: 'reading',
    });
    const sei = item({
      type: 'KANJI',
      display: '生',
      reading: 'い.きる',
      data: { on_readings: ['セイ'], kun_readings: ['い.きる', 'う.まれる'] },
    });
    expect(recallQuestionFor(sei)).toMatchObject({ display: '生' });
    expect(recallQuestionFor(sei)!.accepted).not.toContain('い');
  });

  it('keeps the recap card teaching the kanji itself', () => {
    expect(recapBackFor(taberu)).toBe(
      'eat\nショク・ジキ・く(う)・く(らう)・た(べる)・は(む)',
    );
  });
});

describe("a kanji's named reading (G.4.k)", () => {
  it('resolves the KANJIDIC2 markers and writes it in hiragana', () => {
    expect(namedKanjiReading('イチ')).toBe('いち');
    expect(namedKanjiReading('コウ')).toBe('こう');
    expect(namedKanjiReading('キュウ')).toBe('きゅう');
    expect(namedKanjiReading('た.べる')).toBe('た(べる)');
    expect(namedKanjiReading('ひと-')).toBe('ひと');
    expect(namedKanjiReading('ちい.さい')).toBe('ちい(さい)');
    expect(namedKanjiReading('ひと')).toBe('ひと');
  });

  it('is null with no reading', () => {
    expect(namedKanjiReading(null)).toBeNull();
    expect(namedKanjiReading('')).toBeNull();
    expect(namedKanjiReading('-')).toBeNull();
  });

  it('readingKey: the same reading in either script, with or without marks', () => {
    expect(readingKey('ショウ')).toBe(readingKey('しょう'));
    expect(readingKey('た.べる')).toBe(readingKey('た(べる)'));
    expect(readingKey('た(べる)')).toBe('たべる');
    expect(readingKey('こ-')).toBe('こ');
    expect(readingKey('-こ')).toBe('こ');
    expect(readingKey('シ')).toBe(readingKey('し'));
    expect(readingKey('しょう')).not.toBe(readingKey('しよう'));
  });
});
