import type { Prisma } from '@prisma/client';
import { type Grade, Rating } from 'ts-fsrs';
import {
  keptVerdict,
  type PendingGrade,
  readPending,
} from './assessment-pending';

describe('kept grader verdicts on an open attempt (I.4.d.d)', () => {
  const grade = (over: Partial<PendingGrade> = {}): PendingGrade => ({
    itemId: 'm1',
    prompt: 'What does 「〜m1」 mean?',
    expected: 'sense 1',
    answer: 'own words 1',
    correct: true,
    rating: Rating.Easy,
    ...over,
  });
  const json = (value: unknown) => value as Prisma.JsonValue;

  describe('readPending', () => {
    it.each([
      ['null', null],
      ['an empty object', {}],
      ['an array', []],
      ['a string', 'x'],
      [
        'a decided result',
        {
          items: [
            {
              itemId: 'm1',
              prompt: 'p',
              answer: 'a',
              correct: true,
              correctAnswer: 'x',
              scored: true,
            },
          ],
          total: 1,
          skippedLessonIds: [],
        },
      ],
      ['pending that is not an array', { pending: 'x' }],
    ])('gives nothing for %s', (_, results) => {
      expect(readPending(json(results)).size).toBe(0);
    });

    it('keeps every well-formed entry, by item', () => {
      const kept = readPending(
        json({ pending: [grade(), grade({ itemId: 'm2', correct: false })] }),
      );
      expect([...kept.keys()]).toEqual(['m1', 'm2']);
      expect(kept.get('m1')).toEqual(grade());
      expect(kept.get('m2')).toEqual(grade({ itemId: 'm2', correct: false }));
    });

    it.each([
      ['itemId', 1],
      ['prompt', null],
      ['expected', 2],
      ['answer', undefined],
      ['correct', 'true'],
      ['rating', 0],
      ['rating', 5],
      ['rating', 2.5],
      ['rating', '3'],
    ])('drops only the entry whose %s is %j', (field, value) => {
      const bad = { ...grade({ itemId: 'm2' }), [field]: value };
      const kept = readPending(json({ pending: [grade(), bad, 'x', null] }));
      expect([...kept.keys()]).toEqual(['m1']);
    });

    it('drops an entry missing a field', () => {
      const noRating: Record<string, unknown> = grade({ itemId: 'm2' });
      delete noRating.rating;
      const kept = readPending(json({ pending: [noRating, grade()] }));
      expect([...kept.keys()]).toEqual(['m1']);
    });

    it('keeps every rating from Again to Easy', () => {
      const ratings: Grade[] = [
        Rating.Again,
        Rating.Hard,
        Rating.Good,
        Rating.Easy,
      ];
      const kept = readPending(
        json({
          pending: ratings.map((rating, i) =>
            grade({ itemId: `m${i}`, rating }),
          ),
        }),
      );
      expect([...kept.values()].map((g) => g.rating)).toEqual(ratings);
    });

    it('lets the last entry for an item win', () => {
      const kept = readPending(
        json({ pending: [grade(), grade({ answer: 'later words' })] }),
      );
      expect(kept.size).toBe(1);
      expect(kept.get('m1')?.answer).toBe('later words');
    });
  });

  describe('keptVerdict', () => {
    const kept = new Map([['m1', grade()]]);
    const question = { prompt: grade().prompt, expected: grade().expected };

    it('reuses the verdict on exactly the same question and answer', () => {
      expect(keptVerdict(kept, 'm1', question, 'own words 1')).toEqual(grade());
    });

    it('not for a changed answer', () => {
      expect(keptVerdict(kept, 'm1', question, 'own words one')).toBe(
        undefined,
      );
    });

    it('not for a changed prompt', () => {
      expect(
        keptVerdict(
          kept,
          'm1',
          { ...question, prompt: 'What does 「〜M1」 mean?' },
          'own words 1',
        ),
      ).toBe(undefined);
    });

    it('not for a changed expected answer', () => {
      expect(
        keptVerdict(
          kept,
          'm1',
          { ...question, expected: 'sense 1; first sense' },
          'own words 1',
        ),
      ).toBe(undefined);
    });

    it('not for an item with no kept verdict', () => {
      expect(keptVerdict(kept, 'm2', question, 'own words 1')).toBe(undefined);
    });
  });
});
