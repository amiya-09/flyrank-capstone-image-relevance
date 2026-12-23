// A person approves or rejects what the guard suggested, and can look up why a photo was suggested or refused.
import type { DecisionDetails, DecisionRepository } from "../repositories/decisionRepository.js";
import type { Reviewer } from "../repositories/reviewerRepository.js";
import type { Review, ReviewRepository } from "../repositories/reviewRepository.js";
import type { ReviewInput } from "../schemas/api.schema.js";

export type InspectResult =
  /** Newest review first. That one counts. */
  { outcome: "found"; decision: DecisionDetails; reviews: Review[] } | { outcome: "unknown-decision" };

export type ReviewResult =
  | { outcome: "reviewed"; review: Review; added: boolean }
  /** Only a suggestion can be reviewed. A person cannot push a photo past the guard. */
  | { outcome: "not-a-suggestion"; reason: string }
  | { outcome: "unknown-decision" };

export interface ReviewService {
  inspect(decisionId: string): Promise<InspectResult>;
  review(decisionId: string, input: ReviewInput, reviewer: Reviewer): Promise<ReviewResult>;
}

interface ReviewDependencies {
  decisions: Pick<DecisionRepository, "find">;
  reviews: Pick<ReviewRepository, "add" | "findAll">;
}

export function createReviewService({ decisions, reviews }: ReviewDependencies): ReviewService {
  return {
    async inspect(decisionId) {
      const decision = await decisions.find(decisionId);
      if (!decision) return { outcome: "unknown-decision" };
      const { post, image } = decision;
      return {
        outcome: "found",
        decision,
        reviews: image ? await reviews.findAll({ postId: post.id, imageId: image.id }) : [],
      };
    },

    async review(decisionId, { verdict, note }, reviewer) {
      const decision = await decisions.find(decisionId);
      if (!decision) return { outcome: "unknown-decision" };
      const { status, reason, post, image } = decision;
      if (status !== "SUGGESTED" || !image) return { outcome: "not-a-suggestion", reason };

      const review = { decisionId, status: verdict, note: note ?? null, reviewer };
      return { outcome: "reviewed", ...(await reviews.add({ postId: post.id, imageId: image.id }, review)) };
    },
  };
}
