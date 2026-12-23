// Builds the Express app. It does not open a port or connect to anything, so tests can use it.
import express, { type Express } from "express";
import type { Logger } from "./lib/logger.js";
import { activityRoutes } from "./routes/activity.js";
import { decisionRoutes } from "./routes/decisions.js";
import { createErrorHandler, notFoundHandler } from "./routes/errorHandler.js";
import { healthRoutes } from "./routes/health.js";
import { loginRoutes } from "./routes/login.js";
import { postImageRoutes } from "./routes/postImages.js";
import { postRoutes } from "./routes/posts.js";
import type { ActivityService } from "./services/activity.js";
import type { HealthService } from "./services/health.js";
import type { LoginService } from "./services/login.js";
import type { PostService } from "./services/posts.js";
import type { ReviewService } from "./services/reviews.js";
import type { SuggestionService } from "./services/suggestions.js";

export interface AppDependencies {
  health: HealthService;
  login: LoginService;
  posts: PostService;
  suggestions: SuggestionService;
  reviews: ReviewService;
  activity: ActivityService;
  logger: Logger;
}

export function createApp(services: AppDependencies): Express {
  const { health, login, posts, suggestions, reviews, activity, logger } = services;
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json());

  app.use(healthRoutes(health));
  app.use(loginRoutes(login));
  app.use(postRoutes(posts, login));
  app.use(postImageRoutes(suggestions));
  app.use(decisionRoutes(reviews, login));
  app.use(activityRoutes(activity));

  // These two stay last: they catch whatever the routes above did not handle.
  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}
