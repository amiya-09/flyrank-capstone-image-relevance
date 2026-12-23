// The mismatch guard: decides whether one photo may be suggested for a post, and says why. A photo has to
// pass three checks. It knows nothing about the database, the AI or the web, so it always gives the same
// answer for the same input.
import type { SeenInPhoto, SubjectMatcher } from "./subjectMatch.js";

export interface Thresholds {
  similarity: number;
  confidence: number;
}

export interface GuardedPhoto extends SeenInPhoto {
  /** How close the photo is to the post. */
  similarity: number;
  /** How sure the AI was of the subject. */
  confidence: number;
  /** Marked as unsure when it was tagged. */
  isFlagged: boolean;
}

export type FailedCheck = "subject" | "similarity" | "confidence";

export interface Verdict {
  /** Empty when the photo passed. */
  failed: FailedCheck[];
  /** One text for a person to read. A refusal names every check that failed. */
  reason: string;
}

export interface MismatchGuard {
  readonly thresholds: Thresholds;
  check(expectedSubject: string | null, photo: GuardedPhoto): Verdict;
}

export function createMismatchGuard(thresholds: Thresholds, isSameSubject: SubjectMatcher): MismatchGuard {
  return {
    thresholds,

    check(expectedSubject, photo) {
      const { subject, similarity, confidence, isFlagged } = photo;
      const expected = expectedSubject?.trim();
      const problems = new Map<FailedCheck, string>();

      if (!expected) {
        problems.set("subject", "the post does not say what its photo should show");
      } else if (!isSameSubject(expected, photo)) {
        problems.set("subject", `subject mismatch: expected ${expected}, detected ${subject}`);
      }

      // Written as "not high enough" and not as "too low", so that a broken number like NaN is refused.
      if (!(similarity >= thresholds.similarity)) {
        problems.set("similarity", `similarity ${showBelow(similarity, thresholds.similarity, 3)} is below ${thresholds.similarity.toFixed(2)}`);
      }

      if (!(confidence >= thresholds.confidence)) {
        problems.set(
          "confidence",
          `the AI was not sure what this is: confidence ${showBelow(confidence, thresholds.confidence, 2)} is below ${thresholds.confidence.toFixed(2)}`,
        );
      } else if (isFlagged) {
        // The limit may have been lowered since. The flag still counts.
        problems.set("confidence", "the photo was flagged as unsure when it was tagged");
      }

      if (problems.size > 0) return { failed: [...problems.keys()], reason: sentence([...problems.values()].join("; ")) };

      const match = subject === expected ? `shows ${subject}` : `shows ${subject}, which fits ${expected}`;
      const reason = `${match}; similarity ${similarity.toFixed(3)} and confidence ${confidence.toFixed(2)} are high enough`;
      return { failed: [], reason: sentence(reason) };
    },
  };
}

/** Rounds, but never up to the limit. Otherwise 0.5996 would read "0.600 is below 0.60". */
function showBelow(value: number, limit: number, decimals: number): string {
  const rounded = value.toFixed(decimals);
  return Number(rounded) < limit ? rounded : (limit - 10 ** -decimals).toFixed(decimals);
}

function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
