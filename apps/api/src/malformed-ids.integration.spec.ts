import type {
  AssessmentResultDto,
  AssessmentStartDto,
  CheckResultDto,
} from '@sensei/types';
import type { Response } from 'supertest';
import { malformedId } from './common/request-id';
import {
  bootHttpApp,
  type FakeCheck,
  type FakeItem,
  goodGrader,
  HTTP_CHAPTER_ID,
  HTTP_LESSON_ID,
  memoryPrisma,
  type MemoryPrisma,
} from './testing/http-app';

/**
 * A malformed id is a 400, never a 500 (L.6.a, L.6.b), over HTTP: the real
 * AppModule with its global RouteIdPipe and the controllers' body checks,
 * over the in-memory fake, whose reads refuse NUL as Postgres does. One
 * describe per promise. Lessons, placement, practice start and relocate have
 * no model in the fake; real Postgres covers them (tech.md section 6).
 */

const kana = (romaji: string, display: string): FakeItem => ({
  id: `ja:kana:${romaji}`,
  type: 'KANA',
  display,
  reading: display,
  meaning: null,
  data: { romaji, script: 'hiragana' },
});
const kanaItems = [kana('a', 'あ'), kana('i', 'い'), kana('u', 'う')];
/** A word asked by its meaning: "dog" is listed, so no grader is needed. */
const inu: FakeItem = {
  id: 'ja:vocab:いぬ',
  type: 'VOCAB',
  display: 'いぬ',
  reading: 'いぬ',
  meaning: 'dog',
  data: {},
};
const items = [...kanaItems, inu];

const typedCheck: FakeCheck = {
  id: 'chk-typed',
  prompt: 'Read this word and type how it sounds: いぬ',
  format: 'TYPED',
  targetItemId: inu.id,
  data: { answer: 'いぬ' },
};

/** The right answer to each chapter-test question. */
const rightAnswer = (itemId: string) =>
  itemId === inu.id
    ? 'dog'
    : (kanaItems.find((k) => k.id === itemId)!.data as { romaji: string })
        .romaji;

/** A control character as it appears percent-encoded in a URL path. */
const ENCODED = [
  ['NUL', '%00'],
  ['U+0001', '%01'],
  ['DEL', '%7F'],
  ['U+0080', '%C2%80'],
] as const;

describe('a malformed id is a 400, never a 500 (L.6.a, L.6.b)', () => {
  let db: MemoryPrisma;
  let llm: ReturnType<typeof goodGrader>;
  let http: Awaited<ReturnType<typeof bootHttpApp>>;
  let n = 0;
  /** A fresh learner for each use, so no earlier answer changes a verdict. */
  const learner = () => `user_mi_${++n}`;

  beforeAll(async () => {
    db = memoryPrisma({ items, checks: [typedCheck] });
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

  /**
   * Sends one request and checks it was refused: a 400 naming `field`, never
   * the id, and nothing graded, counted or written.
   */
  async function expectRefused(
    send: () => PromiseLike<Response>,
    field: string,
  ): Promise<void> {
    const before = db.snapshot();

    const res = await send();

    expect([field, res.status]).toEqual([field, 400]);
    expect((res.body as { message: string }).message).toBe(malformedId(field));
    expect(llm.parseJson).not.toHaveBeenCalled();
    expect(http.streak.record).not.toHaveBeenCalled();
    expect(db.snapshot()).toBe(before);
  }

  /** Starts a chapter test for `user` and returns it. */
  const startTest = async (user: string) => {
    const res = await http
      .as(user)
      .post(`/chapters/${HTTP_CHAPTER_ID}/assessment`)
      .expect(201);
    return res.body as AssessmentStartDto;
  };
  const rightAnswers = ({ questions }: AssessmentStartDto) =>
    questions.map((q) => ({ itemId: q.itemId, answer: rightAnswer(q.itemId) }));

  describe('P2: a malformed id in the address is refused', () => {
    /** Every route that takes an id in its path: [path with `{}` for the id, param, real id, body]. */
    const routes = async (user: string) => {
      const session = db.seedPracticeSession(user, [inu.id]);
      const test = await startTest(user);
      return [
        ['GET /lessons/{}', 'id', HTTP_LESSON_ID, undefined],
        ['POST /lessons/{}/complete', 'id', HTTP_LESSON_ID, undefined],
        ['POST /checks/{}/answer', 'id', typedCheck.id, { answer: 'いぬ' }],
        ['POST /reviews/{}/answer', 'itemId', inu.id, { answer: 'dog' }],
        [
          'POST /practice/sessions/{}/answer',
          'sessionId',
          session,
          { itemId: inu.id, answer: 'dog' },
        ],
        [
          'POST /chapters/{}/assessment',
          'chapterId',
          HTTP_CHAPTER_ID,
          undefined,
        ],
        [
          'POST /assessments/{}/submit',
          'attemptId',
          test.attemptId,
          { answers: rightAnswers(test) },
        ],
        [
          'POST /placement/{}/answer',
          'attemptId',
          'pl-1',
          { itemId: kanaItems[0].id, choices: null },
        ],
      ] as const;
    };

    it.each(ENCODED)(
      '%s in the id, on all eight routes: 400 naming the param (H1)',
      async (_name, encoded) => {
        const user = learner();
        const client = http.as(user);
        const all = await routes(user);
        expect(all).toHaveLength(8);
        for (const [route, param, id, body] of all) {
          const [method, pattern] = route.split(' ');
          const path = pattern.replace('{}', encodeURIComponent(id) + encoded);
          await expectRefused(
            () =>
              method === 'GET' ? client.get(path) : client.post(path, body),
            param,
          );
        }
      },
    );
  });

  describe('P4: tab and NEL in an id are not malformed', () => {
    it.each([
      ['tab', '%09'],
      ['NEL', '%C2%85'],
    ])(
      '%s in a check id and a review id: still 404 (H2)',
      async (_name, encoded) => {
        const client = http.as(learner());

        const check = await client.post(
          `/checks/${typedCheck.id}${encoded}/answer`,
          { answer: 'いぬ' },
        );
        const review = await client.post(
          `/reviews/${encodeURIComponent(inu.id)}${encoded}/answer`,
          { answer: 'dog' },
        );

        expect(check.status).toBe(404);
        expect(review.status).toBe(404);
      },
    );
  });

  describe('P3: a malformed id in the body is refused', () => {
    it.each([
      ['NUL', '\u0000'],
      ['U+0001', '\u0001'],
      ['a lone high surrogate', '\ud800'],
    ])(
      'practice start, chapter and module scope.id with %s: 400 (H3)',
      async (_name, c) => {
        const client = http.as(learner());
        for (const kind of ['chapter', 'module']) {
          await expectRefused(
            () =>
              client.post('/practice/sessions', {
                scope: { kind, id: `${HTTP_CHAPTER_ID}${c}` },
              }),
            'scope.id',
          );
        }
      },
    );

    it("a practice answer's itemId with a NUL, on a real session: 400 (H3)", async () => {
      const user = learner();
      const client = http.as(user);
      const session = db.seedPracticeSession(user, [inu.id]);

      await expectRefused(
        () =>
          client.post(`/practice/sessions/${session}/answer`, {
            itemId: `${inu.id}\u0000`,
            answer: 'dog',
          }),
        'itemId',
      );
    });

    it("a placement answer's itemId with a NUL: 400 (H3)", async () => {
      const client = http.as(learner());

      await expectRefused(
        () =>
          client.post('/placement/pl-1/answer', {
            itemId: '\u0000',
            choices: null,
          }),
        'itemId',
      );
    });

    it('a chapter test with one answer whose itemId has a NUL: 400, and the attempt is still in progress (H3)', async () => {
      const user = learner();
      const client = http.as(user);
      const test = await startTest(user);
      const answers = rightAnswers(test);
      answers.splice(1, 0, { itemId: `${inu.id}\u0000`, answer: 'dog' });

      await expectRefused(
        () => client.post(`/assessments/${test.attemptId}/submit`, { answers }),
        'answers[1].itemId',
      );

      expect(db.attempt(test.attemptId)!.status).toBe('IN_PROGRESS');
    });

    it('relocate to a chapterId with a NUL: 400 (H3)', async () => {
      const client = http.as(learner());

      await expectRefused(
        () => client.post('/curriculum/relocate', { chapterId: '\u0000' }),
        'chapterId',
      );
    });
  });

  describe('P4: real ids behave as before', () => {
    it('a typed check, a review and a practice answer are graded right (H4)', async () => {
      const user = learner();
      const client = http.as(user);
      const session = db.seedPracticeSession(user, [inu.id]);

      const check = await client.post(`/checks/${typedCheck.id}/answer`, {
        answer: 'いぬ',
      });
      const review = await client.post(
        `/reviews/${encodeURIComponent(inu.id)}/answer`,
        { answer: 'dog' },
      );
      const practice = await client.post(
        `/practice/sessions/${session}/answer`,
        { itemId: inu.id, answer: 'dog' },
      );

      for (const res of [check, review, practice]) {
        expect(res.status).toBe(201);
        expect((res.body as CheckResultDto).correct).toBe(true);
      }
    });

    it('a chapter test with real ids is decided (H4)', async () => {
      const user = learner();
      const test = await startTest(user);

      const res = await http
        .as(user)
        .post(`/assessments/${test.attemptId}/submit`, {
          answers: rightAnswers(test),
        });

      expect(res.status).toBe(201);
      expect(res.body as AssessmentResultDto).toMatchObject({
        passed: true,
        correct: items.length,
        total: items.length,
      });
      expect(db.attempt(test.attemptId)!.status).toBe('PASSED');
    });

    it.each([
      ['/checks/no-such-check/answer', { answer: 'いぬ' }],
      ['/reviews/ja:vocab:none/answer', { answer: 'dog' }],
      ['/practice/sessions/ps-none/answer', { itemId: inu.id, answer: 'dog' }],
      ['/assessments/att-none/submit', { answers: [] }],
      ['/chapters/ch-none/assessment', undefined],
    ])('an unknown clean id, %s: still 404 (H4)', async (path, body) => {
      const res = await http.as(learner()).post(path, body);

      expect(res.status).toBe(404);
    });
  });

  describe('P4: answers keep their own rule', () => {
    it('いぬ + NUL on a typed check: the NUL is dropped and the answer is right (H5)', async () => {
      const res = await http
        .as(learner())
        .post(`/checks/${typedCheck.id}/answer`, { answer: 'いぬ\u0000' });

      expect(res.status).toBe(201);
      expect((res.body as CheckResultDto).correct).toBe(true);
    });
  });
});
