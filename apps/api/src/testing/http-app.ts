import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../app.module';
import { DEV_USER_HEADER } from '../auth/dev-user';
import { CurriculumService } from '../curriculum/curriculum.service';
import { LLM_CLIENT, type LlmClient } from '../llm/llm-client';
import { PrismaService } from '../prisma/prisma.service';
import { StreakService } from '../streak/streak.service';

/**
 * A small shared harness for HTTP specs: the real AppModule (controllers,
 * guards, body parsing, the grading and FSRS services) over an in-memory
 * Prisma fake, with the curriculum and the streak stood in. Spec-only: it is
 * left out of the build (tsconfig.build.json).
 */

/** The one chapter the stand-in curriculum has, with its one lesson. */
export const HTTP_CHAPTER_ID = 'ch-1';
export const HTTP_LESSON_ID = 'lesson-1';

export interface FakeItem {
  id: string;
  type: string;
  display: string;
  reading: string | null;
  meaning: string | null;
  data: unknown;
}

export interface FakeCheck {
  id: string;
  prompt: string;
  format: string;
  targetItemId: string;
  data: unknown;
}

type Row = Record<string, unknown>;

/**
 * Postgres refuses U+0000 and any half of a surrogate pair on its own in text
 * and jsonb, so a real write of either fails (22P05, 22P02). The fake does the
 * same to every string it is asked to write, so a raw answer that reaches a
 * write shows up here as a 500, not only on a real database.
 */
function assertPostgresText(value: unknown): void {
  if (typeof value === 'string') {
    if (value.includes('\u0000')) {
      throw new Error('22P05: \\u0000 cannot be converted to text');
    }
    if (!(value as string & { isWellFormed(): boolean }).isWellFormed()) {
      throw new Error('22P02: unpaired Unicode surrogate');
    }
  } else if (Array.isArray(value)) {
    value.forEach(assertPostgresText);
  } else if (
    value !== null &&
    typeof value === 'object' &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    Object.values(value).forEach(assertPostgresText);
  }
}

/** A write: rejects as Postgres would, then runs. */
const write = <T>(data: unknown, run: () => T): Promise<T> => {
  try {
    assertPostgresText(data);
    return Promise.resolve(run());
  } catch (err) {
    return Promise.reject(err as Error);
  }
};

/** Prisma's update: `undefined` leaves a field as it is. */
const merge = (row: Row, data: Row): Row => {
  const out = { ...row };
  for (const [k, v] of Object.entries(data)) if (v !== undefined) out[k] = v;
  return out;
};

/**
 * An in-memory stand-in for the Prisma surface the four answer routes touch:
 * lesson checks, reviews, practice, and chapter tests (start and submit). Real
 * Prisma applies `select`; the fake returns whole rows. Every learner is a
 * user row with `ageAnswer: 'ADULT'`, so an age guard that reads it lets them
 * through.
 */
export function memoryPrisma({
  items,
  checks = [],
  lessonItemIds = items.map((i) => i.id),
}: {
  items: FakeItem[];
  checks?: FakeCheck[];
  /** The chapter's TARGET items, in lesson order. All items by default. */
  lessonItemIds?: string[];
}) {
  const itemsById = new Map(items.map((i) => [i.id, i]));
  const lessonItems = lessonItemIds.map((itemId, position) => ({
    lessonId: HTTP_LESSON_ID,
    itemId,
    role: 'TARGET',
    position,
    item: itemsById.get(itemId)!,
    lesson: { chapterId: HTTP_CHAPTER_ID },
  }));
  const users = new Map<string, Row>();
  const mastery = new Map<string, Row>();
  const sessions = new Map<string, Row>();
  const practiceAttempts = new Map<string, Row>();
  const attempts = new Map<string, Row>();
  const marks = new Map<string, Row>();
  const skips = new Map<string, Row>();
  const key = (userId: string, itemId: string) => `${userId}:${itemId}`;
  const masteryOf = (userId: string) =>
    [...mastery.values()].filter((r) => r.userId === userId);

  const fake: Row = {
    $transaction: (fn: (tx: unknown) => Promise<unknown>) => fn(fake),
    check: {
      findUnique: ({ where: { id } }: { where: { id: string } }) =>
        Promise.resolve(checks.find((c) => c.id === id) ?? null),
    },
    item: {
      findUnique: ({ where: { id } }: { where: { id: string } }) =>
        Promise.resolve(itemsById.get(id) ?? null),
      findMany: ({ where }: { where: { id: { in: string[] } } }) =>
        Promise.resolve(where.id.in.flatMap((id) => itemsById.get(id) ?? [])),
    },
    lessonItem: {
      findMany: ({
        where,
      }: {
        where: {
          lessonId?: { in: string[] };
          lesson?: { chapterId: string };
        };
      }) =>
        Promise.resolve(
          lessonItems.filter(
            (r) =>
              (!where.lessonId || where.lessonId.in.includes(r.lessonId)) &&
              (!where.lesson || where.lesson.chapterId === r.lesson.chapterId),
          ),
        ),
    },
    user: {
      upsert: ({ create, update }: { create: Row; update: Row }) =>
        write({ create, update }, () => {
          const id = create.id as string;
          const row = users.get(id);
          const next = row ? merge(row, update) : { ...create };
          users.set(id, next);
          return next;
        }),
      findUnique: ({ where: { id } }: { where: { id: string } }) =>
        Promise.resolve(users.get(id) ?? null),
      updateMany: ({ where, data }: { where: Row; data: Row }) =>
        write(data, () => {
          const row = users.get(where.id as string);
          const hit =
            row !== undefined &&
            Object.entries(where).every(([k, v]) => row[k] === v);
          if (hit) users.set(where.id as string, merge(row, data));
          return { count: hit ? 1 : 0 };
        }),
    },
    itemMasteryState: {
      findUnique: ({
        where: { userId_itemId: k },
      }: {
        where: { userId_itemId: { userId: string; itemId: string } };
      }) => Promise.resolve(mastery.get(key(k.userId, k.itemId)) ?? null),
      findFirst: ({
        where,
      }: {
        where: { userId: string; itemId: string; due?: { lte: Date } };
      }) => {
        const row = mastery.get(key(where.userId, where.itemId));
        const due = row?.due as Date | null | undefined;
        return Promise.resolve(
          row && (!where.due || (due != null && due <= where.due.lte))
            ? row
            : null,
        );
      },
      findMany: ({
        where,
      }: {
        where: { userId: string; itemId?: { in: string[] } };
      }) =>
        Promise.resolve(
          masteryOf(where.userId).filter(
            (r) =>
              !where.itemId || where.itemId.in.includes(r.itemId as string),
          ),
        ),
      upsert: ({
        where: { userId_itemId: k },
        create,
        update,
      }: {
        where: { userId_itemId: { userId: string; itemId: string } };
        create: Row;
        update: Row;
      }) =>
        write({ create, update }, () => {
          const at = key(k.userId, k.itemId);
          const row = mastery.get(at);
          const next = row
            ? merge(row, update)
            : merge({ recognition: 0, recall: 0, production: 0 }, create);
          mastery.set(at, next);
          return next;
        }),
      createMany: ({ data }: { data: Row[] }) =>
        write(data, () => {
          let count = 0;
          for (const row of data) {
            const at = key(row.userId as string, row.itemId as string);
            if (mastery.has(at)) continue;
            mastery.set(
              at,
              merge({ recognition: 0, recall: 0, production: 0 }, row),
            );
            count++;
          }
          return { count };
        }),
    },
    practiceSession: {
      create: ({ data }: { data: Row }) =>
        write(data, () => {
          const id = `ps-${sessions.size + 1}`;
          sessions.set(id, { id, ...data });
          return { id };
        }),
      findUnique: ({ where: { id } }: { where: { id: string } }) =>
        Promise.resolve(sessions.get(id) ?? null),
    },
    practiceAttempt: {
      createMany: ({ data }: { data: Row[] }) =>
        write(data, () => {
          let count = 0;
          for (const row of data) {
            const at = `${row.sessionId as string}:${row.itemId as string}`;
            if (practiceAttempts.has(at)) continue;
            practiceAttempts.set(at, row);
            count++;
          }
          return { count };
        }),
    },
    assessmentAttempt: {
      create: ({ data }: { data: Row }) =>
        write(data, () => {
          const id = `att-${attempts.size + 1}`;
          attempts.set(id, {
            id,
            status: 'IN_PROGRESS',
            createdAt: new Date(),
            correctCount: null,
            results: null,
            submittedAt: null,
            ...data,
          });
          return { id };
        }),
      findUnique: ({ where: { id } }: { where: { id: string } }) => {
        const row = attempts.get(id);
        return Promise.resolve(row ? { ...row } : null);
      },
      updateMany: ({
        where,
        data,
      }: {
        where: { id: string; status?: string };
        data: Row;
      }) =>
        write(data, () => {
          const row = attempts.get(where.id);
          const hit =
            row !== undefined &&
            (where.status === undefined || row.status === where.status);
          if (hit) attempts.set(where.id, merge(row, data));
          return { count: hit ? 1 : 0 };
        }),
    },
    userChapterMark: {
      upsert: ({
        where: { userId_chapterId: k },
        create,
        update,
      }: {
        where: { userId_chapterId: { userId: string; chapterId: string } };
        create: Row;
        update: Row;
      }) =>
        write({ create, update }, () => {
          const at = `${k.userId}:${k.chapterId}`;
          const row = marks.get(at);
          const next = row ? merge(row, update) : { ...create };
          marks.set(at, next);
          return next;
        }),
    },
    userLessonSkip: {
      createMany: ({ data }: { data: Row[] }) =>
        write(data, () => {
          let count = 0;
          for (const row of data) {
            const at = `${row.userId as string}:${row.lessonId as string}`;
            if (skips.has(at)) continue;
            skips.set(at, row);
            count++;
          }
          return { count };
        }),
    },
  };

  // A lookup fails on a real database too: Postgres refuses NUL in a `where`
  // (22021, invalid byte sequence), and Prisma refuses a lone surrogate before
  // Postgres sees it (InvalidArg). Either is a 500, so every method here that
  // is given a `where` (reads, upserts, updates) rejects the same way. U+0001
  // and the other controls read as no row, as on Postgres.
  for (const model of Object.values(fake)) {
    if (model === null || typeof model !== 'object') continue;
    const methods = model as Record<
      string,
      (args?: { where?: unknown }) => Promise<unknown>
    >;
    for (const [name, run] of Object.entries(methods)) {
      methods[name] = (args) => {
        try {
          assertPostgresText(args?.where);
        } catch (err) {
          return Promise.reject(err as Error);
        }
        return run(args);
      };
    }
  }

  return {
    prisma: fake,
    /** A learner who has said they are 18 or over (M.5), as #107 needs. */
    seedUser(id: string) {
      if (!users.has(id)) users.set(id, { id, ageAnswer: 'ADULT' });
    },
    /** A practice session over `itemIds`, as `POST /practice/sessions` makes. */
    seedPracticeSession(userId: string, itemIds: string[]): string {
      const id = `ps-${sessions.size + 1}`;
      sessions.set(id, { id, userId, scope: { kind: 'weakest' }, itemIds });
      return id;
    },
    /** A chapter-test attempt row, as stored. */
    attempt: (id: string) => attempts.get(id),
    /** Every row written so far, as JSON: equal snapshots mean no writes. */
    snapshot: () =>
      JSON.stringify(
        [
          users,
          mastery,
          sessions,
          practiceAttempts,
          attempts,
          marks,
          skips,
        ].map((m) => [...m]),
      ),
  };
}

export type MemoryPrisma = ReturnType<typeof memoryPrisma>;

/** An enabled grader that judges every answer Good. */
export function goodGrader(): LlmClient & { parseJson: jest.Mock } {
  return {
    enabled: true,
    parseJson: jest.fn().mockResolvedValue({ rating: 'Good', feedback: 'Ok.' }),
  };
}

/**
 * Boots the app over `db`. The curriculum has one chapter whose chapter test
 * is open; it is an exit test once `lessonsDone` holds the chapter. The
 * streak's `record` is a mock, so a spec can tell whether an answer counted.
 */
export async function bootHttpApp({
  db,
  llm,
}: {
  db: MemoryPrisma;
  llm: LlmClient;
}) {
  const lessonsDone = new Set<string>();
  const curriculum = {
    getState: () =>
      Promise.resolve({
        modules: [
          {
            chapters: [
              {
                id: HTTP_CHAPTER_ID,
                title: 'Chapter 1',
                lessons: [{ id: HTTP_LESSON_ID }],
              },
            ],
          },
        ],
        state: {
          chapterActions: new Map([
            [
              HTTP_CHAPTER_ID,
              { relocate: false, assessment: true, review: false },
            ],
          ]),
          lessonsDoneChapterIds: lessonsDone,
        },
      }),
  };
  const streak = { record: jest.fn().mockResolvedValue(undefined) };

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue(db.prisma)
    .overrideProvider(LLM_CLIENT)
    .useValue(llm)
    .overrideProvider(CurriculumService)
    .useValue(curriculum)
    .overrideProvider(StreakService)
    .useValue(streak)
    .compile();
  const app: INestApplication<App> = moduleRef.createNestApplication();
  await app.init();

  return {
    app,
    streak,
    lessonsDone,
    /** Requests as `user`, a learner who has passed the age question. */
    as(user: string) {
      db.seedUser(user);
      const server = app.getHttpServer();
      return {
        post: (path: string, body?: unknown) => {
          const req = request(server).post(path).set(DEV_USER_HEADER, user);
          return body === undefined ? req : req.send(body as object);
        },
        get: (path: string) =>
          request(server).get(path).set(DEV_USER_HEADER, user),
      };
    },
    close: () => app.close(),
  };
}
