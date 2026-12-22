// Tags one photo and shows what the AI saw: `npm run tag -- data/images/image-005.jpg`.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { config as loadDotenv } from "dotenv";
import { CONFIDENCE_THRESHOLD, MAX_TAGGING_ATTEMPTS, UnknownModelPriceError, visionPriceOf } from "../config/ai.js";
import { InvalidEnvError, loadAiEnv, loadEnv } from "../config/env.js";
import { createGeminiVision } from "../lib/gemini.js";
import { createLogger } from "../lib/logger.js";
import { createAiCallRepository } from "../repositories/aiCallRepository.js";
import { createDatabase } from "../repositories/database.js";
import { createImageRepository } from "../repositories/imageRepository.js";
import { createTaggingService, type TaggingResult } from "../services/tagging.js";

loadDotenv({ quiet: true });

const [imagePath, ...extra] = process.argv.slice(2);

if (!imagePath || extra.length > 0) {
  console.error("Give one photo to tag, for example: npm run tag -- data/images/image-005.jpg");
  process.exitCode = 1;
} else {
  try {
    const result = await tagOne(path.posix.normalize(imagePath));
    console.log(explain(imagePath, result));
    const isTagged = result.outcome === "tagged" || result.outcome === "already-tagged";
    if (!isTagged) process.exitCode = 1;
  } catch (error) {
    // These two already say what to fix. Anything else is unexpected, so show all of it.
    const isExplained = error instanceof InvalidEnvError || error instanceof UnknownModelPriceError;
    console.error(isExplained ? error.message : error);
    process.exitCode = 1;
  }
}

async function tagOne(photo: string): Promise<TaggingResult> {
  const env = loadEnv(process.env);
  const ai = loadAiEnv(process.env);
  const logger = createLogger({ level: env.LOG_LEVEL });
  const price = visionPriceOf(ai.GEMINI_VISION_MODEL);

  const database = createDatabase(env.DATABASE_URL);
  try {
    const aiCalls = createAiCallRepository(database.prisma);
    const tagging = createTaggingService({
      vision: createGeminiVision({ apiKey: ai.GEMINI_API_KEY, model: ai.GEMINI_VISION_MODEL }),
      price,
      images: createImageRepository(database.prisma),
      aiCalls: {
        async record(call) {
          await aiCalls.record(call);
          const { status, attempt, model, usage, estimatedCostUsd, errorMessage } = call;
          logger.info({ status, attempt, model, ...usage, estimatedCostUsd, errorMessage }, "AI call");
        },
      },
      readImage: (file) => readFile(file),
      confidenceThreshold: CONFIDENCE_THRESHOLD,
      maxAttempts: MAX_TAGGING_ATTEMPTS,
    });
    return await tagging.tagImage(photo);
  } finally {
    await database.close();
  }
}

function explain(photo: string, result: TaggingResult): string {
  switch (result.outcome) {
    case "tagged":
    case "already-tagged": {
      const headline =
        result.outcome === "tagged" ? "tagged" : "already tagged, so the AI was not asked again";
      const flag = result.isFlagged ? "\nFLAGGED: the AI was not sure enough, so it is never suggested." : "";
      return `${photo}: ${headline}\n${JSON.stringify(result.tags, null, 2)}${flag}`;
    }
    case "failed":
      return `${photo}: FAILED. ${result.reason}`;
    case "provider-error": {
      const advice = result.isTemporary ? "Try again later." : "Trying again will not help until this is fixed.";
      return `${photo}: not tagged, still waiting. ${result.reason}\n${advice}`;
    }
    case "busy":
      return `${photo}: another run is tagging this photo right now.`;
    case "unknown-image":
      return `${photo}: not in the database. Run "npm run db:seed" first, and give the path like data/images/image-005.jpg.`;
  }
}
