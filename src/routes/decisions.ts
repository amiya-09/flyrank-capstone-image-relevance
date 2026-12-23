// Why was a photo suggested or refused, and does a person agree?
import { Router } from "express";
import { HttpError } from "../lib/httpError.js";
import type { Review } from "../repositories/reviewRepository.js";
import { reviewSchema } from "../schemas/api.schema.js";
import type { LoginService } from "../services/login.js";
import type { ReviewService } from "../services/reviews.js";
import { readBody, readId } from "./readInput.js";
import { readReviewer } from "./readReviewer.js";

export function decisionRoutes(reviews: ReviewService, login: LoginService): Router {
  const router = Router();

  router.get("/decisions/:decisionId", async (req, res) => {
    const result = await reviews.inspect(readId(req.params.decisionId, "decision"));
    if (result.outcome !== "found") throw unknownDecision();

    const { id, post, image, status, reason, rank, similarityScore, confidence, createdAt } = result.decision;
    res.json({
      decisionId: id,
      status,
      reason,
      ...(rank !== null && { rank }),
      post,
      image,
      similarity: similarityScore,
      confidence,
      thresholds: {
        similarity: result.decision.similarityThreshold,
        confidence: result.decision.confidenceThreshold,
      },
      decidedAt: createdAt,
      reviews: result.reviews.map(reviewToJson),
    });
  });

  router.post("/decisions/:decisionId/review", async (req, res) => {
    const reviewer = await readReviewer(req, login);
    const decisionId = readId(req.params.decisionId, "decision");
    const result = await reviews.review(decisionId, readBody(req, reviewSchema), reviewer);
    switch (result.outcome) {
      case "unknown-decision":
        throw unknownDecision();
      case "not-a-suggestion":
        throw new HttpError(
          409,
          "NOT_A_SUGGESTION",
          `Only a suggested photo can be reviewed. The guard's answer was: ${result.reason}`,
        );
      case "reviewed":
        // 201 for a new review, 200 when the same one was already there.
        res.status(result.added ? 201 : 200).json(reviewToJson(result.review));
    }
  });

  return router;
}

export function reviewToJson({ id, decisionId, status, note, reviewedBy, reviewedAt }: Review) {
  return { reviewId: id, decisionId, verdict: status, note, reviewedBy, reviewedAt };
}

function unknownDecision(): HttpError {
  return new HttpError(404, "DECISION_NOT_FOUND", "There is no decision with this id");
}
