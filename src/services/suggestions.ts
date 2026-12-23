// Answers "which photo fits this post?": takes the closest photos, sends each one through the guard, and
// saves every decision. If no photo passes, the answer is "no confident match". A photo that a reviewer
// rejected for this post is not suggested again, whatever the guard says.
import type { DecisionRepository, NewDecision } from "../repositories/decisionRepository.js";
import type { Review, ReviewRepository } from "../repositories/reviewRepository.js";
import type { LeftOut, MatchingService, ScoredPhoto, ScoredPost, ScoringResult, RankingResult } from "./matching.js";
import type { FailedCheck, MismatchGuard, Thresholds, Verdict } from "./mismatchGuard.js";

/** A photo with the answer about it: what the guard decided, unless a reviewer rejected the photo. */
export interface CheckedPhoto extends ScoredPhoto {
  /** What the guard decided. It is saved as it was, also when a reviewer disagrees. */
  decisionId: string;
  /** Empty for a photo that somebody picked. */
  rank: number | null;
  status: "SUGGESTED" | "REJECTED";
  reason: string;
  /** The newest review of this photo for this post, if there is one. */
  review?: Review;
}

export type SuggestionResult =
  | {
      outcome: "checked";
      post: ScoredPost;
      thresholds: Thresholds;
      status: "SUGGESTED" | "NO_MATCH";
      reason: string;
      /** The photos that passed, closest first. */
      suggestions: CheckedPhoto[];
      refused: CheckedPhoto[];
      leftOut: LeftOut;
      /** The decision that says "no confident match". Only there when the guard let no photo through. */
      decisionId?: string;
    }
  | Exclude<RankingResult, { outcome: "ranked" }>;

export type PickedPhotoResult =
  | { outcome: "checked"; post: ScoredPost; thresholds: Thresholds; photo: CheckedPhoto }
  | Exclude<ScoringResult, { outcome: "scored" }>;

export interface SuggestionService {
  /** Checks the closest photos for a post. */
  suggestFor(postId: string): Promise<SuggestionResult>;
  /** Sends one photo that somebody picked through the same guard. */
  checkPhoto(postId: string, imageId: string): Promise<PickedPhotoResult>;
}

interface SuggestionDependencies {
  matching: MatchingService;
  guard: MismatchGuard;
  decisions: Pick<DecisionRepository, "saveCheck" | "savePickedPhoto">;
  reviews: Pick<ReviewRepository, "findCurrent">;
  /** How many of the closest photos are checked. */
  photosChecked: number;
}

export function createSuggestionService(deps: SuggestionDependencies): SuggestionService {
  const { matching, guard, decisions, reviews, photosChecked } = deps;
  const { thresholds } = guard;
  const limits = {
    similarityThreshold: thresholds.similarity,
    confidenceThreshold: thresholds.confidence,
  };

  const toRow = (photo: ScoredPhoto, rank: number | null, { failed, reason }: Verdict) => ({
    ...limits,
    rank,
    imageId: photo.imageId,
    status: statusOf(failed),
    reason,
    similarityScore: photo.similarity,
    confidence: photo.confidence,
  });

  return {
    async suggestFor(postId) {
      const ranking = await matching.rankPhotos(postId);
      if (ranking.outcome !== "ranked") return ranking;
      const { post, leftOut } = ranking;

      // Without a subject the guard's main check is missing, so there is nothing to check a photo against.
      const closest = post.expectedSubject?.trim() ? ranking.photos.slice(0, photosChecked) : [];
      const checks = closest.map((photo) => ({ photo, verdict: guard.check(post.expectedSubject, photo) }));

      const rows: NewDecision[] = checks.map(({ photo, verdict }) => toRow(photo, photo.rank, verdict));
      const guardPassedNone = checks.every(({ verdict }) => verdict.failed.length > 0);
      if (guardPassedNone) {
        const reason = noMatch(post, checks, 0);
        const noPhoto = { rank: null, imageId: null, similarityScore: null, confidence: null };
        rows.push({ ...limits, ...noPhoto, status: "NO_MATCH", reason });
      }

      const saved = await decisions.saveCheck(postId, rows);
      const reviewed = await reviews.findCurrent(postId);
      const photos = checks.map(({ photo, verdict }, index) => {
        const guarded = { decisionId: idOf(saved[index]), status: statusOf(verdict.failed), reason: verdict.reason };
        return withReview({ ...photo, ...guarded }, reviewed.get(photo.imageId));
      });
      const suggestions = photos.filter((photo) => photo.status === "SUGGESTED");
      const rejectedByPerson = checks.filter(({ verdict }) => verdict.failed.length === 0).length - suggestions.length;
      return {
        outcome: "checked",
        post,
        thresholds,
        status: suggestions.length > 0 ? "SUGGESTED" : "NO_MATCH",
        reason:
          suggestions.length > 0
            ? `${suggestions.length} of the ${checks.length} closest photos passed every check` +
              (rejectedByPerson > 0 ? `. A reviewer rejected ${rejectedByPerson} more` : "")
            : noMatch(post, checks, rejectedByPerson),
        suggestions,
        refused: photos.filter((photo) => photo.status === "REJECTED"),
        leftOut,
        ...(guardPassedNone && { decisionId: idOf(saved.at(-1)) }),
      };
    },

    async checkPhoto(postId, imageId) {
      const scored = await matching.scorePhoto(postId, imageId);
      if (scored.outcome !== "scored") return scored;

      const { post, photo } = scored;
      const row = toRow(photo, null, guard.check(post.expectedSubject, photo));
      const { id } = await decisions.savePickedPhoto(postId, row);
      const { status, reason } = row;
      const review = (await reviews.findCurrent(postId)).get(imageId);
      const checked = withReview({ ...photo, decisionId: id, rank: null, status, reason }, review);
      return { outcome: "checked", post, thresholds, photo: checked };
    },
  };
}

function statusOf(failed: readonly FailedCheck[]): "SUGGESTED" | "REJECTED" {
  return failed.length === 0 ? "SUGGESTED" : "REJECTED";
}

function idOf(saved: { id: string } | undefined): string {
  if (!saved) throw new Error("A decision was not saved");
  return saved.id;
}

/** A person's no counts, but a yes changes nothing: a photo that the guard refuses stays refused. */
function withReview(photo: CheckedPhoto, review: Review | undefined): CheckedPhoto {
  if (!review) return photo;
  if (photo.status !== "SUGGESTED" || review.status !== "REJECTED") return { ...photo, review };
  const why = review.note ? `: ${review.note}` : "";
  return { ...photo, status: "REJECTED", reason: `Rejected by ${review.reviewedBy ?? "a reviewer"}${why}`, review };
}

/** Sums up the refusals. The reason for each photo is on the photo itself. */
function noMatch(...asked: Parameters<typeof whyNothingPassed>): string {
  return `No confident match: ${whyNothingPassed(...asked)}`;
}

function whyNothingPassed(
  post: ScoredPost,
  checks: { photo: ScoredPhoto; verdict: Verdict }[],
  rejectedByPerson: number,
): string {
  const expected = post.expectedSubject?.trim();
  if (!expected) return "the post does not say what its photo should show";
  if (checks.length === 0) return "there are no photos to check yet";

  const count = (check: FailedCheck) => checks.filter(({ verdict }) => verdict.failed.includes(check)).length;
  const problems = [
    { photos: count("subject"), text: `not showing ${expected}` },
    { photos: count("similarity"), text: "below the similarity limit" },
    { photos: count("confidence"), text: "with an unsure label" },
    { photos: rejectedByPerson, text: "rejected by a reviewer" },
  ].filter(({ photos }) => photos > 0);
  return `none of the ${checks.length} closest photos passed (${problems
    .map(({ photos, text }) => `${photos} ${text}`)
    .join(", ")})`;
}
