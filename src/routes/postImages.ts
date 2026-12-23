// The photos for a post. Both routes only compare stored data, so they never call an AI.
import { Router } from "express";
import { HttpError } from "../lib/httpError.js";
import type { CheckedPhoto, PickedPhotoResult, SuggestionResult, SuggestionService } from "../services/suggestions.js";
import { reviewToJson } from "./decisions.js";
import { readId } from "./readInput.js";

type Problem = Exclude<SuggestionResult | PickedPhotoResult, { outcome: "checked" }>;

export function postImageRoutes(suggestions: SuggestionService): Router {
  const router = Router();

  router.get("/posts/:postId/images", async (req, res) => {
    const result = await suggestions.suggestFor(readId(req.params.postId, "post"));
    if (result.outcome !== "checked") throw toHttpError(result);

    const { post, status, reason, decisionId, thresholds, leftOut } = result;
    res.json({
      post: { id: post.postId, title: post.title, expectedSubject: post.expectedSubject },
      status,
      reason,
      ...(decisionId && { decisionId }),
      suggestions: result.suggestions.map(toJson),
      refused: result.refused.map(toJson),
      thresholds,
      leftOut,
    });
  });

  router.post("/posts/:postId/images/:imageId/check", async (req, res) => {
    const postId = readId(req.params.postId, "post");
    const imageId = readId(req.params.imageId, "image");
    const result = await suggestions.checkPhoto(postId, imageId);
    if (result.outcome !== "checked") throw toHttpError(result);

    const { post, photo, thresholds } = result;
    res.json({
      post: { id: post.postId, title: post.title, expectedSubject: post.expectedSubject },
      ...toJson(photo),
      thresholds,
    });
  });

  return router;
}

function toJson(photo: CheckedPhoto) {
  const { decisionId, status, reason, rank, imageId, imagePath, subject, similarity, confidence, review } = photo;
  return {
    decisionId,
    status,
    reason,
    ...(rank !== null && { rank }),
    imageId,
    imagePath,
    subject,
    similarity,
    confidence,
    ...(review && { review: reviewToJson(review) }),
  };
}

function toHttpError(problem: Problem): HttpError {
  switch (problem.outcome) {
    case "unknown-post":
      return new HttpError(404, "POST_NOT_FOUND", "There is no post with this id");
    case "unknown-photo":
      return new HttpError(404, "IMAGE_NOT_FOUND", "There is no image with this id");
    case "post-not-embedded":
      return new HttpError(409, "POST_NOT_READY", "This post has no up-to-date embedding yet. Run the embed job first");
    case "photo-not-ready": {
      const job = problem.missing === "tags" ? "tag and embed jobs" : "embed job";
      return new HttpError(409, "IMAGE_NOT_READY", `This image has no up-to-date ${problem.missing} yet. Run the ${job} first`);
    }
  }
}
