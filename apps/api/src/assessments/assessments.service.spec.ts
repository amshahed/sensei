import { StreakService } from '../streak/streak.service';
import {
  BadRequestException,
  ConflictException,
  GoneException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Rating } from 'ts-fsrs';
import { CurriculumService } from '../curriculum/curriculum.service';
import { GradingService } from '../grading/grading.service';
import { MasteryService } from '../mastery/mastery.service';
import { PrismaService } from '../prisma/prisma.service';
import { RecallGraderService } from '../recall/recall-grader.service';
import { WritingEvalService } from '../writing-eval/writing-eval.service';
import type { PendingResults } from './assessment-pending';
import {
  ASSESSMENT_RANDOM,
  ASSESSMENT_SAMPLE_SIZE,
  ASSESSMENT_TTL_MS,
  AssessmentsService,
} from './assessments.service';

const kana = (n: number) => ({
  id: `k${n}`,
  type: 'KANA',
  display: `か${n}`,
  reading: `か${n}`,
  meaning: null,
  data: { romaji: `ka${n}` },
});
const grammar = {
  id: 'g1',
  type: 'GRAMMAR',
  display: '〜ください',
  reading: null,
  meaning: 'please do',
  data: {},
};

/** Chapter c1: lesson l1 teaches k1,k2; l2 teaches k3,g1. */
const targets = [
  { lessonId: 'l1', item: kana(1) },
  { lessonId: 'l1', item: kana(2) },
  { lessonId: 'l2', item: kana(3) },
  { lessonId: 'l2', item: grammar },
];
const allItems = targets.map((t) => t.item);

function curriculumState({
  assessment = true,
  lessonsDone = false,
}: { assessment?: boolean; lessonsDone?: boolean } = {}) {
  return {
    modules: [
      {
        chapters: [
          {
            id: 'c1',
            title: 'Chapter 1',
            lessons: [{ id: 'l1' }, { id: 'l2' }],
          },
        ],
      },
    ],
    state: {
      chapterActions: new Map([
        ['c1', { relocate: false, assessment, review: false }],
      ]),
      lessonsDoneChapterIds: new Set(lessonsDone ? ['c1'] : []),
    },
  };
}

/**
 * g1 right in the learner's own words. It isn't g1's listed meaning, so it
 * goes to the (mock) AI grader, which accepts it; 'please do' itself is right
 * without the grader (G.4.h).
 */
const PARAPHRASE = 'do it, please';

const aiGrade = (correct: boolean, over: Record<string, unknown> = {}) => ({
  rating: correct ? 'Good' : 'Again',
  correct,
  feedback: '',
  exemplar: 'please do',
  gradedBy: 'ai',
  scored: true,
  ...over,
});

describe('AssessmentsService', () => {
  const streakRecord = jest.fn().mockResolvedValue(undefined);
  let service: AssessmentsService;
  let getState: jest.Mock;
  let lessonItemFindMany: jest.Mock;
  let attemptCreate: jest.Mock;
  let attemptFindUnique: jest.Mock;
  let attemptUpdateMany: jest.Mock;
  let itemFindMany: jest.Mock;
  let markUpsert: jest.Mock;
  let userUpdateMany: jest.Mock;
  let skipCreateMany: jest.Mock;
  let recordCheckResult: jest.Mock;
  let seedInferred: jest.Mock;
  let gradeOpen: jest.Mock;
  let masteryFindMany: jest.Mock;

  beforeEach(async () => {
    streakRecord.mockClear();
    getState = jest.fn().mockResolvedValue(curriculumState());
    lessonItemFindMany = jest.fn(
      ({ select }: { select: Record<string, unknown> }) =>
        Promise.resolve(
          'itemId' in select
            ? targets.map((t) => ({ lessonId: t.lessonId, itemId: t.item.id }))
            : targets,
        ),
    );
    attemptCreate = jest.fn().mockResolvedValue({ id: 'att-1' });
    attemptFindUnique = jest.fn();
    attemptUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    itemFindMany = jest.fn().mockResolvedValue(allItems);
    markUpsert = jest.fn().mockResolvedValue({});
    userUpdateMany = jest.fn().mockResolvedValue({ count: 0 });
    skipCreateMany = jest.fn().mockResolvedValue({ count: 0 });
    recordCheckResult = jest.fn().mockResolvedValue({});
    seedInferred = jest.fn().mockResolvedValue(0);
    masteryFindMany = jest.fn().mockResolvedValue([]);
    gradeOpen = jest.fn(({ answer }: { answer: string }) =>
      Promise.resolve(aiGrade(answer === PARAPHRASE)),
    );

    // `$transaction(fn)` runs fn against the same fake.
    const prisma: Record<string, unknown> = {
      lessonItem: { findMany: lessonItemFindMany },
      item: { findMany: itemFindMany },
      assessmentAttempt: {
        create: attemptCreate,
        findUnique: attemptFindUnique,
        updateMany: attemptUpdateMany,
      },
      user: {
        upsert: jest.fn().mockResolvedValue({}),
        updateMany: userUpdateMany,
      },
      userChapterMark: { upsert: markUpsert },
      userLessonSkip: { createMany: skipCreateMany },
      itemMasteryState: { findMany: masteryFindMany },
    };
    prisma.$transaction = (fn: (tx: unknown) => Promise<unknown>) => fn(prisma);

    const moduleRef = await Test.createTestingModule({
      providers: [
        AssessmentsService,
        { provide: StreakService, useValue: { record: streakRecord } },
        RecallGraderService, // real grader over the mocked AI + normaliser
        { provide: ASSESSMENT_RANDOM, useValue: () => 0.5 },
        { provide: CurriculumService, useValue: { getState } },
        {
          provide: MasteryService,
          useValue: { recordCheckResult, seedInferred },
        },
        { provide: GradingService, useValue: { gradeOpen } },
        {
          provide: WritingEvalService,
          useValue: { exactMatch: (a: string, b: string) => a === b },
        },
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();
    service = moduleRef.get(AssessmentsService);
  });

  describe('start', () => {
    it('404s for an unknown chapter', async () => {
      await expect(service.start('u1', 'nope')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('400s when the chapter is locked or already passed', async () => {
      getState.mockResolvedValue(curriculumState({ assessment: false }));
      await expect(service.start('u1', 'c1')).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(attemptCreate).not.toHaveBeenCalled();
    });

    it('stores the sampled items server-side and never sends answers', async () => {
      const dto = await service.start('u1', 'c1');
      expect(dto).toMatchObject({
        attemptId: 'att-1',
        chapterId: 'c1',
        chapterTitle: 'Chapter 1',
        kind: 'SKIP', // lessons not done yet
        passThreshold: 0.8,
        autoPassed: false,
      });
      expect(dto.questions.map((q) => q.itemId).sort()).toEqual([
        'g1',
        'k1',
        'k2',
        'k3',
      ]);
      expect(JSON.stringify(dto)).not.toMatch(/ka1|please do/);
      expect(attemptCreate).toHaveBeenCalledWith({
        data: {
          userId: 'u1',
          chapterId: 'c1',
          kind: 'SKIP',
          itemIds: dto.questions.map((q) => q.itemId),
        },
        select: { id: true },
      });
    });

    it('is an EXIT Assessment once the chapter’s lessons are all done', async () => {
      getState.mockResolvedValue(curriculumState({ lessonsDone: true }));
      expect((await service.start('u1', 'c1')).kind).toBe('EXIT');
    });

    it(`samples at most ${ASSESSMENT_SAMPLE_SIZE} items`, async () => {
      const many = Array.from({ length: 30 }, (_, i) => ({
        lessonId: i % 2 ? 'l1' : 'l2',
        item: kana(i + 10),
      }));
      lessonItemFindMany.mockResolvedValue(many);
      const dto = await service.start('u1', 'c1');
      expect(dto.questions).toHaveLength(ASSESSMENT_SAMPLE_SIZE);
    });

    it('nothing assessable: a skip-test is refused (learn the lessons instead)', async () => {
      lessonItemFindMany.mockResolvedValue([]);
      await expect(service.start('u1', 'c1')).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(markUpsert).not.toHaveBeenCalled();
    });

    it('nothing assessable after the lessons: the exit gate auto-passes instead of blocking', async () => {
      getState.mockResolvedValue(curriculumState({ lessonsDone: true }));
      lessonItemFindMany.mockResolvedValue([
        { lessonId: 'l1', item: { ...grammar, meaning: null } }, // a Tanos shell
      ]);
      const dto = await service.start('u1', 'c1');
      expect(dto).toMatchObject({
        kind: 'EXIT',
        autoPassed: true,
        questions: [],
      });
      const [[created]] = attemptCreate.mock.calls as [
        [{ data: Record<string, unknown> }],
      ];
      expect(created.data).toMatchObject({ status: 'PASSED', itemIds: [] });
      expect(markUpsert).toHaveBeenCalledTimes(1);
    });
  });

  describe('submit', () => {
    const attempt = (over: Record<string, unknown> = {}) => ({
      id: 'att-1',
      userId: 'u1',
      chapterId: 'c1',
      kind: 'SKIP',
      status: 'IN_PROGRESS',
      itemIds: ['k1', 'k2', 'k3', 'g1'],
      createdAt: new Date(),
      correctCount: null,
      results: null,
      ...over,
    });
    const answers = (map: Record<string, string>) => ({
      answers: Object.entries(map).map(([itemId, answer]) => ({
        itemId,
        answer,
      })),
    });
    const allRight = { k1: 'ka1', k2: 'ka2', k3: 'ka3', g1: 'please do' };
    const storedPass = {
      status: 'PASSED',
      correctCount: 4,
      results: {
        items: [
          {
            itemId: 'k1',
            prompt: 'p',
            answer: 'ka1',
            correct: true,
            correctAnswer: 'ka1',
          },
        ],
        total: 4,
        skippedLessonIds: [],
      },
    };
    /**
     * An undecided submit records nothing at all (I.4.d.b point 3), and with
     * no grader verdict to keep it doesn't even save one (I.4.d.d).
     */
    const expectNothingWritten = () => {
      expect(attemptUpdateMany).not.toHaveBeenCalled();
      expect(markUpsert).not.toHaveBeenCalled();
      expect(userUpdateMany).not.toHaveBeenCalled();
      expect(skipCreateMany).not.toHaveBeenCalled();
      expect(recordCheckResult).not.toHaveBeenCalled();
      expect(seedInferred).not.toHaveBeenCalled();
      expect(streakRecord).not.toHaveBeenCalled();
    };

    it('404s for a missing attempt or another learner’s', async () => {
      attemptFindUnique.mockResolvedValueOnce(null);
      await expect(
        service.submit('u1', 'att-1', answers({})),
      ).rejects.toBeInstanceOf(NotFoundException);
      attemptFindUnique.mockResolvedValueOnce(attempt({ userId: 'other' }));
      await expect(
        service.submit('u1', 'att-1', answers({})),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('replays the stored result for an attempt already submitted (idempotent)', async () => {
      attemptFindUnique.mockResolvedValue(attempt(storedPass));
      const res = await service.submit('u1', 'att-1', answers(allRight));
      expect(res).toMatchObject({ passed: true, correct: 4, total: 4 });
      expect(res.results).toHaveLength(1);
      expect(attemptUpdateMany).not.toHaveBeenCalled();
      expect(recordCheckResult).not.toHaveBeenCalled();
    });

    it('credits the answers to the learning streak on the first submit only (K.3.f)', async () => {
      streakRecord.mockClear();
      attemptFindUnique.mockResolvedValue(attempt());
      await service.submit('u1', 'att-1', answers(allRight));
      expect(streakRecord).toHaveBeenCalledTimes(1);
      const [[userId, activity]] = streakRecord.mock.calls as [
        [string, { kind: string; count: number }],
      ];
      expect(userId).toBe('u1');
      expect(activity.kind).toBe('answers');
      expect(activity.count).toBeGreaterThan(0);

      streakRecord.mockClear();
      attemptFindUnique.mockResolvedValue(attempt(storedPass));
      await service.submit('u1', 'att-1', answers(allRight));
      expect(streakRecord).not.toHaveBeenCalled();
    });

    it('replays the winner when a concurrent submit claimed it first — and writes nothing', async () => {
      attemptFindUnique
        .mockResolvedValueOnce(attempt())
        .mockResolvedValueOnce(attempt(storedPass));
      attemptUpdateMany.mockResolvedValue({ count: 0 });
      const res = await service.submit('u1', 'att-1', answers(allRight));
      expect(res).toMatchObject({ passed: true, correct: 4 });
      expect(recordCheckResult).not.toHaveBeenCalled();
      expect(markUpsert).not.toHaveBeenCalled();
    });

    it('410s for an attempt older than the TTL', async () => {
      attemptFindUnique.mockResolvedValue(
        attempt({ createdAt: new Date(Date.now() - ASSESSMENT_TTL_MS - 1000) }),
      );
      await expect(
        service.submit('u1', 'att-1', answers(allRight)),
      ).rejects.toBeInstanceOf(GoneException);
      expect(attemptUpdateMany).not.toHaveBeenCalled();
    });

    it('409s when the chapter was passed meanwhile (stale attempt)', async () => {
      attemptFindUnique.mockResolvedValue(attempt());
      getState.mockResolvedValue(curriculumState({ assessment: false }));
      await expect(
        service.submit('u1', 'att-1', answers(allRight)),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(recordCheckResult).not.toHaveBeenCalled();
    });

    it('pass: marks the chapter, clears a relocation to it, records reviews, seeds untested items', async () => {
      attemptFindUnique.mockResolvedValue(
        attempt({ itemIds: ['k1', 'k2', 'k3'] }),
      );
      itemFindMany.mockResolvedValue([kana(1), kana(2), kana(3)]);
      const res = await service.submit(
        'u1',
        'att-1',
        answers({ k1: 'ka1', k2: 'KA2', k3: 'ka3' }),
      );

      expect(res).toMatchObject({ passed: true, correct: 3, total: 3 });
      expect(res.results[1]).toEqual({
        itemId: 'k2',
        prompt: 'Type the rōmaji for 「か2」',
        answer: 'KA2',
        correct: true,
        correctAnswer: 'ka2',
        scored: true,
      });
      const [[claim]] = attemptUpdateMany.mock.calls as [
        [{ where: unknown; data: Record<string, unknown> }],
      ];
      expect(claim.where).toEqual({ id: 'att-1', status: 'IN_PROGRESS' });
      expect(claim.data).toMatchObject({
        status: 'PASSED',
        correctCount: 3,
        results: { total: 3, skippedLessonIds: [] },
      });
      const [[mark]] = markUpsert.mock.calls as [
        [{ where: unknown; update: Record<string, unknown> }],
      ];
      expect(mark.where).toEqual({
        userId_chapterId: { userId: 'u1', chapterId: 'c1' },
      });
      expect(mark.update).toMatchObject({ kind: 'PASSED_ASSESSMENT' });
      expect(userUpdateMany).toHaveBeenCalledWith({
        where: { id: 'u1', currentChapterId: 'c1' },
        data: { currentChapterId: null },
      });
      expect(recordCheckResult).toHaveBeenCalledTimes(3);
      expect(seedInferred).toHaveBeenCalledWith('u1', ['g1'], expect.any(Date));
      expect(skipCreateMany).not.toHaveBeenCalled();
    });

    it('pass never seeds untested items that cannot be quizzed', async () => {
      attemptFindUnique.mockResolvedValue(
        attempt({ itemIds: ['k1', 'k2', 'k3'] }),
      );
      itemFindMany.mockResolvedValue([kana(1), kana(2), kana(3)]);
      lessonItemFindMany.mockResolvedValue([
        ...targets,
        { lessonId: 'l2', item: { ...grammar, id: 'g2', meaning: null } },
      ]);
      await service.submit(
        'u1',
        'att-1',
        answers({ k1: 'ka1', k2: 'ka2', k3: 'ka3' }),
      );
      expect(seedInferred).toHaveBeenCalledWith(
        'u1',
        ['g1'], // g2 is a meaning-less shell → skipped
        expect.any(Date),
      );
    });

    describe('kanji evidence on a passed test (G.4.d)', () => {
      const kanji = (char: string, reading: string) => ({
        id: char,
        type: 'KANJI',
        display: char,
        reading,
        meaning: 'm',
        data: { on_readings: [reading] },
      });
      const word = {
        id: 'v1',
        type: 'VOCAB',
        display: 'ねこ',
        reading: 'ねこ',
        meaning: 'cat',
        data: {},
      };
      // Five tested: three kana right, two kanji (or a word) as each test sets.
      const tested = [kana(1), kana(2), kana(3), kanji('山', 'やま')];
      const right = { k1: 'ka1', k2: 'ka2', k3: 'ka3', 山: 'やま' };
      const start = (extra: { id: string }, over = {}) => {
        const items = [...tested, extra];
        attemptFindUnique.mockResolvedValue(
          attempt({ itemIds: items.map((i) => i.id), ...over }),
        );
        itemFindMany.mockResolvedValue(items);
      };
      const writtenItems = () =>
        (recordCheckResult.mock.calls as [[{ itemId: string }]][]).map(
          ([input]) => (input as unknown as { itemId: string }).itemId,
        );

      it('a passed skip-test does not seed an untested kanji, but does seed an untested word', async () => {
        start(kanji('川', 'かわ'));
        lessonItemFindMany.mockResolvedValue([
          { lessonId: 'l1', item: kanji('森', 'もり') },
          { lessonId: 'l1', item: word },
        ]);
        await service.submit('u1', 'att-1', answers({ ...right, 川: 'かわ' }));
        expect(seedInferred).toHaveBeenCalledWith(
          'u1',
          ['v1'],
          expect.any(Date),
        );
      });

      it('a kanji missed with no row is not scheduled; a correct kanji is', async () => {
        start(kanji('川', 'かわ'));
        const res = await service.submit(
          'u1',
          'att-1',
          answers({ ...right, 川: 'wrong' }),
        );
        expect(res.passed).toBe(true);
        expect(writtenItems().sort()).toEqual(['k1', 'k2', 'k3', '山'].sort());
        expect(masteryFindMany).toHaveBeenCalledWith({
          where: { userId: 'u1', itemId: { in: ['川'] } },
          select: { itemId: true },
        });
      });

      it('a kanji missed with an existing row keeps its Again', async () => {
        start(kanji('川', 'かわ'));
        masteryFindMany.mockResolvedValue([{ itemId: '川' }]);
        await service.submit('u1', 'att-1', answers({ ...right, 川: 'wrong' }));
        expect(recordCheckResult).toHaveBeenCalledWith(
          expect.objectContaining({ itemId: '川', correct: false }),
        );
      });

      it('a missed word still gets its Again, with no lookup', async () => {
        start(word);
        gradeOpen.mockResolvedValue(aiGrade(false));
        await service.submit('u1', 'att-1', answers({ ...right, v1: 'dog' }));
        expect(recordCheckResult).toHaveBeenCalledWith(
          expect.objectContaining({ itemId: 'v1', correct: false }),
        );
        expect(masteryFindMany).not.toHaveBeenCalled();
      });

      it('if the lookup fails, no missed kanji is written and the result still returns', async () => {
        start(kanji('川', 'かわ'));
        masteryFindMany.mockRejectedValue(new Error('db down'));
        const res = await service.submit(
          'u1',
          'att-1',
          answers({ ...right, 川: 'wrong' }),
        );
        expect(res.passed).toBe(true);
        expect(writtenItems()).not.toContain('川');
        expect(writtenItems()).toContain('山');
      });

      it("a passed Exit Assessment keeps today's behaviour for kanji", async () => {
        start(kanji('川', 'かわ'), { kind: 'EXIT' });
        lessonItemFindMany.mockResolvedValue([
          { lessonId: 'l1', item: kanji('森', 'もり') },
        ]);
        await service.submit('u1', 'att-1', answers({ ...right, 川: 'wrong' }));
        expect(recordCheckResult).toHaveBeenCalledWith(
          expect.objectContaining({ itemId: '川', correct: false }),
        );
        expect(masteryFindMany).not.toHaveBeenCalled();
        expect(seedInferred).toHaveBeenCalledWith(
          'u1',
          ['森'],
          expect.any(Date),
        );
      });
    });

    it('grades meaning answers with the AI grader and skips it for blank answers', async () => {
      attemptFindUnique.mockResolvedValue(attempt());
      const res = await service.submit(
        'u1',
        'att-1',
        answers({ ...allRight, g1: PARAPHRASE, k3: '   ' }),
      );
      expect(gradeOpen).toHaveBeenCalledTimes(1);
      expect(gradeOpen).toHaveBeenCalledWith({
        prompt: 'What does 「〜ください」 mean?',
        answer: PARAPHRASE,
        exemplar: 'please do',
      });
      expect(res.results.find((r) => r.itemId === 'k3')?.correct).toBe(false);
      expect(res).toMatchObject({ correct: 3, total: 4, passed: false });
    });

    it('a fallback-graded miss that could still change the outcome gives no result, and nothing is written (I.4.d.b)', async () => {
      // 3 right and 1 ungraded of 4: 75% proven, 100% possible.
      attemptFindUnique.mockResolvedValue(attempt({ kind: 'EXIT' }));
      gradeOpen.mockResolvedValue(
        aiGrade(false, { gradedBy: 'fallback', rating: 'Again' }),
      );
      await expect(
        service.submit(
          'u1',
          'att-1',
          answers({ ...allRight, g1: 'please, do it' }),
        ),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
      expectNothingWritten();
    });

    it('marks an ungraded answer scored: false in the results and the stored JSON (B.2.g)', async () => {
      attemptFindUnique.mockResolvedValue(attempt({ kind: 'EXIT' }));
      gradeOpen.mockResolvedValue(
        aiGrade(false, {
          gradedBy: 'fallback',
          rating: 'Again',
          feedback: 'Not quite — the expected answer was: please do.',
        }),
      );
      const res = await service.submit(
        'u1',
        'att-1',
        answers({ ...allRight, k3: 'wrong', g1: 'please, do it' }),
      );
      const scoredById = Object.fromEntries(
        res.results.map((r) => [r.itemId, r.scored]),
      );
      expect(scoredById).toEqual({ k1: true, k2: true, k3: true, g1: false });
      expect(res.results.find((r) => r.itemId === 'g1')).toEqual({
        itemId: 'g1',
        prompt: 'What does 「〜ください」 mean?',
        answer: 'please, do it',
        correct: false,
        correctAnswer: 'please do',
        scored: false,
      });
      const [[update]] = attemptUpdateMany.mock.calls as [
        [
          {
            data: { results: { items: { itemId: string; scored: boolean }[] } };
          },
        ],
      ];
      expect(
        update.data.results.items.map((i) => [i.itemId, i.scored]),
      ).toEqual([
        ['k1', true],
        ['k2', true],
        ['k3', true],
        ['g1', false],
      ]);
    });

    it('a replay keeps scored as stored, and reads answers stored before it as graded', async () => {
      const item = (itemId: string, extra: Record<string, unknown>) => ({
        itemId,
        prompt: 'p',
        answer: 'a',
        correct: false,
        correctAnswer: 'x',
        ...extra,
      });
      attemptFindUnique.mockResolvedValue(
        attempt({
          ...storedPass,
          results: {
            ...storedPass.results,
            items: [
              item('k1', {}),
              item('g1', { scored: false }),
              item('k2', { scored: true }),
            ],
          },
        }),
      );
      const res = await service.submit('u1', 'att-1', answers(allRight));
      expect(res.results.map((r) => [r.itemId, r.scored])).toEqual([
        ['k1', true],
        ['g1', false],
        ['k2', true],
      ]);
    });

    it('503s and leaves the attempt open when nothing could be graded', async () => {
      attemptFindUnique.mockResolvedValue(attempt({ itemIds: ['g1'] }));
      gradeOpen.mockResolvedValue(
        aiGrade(false, { gradedBy: 'fallback', scored: false }),
      );
      await expect(
        service.submit('u1', 'att-1', answers({ g1: PARAPHRASE })),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(attemptUpdateMany).not.toHaveBeenCalled();
    });

    it.each(['SKIP', 'EXIT'])(
      '%s: listed meanings are all scored, with the grader hanging (G.4.h)',
      async (kind) => {
        attemptFindUnique.mockResolvedValue(attempt({ kind }));
        gradeOpen.mockImplementation(() => new Promise(() => {}));
        const res = await service.submit(
          'u1',
          'att-1',
          answers({ ...allRight, g1: 'Please do!' }),
        );
        expect(gradeOpen).not.toHaveBeenCalled();
        expect(res.results.every((r) => r.scored && r.correct)).toBe(true);
        expect(res).toMatchObject({ kind, correct: 4, total: 4, passed: true });
        expect(recordCheckResult).toHaveBeenCalledWith(
          expect.objectContaining({
            itemId: 'g1',
            correct: true,
            rating: Rating.Good,
          }),
        );
      },
    );

    it('failed skip-test: no penalty for wrong answers; collapses only fully-tested, all-correct lessons', async () => {
      attemptFindUnique.mockResolvedValue(attempt());
      // l1 (k1,k2) all right; l2 (k3,g1) has a miss.
      const res = await service.submit(
        'u1',
        'att-1',
        answers({ k1: 'ka1', k2: 'ka2', k3: 'nope', g1: 'nope' }),
      );
      expect(res).toMatchObject({
        passed: false,
        correct: 2,
        total: 4,
        skippedLessonIds: ['l1'],
      });
      expect(recordCheckResult).toHaveBeenCalledTimes(2);
      for (const [arg] of recordCheckResult.mock.calls as [
        { correct: boolean },
      ][]) {
        expect(arg.correct).toBe(true);
      }
      expect(skipCreateMany).toHaveBeenCalledWith({
        data: [{ userId: 'u1', lessonId: 'l1' }],
        skipDuplicates: true,
      });
      expect(markUpsert).not.toHaveBeenCalled();
    });

    it('a lesson with an untested item never collapses', async () => {
      attemptFindUnique.mockResolvedValue(
        attempt({ itemIds: ['k1', 'k3', 'g1'] }),
      );
      const res = await service.submit(
        'u1',
        'att-1',
        answers({ k1: 'ka1', k3: 'nope', g1: 'nope' }),
      );
      expect(res.passed).toBe(false);
      expect(res.skippedLessonIds).toEqual([]); // l1's k2 wasn't tested
      expect(skipCreateMany).not.toHaveBeenCalled();
    });

    it('failed exit Assessment: wrong answers get Again; no lesson collapsing', async () => {
      attemptFindUnique.mockResolvedValue(attempt({ kind: 'EXIT' }));
      const res = await service.submit(
        'u1',
        'att-1',
        answers({ k1: 'ka1', k2: 'nope', k3: 'nope', g1: 'nope' }),
      );
      expect(res).toMatchObject({ passed: false, kind: 'EXIT' });
      expect(recordCheckResult).toHaveBeenCalledTimes(4);
      expect(
        (recordCheckResult.mock.calls as [{ correct: boolean }][]).filter(
          ([a]) => !a.correct,
        ),
      ).toHaveLength(3);
      expect(skipCreateMany).not.toHaveBeenCalled();
    });

    it('an ungraded answer never helps a pass: 1 right and 1 ungraded of 2 is no result (I.4.d.b)', async () => {
      attemptFindUnique.mockResolvedValue(attempt({ itemIds: ['k1', 'g1'] }));
      gradeOpen.mockResolvedValue(
        aiGrade(false, { gradedBy: 'fallback', scored: false, exemplar: '' }),
      );
      await expect(
        service.submit('u1', 'att-1', answers({ k1: 'ka1', g1: 'something' })),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
      expectNothingWritten();
    });

    it('missing answers count as wrong', async () => {
      attemptFindUnique.mockResolvedValue(attempt({ kind: 'EXIT' }));
      const res = await service.submit('u1', 'att-1', answers({ k1: 'ka1' }));
      expect(res).toMatchObject({ correct: 1, total: 4, passed: false });
    });

    it('a failed FSRS write does not fail the submit (outcome already recorded)', async () => {
      attemptFindUnique.mockResolvedValue(attempt());
      recordCheckResult.mockRejectedValue(new Error('db blip'));
      const res = await service.submit('u1', 'att-1', answers(allRight));
      expect(res.passed).toBe(true);
      expect(markUpsert).toHaveBeenCalledTimes(1);
    });

    describe('an outage never decides a test (I.4.d.b)', () => {
      /** Grammar item m<n>, whose one listed meaning is "sense <n>". */
      const m = (n: number) => ({
        id: `m${n}`,
        type: 'GRAMMAR',
        display: `〜m${n}`,
        reading: null,
        meaning: `sense ${n}`,
        data: {},
      });
      const ids = (from: number, to: number) =>
        Array.from({ length: to - from + 1 }, (_, i) => `m${from + i}`);
      /** The 20 sampled items; m21 and m22 are chapter targets never sampled. */
      const sampled = Array.from({ length: 20 }, (_, i) => m(i + 1));
      /** l1 teaches m1–m4; l2 teaches m5–m22. */
      const rows = Array.from({ length: 22 }, (_, i) => ({
        lessonId: i < 4 ? 'l1' : 'l2',
        item: m(i + 1),
      }));
      const ZZZ = 'zzz'; // not listed, so it goes to the grader
      let graderUp: boolean;

      /** One attempt over m1–m20; `vanished` items were deleted since start. */
      const setUp = (kind: string, vanished: string[] = []) => {
        const gone = new Set(vanished);
        const live = rows.filter((r) => !gone.has(r.item.id));
        lessonItemFindMany.mockImplementation(
          ({ select }: { select: Record<string, unknown> }) =>
            Promise.resolve(
              'itemId' in select
                ? live.map((r) => ({ lessonId: r.lessonId, itemId: r.item.id }))
                : live,
            ),
        );
        itemFindMany.mockResolvedValue(sampled.filter((i) => !gone.has(i.id)));
        attemptFindUnique.mockResolvedValue(
          attempt({ kind, itemIds: sampled.map((i) => i.id) }),
        );
      };
      /**
       * Answers in order from m1: `right` listed meanings, `wrong` blanks, then
       * `ungraded` "zzz"s, which the grader can't judge while it is down.
       */
      const body = (right: number, wrong: number, ungraded: number) =>
        answers(
          Object.fromEntries(
            sampled.map(({ id }, i) => [
              id,
              i < right
                ? `sense ${i + 1}`
                : i < right + wrong
                  ? ''
                  : i < right + wrong + ungraded
                    ? ZZZ
                    : '',
            ]),
          ),
        );
      const written = () =>
        (
          recordCheckResult.mock.calls as [
            { itemId: string; correct: boolean },
          ][]
        ).map(([a]) => [a.itemId, a.correct]);
      /**
       * Makes `row` the attempt row (I.4.d.d): a guarded `updateMany` merges
       * its data into it, and `findUnique` reads it back. So a pending save
       * reaches the next submit, and a claim makes the next one replay.
       */
      const trackRow = (row: Record<string, unknown>) => {
        attemptFindUnique.mockImplementation(() => Promise.resolve({ ...row }));
        attemptUpdateMany.mockImplementation(
          ({
            where,
            data,
          }: {
            where: { status?: string };
            data: Record<string, unknown>;
          }) => {
            if (where.status !== undefined && row.status !== where.status) {
              return Promise.resolve({ count: 0 });
            }
            Object.assign(row, data);
            return Promise.resolve({ count: 1 });
          },
        );
        return row;
      };
      /** The kept verdicts on a tracked row. */
      const pendingOn = (row: Record<string, unknown>) =>
        (row.results as PendingResults).pending;
      /** The `attemptUpdateMany` calls that decide the attempt. */
      const claims = () =>
        (
          attemptUpdateMany.mock.calls as [
            { data: { status?: string; results: object } },
          ][]
        )
          .map(([a]) => a)
          .filter((a) => 'status' in a.data);
      /**
       * No course outcome (I.4.d.b point 3): no claim, mark, relocation,
       * lesson skips, FSRS writes, seeding or streak. A pending save may have
       * been written (I.4.d.d).
       */
      const expectNoOutcome = () => {
        expect(claims()).toEqual([]);
        expect(markUpsert).not.toHaveBeenCalled();
        expect(userUpdateMany).not.toHaveBeenCalled();
        expect(skipCreateMany).not.toHaveBeenCalled();
        expect(recordCheckResult).not.toHaveBeenCalled();
        expect(seedInferred).not.toHaveBeenCalled();
        expect(streakRecord).not.toHaveBeenCalled();
      };

      beforeEach(() => {
        graderUp = false;
        // A paraphrase is always judged right; "zzz" only once the grader is
        // back (a partial outage, as on the free tier's rate limit).
        gradeOpen.mockImplementation(({ answer }: { answer: string }) =>
          Promise.resolve(
            answer === PARAPHRASE || graderUp
              ? aiGrade(true)
              : aiGrade(false, { gradedBy: 'fallback', rating: 'Again' }),
          ),
        );
      });

      // P1
      it('the F1 repro: 1 right and 19 ungraded on a skip-test is no result, and nothing is written', async () => {
        setUp('SKIP');
        await expect(
          service.submit('u1', 'att-1', body(1, 0, 19)),
        ).rejects.toBeInstanceOf(ServiceUnavailableException);
        expectNothingWritten();
      });

      it('15 right, 1 wrong and 4 ungraded is no result (today it would pass at 15 of 16)', async () => {
        setUp('SKIP');
        await expect(
          service.submit('u1', 'att-1', body(15, 1, 4)),
        ).rejects.toBeInstanceOf(ServiceUnavailableException);
        expectNothingWritten();
      });

      it.each(['SKIP', 'EXIT'])(
        '%s: 16 right and 4 ungraded passes, showing 16 of 16 with the ungraded listed (P1, P4)',
        async (kind) => {
          setUp(kind);
          const res = await service.submit('u1', 'att-1', body(16, 0, 4));
          expect(res).toMatchObject({
            kind,
            passed: true,
            correct: 16,
            total: 16,
            skippedLessonIds: [],
          });
          expect(markUpsert).toHaveBeenCalledTimes(1);
          // P4: the ungraded answers, in sampled order, as today (B.2.g).
          const ungraded = res.results.filter((r) => !r.scored);
          expect(ungraded.map((r) => r.itemId)).toEqual(ids(17, 20));
          expect(ungraded[0]).toEqual({
            itemId: 'm17',
            prompt: expect.stringContaining('〜m17') as string,
            answer: ZZZ,
            correct: false,
            correctAnswer: 'sense 17',
            scored: false,
          });
          const [[claim]] = attemptUpdateMany.mock.calls as [
            [{ data: { results: { items: object[]; total: number } } }],
          ];
          expect(claim.data.results.total).toBe(16);
          expect(claim.data.results.items).toHaveLength(20);
          expect(claim.data.results.items[16]).toEqual(ungraded[0]);
        },
      );

      // P2
      it('SKIP: 10 right, 6 wrong and 4 ungraded fails with no penalty, and still collapses the all-right lesson', async () => {
        setUp('SKIP');
        const res = await service.submit('u1', 'att-1', body(10, 6, 4));
        expect(res).toMatchObject({
          passed: false,
          correct: 10,
          total: 16,
          skippedLessonIds: ['l1'],
        });
        expect(written()).toEqual(ids(1, 10).map((id) => [id, true]));
        expect(skipCreateMany).toHaveBeenCalledWith({
          data: [{ userId: 'u1', lessonId: 'l1' }],
          skipDuplicates: true,
        });
        expect(markUpsert).not.toHaveBeenCalled();
        expect(seedInferred).not.toHaveBeenCalled();
      });

      it('EXIT: 10 right, 6 wrong and 4 ungraded fails, with 6 Agains and nothing for the ungraded', async () => {
        setUp('EXIT');
        const res = await service.submit('u1', 'att-1', body(10, 6, 4));
        expect(res).toMatchObject({ passed: false, correct: 10, total: 16 });
        expect(written().sort()).toEqual(
          [
            ...ids(1, 10).map((id) => [id, true]),
            ...ids(11, 16).map((id) => [id, false]),
          ].sort(),
        );
        expect(skipCreateMany).not.toHaveBeenCalled();
        expect(markUpsert).not.toHaveBeenCalled();
      });

      it('11 right, 5 wrong and 4 ungraded fails: 15 of 20 at best', async () => {
        setUp('SKIP');
        const res = await service.submit('u1', 'att-1', body(11, 5, 4));
        expect(res).toMatchObject({ passed: false, correct: 11, total: 16 });
      });

      // P3
      it.each(['SKIP', 'EXIT'])(
        '%s: 12 right, 4 wrong and 4 ungraded is no result, and nothing is written, not even the all-right lesson',
        async (kind) => {
          setUp(kind);
          const warn = jest
            .spyOn(Logger.prototype, 'warn')
            .mockImplementation(() => undefined);
          try {
            await expect(
              service.submit('u1', 'att-1', body(12, 4, 4)),
            ).rejects.toBeInstanceOf(ServiceUnavailableException);
            expectNothingWritten();
            // One line with the counts, never the answers.
            expect(warn).toHaveBeenCalledWith(
              `ASSESSMENT_UNDECIDED attempt=att-1 kind=${kind} asked=20 right=12 ungraded=4`,
            );
          } finally {
            warn.mockRestore();
          }
        },
      );

      it("the same answers submitted again once grading works get a result, and the paraphrase the grader already judged isn't asked again (I.4.d.d)", async () => {
        setUp('SKIP');
        const row = trackRow(attempt({ itemIds: ids(1, 20) }));
        // 11 listed + 1 paraphrase the AI judges right, 4 wrong, 4 ungraded.
        const sent = body(12, 4, 4);
        sent.answers[11].answer = PARAPHRASE;

        await expect(
          service.submit('u1', 'att-1', sent),
        ).rejects.toBeInstanceOf(ServiceUnavailableException);
        expect(gradeOpen).toHaveBeenCalledTimes(5);
        expectNoOutcome();
        // One write: the paraphrase's verdict, kept on the open attempt.
        expect(attemptUpdateMany).toHaveBeenCalledTimes(1);
        expect(pendingOn(row).map((g) => g.itemId)).toEqual(['m12']);

        graderUp = true; // the attempt is still IN_PROGRESS
        const res = await service.submit('u1', 'att-1', sent);
        expect(res).toMatchObject({ passed: true, correct: 16, total: 20 });
        expect(res.results.every((r) => r.scored)).toBe(true);
        // Only the 4 ungraded answers are asked again, not the paraphrase.
        expect(gradeOpen).toHaveBeenCalledTimes(9);
        // The pending save, then the claim.
        expect(attemptUpdateMany).toHaveBeenCalledTimes(2);
        expect(claims()).toHaveLength(1);
        expect(markUpsert).toHaveBeenCalledTimes(1);
      });

      it('a question whose item vanished counts neither way: 13 right and 3 ungraded of the 16 left passes', async () => {
        setUp('SKIP', ids(17, 20));
        const res = await service.submit('u1', 'att-1', body(13, 0, 3));
        expect(res).toMatchObject({ passed: true, correct: 13, total: 13 });
        const unasked = res.results.filter((r) => r.prompt === '');
        expect(unasked.map((r) => [r.itemId, r.scored])).toEqual(
          ids(17, 20).map((id) => [id, false]),
        );
        expect(seedInferred).toHaveBeenCalledWith(
          'u1',
          [...ids(14, 16), 'm21', 'm22'],
          expect.any(Date),
        );
      });

      it('410s when no sampled question can be asked any more, and writes nothing', async () => {
        setUp('SKIP', ids(1, 20));
        await expect(
          service.submit('u1', 'att-1', body(20, 0, 0)),
        ).rejects.toBeInstanceOf(GoneException);
        expectNothingWritten();
      });

      // P5
      it.each(['SKIP', 'EXIT'])(
        '%s pass: ungraded words are seeded like the untested ones, and never recorded as reviews',
        async (kind) => {
          setUp(kind);
          await service.submit('u1', 'att-1', body(16, 0, 4));
          expect(seedInferred).toHaveBeenCalledWith(
            'u1',
            [...ids(17, 20), 'm21', 'm22'],
            expect.any(Date),
          );
          expect(written()).toEqual(ids(1, 16).map((id) => [id, true]));
        },
      );

      // P6
      it('every answer graded: 16 right and 4 wrong passes, 15 and 5 fails, as before', async () => {
        setUp('SKIP');
        expect(
          await service.submit('u1', 'att-1', body(16, 4, 0)),
        ).toMatchObject({ passed: true, correct: 16, total: 20 });
        expect(
          await service.submit('u1', 'att-1', body(15, 5, 0)),
        ).toMatchObject({ passed: false, correct: 15, total: 20 });
        expect(gradeOpen).not.toHaveBeenCalled();
      });

      describe('on the free tier, a retry keeps the verdicts already reached (I.4.d.d)', () => {
        const QUOTA = 15;
        let quota: number;
        /** A minute passes: the free tier's per-minute quota is back. */
        const minutePasses = () => {
          quota = QUOTA;
        };
        /** m<n> in the learner's own words: not "sense <n>", so it goes to the grader. */
        const own = (n: number) => `own words ${n}`;
        /** Answers to m1–m20, `answer(n)` for m<n>. */
        const bodyOf = (answer: (n: number) => string) =>
          answers(
            Object.fromEntries(
              sampled.map((_, i) => [`m${i + 1}`, answer(i + 1)]),
            ),
          );
        /** The answers the grader was asked about, in call order. */
        const asked = () =>
          (gradeOpen.mock.calls as [{ answer: string }][]).map(
            ([a]) => a.answer,
          );
        /** The item IDs with no kept verdict on the row. */
        const notKept = (row: Record<string, unknown>) => {
          const kept = new Set(pendingOn(row).map((g) => g.itemId));
          return ids(1, 20).filter((id) => !kept.has(id));
        };
        const num = (itemId: string) => Number(itemId.slice(1));
        const ratings = () =>
          (recordCheckResult.mock.calls as [{ rating?: number }][]).map(
            ([a]) => a.rating,
          );
        const undecided = (sent: ReturnType<typeof bodyOf>) =>
          expect(service.submit('u1', 'att-1', sent)).rejects.toBeInstanceOf(
            ServiceUnavailableException,
          );
        /** A fresh open attempt over m1–m20, tracked. */
        const openRow = (kind = 'SKIP') => {
          setUp(kind);
          return trackRow(attempt({ kind, itemIds: ids(1, 20) }));
        };

        beforeEach(() => {
          minutePasses();
          // The free tier: `quota` calls a minute are answered. A call past
          // it is rate-limited and falls back to an exact match, which
          // misses: ungraded. A granted call judges an answer starting
          // "nope" wrong, and anything else right, as Easy.
          gradeOpen.mockImplementation(({ answer }: { answer: string }) => {
            if (quota === 0) {
              return Promise.resolve(
                aiGrade(false, { gradedBy: 'fallback', rating: 'Again' }),
              );
            }
            quota -= 1;
            return Promise.resolve(
              answer.startsWith('nope')
                ? aiGrade(false)
                : aiGrade(true, { rating: 'Easy' }),
            );
          });
        });

        it.each(['SKIP', 'EXIT'])(
          'C1 %s: 20 paraphrases on 15 calls a minute give no result, then a pass a minute later that asks only about the 5 left',
          async (kind) => {
            const row = openRow(kind);
            const sent = bodyOf(own);

            await undecided(sent);
            expect(gradeOpen).toHaveBeenCalledTimes(20);
            expectNoOutcome();
            // One save: exactly the 15 verdicts reached, with the AI's rating.
            expect(attemptUpdateMany).toHaveBeenCalledTimes(1);
            expect(pendingOn(row)).toHaveLength(15);
            for (const g of pendingOn(row)) {
              expect(g).toEqual({
                itemId: g.itemId,
                prompt: `What does 「〜${g.itemId}」 mean?`,
                expected: `sense ${num(g.itemId)}`,
                answer: own(num(g.itemId)),
                correct: true,
                rating: Rating.Easy,
              });
            }
            const left = notKept(row);
            expect(left).toHaveLength(5);

            minutePasses();
            const res = await service.submit('u1', 'att-1', sent);
            expect(res).toMatchObject({
              kind,
              passed: true,
              correct: 20,
              total: 20,
            });
            expect(res.results.every((r) => r.scored && r.correct)).toBe(true);
            // +5 calls, exactly for the 5 the save didn't hold.
            expect(asked().slice(20).sort()).toEqual(
              left.map((id) => own(num(id))).sort(),
            );
            // One claim, storing the normal result with no pending key.
            expect(claims()).toHaveLength(1);
            expect(claims()[0].data.results).not.toHaveProperty('pending');
            expect(row.status).toBe('PASSED');
            expect(markUpsert).toHaveBeenCalledTimes(1);
            // FSRS gets the AI's ratings, the kept ones included.
            expect(ratings()).toEqual(Array(20).fill(Rating.Easy));

            // A replay asks nothing.
            await service.submit('u1', 'att-1', sent);
            expect(gradeOpen).toHaveBeenCalledTimes(25);
          },
        );

        it("C2 (T1's N = 16): 16 paraphrases and 4 blanks give no result, then 16 of 20 with one more call", async () => {
          const row = openRow();
          const sent = bodyOf((n) => (n <= 16 ? own(n) : ''));

          await undecided(sent);
          expect(gradeOpen).toHaveBeenCalledTimes(16);
          expect(pendingOn(row)).toHaveLength(15);
          expectNoOutcome();

          minutePasses();
          const res = await service.submit('u1', 'att-1', sent);
          expect(res).toMatchObject({ passed: true, correct: 16, total: 20 });
          expect(gradeOpen).toHaveBeenCalledTimes(17);
          expect(markUpsert).toHaveBeenCalledTimes(1);
        });

        it('C3: 15 right paraphrases and 5 the AI calls wrong give no result, then "Not this time" at 15 of 20, with no penalty', async () => {
          const row = openRow();
          const sent = bodyOf((n) => (n <= 15 ? own(n) : `nope ${n}`));

          await undecided(sent);
          expect(gradeOpen).toHaveBeenCalledTimes(20);
          expect(pendingOn(row)).toHaveLength(15);
          expectNoOutcome();

          minutePasses();
          const res = await service.submit('u1', 'att-1', sent);
          expect(res).toMatchObject({ passed: false, correct: 15, total: 20 });
          expect(gradeOpen).toHaveBeenCalledTimes(25);
          expect(row.status).toBe('FAILED');
          expect(markUpsert).not.toHaveBeenCalled();
          // A failed skip-test: only the right answers are written.
          expect(written()).toEqual(ids(1, 15).map((id) => [id, true]));
        });

        it('C4: a Retry at once, with no quota left, asks only about the 5 left, saves nothing and decides nothing', async () => {
          const row = openRow();
          const sent = bodyOf(own);

          await undecided(sent);
          const saved = structuredClone(pendingOn(row));

          await undecided(sent);
          expect(gradeOpen).toHaveBeenCalledTimes(25);
          expect(attemptUpdateMany).toHaveBeenCalledTimes(1);
          expect(pendingOn(row)).toEqual(saved);
          expectNoOutcome();

          minutePasses();
          const res = await service.submit('u1', 'att-1', sent);
          expect(res).toMatchObject({ passed: true, correct: 20, total: 20 });
          expect(gradeOpen).toHaveBeenCalledTimes(30);
        });

        it('C10: on 5 calls a minute, each save carries the earlier kept verdicts forward, so every Retry gets closer', async () => {
          const row = openRow();
          const sent = bodyOf(own);
          const perMinute = () => {
            quota = 5;
          };

          perMinute();
          await undecided(sent);
          expect(pendingOn(row)).toHaveLength(5);
          const first = pendingOn(row).map((g) => g.itemId);

          perMinute();
          await undecided(sent);
          // The first 5, reused, plus 5 new: nothing is asked twice.
          expect(pendingOn(row)).toHaveLength(10);
          expect(pendingOn(row).map((g) => g.itemId)).toEqual(
            expect.arrayContaining(first),
          );

          perMinute();
          await undecided(sent);
          expect(pendingOn(row)).toHaveLength(15);
          expectNoOutcome();

          perMinute();
          const res = await service.submit('u1', 'att-1', sent);
          expect(res).toMatchObject({ passed: true, correct: 20, total: 20 });
          // Each submit asks only about what is still unjudged: 20, 15, 10, 5.
          expect(gradeOpen).toHaveBeenCalledTimes(20 + 15 + 10 + 5);
          expect(claims()).toHaveLength(1);
        });

        it('C5: a changed answer is asked about again, and no other kept one is', async () => {
          const row = openRow();
          await undecided(bodyOf(own));
          const left = notKept(row);
          const changed = num(pendingOn(row)[0].itemId);

          minutePasses();
          const res = await service.submit(
            'u1',
            'att-1',
            bodyOf((n) => (n === changed ? `in other words ${n}` : own(n))),
          );
          expect(res).toMatchObject({ passed: true, correct: 20, total: 20 });
          expect(asked().slice(20).sort()).toEqual(
            [
              `in other words ${changed}`,
              ...left.map((id) => own(num(id))),
            ].sort(),
          );
        });

        it.each([
          ['expected answer', { meaning: 'sense 1; first sense' }],
          ['prompt', { display: '〜M1' }],
        ])(
          'C6: a question whose %s changed is asked about again, and no other kept one is',
          async (_, change) => {
            const row = openRow();
            const sent = bodyOf(own);
            await undecided(sent);
            const left = notKept(row);
            expect(left).not.toContain('m1');

            itemFindMany.mockResolvedValue(
              sampled.map((i) => (i.id === 'm1' ? { ...i, ...change } : i)),
            );
            minutePasses();
            const res = await service.submit('u1', 'att-1', sent);
            expect(res).toMatchObject({ passed: true, correct: 20, total: 20 });
            expect(asked().slice(20).sort()).toEqual(
              [own(1), ...left.map((id) => own(num(id)))].sort(),
            );
          },
        );

        it('C7: a kept item that vanished counts neither way, and its kept verdict is ignored', async () => {
          const row = openRow();
          const sent = bodyOf(own);
          await undecided(sent);
          expect(notKept(row)).not.toContain('m1');

          setUp('SKIP', ['m1']);
          trackRow(row);
          minutePasses();
          const res = await service.submit('u1', 'att-1', sent);
          expect(res).toMatchObject({ passed: true, correct: 19, total: 19 });
          expect(res.results.find((r) => r.itemId === 'm1')).toMatchObject({
            prompt: '',
            correct: false,
            scored: false,
          });
          expect(gradeOpen).toHaveBeenCalledTimes(25);
          expect(written().map(([id]) => id)).not.toContain('m1');
        });

        it.each([
          ['a string', 'x'],
          ['pending that is not a list', { pending: 'x' }],
          [
            'a kept verdict with a bad rating',
            {
              pending: [
                {
                  itemId: 'm1',
                  prompt: 'What does 「〜m1」 mean?',
                  expected: 'sense 1',
                  answer: 'own words 1',
                  correct: false,
                  rating: 9,
                },
              ],
            },
          ],
        ])(
          'C8: with %s on the open attempt, every answer is graded as today',
          async (_, results) => {
            setUp('SKIP');
            trackRow(attempt({ itemIds: ids(1, 20), results }));
            quota = 20;
            const res = await service.submit('u1', 'att-1', bodyOf(own));
            expect(gradeOpen).toHaveBeenCalledTimes(20);
            expect(res).toMatchObject({ passed: true, correct: 20, total: 20 });
          },
        );

        describe('C9: the save', () => {
          // 15 judged, 1 rate-limited, 4 blank.
          const sent = bodyOf((n) => (n <= 16 ? own(n) : ''));

          it('is guarded on IN_PROGRESS and writes only the grader verdicts', async () => {
            setUp('SKIP');
            await undecided(sent);
            expect(attemptUpdateMany).toHaveBeenCalledTimes(1);
            const [[save]] = attemptUpdateMany.mock.calls as [
              [{ where: unknown; data: { results: PendingResults } }],
            ];
            expect(save.where).toEqual({ id: 'att-1', status: 'IN_PROGRESS' });
            expect(Object.keys(save.data)).toEqual(['results']);
            expect(Object.keys(save.data.results)).toEqual(['pending']);
            const { pending } = save.data.results;
            expect(pending).toHaveLength(15);
            expect(pending).toEqual(
              pending.map((g) => ({
                itemId: g.itemId,
                prompt: `What does 「〜${g.itemId}」 mean?`,
                expected: `sense ${num(g.itemId)}`,
                answer: own(num(g.itemId)),
                correct: true,
                rating: Rating.Easy,
              })),
            );
            expectNoOutcome();
          });

          it('still gives the usual 503 when a concurrent submit decided the attempt meanwhile (count 0)', async () => {
            setUp('SKIP');
            attemptUpdateMany.mockResolvedValue({ count: 0 });
            await undecided(sent);
            expect(attemptUpdateMany).toHaveBeenCalledTimes(1);
            expectNoOutcome();
          });

          it('still gives the usual 503 when it fails, and logs the failure without any answer', async () => {
            setUp('SKIP');
            attemptUpdateMany.mockRejectedValue(
              new Error(`db blip on ${own(1)}`),
            );
            const error = jest
              .spyOn(Logger.prototype, 'error')
              .mockImplementation(() => undefined);
            try {
              await undecided(sent);
              expect(error).toHaveBeenCalledWith(
                'ASSESSMENT_PENDING_SAVE_FAILED attempt=att-1 error=Error',
              );
              expect(JSON.stringify(error.mock.calls)).not.toMatch(/own words/);
              expectNoOutcome();
            } finally {
              error.mockRestore();
            }
          });
        });
      });
    });

    describe('answers over the limit, and invisible characters (H.2.f)', () => {
      /** Grammar item m<n>, whose one listed meaning is "sense <n>". */
      const m = (n: number) => ({
        id: `m${n}`,
        type: 'GRAMMAR',
        display: `〜m${n}`,
        reading: null,
        meaning: `sense ${n}`,
        data: {},
      });
      /** 山, asked by its reading (やま or サン). */
      const yama = {
        id: 'ja:kanji:山',
        type: 'KANJI',
        display: '山',
        reading: 'サン',
        meaning: 'mountain',
        data: { on_readings: ['サン'], kun_readings: ['やま'] },
      };
      const ms = (from: number, to: number) =>
        Array.from({ length: to - from + 1 }, (_, i) => m(from + i));
      const ZZZ = 'zzz'; // not listed: the grader is asked, and it is down
      const OWN = 'in my own words'; // the grader judges it right
      const x = (n: number) => 'x'.repeat(n);
      const codePoints = (s: string) => [...s].length;
      const wellFormed = (s: string) =>
        (s as string & { isWellFormed(): boolean }).isWellFormed();

      /**
       * An open attempt over `items`, all taught by l1, tracked as one row: a
       * guarded `updateMany` merges into it and `findUnique` reads it back,
       * so a pending save reaches the next submit.
       */
      const openAttempt = (items: Array<{ id: string }>, kind = 'SKIP') => {
        lessonItemFindMany.mockImplementation(
          ({ select }: { select: Record<string, unknown> }) =>
            Promise.resolve(
              'itemId' in select
                ? items.map((i) => ({ lessonId: 'l1', itemId: i.id }))
                : items.map((item) => ({ lessonId: 'l1', item })),
            ),
        );
        itemFindMany.mockResolvedValue(items);
        const row: Record<string, unknown> = attempt({
          kind,
          itemIds: items.map((i) => i.id),
        });
        attemptFindUnique.mockImplementation(() => Promise.resolve({ ...row }));
        attemptUpdateMany.mockImplementation(
          ({
            where,
            data,
          }: {
            where: { status?: string };
            data: Record<string, unknown>;
          }) => {
            if (where.status !== undefined && row.status !== where.status) {
              return Promise.resolve({ count: 0 });
            }
            Object.assign(row, data);
            return Promise.resolve({ count: 1 });
          },
        );
        return row;
      };
      /** The answers the grader was asked about. */
      const asked = () =>
        (gradeOpen.mock.calls as [{ answer: string }][]).map(([a]) => a.answer);
      /** The stored items of the deciding write. */
      const storedItems = (row: Record<string, unknown>) =>
        (row.results as { items: Array<{ itemId: string; answer: string }> })
          .items;
      const storedAnswer = (row: Record<string, unknown>, itemId: string) =>
        storedItems(row).find((i) => i.itemId === itemId)!.answer;
      const pendingOf = (row: Record<string, unknown>) =>
        (row.results as PendingResults).pending;
      const undecided = (sent: ReturnType<typeof answers>) =>
        expect(service.submit('u1', 'att-1', sent)).rejects.toBeInstanceOf(
          ServiceUnavailableException,
        );

      beforeEach(() => {
        // Only OWN reaches the AI: anything else meets the outage's
        // exact-match fallback, which misses, so it is ungraded.
        gradeOpen.mockImplementation(({ answer }: { answer: string }) =>
          Promise.resolve(
            answer === OWN || answer === PARAPHRASE
              ? aiGrade(true)
              : aiGrade(false, { gradedBy: 'fallback', rating: 'Again' }),
          ),
        );
      });

      // A1 (P2)
      it('19 right and one meaning answer of 1,001: decided, that one wrong and stored at 1,000, never graded', async () => {
        const row = openAttempt(ms(1, 20));
        const res = await service.submit(
          'u1',
          'att-1',
          answers({
            ...Object.fromEntries(
              ms(1, 19).map((i, n) => [i.id, `sense ${n + 1}`]),
            ),
            m20: x(1001),
          }),
        );

        expect(res).toMatchObject({ passed: true, correct: 19, total: 20 });
        const over = res.results.find((r) => r.itemId === 'm20')!;
        expect(over).toEqual({
          itemId: 'm20',
          prompt: expect.stringContaining('〜m20') as string,
          answer: x(1000),
          correct: false,
          correctAnswer: 'sense 20',
          scored: true,
        });
        expect(gradeOpen).not.toHaveBeenCalled();
        expect(storedAnswer(row, 'm20')).toBe(x(1000));
        // Like any wrong answer: an Again, and it is one of the tested items.
        expect(recordCheckResult).toHaveBeenCalledWith(
          expect.objectContaining({ itemId: 'm20', correct: false }),
        );
      });

      // A2 (P2)
      it('an answer over the limit to a reading question never reaches the matcher or the grader', async () => {
        const grade = jest.spyOn(RecallGraderService.prototype, 'grade');
        try {
          openAttempt([...ms(1, 19), yama]);
          const res = await service.submit(
            'u1',
            'att-1',
            answers({
              ...Object.fromEntries(
                ms(1, 19).map((i, n) => [i.id, `sense ${n + 1}`]),
              ),
              [yama.id]: 'a'.repeat(3600),
            }),
          );

          expect(res).toMatchObject({ passed: true, correct: 19, total: 20 });
          expect(res.results.find((r) => r.itemId === yama.id)).toMatchObject({
            answer: 'a'.repeat(1000),
            correct: false,
            scored: true,
          });
          const graded = grade.mock.calls.map(([, answer]) => answer);
          expect(graded).toHaveLength(19);
          expect(graded.every((a) => a.startsWith('sense'))).toBe(true);
          expect(gradeOpen).not.toHaveBeenCalled();
        } finally {
          grade.mockRestore();
        }
      });

      // A3 (P2): the case that pins "scored wrong, never ungraded".
      it('12 right, 4 wrong, 1 over the limit and 3 ungraded fails: wrong, so the test can be decided', async () => {
        openAttempt(ms(1, 20));
        const sent = answers(
          Object.fromEntries(
            ms(1, 20).map((i, n) => [
              i.id,
              n < 12 ? `sense ${n + 1}` : n < 16 ? '' : n < 17 ? x(1001) : ZZZ,
            ]),
          ),
        );

        // (12 + 3) / 20 is 75% even if every ungraded answer were right.
        // Counted as ungraded, it would be (12 + 4) / 20 = 80%: no result.
        const res = await service.submit('u1', 'att-1', sent);

        expect(res).toMatchObject({ passed: false, correct: 12, total: 17 });
        expect(res.results.find((r) => r.itemId === 'm17')).toMatchObject({
          correct: false,
          scored: true,
        });
        expect(asked()).toEqual([ZZZ, ZZZ, ZZZ]);
      });

      // A4 (P2)
      it('answers of about 3,600 and 6,000 in one test: both wrong, both stored at 1,000', async () => {
        const row = openAttempt(ms(1, 20));
        const res = await service.submit(
          'u1',
          'att-1',
          answers({
            ...Object.fromEntries(
              ms(1, 18).map((i, n) => [i.id, `sense ${n + 1}`]),
            ),
            m19: 'a'.repeat(3600),
            m20: '😀'.repeat(6000),
          }),
        );

        expect(res).toMatchObject({ passed: true, correct: 18, total: 20 });
        for (const id of ['m19', 'm20']) {
          const r = res.results.find((i) => i.itemId === id)!;
          expect(r).toMatchObject({ correct: false, scored: true });
          expect(codePoints(r.answer)).toBe(1000);
          expect(codePoints(storedAnswer(row, id))).toBe(1000);
        }
        expect(storedAnswer(row, 'm20')).toBe('😀'.repeat(1000));
        expect(gradeOpen).not.toHaveBeenCalled();
      });

      // A5 (P3, I.4.d.d)
      it('a paraphrase with a NUL is kept cleaned, and a Retry with or without the NUL reuses it', async () => {
        // 12 listed, 1 paraphrase, 4 blanks, 3 ungraded: 13 of 20, 16 at best.
        const body = (paraphrase: string) =>
          answers(
            Object.fromEntries(
              ms(1, 20).map((i, n) => [
                i.id,
                n < 12
                  ? `sense ${n + 1}`
                  : n === 12
                    ? paraphrase
                    : n < 17
                      ? ''
                      : ZZZ,
              ]),
            ),
          );
        const withNul = body(`${OWN}\u0000`);

        const row = openAttempt(ms(1, 20));
        await undecided(withNul);
        expect(pendingOf(row)).toEqual([
          expect.objectContaining({ itemId: 'm13', answer: OWN }),
        ]);
        expect(JSON.stringify(row.results)).not.toContain('\\u0000');
        expect(asked().filter((a) => a === OWN)).toHaveLength(1);

        // The identical raw body: the kept verdict is reused.
        await undecided(withNul);
        expect(asked().filter((a) => a === OWN)).toHaveLength(1);

        // A fresh attempt: kept with the NUL, then sent without it.
        gradeOpen.mockClear();
        const fresh = openAttempt(ms(1, 20));
        await undecided(withNul);
        expect(pendingOf(fresh)).toHaveLength(1);
        await undecided(body(OWN));
        expect(asked().filter((a) => a === OWN)).toHaveLength(1);
      });

      // A6 (P2)
      it('an answer over the limit is never kept on an undecided attempt', async () => {
        // 12 listed, 1 paraphrase, 1 over the limit, 3 blanks, 3 ungraded.
        // Were it graded, the AI would judge the long one, and so keep it.
        gradeOpen.mockImplementation(({ answer }: { answer: string }) =>
          Promise.resolve(
            answer === OWN
              ? aiGrade(true)
              : answer.startsWith('x')
                ? aiGrade(false)
                : aiGrade(false, { gradedBy: 'fallback', rating: 'Again' }),
          ),
        );
        const row = openAttempt(ms(1, 20));
        await undecided(
          answers(
            Object.fromEntries(
              ms(1, 20).map((i, n) => [
                i.id,
                n < 12
                  ? `sense ${n + 1}`
                  : n === 12
                    ? OWN
                    : n === 13
                      ? x(1001)
                      : n < 17
                        ? ''
                        : ZZZ,
              ]),
            ),
          ),
        );

        expect(pendingOf(row).map((g) => g.itemId)).toEqual(['m13']);
      });

      // A7 (P3)
      it('a lone surrogate in a meaning answer: the grader gets the text without it, and the stored answer is well-formed', async () => {
        const row = openAttempt(ms(1, 20));
        const res = await service.submit(
          'u1',
          'att-1',
          answers({
            ...Object.fromEntries(
              ms(1, 19).map((i, n) => [i.id, `sense ${n + 1}`]),
            ),
            m20: 'do it\udc00, please\ud800',
          }),
        );

        expect(asked()).toEqual([PARAPHRASE]);
        expect(res).toMatchObject({ passed: true, correct: 20, total: 20 });
        const stored = storedAnswer(row, 'm20');
        expect(stored).toBe(PARAPHRASE);
        expect(wellFormed(stored)).toBe(true);
      });

      // A8 (P2)
      it('an answer over the limit to a question that vanished is stored cut to 1,000, counting neither way', async () => {
        const row = openAttempt(ms(1, 20));
        itemFindMany.mockResolvedValue(ms(1, 19)); // m20 deleted since start
        const res = await service.submit(
          'u1',
          'att-1',
          answers({
            ...Object.fromEntries(
              ms(1, 19).map((i, n) => [i.id, `sense ${n + 1}`]),
            ),
            m20: x(1001),
          }),
        );

        expect(res).toMatchObject({ passed: true, correct: 19, total: 19 });
        expect(res.results.find((r) => r.itemId === 'm20')).toEqual({
          itemId: 'm20',
          prompt: '',
          answer: x(1000),
          correct: false,
          correctAnswer: '',
          scored: false,
        });
        expect(storedAnswer(row, 'm20')).toBe(x(1000));
      });
    });
  });
});
