// Loads the demo photos and posts into the database: `docker compose run --rm --build seed`.
// With --with-saved-answers it also loads what the AI said about them in an earlier run, so that everything can be
// tried without a key: `docker compose run --rm --build seed-demo`.
import { config as loadDotenv } from "dotenv";
import { CONFIDENCE_THRESHOLD } from "../config/ai.js";
import { InvalidEnvError, loadEnv } from "../config/env.js";
import { createLogger } from "../lib/logger.js";
import { createDatabase } from "../repositories/database.js";
import { createEmbeddingRepository } from "../repositories/embeddingRepository.js";
import { createImageRepository } from "../repositories/imageRepository.js";
import { createPostRepository } from "../repositories/postRepository.js";
import { InvalidDatasetError, loadDataset } from "../services/dataset.js";
import { addSavedAnswers, InvalidSavedAnswersError, loadSavedAnswers } from "../services/savedAnswers.js";
import { seedDataset } from "../services/seeding.js";

const DATA_FOLDER = "data";
const IMAGE_FOLDER = `${DATA_FOLDER}/images`;
const SAVED_ANSWERS = `${DATA_FOLDER}/saved-answers.json`;

loadDotenv({ quiet: true });

try {
  const env = loadEnv(process.env);
  const logger = createLogger({ level: env.LOG_LEVEL });
  const dataset = await loadDataset(DATA_FOLDER);
  const answers = process.argv.includes("--with-saved-answers") ? await loadSavedAnswers(SAVED_ANSWERS) : undefined;

  const database = createDatabase(env.DATABASE_URL);
  try {
    const images = createImageRepository(database.prisma);
    const report = await seedDataset(dataset, IMAGE_FOLDER, {
      images,
      posts: createPostRepository(database.prisma),
    });
    logger.info(report, "Demo data is in the database");
    if (answers) {
      const added = await addSavedAnswers(answers, dataset, IMAGE_FOLDER, {
        images,
        embeddings: createEmbeddingRepository(database.prisma),
        confidenceThreshold: CONFIDENCE_THRESHOLD,
      });
      logger.info(added, `Added the AI answers that were saved on ${answers.recordedAt}. No AI was asked`);
    }
  } finally {
    await database.close();
  }
} catch (error) {
  // These three already say what to fix. Anything else is unexpected, so show all of it.
  const isExplained =
    error instanceof InvalidEnvError ||
    error instanceof InvalidDatasetError ||
    error instanceof InvalidSavedAnswersError;
  console.error(isExplained ? error.message : error);
  process.exitCode = 1;
}
