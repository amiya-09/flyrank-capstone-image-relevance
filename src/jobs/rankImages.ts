// Shows the photos that fit one post best: `npm run rank -- how-red-foxes-hunt-in-winter`.
// Add --all to see every ranked photo, for example how far down the wolves are.
// It asks no AI, so it is free. Nothing here says a photo is good enough: `npm run match` asks the guard.
import { config as loadDotenv } from "dotenv";
import { InvalidEnvError, loadEnv } from "../config/env.js";
import { createDatabase } from "../repositories/database.js";
import { createEmbeddingRepository } from "../repositories/embeddingRepository.js";
import { InvalidDatasetError } from "../services/dataset.js";
import { createMatchingService, type RankingResult } from "../services/matching.js";
import { toPostId } from "./demoPosts.js";
import { rankingText, readRankArguments } from "./rankingText.js";

loadDotenv({ quiet: true });

const asked = readRankArguments(process.argv.slice(2));

if (!asked) {
  console.error("Give one post, for example: npm run rank -- how-red-foxes-hunt-in-winter");
  console.error("Add --all to see every photo, not only the closest ones.");
  console.error("The names of the demo posts are the slugs in data/posts.json. The id of a post works too.");
  process.exitCode = 1;
} else {
  try {
    const result = await rank(asked.post);
    console.log(rankingText(asked.post, result, asked));
    if (result.outcome !== "ranked") process.exitCode = 1;
  } catch (error) {
    // These two already say what to fix. Anything else is unexpected, so show all of it.
    const isExplained = error instanceof InvalidEnvError || error instanceof InvalidDatasetError;
    console.error(isExplained ? error.message : error);
    process.exitCode = 1;
  }
}

async function rank(slugOrId: string): Promise<RankingResult> {
  const env = loadEnv(process.env);
  const postId = await toPostId(slugOrId);

  const database = createDatabase(env.DATABASE_URL);
  try {
    const embeddings = createEmbeddingRepository(database.prisma);
    return await createMatchingService({ embeddings }).rankPhotos(postId);
  } finally {
    await database.close();
  }
}
