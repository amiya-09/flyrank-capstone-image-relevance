// Reads and writes posts.
import type { PrismaClient } from "../../generated/prisma/client.js";

export interface NewPost {
  id: string;
  title: string;
  content: string;
  expectedSubject: string;
}

export interface PostRepository {
  /** Adds the posts whose id is not there yet. Returns how many were added. */
  addMissing(posts: NewPost[]): Promise<number>;
}

export function createPostRepository(prisma: PrismaClient): PostRepository {
  return {
    async addMissing(posts) {
      const { count } = await prisma.post.createMany({ data: posts, skipDuplicates: true });
      return count;
    },
  };
}
