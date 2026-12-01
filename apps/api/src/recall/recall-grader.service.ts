import { Injectable } from '@nestjs/common';
import type { Grade } from 'ts-fsrs';
import { exactMatch } from '../common/normalize-answer';
import { GradingService, modelComment } from '../grading/grading.service';
import { ratingFromCorrect, ratingFromLabel } from '../mastery/fsrs';
import { WritingEvalService } from '../writing-eval/writing-eval.service';
import { isListedMeaning } from './listed-meaning';
import type { RecallQuestion } from './recall-question';

export interface RecallGrade {
  correct: boolean;
  /**
   * False when the answer couldn't be fairly judged: the AI grader was
   * unavailable and its word-for-word fallback said "wrong". Callers must not
   * score it or write it to FSRS — our outage isn't the learner's miss.
   */
  scored: boolean;
  /**
   * The rating for a meaning answer: the AI's, or Good for a listed meaning
   * (G.4.h). Undefined → derive from `correct`.
   */
  rating?: Grade;
  /**
   * The model's own comment on a meaning answer it graded, never a fallback
   * line (B.2.g). A listed meaning has none: "Correct!" says it all.
   */
  feedback?: string;
}

/**
 * The surface-independent part of a graded recall answer (Reviews, Practice):
 * the verdict, the revealed answer, whether it counts, and AI feedback.
 */
export function recallResult(
  itemId: string,
  question: RecallQuestion,
  graded: RecallGrade,
) {
  return {
    itemId,
    correct: graded.correct,
    correctAnswer: question.expected,
    scored: graded.scored,
    ...(graded.feedback ? { feedback: graded.feedback } : {}),
  };
}

/**
 * True when grading this answer asks the AI grader (G.4.h): a non-blank
 * meaning answer that isn't a listed meaning. Everything else is decided
 * locally, needs no quota and is always scored. The one definition of that
 * routing, shared with chapter tests, which keep the grader's verdicts
 * (I.4.d.d).
 */
export function asksGrader(
  question: RecallQuestion,
  rawAnswer: string,
): boolean {
  const answer = rawAnswer.trim();
  return (
    question.check === 'meaning' &&
    answer !== '' &&
    !question.accepted.some((m) => isListedMeaning(answer, m))
  );
}

/** Grades a typed answer to a {@link RecallQuestion} (one rule set for every surface). */
@Injectable()
export class RecallGraderService {
  constructor(
    private readonly grading: GradingService,
    private readonly writingEval: WritingEvalService,
  ) {}

  async grade(
    question: RecallQuestion,
    rawAnswer: string,
  ): Promise<RecallGrade> {
    const answer = rawAnswer.trim();
    if (!answer) return { correct: false, scored: true };
    switch (question.check) {
      case 'romaji':
        return {
          correct: question.accepted.some((a) => exactMatch(answer, a)),
          scored: true,
        };
      case 'reading':
        return {
          correct: question.accepted.some((a) =>
            this.writingEval.exactMatch(answer, a),
          ),
          scored: true,
        };
      case 'meaning': {
        // G.4.h: a listed meaning is decided here, like a kana or reading
        // match, so it never waits on the grader or depends on it being up.
        if (!asksGrader(question, answer)) {
          return {
            correct: true,
            scored: true,
            rating: ratingFromCorrect(true),
          };
        }
        const r = await this.grading.gradeOpen({
          prompt: question.prompt,
          answer,
          exemplar: question.expected,
        });
        const fallbackMiss = r.gradedBy === 'fallback' && !r.correct;
        // Only the model's own comment on what the learner wrote (B.2.g).
        const feedback = modelComment(r);
        return {
          correct: r.correct,
          scored: r.scored && !fallbackMiss,
          rating: ratingFromLabel(r.rating),
          ...(feedback ? { feedback } : {}),
        };
      }
    }
  }
}
