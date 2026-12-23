// Fills a freshly seeded database with AI answers that were saved earlier, so that the demo works without a key.
// It asks no AI, so it writes nothing to the cost log.
import { readFile } from "node:fs/promises";
import type { EmbeddingRepository, StoredVector } from "../repositories/embeddingRepository.js";
import type { ImageRepository } from "../repositories/imageRepository.js";
import { type SavedAnswers, savedAnswersSchema } from "../schemas/savedAnswers.schema.js";
import type { Dataset } from "./dataset.js";
import { fingerprint, photoInput, postInput } from "./embeddingText.js";

export class InvalidSavedAnswersError extends Error {
  override name = "InvalidSavedAnswersError";
}

export async function loadSavedAnswers(file: string): Promise<SavedAnswers> {
  let json: unknown;
  try {
    json = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    throw new InvalidSavedAnswersError(`${file} could not be read: ${(error as Error).message}`);
  }
  const result = savedAnswersSchema.safeParse(json);
  if (result.success) return result.data;
  const [issue] = result.error.issues;
  throw new InvalidSavedAnswersError(`${file} is not valid. ${issue?.path.join(".")}: ${issue?.message}`);
}

interface SavedAnswersDependencies {
  images: Pick<ImageRepository, "findWaiting" | "claimForTagging" | "saveTags">;
  embeddings: Pick<EmbeddingRepository, "findTaggedPhotos" | "findPosts" | "savePhotoVector" | "savePostVector">;
  confidenceThreshold: number;
}

export interface SavedAnswersReport {
  photosTagged: number;
  photosEmbedded: number;
  postsEmbedded: number;
}

/**
 * Only fills in what is missing. A photo that already has tags keeps them, and an embedding is only added if it
 * was made from exactly the text that is in the database. So it is safe to run twice, and after a real AI run.
 */
export async function addSavedAnswers(
  answers: SavedAnswers,
  { posts }: Pick<Dataset, "posts">,
  imageFolder: string,
  { images, embeddings, confidenceThreshold }: SavedAnswersDependencies,
): Promise<SavedAnswersReport> {
  const report = { photosTagged: 0, photosEmbedded: 0, postsEmbedded: 0 };
  const savedPhotos = new Map(answers.photos.map((photo) => [`${imageFolder}/${photo.file}`, photo]));
  const slugs = new Map(posts.map(({ id, slug }) => [id, slug]));
  const savedPosts = new Map(answers.posts.map((post) => [post.slug, post]));
  const toVector = ({ embedding, sourceHash }: Omit<StoredVector, "model">): StoredVector => ({
    embedding,
    sourceHash,
    model: answers.embeddingModel,
  });

  for (const imagePath of await images.findWaiting()) {
    const saved = savedPhotos.get(imagePath);
    if (!saved) continue;
    const claim = await images.claimForTagging(imagePath);
    if (claim.outcome !== "claimed") continue;
    const { subject, category, attributes, caption, confidence } = saved;
    await images.saveTags(
      claim.imageId,
      { subject, category, attributes, caption, confidence },
      confidence < confidenceThreshold,
    );
    report.photosTagged++;
  }

  for (const photo of await embeddings.findTaggedPhotos()) {
    const saved = savedPhotos.get(photo.imagePath);
    if (photo.vector || saved?.sourceHash !== fingerprint(photoInput(photo))) continue;
    await embeddings.savePhotoVector(photo.imageId, toVector(saved));
    report.photosEmbedded++;
  }

  for (const post of await embeddings.findPosts()) {
    const saved = savedPosts.get(slugs.get(post.postId) ?? "");
    if (post.vector || saved?.sourceHash !== fingerprint(postInput(post))) continue;
    await embeddings.savePostVector(post.postId, toVector(saved));
    report.postsEmbedded++;
  }
  return report;
}
