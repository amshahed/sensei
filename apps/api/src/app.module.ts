import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_PIPE } from '@nestjs/core';
import { RouteIdPipe } from './common/request-id';
import { configModuleOptions } from './config/config-options';
import { AuthModule } from './auth/auth.module';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';
import { LessonsModule } from './lessons/lessons.module';
import { ChecksModule } from './checks/checks.module';
import { ReviewsModule } from './reviews/reviews.module';
import { ProgressModule } from './progress/progress.module';
import { CurriculumModule } from './curriculum/curriculum.module';
import { AssessmentsModule } from './assessments/assessments.module';
import { PracticeModule } from './practice/practice.module';
import { OnboardingModule } from './onboarding/onboarding.module';
import { PlacementModule } from './placement/placement.module';
import { RemindersModule } from './reminders/reminders.module';
import { StreakModule } from './streak/streak.module';
import { UsersModule } from './users/users.module';
import { VoyageModule } from './voyage/voyage.module';

@Module({
  imports: [
    ConfigModule.forRoot(configModuleOptions()),
    AuthModule,
    PrismaModule,
    HealthModule,
    LessonsModule,
    ChecksModule,
    ReviewsModule,
    ProgressModule,
    CurriculumModule,
    AssessmentsModule,
    PracticeModule,
    OnboardingModule,
    PlacementModule,
    StreakModule,
    RemindersModule,
    UsersModule,
    VoyageModule,
  ],
  // Every route param is an id: a malformed one is a 400, never a 500 (L.6.b).
  providers: [{ provide: APP_PIPE, useClass: RouteIdPipe }],
})
export class AppModule {}
