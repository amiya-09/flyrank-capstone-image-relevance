// Saves the AI answers that are in the database, so that the eval can use them again and again:
// `npm run eval:record -- run-1`. Tag and embed the photos in an empty database first.
// The name "demo" is special: `npm run eval:record -- demo` saves them for the demo seed, in data/.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { config as loadDotenv } from "dotenv";
import { InvalidEnvError, loadEnv } from "../src/config/env.js";
import { packEmbedding } from "../src/lib/packedEmbedding.js";
import { createDatabase } from "../src/repositories/database.js";
import { createEmbeddingRepository, type StoredVector } from "../src/repositories/embeddingRepository.js";
import { createImageRepository } from "../src/repositories/imageRepository.js";
import type { SavedAnswersFile } from "../src/schemas/savedAnswers.schema.js";
import { loadDataset } from "../src/services/dataset.js";
import { RECORDINGS_FOLDER } from "./recording.js";
import { NotReadyError } from "./scoring.js";

loadDotenv({ quiet: true });

const [name, ...extra] = process.argv.slice(2);

if (!name || !/^[a-z0-9-]+$/.test(name) || extra.length > 0) {
  console.error("Give the recording a name, for example: npm run eval:record -- run-1");
  process.exitCode = 1;
} else {
  try {
    const recording = await record();
    await mkdir(RECORDINGS_FOLDER, { recursive: true });
    const file = name === "demo" ? "data/saved-answers.json" : path.join(RECORDINGS_FOLDER, `${name}.json`);
    await writeFile(file, `${JSON.stringify(recording, null, 1)}\n`);
    console.log(`Saved ${recording.photos.length} photos and ${recording.posts.length} posts in ${path.relative(".", file)}`);
  } catch (error) {
    // These two already say what to fix. Anything else is unexpected, so show all of it.
    const isExplained = error instanceof InvalidEnvError || error instanceof NotReadyError;
    console.error(isExplained ? error.message : error);
    process.exitCode = 1;
  }
}

async function record(): Promise<SavedAnswersFile> {
  const { images, posts: demoPosts } = await loadDataset("data");
  const database = createDatabase(loadEnv(process.env).DATABASE_URL);
  try {
    const embeddings = createEmbeddingRepository(database.prisma);
    const [photos, posts, tags] = await Promise.all([
      embeddings.findTaggedPhotos(),
      embeddings.findPosts(),
      createImageRepository(database.prisma).findAllTags(),
    ]);

    const models = new Set<string>();
    const ready = <T>(found: T | null | undefined, what: string): T => {
      if (found) return found;
      throw new NotReadyError(`${what} is not ready. Run "npm run tag:all" and "npm run embed" first.`);
    };
    const pack = (vector: StoredVector) => {
      models.add(vector.model);
      return { sourceHash: vector.sourceHash, embedding: packEmbedding(vector.embedding) };
    };

    const recording = {
      recordedAt: new Date().toISOString().slice(0, 10),
      photos: images.map(({ file }) => {
        const photo = ready(photos.find(({ imagePath }) => path.basename(imagePath) === file), file);
        return { file, ...ready(tags.get(photo.imagePath), file), ...pack(ready(photo.vector, file)) };
      }),
      posts: demoPosts.map(({ id, slug }) => ({
        slug,
        ...pack(ready(posts.find(({ postId }) => postId === id)?.vector, slug)),
      })),
    };
    const [embeddingModel, ...others] = models;
    if (!embeddingModel || others.length > 0) {
      throw new NotReadyError(`The embeddings are from different models: ${[...models].join(", ")}. Run "npm run embed".`);
    }
    return { ...recording, embeddingModel };
  } finally {
    await database.close();
  }
}
