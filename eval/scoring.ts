// Compares the system's answers with the answer key. It asks the same ranking, guard and suggestion code as
// the app, so the score is about the real thing. Saved reviews are left out, because the score is about the
// guard, and nothing is written to a database.
import path from "node:path";
import { PHOTOS_CHECKED } from "../src/config/matching.js";
import { SUBJECT_NAMES } from "../src/config/subjectNames.js";
import type { DemoPost } from "../src/schemas/dataset.schema.js";
import { createMatchingService, type RankingResult } from "../src/services/matching.js";
import { createMismatchGuard, type Thresholds } from "../src/services/mismatchGuard.js";
import { createSubjectMatcher } from "../src/services/subjectMatch.js";
import { createSuggestionService } from "../src/services/suggestions.js";
import type { AnswerKey } from "./answerKey.js";
import type { StoredAnswers } from "./recording.js";

/** A wrong photo costs twice what a right answer earns, because a wrong image is worse than no image. */
export const POINTS = { right: 1, rightlyRefused: 1, missed: 0, wrong: -2 } as const;

export type Outcome =
  /** The first suggestion is a photo from the answer key. */
  | "right"
  /** Nothing in the library fits, and the system said so. */
  | "rightlyRefused"
  /** There is a right photo, but the system said "no confident match". */
  | "missed"
  /** The first suggestion is not in the answer key. */
  | "wrong";

export type LabelledPost = AnswerKey[number] & { id: string };

type Ranking = Extract<RankingResult, { outcome: "ranked" }>;

export interface RankedPost extends LabelledPost {
  /** Which AI run the ranking is from. */
  run: string;
  ranking: Ranking;
}

export interface Answer extends Omit<RankedPost, "ranking"> {
  outcome: Outcome;
  /** The first suggestion, or the reason there is none. */
  given: string;
}

export interface Score extends Record<Outcome, number> {
  points: number;
}

/** The score would mean nothing, because a post or its embedding is missing or out of date. */
export class NotReadyError extends Error {
  override name = "NotReadyError";
}

export function labelledPosts(key: AnswerKey, split: "tune" | "test", posts: readonly DemoPost[]): LabelledPost[] {
  return key
    .filter((entry) => entry.split === split)
    .map((entry) => {
      const post = posts.find(({ slug }) => slug === entry.post);
      if (!post) throw new NotReadyError(`The answer key has a post that is not in data/posts.json: ${entry.post}`);
      return { ...entry, id: post.id };
    });
}

export async function rankPosts(
  run: string,
  answers: StoredAnswers,
  posts: readonly LabelledPost[],
): Promise<RankedPost[]> {
  const matching = createMatchingService({ embeddings: answers });
  return Promise.all(
    posts.map(async (post) => {
      const ranking = await matching.rankPhotos(post.id);
      if (ranking.outcome !== "ranked") {
        throw new NotReadyError(`${run}, ${post.post}: this post is missing, or its embedding is out of date`);
      }
      if (ranking.leftOut.notEmbedded > 0) {
        throw new NotReadyError(`${run}: photos without an up-to-date embedding: ${ranking.leftOut.notEmbedded}`);
      }
      return { ...post, run, ranking };
    }),
  );
}

/** What the system answers for each post with these limits. */
export async function answerPosts(ranked: readonly RankedPost[], thresholds: Thresholds): Promise<Answer[]> {
  const guard = createMismatchGuard(thresholds, createSubjectMatcher(SUBJECT_NAMES));
  return Promise.all(
    ranked.map(async ({ ranking, ...post }) => {
      const suggestions = createSuggestionService({
        matching: {
          rankPhotos: async () => ranking,
          scorePhoto: async () => ({ outcome: "unknown-photo" }),
        },
        guard,
        decisions: {
          saveCheck: async (_postId, rows) => rows.map((row) => ({ ...row, id: "not saved", createdAt: new Date() })),
          savePickedPhoto: async (_postId, row) => ({ ...row, id: "not saved", createdAt: new Date() }),
        },
        reviews: { findCurrent: async () => new Map() },
        photosChecked: PHOTOS_CHECKED,
      });
      const result = await suggestions.suggestFor(post.id);
      if (result.outcome !== "checked") throw new Error(`${post.post} was ranked, but not checked`);

      const first = result.suggestions[0];
      if (!first) {
        return { ...post, outcome: post.correctImages.length > 0 ? "missed" : "rightlyRefused", given: result.reason };
      }
      const file = path.basename(first.imagePath);
      return { ...post, outcome: isCorrect(post, file) ? "right" : "wrong", given: `${file} (${first.subject})` };
    }),
  );
}

export function scoreOf(answers: readonly Pick<Answer, "outcome">[]): Score {
  const score: Score = { right: 0, wrong: 0, rightlyRefused: 0, missed: 0, points: 0 };
  for (const { outcome } of answers) {
    score[outcome]++;
    score.points += POINTS[outcome];
  }
  return score;
}

/** The same score if every post simply got its closest photo. */
export function scoreWithoutGuard(ranked: readonly RankedPost[]): Score {
  return scoreOf(
    ranked.map(({ ranking, ...post }) => {
      const closest = ranking.photos[0];
      return { outcome: closest && isCorrect(post, path.basename(closest.imagePath)) ? "right" : "wrong" };
    }),
  );
}

function isCorrect({ correctImages }: LabelledPost, file: string): boolean {
  return correctImages.includes(file);
}
