import {
  BadRequestException,
  Body,
  Controller,
  Param,
  Post,
} from '@nestjs/common';
import type { CheckResultDto } from '@sensei/types';
import { CurrentUserId } from '../auth/current-user.decorator';
import { ChecksService } from './checks.service';

/** What the route takes: an `answer` that is absent or null is blank. */
type CheckAnswerBody = { answer?: string | null; guessed?: unknown };

/** An object whose `answer` is text, absent or null (H.2.f P5). */
export function isCheckAnswerBody(body: unknown): body is CheckAnswerBody {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
  const { answer } = body as { answer?: unknown };
  return answer === undefined || answer === null || typeof answer === 'string';
}

@Controller('checks')
export class ChecksController {
  constructor(private readonly checks: ChecksService) {}

  /** Submit an answer for one Check; returns whether it was correct. */
  @Post(':id/answer')
  answer(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUserId() userId: string,
  ): Promise<CheckResultDto> {
    if (!isCheckAnswerBody(body)) {
      throw new BadRequestException(
        'Body must be { "answer"?: string, "guessed"?: boolean }.',
      );
    }
    return this.checks.grade(id, body.answer ?? '', userId, {
      guessed: body.guessed === true,
    });
  }
}
