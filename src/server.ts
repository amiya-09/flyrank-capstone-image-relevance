// Starts the app: read settings, connect the parts, open the port, and shut down cleanly.
import { config as loadDotenv } from "dotenv";
import { type Env, InvalidEnvError, loadEnv } from "./config/env.js";
import { connectApp } from "./connectApp.js";
import { createLogger } from "./lib/logger.js";
import { createDatabase } from "./repositories/database.js";

loadDotenv({ quiet: true });

const env = readEnvOrExit();
const logger = createLogger({ level: env.LOG_LEVEL });
const database = createDatabase(env.DATABASE_URL);

const server = connectApp({ database, logger }).listen(env.PORT, (error?: Error) => {
  if (error) {
    logger.error({ err: error, port: env.PORT }, "Could not open the port");
    process.exit(1);
  }
  logger.info({ port: env.PORT }, "Listening");
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    logger.info({ signal }, "Shutting down");
    // Finish the requests in progress, then let go of the database.
    server.close(() => {
      void database.close().finally(() => process.exit(0));
    });
  });
}

function readEnvOrExit(): Env {
  try {
    return loadEnv(process.env);
  } catch (error) {
    if (!(error instanceof InvalidEnvError)) throw error;
    console.error(error.message);
    process.exit(1);
  }
}
