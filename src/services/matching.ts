// Ranks the photos for a post, the closest in meaning first. It asks no AI: it only compares embeddings
// that are already stored. It does not decide if a photo is good enough. That is the mismatch guard's job.
import { cosineSimilarity } from "../lib/similarity.js";
import type { EmbeddingRepository } from "../repositories/embeddingRepository.js";
import { fingerprint, photoInput, postInput } from "./embeddingText.js";

export interface RankedPhoto {
  /** 1 is the closest. */
  rank: number;
  imageId: string;
  imagePath: string;
  subject: string;
  confidence: number;
  /** From -1 to 1. Higher is closer. */
  similarity: number;
}

export type RankingResult =
  | {
      outcome: "ranked";
      title: string;
      photos: RankedPhoto[];
      leftOut: {
        /** The AI was not sure what these show, so they are never suggested. */
        flagged: number;
        /** No embedding yet, or one that no longer fits the photo's text or the post's embedding. */
        notEmbedded: number;
        untagged: number;
      };
    }
  /** The post has no embedding, or its text changed since. */
  | { outcome: "post-not-embedded"; title: string }
  | { outcome: "unknown-post" };

export interface MatchingService {
  rankPhotos(postId: string): Promise<RankingResult>;
}

interface MatchingDependencies {
  embeddings: Pick<EmbeddingRepository, "findPost" | "findTaggedPhotos" | "countUntaggedPhotos">;
}

export function createMatchingService({ embeddings }: MatchingDependencies): MatchingService {
  return {
    async rankPhotos(postId) {
      const post = await embeddings.findPost(postId);
      if (!post) return { outcome: "unknown-post" };

      const { title, vector: postVector } = post;
      if (postVector?.sourceHash !== fingerprint(postInput(post))) return { outcome: "post-not-embedded", title };

      const [tagged, untagged] = await Promise.all([
        embeddings.findTaggedPhotos(),
        embeddings.countUntaggedPhotos(),
      ]);
      const trusted = tagged.filter((photo) => !photo.isFlagged);

      const scored = trusted.flatMap((photo) => {
        const { vector, imageId, imagePath, subject, confidence } = photo;
        const isUsable =
          vector?.model === postVector.model && vector.sourceHash === fingerprint(photoInput(photo));
        if (!isUsable) return [];
        const similarity = cosineSimilarity(postVector.embedding, vector.embedding);
        return [{ imageId, imagePath, subject, confidence, similarity }];
      });
      // The path decides a tie, so the same question always gets the same answer.
      scored.sort((a, b) => b.similarity - a.similarity || (a.imagePath < b.imagePath ? -1 : 1));

      return {
        outcome: "ranked",
        title,
        photos: scored.map((photo, index) => ({ rank: index + 1, ...photo })),
        leftOut: {
          flagged: tagged.length - trusted.length,
          notEmbedded: trusted.length - scored.length,
          untagged,
        },
      };
    },
  };
}
