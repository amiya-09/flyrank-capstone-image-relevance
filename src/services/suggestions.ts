// Answers "which photo fits this post?": takes the closest photos, sends each one through the guard, and
// saves every decision. If no photo passes, the answer is "no confident match".
import type { DecisionRepository, NewDecision } from "../repositories/decisionRepository.js";
import type { LeftOut, MatchingService, ScoredPhoto, ScoredPost, ScoringResult, RankingResult } from "./matching.js";
import type { FailedCheck, MismatchGuard, Thresholds, Verdict } from "./mismatchGuard.js";

/** A photo with the decision about it. */
export interface CheckedPhoto extends ScoredPhoto {
  decisionId: string;
  /** Empty for a photo that somebody picked. */
  rank: number | null;
  status: "SUGGESTED" | "REJECTED";
  reason: string;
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
      /** The decision that says "no confident match". Only there when the status is NO_MATCH. */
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
  decisions: DecisionRepository;
  /** How many of the closest photos are checked. */
  photosChecked: number;
}

export function createSuggestionService(deps: SuggestionDependencies): SuggestionService {
  const { matching, guard, decisions, photosChecked } = deps;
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
      const passed = checks.filter(({ verdict }) => verdict.failed.length === 0).length;
      const status = passed > 0 ? "SUGGESTED" : "NO_MATCH";
      const reason =
        passed > 0
          ? `${passed} of the ${checks.length} closest photos passed every check`
          : `No confident match: ${whyNothingPassed(post, checks)}`;
      if (status === "NO_MATCH") {
        rows.push({ ...limits, rank: null, imageId: null, status, reason, similarityScore: null, confidence: null });
      }

      const saved = await decisions.saveCheck(postId, rows);
      const photos = checks.map(({ photo, verdict }, index): CheckedPhoto => ({
        ...photo,
        decisionId: idOf(saved[index]),
        status: statusOf(verdict.failed),
        reason: verdict.reason,
      }));
      return {
        outcome: "checked",
        post,
        thresholds,
        status,
        reason,
        suggestions: photos.filter((photo) => photo.status === "SUGGESTED"),
        refused: photos.filter((photo) => photo.status === "REJECTED"),
        leftOut,
        ...(status === "NO_MATCH" && { decisionId: idOf(saved.at(-1)) }),
      };
    },

    async checkPhoto(postId, imageId) {
      const scored = await matching.scorePhoto(postId, imageId);
      if (scored.outcome !== "scored") return scored;

      const { post, photo } = scored;
      const row = toRow(photo, null, guard.check(post.expectedSubject, photo));
      const { id } = await decisions.savePickedPhoto(postId, row);
      const { status, reason } = row;
      return { outcome: "checked", post, thresholds, photo: { ...photo, decisionId: id, rank: null, status, reason } };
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

/** Sums up the refusals. The reason for each photo is on its own decision. */
function whyNothingPassed(post: ScoredPost, checks: { photo: ScoredPhoto; verdict: Verdict }[]): string {
  const expected = post.expectedSubject?.trim();
  if (!expected) return "the post does not say what its photo should show";
  if (checks.length === 0) return "there are no photos to check yet";

  const count = (check: FailedCheck) => checks.filter(({ verdict }) => verdict.failed.includes(check)).length;
  const problems = [
    { photos: count("subject"), text: `not showing ${expected}` },
    { photos: count("similarity"), text: "below the similarity limit" },
    { photos: count("confidence"), text: "with an unsure label" },
  ].filter(({ photos }) => photos > 0);
  return `none of the ${checks.length} closest photos passed (${problems
    .map(({ photos, text }) => `${photos} ${text}`)
    .join(", ")})`;
}
