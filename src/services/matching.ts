// Scores the photos for a post by how close they are in meaning. It asks no AI: it only compares embeddings
// that are already stored. It does not decide if a photo is good enough. That is the mismatch guard's job.
import { cosineSimilarity } from "../lib/similarity.js";
import type { EmbeddingRepository, PostText, StoredVector, TaggedPhoto } from "../repositories/embeddingRepository.js";
import { fingerprint, photoInput, postInput } from "./embeddingText.js";

export interface ScoredPhoto extends Pick<
  TaggedPhoto,
  "imageId" | "imagePath" | "subject" | "caption" | "confidence" | "isFlagged"
> {
  /** From -1 to 1. Higher is closer. */
  similarity: number;
}

export interface RankedPhoto extends ScoredPhoto {
  /** 1 is the closest. */
  rank: number;
}

export type ScoredPost = Pick<PostText, "postId" | "title" | "expectedSubject">;

/** Photos that could not be ranked, counted by reason. */
export interface LeftOut {
  /** The AI was not sure what these show, so they are never suggested. */
  flagged: number;
  /** No embedding yet, or one that no longer fits the photo's text or the post's embedding. */
  notEmbedded: number;
  untagged: number;
}

type PostProblem =
  /** The post has no embedding, or its text changed since. */
  | { outcome: "post-not-embedded"; title: string }
  | { outcome: "unknown-post" };

export type RankingResult =
  | { outcome: "ranked"; post: ScoredPost; photos: RankedPhoto[]; leftOut: LeftOut }
  | PostProblem;

export type ScoringResult =
  | { outcome: "scored"; post: ScoredPost; photo: ScoredPhoto }
  | { outcome: "unknown-photo" }
  | { outcome: "photo-not-ready"; missing: "tags" | "embedding" }
  | PostProblem;

export interface MatchingService {
  rankPhotos(postId: string): Promise<RankingResult>;
  /** Scores one photo that somebody picked, also when it is flagged. */
  scorePhoto(postId: string, imageId: string): Promise<ScoringResult>;
}

interface MatchingDependencies {
  embeddings: Pick<
    EmbeddingRepository,
    "findPost" | "findTaggedPhotos" | "findTaggedPhoto" | "countUntaggedPhotos"
  >;
}

export function createMatchingService({ embeddings }: MatchingDependencies): MatchingService {
  async function findPost(
    postId: string,
  ): Promise<{ outcome: "found"; post: ScoredPost; vector: StoredVector } | PostProblem> {
    const found = await embeddings.findPost(postId);
    if (!found) return { outcome: "unknown-post" };

    const { title, expectedSubject, vector } = found;
    if (vector?.sourceHash !== fingerprint(postInput(found))) return { outcome: "post-not-embedded", title };
    return { outcome: "found", post: { postId, title, expectedSubject }, vector };
  }

  return {
    async rankPhotos(postId) {
      const found = await findPost(postId);
      if (found.outcome !== "found") return found;

      const [tagged, untagged] = await Promise.all([
        embeddings.findTaggedPhotos(),
        embeddings.countUntaggedPhotos(),
      ]);
      const trusted = tagged.filter((photo) => !photo.isFlagged);
      const scored = trusted.flatMap((photo) => score(found.vector, photo) ?? []);
      // The path decides a tie, so the same question always gets the same answer.
      scored.sort((a, b) => b.similarity - a.similarity || (a.imagePath < b.imagePath ? -1 : 1));

      return {
        outcome: "ranked",
        post: found.post,
        photos: scored.map((photo, index) => ({ rank: index + 1, ...photo })),
        leftOut: {
          flagged: tagged.length - trusted.length,
          notEmbedded: trusted.length - scored.length,
          untagged,
        },
      };
    },

    async scorePhoto(postId, imageId) {
      const found = await findPost(postId);
      if (found.outcome !== "found") return found;

      const tagged = await embeddings.findTaggedPhoto(imageId);
      if (!tagged) return { outcome: "unknown-photo" };
      if (tagged === "untagged") return { outcome: "photo-not-ready", missing: "tags" };

      const photo = score(found.vector, tagged);
      return photo
        ? { outcome: "scored", post: found.post, photo }
        : { outcome: "photo-not-ready", missing: "embedding" };
    },
  };
}

/** Nothing when the photo has no embedding that can be compared with the post's. */
function score(postVector: StoredVector, { vector, ...photo }: TaggedPhoto): ScoredPhoto | undefined {
  const isUsable = vector?.model === postVector.model && vector.sourceHash === fingerprint(photoInput(photo));
  return isUsable ? { ...photo, similarity: cosineSimilarity(postVector.embedding, vector.embedding) } : undefined;
}
