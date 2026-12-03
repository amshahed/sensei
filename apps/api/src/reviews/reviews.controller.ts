import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
} from '@nestjs/common';
import type { DueReviewItemDto, ReviewResultDto } from '@sensei/types';
import { CurrentUserId } from '../auth/current-user.decorator';
import { ReviewsService } from './reviews.service';

/** What the route takes: an `answer` that is absent or null is blank. */
type ReviewAnswerBody = { answer?: string | null };

/** An object whose `answer` is text, absent or null (H.2.f P5). */
export function isReviewAnswerBody(body: unknown): body is ReviewAnswerBody {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
  const { answer } = body as { answer?: unknown };
  return answer === undefined || answer === null || typeof answer === 'string';
}

@Controller('reviews')
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  /** Items due for review now, lowest-retention-first (G.4). */
  @Get('due')
  due(@CurrentUserId() userId: string): Promise<DueReviewItemDto[]> {
    return this.reviews.due(userId);
  }

  /** Submit a review answer for one item; updates FSRS + mastery. */
  @Post(':itemId/answer')
  answer(
    @Param('itemId') itemId: string,
    @Body() body: unknown,
    @CurrentUserId() userId: string,
  ): Promise<ReviewResultDto> {
    if (!isReviewAnswerBody(body)) {
      throw new BadRequestException('Body must be { "answer"?: string }.');
    }
    return this.reviews.grade(userId, itemId, body.answer ?? '');
  }
}
