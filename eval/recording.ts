// The saved AI answers that the eval works with: what the AI said about every photo, and the embeddings of
// the photos and posts. They are saved because the AI describes a photo a little differently each time. With
// them, everyone who runs the eval gets the same score, without a key or a database.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { EmbeddingRepository, PostText, TaggedPhoto } from "../src/repositories/embeddingRepository.js";
import type { DemoPost } from "../src/schemas/dataset.schema.js";
import { savedAnswersSchema, savedPhotoSchema } from "../src/schemas/savedAnswers.schema.js";

export const RECORDINGS_FOLDER = fileURLToPath(new URL("./recordings/", import.meta.url));

/** What the ranking reads. It can come from the saved answers or from the database. */
export type StoredAnswers = Pick<
  EmbeddingRepository,
  "findPost" | "findTaggedPhotos" | "findTaggedPhoto" | "countUntaggedPhotos"
>;

// The eval never needed the category and the attributes, so its recordings do not have them.
const recordingSchema = savedAnswersSchema.extend({
  photos: z.array(savedPhotoSchema.omit({ category: true, attributes: true })),
});

export interface Recording extends z.output<typeof recordingSchema> {
  /** The name of the file, such as "run-1". */
  name: string;
}

export async function loadRecordings(folder = RECORDINGS_FOLDER): Promise<Recording[]> {
  const files = (await readdir(folder)).filter((name) => name.endsWith(".json")).sort();
  return Promise.all(
    files.map(async (file) => ({
      name: path.basename(file, ".json"),
      ...recordingSchema.parse(JSON.parse(await readFile(path.join(folder, file), "utf8"))),
    })),
  );
}

/**
 * Lets the ranking read a recording as if it were the database. A photo is flagged by the limit given here
 * and not by the one it was tagged with, so that other limits can be tried.
 */
export function readRecording(recording: Recording, posts: readonly DemoPost[], confidenceLimit: number): StoredAnswers {
  const model = recording.embeddingModel;
  const photos = recording.photos.map(
    ({ file, subject, caption, confidence, embedding, sourceHash }): TaggedPhoto => ({
      imageId: file,
      imagePath: `data/images/${file}`,
      subject,
      caption,
      confidence,
      isFlagged: confidence < confidenceLimit,
      vector: { embedding, model, sourceHash },
    }),
  );
  const vectors = new Map(
    recording.posts.map(({ slug, embedding, sourceHash }) => [slug, { embedding, model, sourceHash }]),
  );

  return {
    async findPost(postId): Promise<PostText | undefined> {
      const post = posts.find(({ id }) => id === postId);
      if (!post) return undefined;
      const { title, content, expectedSubject, slug } = post;
      return { postId, title, content, expectedSubject, vector: vectors.get(slug) ?? null };
    },
    async findTaggedPhotos() {
      return photos;
    },
    async findTaggedPhoto(imageId) {
      return photos.find((photo) => photo.imageId === imageId);
    },
    async countUntaggedPhotos() {
      return 0;
    },
  };
}
