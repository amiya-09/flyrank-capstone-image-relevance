// Reads and writes posts.
import type { PrismaClient } from "../../generated/prisma/client.js";

export interface NewPost {
  id: string;
  title: string;
  content: string;
  expectedSubject: string;
}

export interface PostSummary {
  id: string;
  title: string;
  expectedSubject: string | null;
  createdAt: Date;
}

export interface PostRepository {
  add(post: Omit<NewPost, "id">): Promise<PostSummary>;
  findNewest(limit: number): Promise<{ total: number; posts: PostSummary[] }>;
  /** Adds the posts whose id is not there yet. Returns how many were added. */
  addMissing(posts: NewPost[]): Promise<number>;
}

const summary = { id: true, title: true, expectedSubject: true, createdAt: true } as const;

export function createPostRepository(prisma: PrismaClient): PostRepository {
  return {
    add: (post) => prisma.post.create({ data: post, select: summary }),

    async findNewest(limit) {
      const [total, posts] = await prisma.$transaction([
        prisma.post.count(),
        // The demo posts were all added at the same moment, so the title keeps their order fixed.
        prisma.post.findMany({ select: summary, orderBy: [{ createdAt: "desc" }, { title: "asc" }], take: limit }),
      ]);
      return { total, posts };
    },

    async addMissing(posts) {
      const { count } = await prisma.post.createMany({ data: posts, skipDuplicates: true });
      return count;
    },
  };
}
