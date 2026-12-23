// Tries many pairs of limits and picks one. The rules for picking were written down before any score was
// seen, so that a limit is not chosen because its number looks good.
import type { Thresholds } from "../src/services/mismatchGuard.js";
import type { Score } from "./scoring.js";

/** From 0.40 to 0.90 in steps of 0.01. */
export const SIMILARITY_LIMITS = steps(40, 90, 1);
/** From 0.50 to 0.95 in steps of 0.05. */
export const CONFIDENCE_LIMITS = steps(50, 95, 5);

export interface Tried {
  limits: Thresholds;
  score: Score;
}

/** Counted in whole numbers, because adding 0.01 again and again ends up at 0.6000000000000002. */
function steps(from: number, to: number, step: number): number[] {
  return Array.from({ length: (to - from) / step + 1 }, (_, index) => (from + index * step) / 100);
}

/**
 * The most points win. If several pairs have the most points, the current limit stays when it is one of
 * them. Otherwise it is the middle of the longest unbroken range, which is furthest from where things go
 * wrong. The confidence limit is picked first, then the similarity limit that goes with it.
 */
export function chooseLimits(tried: readonly Tried[], current: Thresholds): Thresholds {
  const most = Math.max(...tried.map(({ score }) => score.points));
  const best = tried.filter(({ score }) => score.points === most).map(({ limits }) => limits);

  const confidence = pick(
    CONFIDENCE_LIMITS,
    best.map((limits) => limits.confidence),
    current.confidence,
  );
  const similarity = pick(
    SIMILARITY_LIMITS,
    best.filter((limits) => limits.confidence === confidence).map((limits) => limits.similarity),
    current.similarity,
  );
  return { similarity, confidence };
}

function pick(all: readonly number[], best: readonly number[], current: number): number {
  if (best.includes(current)) return current;

  let longest: number[] = [];
  let range: number[] = [];
  for (const limit of all) {
    range = best.includes(limit) ? [...range, limit] : [];
    if (range.length > longest.length) longest = range;
  }
  const middle = longest[Math.floor((longest.length - 1) / 2)];
  if (middle === undefined) throw new Error("No limits were tried");
  return middle;
}
