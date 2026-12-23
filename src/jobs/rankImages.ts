// Shows the photos that fit one post best: `npm run rank -- how-red-foxes-hunt-in-winter`.
// It asks no AI, so it is free. Nothing here says a photo is good enough: the guard decides that later.
import path from "node:path";
import { config as loadDotenv } from "dotenv";
import { InvalidEnvError, loadEnv } from "../config/env.js";
import { RANKED_PHOTOS_SHOWN } from "../config/matching.js";
import { createDatabase } from "../repositories/database.js";
import { createEmbeddingRepository } from "../repositories/embeddingRepository.js";
import { InvalidDatasetError, loadDataset } from "../services/dataset.js";
import { createMatchingService, type RankingResult } from "../services/matching.js";

loadDotenv({ quiet: true });

const [post, ...extra] = process.argv.slice(2);

if (!post || extra.length > 0) {
  console.error("Give one post, for example: npm run rank -- how-red-foxes-hunt-in-winter");
  console.error("The names of the demo posts are the slugs in data/posts.json. The id of a post works too.");
  process.exitCode = 1;
} else {
  try {
    const result = await rank(post);
    console.log(explain(post, result));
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
  // The database does not store the slugs. They only exist in the demo data.
  const { posts } = await loadDataset("data");
  const postId = posts.find(({ slug }) => slug === slugOrId)?.id ?? slugOrId;

  const database = createDatabase(env.DATABASE_URL);
  try {
    const embeddings = createEmbeddingRepository(database.prisma);
    return await createMatchingService({ embeddings }).rankPhotos(postId);
  } finally {
    await database.close();
  }
}

function explain(asked: string, result: RankingResult): string {
  if (result.outcome === "unknown-post") {
    return `${asked}: no such post. Use a slug from data/posts.json, and run "npm run db:seed" first.`;
  }
  if (result.outcome === "post-not-embedded") {
    return `${result.title}: this post has no up-to-date embedding. Run "npm run embed" first.`;
  }

  const { title, photos, leftOut } = result;
  const shown = photos.slice(0, RANKED_PHOTOS_SHOWN);
  const width = Math.max(0, ...shown.map(({ subject }) => subject.length));
  const lines = shown.map(
    ({ rank: place, imagePath, subject, similarity }) =>
      `${place}  ${path.basename(imagePath)}  ${subject.padEnd(width)}  ${similarity.toFixed(3)}`,
  );
  const notes = [
    `${photos.length} photos ranked.`,
    leftOut.flagged > 0 && `${leftOut.flagged} left out: the AI was not sure what they show.`,
    leftOut.notEmbedded > 0 && `${leftOut.notEmbedded} left out: no up-to-date embedding. Run "npm run embed".`,
    leftOut.untagged > 0 && `${leftOut.untagged} left out: no tags yet. Run "npm run tag:all", then "npm run embed".`,
  ].filter(Boolean);
  return [title, ...lines, "", ...notes].join("\n");
}
