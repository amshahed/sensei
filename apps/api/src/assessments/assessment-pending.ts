import type { Prisma } from '@prisma/client';
import { type Grade, Rating } from 'ts-fsrs';

/**
 * The grader's verdict on one answer of an undecided chapter test, kept on the
 * open attempt so that a Retry of the same answer doesn't ask the grader again
 * (I.4.d.d). Only answers that went to the grader are kept. Almost always the
 * AI's verdict; the one exception is the grader's exact-match fallback when an
 * answer equals the whole stored meaning (e.g. "x; y"), which is deterministic
 * and kept with the fallback's rating.
 */
export type PendingGrade = {
  itemId: string;
  /** The question the grader was asked. */
  prompt: string;
  /** The grader's exemplar: the item's meaning when it was judged. */
  expected: string;
  /** The learner's answer as graded (trimmed). */
  answer: string;
  correct: boolean;
  /** The AI's FSRS grade, written unchanged once the test is decided. */
  rating: Grade;
};

/**
 * `AssessmentAttempt.results` while the attempt is IN_PROGRESS (I.4.d.d). The
 * deciding submit overwrites it with the normal stored result.
 */
export type PendingResults = { pending: PendingGrade[] };

/**
 * The kept verdicts by item. Each entry is checked on its own, and a malformed
 * one is dropped. Anything that isn't a `PendingResults` (null, a decided
 * result) gives none. If an item appears twice, the last entry wins.
 */
export function readPending(
  results: Prisma.JsonValue | null,
): Map<string, PendingGrade> {
  const kept = new Map<string, PendingGrade>();
  if (!isRecord(results) || !Array.isArray(results.pending)) return kept;
  for (const entry of results.pending) {
    const grade = asPendingGrade(entry);
    if (grade) kept.set(grade.itemId, grade);
  }
  return kept;
}

/**
 * The kept verdict for this item, only if the grader would be asked exactly
 * the same thing again: the same prompt, expected answer and (trimmed) learner
 * answer. A changed answer or question is judged afresh.
 */
export function keptVerdict(
  kept: ReadonlyMap<string, PendingGrade>,
  itemId: string,
  question: { prompt: string; expected: string },
  answer: string,
): PendingGrade | undefined {
  const grade = kept.get(itemId);
  return grade &&
    grade.prompt === question.prompt &&
    grade.expected === question.expected &&
    grade.answer === answer
    ? grade
    : undefined;
}

function asPendingGrade(entry: unknown): PendingGrade | null {
  if (!isRecord(entry)) return null;
  const { itemId, prompt, expected, answer, correct, rating } = entry;
  if (
    typeof itemId !== 'string' ||
    typeof prompt !== 'string' ||
    typeof expected !== 'string' ||
    typeof answer !== 'string' ||
    typeof correct !== 'boolean' ||
    !isGrade(rating)
  ) {
    return null;
  }
  return { itemId, prompt, expected, answer, correct, rating };
}

/** The FSRS grades, Again to Easy (never Manual). */
const GRADES: readonly number[] = [
  Rating.Again,
  Rating.Hard,
  Rating.Good,
  Rating.Easy,
];

function isGrade(value: unknown): value is Grade {
  return typeof value === 'number' && GRADES.includes(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
