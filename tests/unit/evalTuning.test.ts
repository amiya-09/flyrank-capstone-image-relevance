import { describe, expect, test } from "vitest";
import { percent, precisionLine } from "../../eval/report.js";
import { chooseLimits, CONFIDENCE_LIMITS, SIMILARITY_LIMITS } from "../../eval/tuning.js";

const current = { similarity: 0.6, confidence: 0.7 };

/** Tries every pair. The ones that `isBest` picks get 10 points, the others 5. */
function choose(isBest: (similarity: number, confidence: number) => boolean) {
  const tried = CONFIDENCE_LIMITS.flatMap((confidence) =>
    SIMILARITY_LIMITS.map((similarity) => {
      const points = isBest(similarity, confidence) ? 10 : 5;
      return { limits: { similarity, confidence }, score: { points, right: 0, wrong: 0, rightlyRefused: 0, missed: 0 } };
    }),
  );
  return chooseLimits(tried, current);
}

describe("choosing the limits", () => {
  test("the current limits stay when nothing is better", () => {
    expect(choose(() => true)).toEqual(current);
  });

  test("the middle of the best range wins when the current limit is not in it", () => {
    expect(choose((similarity) => similarity >= 0.64 && similarity <= 0.7)).toEqual({ similarity: 0.67, confidence: 0.7 });
  });

  test("a long range wins from a single lucky number", () => {
    const isBest = (similarity: number) => similarity === 0.45 || (similarity >= 0.7 && similarity <= 0.74);
    expect(choose(isBest).similarity).toBe(0.72);
  });

  test("the similarity limit has to be a good one for the confidence limit that was picked", () => {
    const isBest = (similarity: number, confidence: number) => confidence >= 0.8 && similarity === confidence;
    expect(choose(isBest)).toEqual({ similarity: 0.85, confidence: 0.85 });
  });
});

test("the limits are exact numbers, without 0.6000000000000002", () => {
  expect(SIMILARITY_LIMITS).toContain(0.6);
  expect(SIMILARITY_LIMITS).toContain(0.9);
  expect(CONFIDENCE_LIMITS).toContain(0.95);
});

test("the precision counts only the posts that got a suggestion", () => {
  expect(precisionLine({ right: 3, wrong: 1 })).toBe("Top-1 precision: 75% (3 of 4 first suggestions were right)");
  expect(precisionLine({ right: 0, wrong: 0 })).toBe("Top-1 precision: none, because no photo was suggested");
});

test("almost everything is never shown as 100%", () => {
  expect(percent(199, 200)).toBe("99%");
  expect(percent(200, 200)).toBe("100%");
});
