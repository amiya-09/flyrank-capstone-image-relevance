// Builds the Express app. It does not open a port or connect to anything, so tests can use it.
import express, { type Express } from "express";
import type { Logger } from "./lib/logger.js";
import { createErrorHandler, notFoundHandler } from "./routes/errorHandler.js";
import { healthRoutes } from "./routes/health.js";
import type { HealthService } from "./services/health.js";

interface AppDependencies {
  health: HealthService;
  logger: Logger;
}

export function createApp({ health, logger }: AppDependencies): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json());

  app.use(healthRoutes(health));

  // These two stay last: they catch whatever the routes above did not handle.
  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}
