// Puts the demo photos and posts into the database.
import type { ImageRepository } from "../repositories/imageRepository.js";
import type { PostRepository } from "../repositories/postRepository.js";
import type { Dataset } from "./dataset.js";

interface SeedDependencies {
  images: Pick<ImageRepository, "addMissing">;
  posts: Pick<PostRepository, "addMissing">;
}

export interface SeedReport {
  images: { added: number; alreadyThere: number };
  posts: { added: number; alreadyThere: number };
}

/**
 * Safe to run twice: it only adds what is missing and never changes a row that is already there.
 * `imageFolder` is the folder as the app sees it, and becomes part of each image's path.
 */
export async function seedDataset(
  { images, posts }: Dataset,
  imageFolder: string,
  repositories: SeedDependencies,
): Promise<SeedReport> {
  const imagesAdded = await repositories.images.addMissing(
    images.map(({ id, file }) => ({ id, imagePath: `${imageFolder}/${file}` })),
  );
  const postsAdded = await repositories.posts.addMissing(
    posts.map(({ id, title, content, expectedSubject }) => ({ id, title, content, expectedSubject })),
  );
  return {
    images: { added: imagesAdded, alreadyThere: images.length - imagesAdded },
    posts: { added: postsAdded, alreadyThere: posts.length - postsAdded },
  };
}
