// Loads the demo photos and posts into the database: `docker compose run --rm --build seed`.
import { config as loadDotenv } from "dotenv";
import { InvalidEnvError, loadEnv } from "../config/env.js";
import { createLogger } from "../lib/logger.js";
import { createDatabase } from "../repositories/database.js";
import { createImageRepository } from "../repositories/imageRepository.js";
import { createPostRepository } from "../repositories/postRepository.js";
import { InvalidDatasetError, loadDataset } from "../services/dataset.js";
import { seedDataset } from "../services/seeding.js";

const DATA_FOLDER = "data";

loadDotenv({ quiet: true });

try {
  const env = loadEnv(process.env);
  const logger = createLogger({ level: env.LOG_LEVEL });
  const dataset = await loadDataset(DATA_FOLDER);

  const database = createDatabase(env.DATABASE_URL);
  try {
    const report = await seedDataset(dataset, `${DATA_FOLDER}/images`, {
      images: createImageRepository(database.prisma),
      posts: createPostRepository(database.prisma),
    });
    logger.info(report, "Demo data is in the database");
  } finally {
    await database.close();
  }
} catch (error) {
  // These two already say what to fix. Anything else is unexpected, so show all of it.
  const isExplained = error instanceof InvalidEnvError || error instanceof InvalidDatasetError;
  console.error(isExplained ? error.message : error);
  process.exitCode = 1;
}
