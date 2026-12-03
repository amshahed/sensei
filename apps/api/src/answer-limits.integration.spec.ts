import type {
  AssessmentResultDto,
  AssessmentStartDto,
  CheckResultDto,
} from '@sensei/types';
import { ANSWER_TOO_LONG } from './common/answer-text';
import {
  bootHttpApp,
  type FakeCheck,
  type FakeItem,
  goodGrader,
  HTTP_CHAPTER_ID,
  memoryPrisma,
  type MemoryPrisma,
} from './testing/http-app';

/**
 * No answer crashes Sensei (H.2.f, H.2.g), over HTTP: every answer route
 * through the real AppModule, body parsing and grading services (kuromoji and
 * wanakana included), over the in-memory fake, which refuses what Postgres
 * refuses. One describe per promise; P6 is the fuzz at the end.
 */

const kana = (romaji: string, display: string): FakeItem => ({
  id: `ja:kana:${romaji}`,
  type: 'KANA',
  display,
  reading: display,
  meaning: null,
  data: { romaji, script: 'hiragana' },
});
const kanaItems = (
  [
    ['a', 'あ'],
    ['i', 'い'],
    ['u', 'う'],
    ['e', 'え'],
    ['o', 'お'],
    ['ka', 'か'],
    ['ki', 'き'],
    ['ku', 'く'],
    ['ke', 'け'],
    ['ko', 'こ'],
  ] as const
).map(([romaji, display]) => kana(romaji, display));
/** A word asked by its meaning: "dog" is listed, anything else is graded. */
const inu: FakeItem = {
  id: 'ja:vocab:いぬ',
  type: 'VOCAB',
  display: 'いぬ',
  reading: 'いぬ',
  meaning: 'dog',
  data: {},
};
const neko: FakeItem = {
  id: 'ja:vocab:ねこ',
  type: 'VOCAB',
  display: 'ねこ',
  reading: 'ねこ',
  meaning: 'cat',
  data: {},
};
/** A kanji asked by its reading: やま or サン. */
const yama: FakeItem = {
  id: 'ja:kanji:山',
  type: 'KANJI',
  display: '山',
  reading: 'サン',
  meaning: 'mountain',
  data: { on_readings: ['サン'], kun_readings: ['やま'] },
};
const items = [...kanaItems, inu, neko, yama];

const typedCheck: FakeCheck = {
  id: 'chk-typed',
  prompt: 'Read this word and type how it sounds: いぬ',
  format: 'TYPED',
  targetItemId: inu.id,
  data: { answer: 'いぬ' },
};
const openCheck: FakeCheck = {
  id: 'chk-open',
  prompt: 'Introduce yourself: your name, where you are from, and what you do.',
  format: 'TYPED',
  targetItemId: inu.id,
  data: {
    exemplar: 'はじめまして。わたしは けん です。よろしく おねがいします。',
    rubric: 'A greeting, a name and one more fact.',
  },
};
const mcCheck: FakeCheck = {
  id: 'chk-mc',
  prompt: 'Which word means “dog”?',
  format: 'MULTIPLE_CHOICE',
  targetItemId: inu.id,
  data: { choices: ['いぬ', 'ねこ', 'やま'], answer: 'いぬ' },
};

const checkPath = (c: FakeCheck) => `/checks/${c.id}/answer`;
const reviewPath = (i: FakeItem) =>
  `/reviews/${encodeURIComponent(i.id)}/answer`;
const practicePath = (sessionId: string) =>
  `/practice/sessions/${sessionId}/answer`;

const codePoints = (s: string) => [...s].length;
const wellFormed = (s: string) =>
  (s as string & { isWellFormed(): boolean }).isWellFormed();
/** Exactly `n` code points of `unit` repeated. */
const run = (unit: string, n: number) =>
  [...unit.repeat(Math.ceil(n / codePoints(unit)))].slice(0, n).join('');

describe('no answer crashes Sensei, over HTTP (H.2.f)', () => {
  let db: MemoryPrisma;
  let llm: ReturnType<typeof goodGrader>;
  let http: Awaited<ReturnType<typeof bootHttpApp>>;
  let n = 0;
  /** A fresh learner for each use, so no earlier answer changes a verdict. */
  const learner = () => `user_al_${++n}`;

  beforeAll(async () => {
    db = memoryPrisma({ items, checks: [typedCheck, openCheck, mcCheck] });
    llm = goodGrader();
    http = await bootHttpApp({ db, llm });
  }, 20_000);

  afterAll(async () => {
    await http.close();
  });

  beforeEach(() => {
    llm.parseJson.mockClear();
    http.streak.record.mockClear();
  });

  /** The single-answer routes: lesson checks, reviews and practice. */
  const singleRoutes = (user: string) => {
    const client = http.as(user);
    const session = db.seedPracticeSession(user, [inu.id, yama.id]);
    return [
      ['an open check', (a: unknown) => client.post(checkPath(openCheck), a)],
      ['a typed check', (a: unknown) => client.post(checkPath(typedCheck), a)],
      ['a meaning review', (a: unknown) => client.post(reviewPath(inu), a)],
      [
        'a kanji reading review',
        (a: unknown) => client.post(reviewPath(yama), a),
      ],
      [
        'a meaning practice item',
        (a: { answer?: unknown }) =>
          client.post(practicePath(session), { itemId: inu.id, ...a }),
      ],
      [
        'a kanji reading practice item',
        (a: { answer?: unknown }) =>
          client.post(practicePath(session), { itemId: yama.id, ...a }),
      ],
    ] as const;
  };

  /** Starts a chapter test (an exit test once `exit`) and submits `answer(itemId)`. */
  const chapterTest = async (
    user: string,
    answer: (itemId: string) => string,
    { exit = false } = {},
  ) => {
    const client = http.as(user);
    if (exit) http.lessonsDone.add(HTTP_CHAPTER_ID);
    try {
      const started = await client
        .post(`/chapters/${HTTP_CHAPTER_ID}/assessment`)
        .expect(201);
      const { attemptId, kind, questions } = started.body as AssessmentStartDto;
      expect(kind).toBe(exit ? 'EXIT' : 'SKIP');
      expect(questions).toHaveLength(items.length);
      const res = await client.post(`/assessments/${attemptId}/submit`, {
        answers: questions.map((q) => ({
          itemId: q.itemId,
          answer: answer(q.itemId),
        })),
      });
      return { res, attemptId };
    } finally {
      http.lessonsDone.delete(HTTP_CHAPTER_ID);
    }
  };
  /** The right answer to every question of the chapter test. */
  const rightAnswer = (itemId: string) =>
    itemId === inu.id
      ? 'dog'
      : itemId === neko.id
        ? 'cat'
        : itemId === yama.id
          ? 'やま'
          : (kanaItems.find((k) => k.id === itemId)!.data as { romaji: string })
              .romaji;
  /** The answers as the decided attempt stored them. */
  const storedItems = (attemptId: string) =>
    (
      db.attempt(attemptId)!.results as {
        items: AssessmentResultDto['results'];
      }
    ).items;

  describe('P1: a single answer over 1,000 characters is refused', () => {
    it.each([0, 1, 2, 3, 4, 5])(
      'route %#: 400 naming the limit, without the answer; nothing graded, counted or written (H1)',
      async (index) => {
        const user = learner();
        const [, send] = singleRoutes(user)[index];
        const marker = 'MARKER-H1';
        const before = db.snapshot();

        const res = await send({ answer: marker + 'a'.repeat(1001) });

        expect(res.status).toBe(400);
        expect((res.body as { message: string }).message).toBe(ANSWER_TOO_LONG);
        expect(res.text).not.toContain(marker);
        expect(llm.parseJson).not.toHaveBeenCalled();
        expect(http.streak.record).not.toHaveBeenCalled();
        expect(db.snapshot()).toBe(before);
      },
    );
  });

  describe('P1, P4: 1,000 characters is graded as usual', () => {
    it.each([
      ["'a'×1000", 'a'.repeat(1000)],
      ["'😀'×1000 (2,000 UTF-16 units)", '😀'.repeat(1000)],
    ])(
      '%s on every single-answer route: 201 with a verdict (H2)',
      async (_n, answer) => {
        for (const [name, send] of singleRoutes(learner())) {
          const res = await send({ answer });
          expect([name, res.status]).toEqual([name, 201]);
          expect(typeof (res.body as CheckResultDto).correct).toBe('boolean');
        }
      },
    );
  });

  describe('P3: control characters and broken surrogates are ignored', () => {
    it.each([
      ['やま + NUL on the kanji review', reviewPath(yama), 'やま\u0000'],
      ['いぬ + NUL on the typed check', checkPath(typedCheck), 'いぬ\u0000'],
      [
        'a lone high surrogate and inu on the typed check',
        checkPath(typedCheck),
        '\ud800inu',
      ],
      [
        '"dog" + NUL, U+0001 and DEL on the meaning review',
        reviewPath(inu),
        'dog\u0000\u0001\u007f',
      ],
    ])('%s is right (H3)', async (_n, path, answer) => {
      const res = await http.as(learner()).post(path, { answer });

      expect(res.status).toBe(201);
      expect((res.body as CheckResultDto).correct).toBe(true);
      expect(llm.parseJson).not.toHaveBeenCalled();
    });

    it('a chapter test with a NUL in one paraphrase and a lone low surrogate in another is decided, and stores them clean (H5)', async () => {
      const sent: Record<string, string> = {
        [inu.id]: 'a canine\u0000',
        [neko.id]: 'a small feline\udc00',
      };
      const { res, attemptId } = await chapterTest(
        learner(),
        (id) => sent[id] ?? rightAnswer(id),
      );

      expect(res.status).toBe(201);
      const result = res.body as AssessmentResultDto;
      expect(result).toMatchObject({ passed: true, correct: 13, total: 13 });
      expect(llm.parseJson).toHaveBeenCalledTimes(2);
      const users = (llm.parseJson.mock.calls as [{ user: string }][]).map(
        ([o]) => o.user,
      );
      expect(users.some((u) => u.includes('answer: a canine\n'))).toBe(true);
      expect(users.some((u) => u.includes('answer: a small feline\n'))).toBe(
        true,
      );
      const stored = storedItems(attemptId);
      expect(stored.find((i) => i.itemId === inu.id)!.answer).toBe('a canine');
      expect(stored.find((i) => i.itemId === neko.id)!.answer).toBe(
        'a small feline',
      );
      expect(stored.every((i) => wellFormed(i.answer))).toBe(true);
    });
  });

  describe('P2: one chapter-test answer over the limit is wrong, and the test is decided', () => {
    it('a meaning answer of 6,000 and a reading answer of 3,600: both wrong, never graded, kept to 1,000 (H4)', async () => {
      const sent: Record<string, string> = {
        [inu.id]: 'x'.repeat(6000),
        [yama.id]: 'a'.repeat(3600),
      };
      const { res, attemptId } = await chapterTest(
        learner(),
        (id) => sent[id] ?? rightAnswer(id),
      );

      expect(res.status).toBe(201);
      const result = res.body as AssessmentResultDto;
      // 11 of 13 is 85%: the rest is graded and decides the test.
      expect(result).toMatchObject({ passed: true, correct: 11, total: 13 });
      for (const id of [inu.id, yama.id]) {
        expect(result.results.find((r) => r.itemId === id)).toMatchObject({
          correct: false,
          scored: true,
        });
      }
      expect(result.results.find((r) => r.itemId === inu.id)!.answer).toBe(
        'x'.repeat(1000),
      );
      expect(llm.parseJson).not.toHaveBeenCalled();
      const all = [...result.results, ...storedItems(attemptId)];
      expect(all).toHaveLength(26);
      expect(all.every((r) => codePoints(r.answer) <= 1000)).toBe(true);
    });
  });

  describe('P4: lesson 120’s self-introduction is graded as before', () => {
    it.each([
      [
        'in kana (80 characters)',
        'はじめまして。わたしは まりあ です。ろんどん から きました。いま とうきょう に すんで います。にほんご を べんきょう して います。どうぞ よろしく。',
      ],
      [
        'in rōmaji (136 characters)',
        'hajimemashite. watashi wa maria desu. rondon kara kimashita. ima toukyou ni sunde imasu. nihongo o benkyou shite imasu. douzo yoroshiku.',
      ],
    ])('%s: the grader gets exactly the text sent (H6)', async (_n, answer) => {
      expect(codePoints(answer)).toBeLessThanOrEqual(136);
      const res = await http
        .as(learner())
        .post(checkPath(openCheck), { answer });

      expect(res.status).toBe(201);
      expect(res.body as CheckResultDto).toMatchObject({
        correct: true,
        scored: true,
      });
      expect(llm.parseJson).toHaveBeenCalledTimes(1);
      const [[{ user }]] = llm.parseJson.mock.calls as [[{ user: string }]];
      expect(user).toContain(`Learner's answer: ${answer}\nExemplar answer:`);
    });
  });

  describe('P5: an answer that isn’t text is refused on checks and reviews', () => {
    const routes = [
      ['a typed check', checkPath(typedCheck)],
      ['a multiple-choice check', checkPath(mcCheck)],
      ['a review', reviewPath(inu)],
    ] as const;

    it.each(
      routes.flatMap(([name, path]) =>
        [5, true, ['dog'], {}].map(
          (answer) => [name, JSON.stringify(answer), path, answer] as const,
        ),
      ),
    )(
      '%s, answer %s: 400 "Body must be" (H7)',
      async (_n, _a, path, answer) => {
        const res = await http.as(learner()).post(path, { answer });

        expect(res.status).toBe(400);
        expect((res.body as { message: string }).message).toMatch(
          /^Body must be \{ "answer"\?: string/,
        );
        expect(llm.parseJson).not.toHaveBeenCalled();
        expect(http.streak.record).not.toHaveBeenCalled();
      },
    );

    it.each(routes)('%s: an array body is refused (H7)', async (_n, path) => {
      const res = await http.as(learner()).post(path, ['dog']);
      expect(res.status).toBe(400);
    });

    it.each(
      routes.flatMap(([name, path]) =>
        [{}, { answer: null }].map(
          (body) => [name, JSON.stringify(body), path, body] as const,
        ),
      ),
    )(
      '%s, body %s: a blank answer, graded wrong (H7)',
      async (_n, _b, path, body) => {
        const res = await http.as(learner()).post(path, body);

        expect(res.status).toBe(201);
        expect(res.body as CheckResultDto).toMatchObject({
          correct: false,
          scored: true,
        });
      },
    );

    it.each(routes)(
      '%s: no body at all is refused, not a 500 (H7)',
      async (_n, path) => {
        const res = await http.as(learner()).post(path);
        expect(res.status).toBe(400);
      },
    );
  });

  describe('P6: nothing in an answer gives a 500', () => {
    const droppedControls = [
      ...Array.from({ length: 9 }, (_, i) => i),
      ...Array.from({ length: 18 }, (_, i) => 0x0e + i),
      ...Array.from({ length: 6 }, (_, i) => 0x7f + i),
      ...Array.from({ length: 26 }, (_, i) => 0x86 + i),
    ].map((code) => String.fromCharCode(code));
    const NEAR_CAP = 'a'.repeat(100_000);
    const values: string[] = [
      '',
      ' ',
      ...[999, 1000, 1001, 3600, 6000].flatMap((len) =>
        ['a', 'ka', 'あ', '😀', 'é'].map((unit) => run(unit, len)),
      ),
      run('kyaー', 1000),
      run('tsu', 1000),
      '\u0000'.repeat(5000),
      '\ud800'.repeat(5000),
      '\udc00',
      '𐀀',
      ...droppedControls,
      // Mixes: over 1,000 raw, within it once cleaned, and the reverse.
      'a'.repeat(500) + '\u0000'.repeat(500) + 'あ'.repeat(500),
      '😀\u0000'.repeat(600),
      '\ud800a'.repeat(1200),
      'ka\u0085'.repeat(400),
      ` ${'a'.repeat(1001)} `,
      '\udc00\ud800'.repeat(700) + 'やま',
      'いぬ\u0000\ud800\u007f​',
      NEAR_CAP,
    ];
    /** A request that never answers fails here rather than hanging the run. */
    const within = <T extends { timeout(ms: number): T }>(req: T) =>
      req.timeout(10_000);

    it.each([0, 1, 2, 3, 4, 5])(
      'single-answer route %#: every value is below 500 (H8)',
      async (index) => {
        const user = learner();
        const [name, send] = singleRoutes(user)[index];
        for (const answer of values) {
          const res = await within(send({ answer }));
          expect([name, codePoints(answer), res.status < 500]).toEqual([
            name,
            codePoints(answer),
            true,
          ]);
        }
      },
      120_000,
    );

    it.each([
      ['a skip-test', false],
      ['an exit test', true],
    ])(
      '%s: every value is below 500, in a reading and a meaning answer (H8)',
      async (_n, exit) => {
        for (const answer of values) {
          // Two copies of the near-cap value would be over the body cap.
          const { res } = await chapterTest(
            learner(),
            (id) =>
              id === yama.id || (id === inu.id && answer !== NEAR_CAP)
                ? answer
                : '',
            { exit },
          );
          expect([codePoints(answer), res.status]).toEqual([
            codePoints(answer),
            201,
          ]);
        }
      },
      120_000,
    );

    it('a body over the server’s cap is refused with 413', async () => {
      const res = await http
        .as(learner())
        .post(checkPath(typedCheck), { answer: 'a'.repeat(110_000) });
      expect(res.status).toBe(413);
    });
  });
});
