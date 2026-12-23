// Connects every part of the app to the database and the settings. The tests use it too, so they test the
// same app that runs.
import type { Express } from "express";
import { createApp } from "./app.js";
import { MAX_WRONG_PASSWORDS, TOKEN_LIFETIME_MS, WRONG_PASSWORD_WAIT_MS } from "./config/login.js";
import { connectSuggestions } from "./connectSuggestions.js";
import { createAttemptLimiter } from "./lib/attemptLimiter.js";
import type { Logger } from "./lib/logger.js";
import { createAiCallRepository } from "./repositories/aiCallRepository.js";
import type { Database } from "./repositories/database.js";
import { createDecisionRepository } from "./repositories/decisionRepository.js";
import { createJobRunRepository } from "./repositories/jobRunRepository.js";
import { createPostRepository } from "./repositories/postRepository.js";
import { createReviewerRepository } from "./repositories/reviewerRepository.js";
import { createReviewRepository } from "./repositories/reviewRepository.js";
import { createActivityService } from "./services/activity.js";
import { createHealthService } from "./services/health.js";
import { createLoginService } from "./services/login.js";
import { createPostService } from "./services/posts.js";
import { createReviewService } from "./services/reviews.js";

interface AppParts {
  database: Database;
  logger: Logger;
  /** The time, for the login rules. Only the tests change it. */
  now?: () => number;
}

export function connectApp({ database, logger, now = Date.now }: AppParts): Express {
  const { prisma } = database;
  return createApp({
    health: createHealthService({
      pingDatabase: database.ping,
      onDatabaseError: (error) => logger.error({ err: error }, "Database health check failed"),
    }),
    login: createLoginService({
      reviewers: createReviewerRepository(prisma),
      limiter: createAttemptLimiter({ maxTries: MAX_WRONG_PASSWORDS, waitMs: WRONG_PASSWORD_WAIT_MS, now }),
      tokenLifetimeMs: TOKEN_LIFETIME_MS,
      now,
    }),
    posts: createPostService({ posts: createPostRepository(prisma) }),
    suggestions: connectSuggestions(database),
    reviews: createReviewService({
      decisions: createDecisionRepository(prisma),
      reviews: createReviewRepository(prisma),
    }),
    activity: createActivityService({
      jobRuns: createJobRunRepository(prisma),
      aiCalls: createAiCallRepository(prisma),
    }),
    logger,
  });
}
