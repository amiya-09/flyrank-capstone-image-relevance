// Lists the posts and adds new ones.
import type { PostRepository, PostSummary } from "../repositories/postRepository.js";
import type { NewPostInput } from "../schemas/api.schema.js";

export interface PostService {
  list(limit: number): Promise<{ total: number; posts: PostSummary[] }>;
  /** The new post has no embedding yet, so it gets photos after the next run of the embedding job. */
  add(post: NewPostInput): Promise<PostSummary>;
}

export function createPostService({ posts }: { posts: Pick<PostRepository, "add" | "findNewest"> }): PostService {
  return {
    list: (limit) => posts.findNewest(limit),
    add: (post) => posts.add(post),
  };
}
