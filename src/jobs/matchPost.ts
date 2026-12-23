// Asks the guard which photos fit a post: `npm run match -- how-red-foxes-hunt-in-winter`.
// Add a photo to send only that one through the guard: `npm run match -- how-red-foxes-hunt-in-winter image-029.jpg`.
// It asks no AI, so it is free. The decisions are saved, the same as when the app is asked.
import path from "node:path";
import { config as loadDotenv } from "dotenv";
import { InvalidEnvError, loadEnv } from "../config/env.js";
import { connectSuggestions } from "../connectSuggestions.js";
import { createDatabase } from "../repositories/database.js";
import { createImageRepository } from "../repositories/imageRepository.js";
import { InvalidDatasetError } from "../services/dataset.js";
import type { CheckedPhoto, PickedPhotoResult, SuggestionResult } from "../services/suggestions.js";
import { toPostId } from "./demoPosts.js";

loadDotenv({ quiet: true });

const [post, photo, ...extra] = process.argv.slice(2);

if (!post || extra.length > 0) {
  console.error("Give one post, for example: npm run match -- how-red-foxes-hunt-in-winter");
  console.error("To check one photo for it, add the photo: npm run match -- how-red-foxes-hunt-in-winter image-029.jpg");
  process.exitCode = 1;
} else {
  try {
    const result = await match(post, photo);
    console.log(explain(post, result));
    // "No confident match" and a refused photo are good answers, not problems.
    if (result.outcome !== "checked") process.exitCode = 1;
  } catch (error) {
    // These two already say what to fix. Anything else is unexpected, so show all of it.
    const isExplained = error instanceof InvalidEnvError || error instanceof InvalidDatasetError;
    console.error(isExplained ? error.message : error);
    process.exitCode = 1;
  }
}

async function match(slugOrId: string, photoName?: string): Promise<SuggestionResult | PickedPhotoResult> {
  const env = loadEnv(process.env);
  const postId = await toPostId(slugOrId);

  const database = createDatabase(env.DATABASE_URL);
  try {
    const suggestions = connectSuggestions(database);
    if (!photoName) return await suggestions.suggestFor(postId);

    const imagePath = `data/images/${path.basename(photoName)}`;
    const imageId = await createImageRepository(database.prisma).findId(imagePath);
    return imageId ? await suggestions.checkPhoto(postId, imageId) : { outcome: "unknown-photo" };
  } finally {
    await database.close();
  }
}

function explain(asked: string, result: SuggestionResult | PickedPhotoResult): string {
  switch (result.outcome) {
    case "unknown-post":
      return `${asked}: no such post. Use a slug from data/posts.json, and run "npm run db:seed" first.`;
    case "unknown-photo":
      return `There is no such photo. Use a name from data/images, such as image-029.jpg.`;
    case "post-not-embedded":
      return `${result.title}: this post has no up-to-date embedding. Run "npm run embed" first.`;
    case "photo-not-ready": {
      const commands = result.missing === "tags" ? `"npm run tag:all", then "npm run embed"` : `"npm run embed"`;
      return `This photo has no up-to-date ${result.missing}. Run ${commands} first.`;
    }
    case "checked": {
      const { title, expectedSubject } = result.post;
      const headline = `${title} (should show: ${expectedSubject ?? "not filled in"})`;
      if ("photo" in result) return [headline, ...describe(result.photo)].join("\n");

      const photos = [...result.suggestions, ...result.refused].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
      return [headline, ...photos.flatMap(describe), "", `${result.reason}.`].join("\n");
    }
  }
}

function describe({ rank, status, imagePath, subject, similarity, reason }: CheckedPhoto): string[] {
  const place = rank === null ? "" : `${rank}  `;
  return [
    `${place}${status.padEnd(9)}  ${path.basename(imagePath)}  ${subject}  ${similarity.toFixed(3)}`,
    `${" ".repeat(place.length)}${reason}`,
  ];
}
