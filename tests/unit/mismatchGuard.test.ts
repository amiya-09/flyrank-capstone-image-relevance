import { describe, expect, test } from "vitest";
import { createMismatchGuard, type GuardedPhoto } from "../../src/services/mismatchGuard.js";
import { createSubjectMatcher } from "../../src/services/subjectMatch.js";

const isSameSubject = createSubjectMatcher({
  sameThing: [["red fox", "vulpes vulpes"]],
  kinds: {},
  lookalikes: [],
  extraWords: [],
  people: { words: [], doing: {} },
});
const guard = createMismatchGuard({ similarity: 0.6, confidence: 0.7 }, isSameSubject);

const fox: GuardedPhoto = {
  subject: "red fox",
  caption: "A red fox in the snow",
  similarity: 0.785,
  confidence: 0.95,
  isFlagged: false,
};
const wolf: GuardedPhoto = { ...fox, subject: "gray wolf", caption: "A gray wolf in the forest" };

test("a red fox passes for a post about red foxes, and the reason says why", () => {
  expect(guard.check("red fox", fox)).toEqual({
    failed: [],
    reason: "Shows red fox; similarity 0.785 and confidence 0.95 are high enough",
  });
});

test("another name for the same animal passes, and the reason shows both names", () => {
  expect(guard.check("Vulpes vulpes", fox)).toEqual({
    failed: [],
    reason: "Shows red fox, which fits Vulpes vulpes; similarity 0.785 and confidence 0.95 are high enough",
  });
});

test("a wolf is refused for a post about red foxes, however close and sure it is", () => {
  expect(guard.check("red fox", { ...wolf, similarity: 1, confidence: 1 })).toEqual({
    failed: ["subject"],
    reason: "Subject mismatch: expected red fox, detected gray wolf",
  });
});

test("the right animal is refused when it is not close enough to the post", () => {
  expect(guard.check("red fox", { ...fox, similarity: 0.55 })).toEqual({
    failed: ["similarity"],
    reason: "Similarity 0.550 is below 0.60",
  });
});

test("the right animal is refused when the AI was not sure", () => {
  expect(guard.check("red fox", { ...fox, confidence: 0.4, isFlagged: true })).toEqual({
    failed: ["confidence"],
    reason: "The AI was not sure what this is: confidence 0.40 is below 0.70",
  });
});

test("a flagged photo stays refused, also when the limit was lowered later", () => {
  const lower = createMismatchGuard({ similarity: 0.6, confidence: 0.3 }, isSameSubject);
  expect(lower.check("red fox", { ...fox, confidence: 0.4, isFlagged: true })).toEqual({
    failed: ["confidence"],
    reason: "The photo was flagged as unsure when it was tagged",
  });
});

test("a refusal names every check that failed", () => {
  expect(guard.check("red fox", { ...wolf, similarity: 0.5, confidence: 0.2 })).toEqual({
    failed: ["subject", "similarity", "confidence"],
    reason:
      "Subject mismatch: expected red fox, detected gray wolf; similarity 0.500 is below 0.60; " +
      "the AI was not sure what this is: confidence 0.20 is below 0.70",
  });
});

test.each([null, "", "   "])("a post without a subject (%j) never gets a photo", (subject) => {
  expect(guard.check(subject, fox)).toEqual({
    failed: ["subject"],
    reason: "The post does not say what its photo should show",
  });
});

describe("right at the limit", () => {
  test("exactly the limit passes", () => {
    expect(guard.check("red fox", { ...fox, similarity: 0.6, confidence: 0.7 }).failed).toEqual([]);
  });

  test("just below is refused, and the reason does not say that 0.600 is below 0.60", () => {
    expect(guard.check("red fox", { ...fox, similarity: 0.59999 }).reason).toBe("Similarity 0.599 is below 0.60");
    expect(guard.check("red fox", { ...fox, confidence: 0.6999 }).reason).toContain("confidence 0.69 is below 0.70");
  });

  test("a number that is not a number is refused", () => {
    expect(guard.check("red fox", { ...fox, similarity: NaN, confidence: NaN }).failed).toEqual([
      "similarity",
      "confidence",
    ]);
  });
});

test("other numbers are rounded as usual", () => {
  expect(guard.check("red fox", { ...fox, similarity: 0.5636 }).reason).toBe("Similarity 0.564 is below 0.60");
});
