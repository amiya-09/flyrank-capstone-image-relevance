import { expect, test } from "vitest";
import { cosineSimilarity } from "../../src/lib/similarity.js";

test.each([
  ["the same direction", [1, 2], [1, 2], 1],
  ["the same direction, but longer", [1, 2], [10, 20], 1],
  ["nothing in common", [1, 0], [0, 1], 0],
  ["the opposite direction", [1, 2], [-1, -2], -1],
  ["halfway", [1, 0], [1, 1], Math.SQRT1_2],
])("%s", (_name, a, b, expected) => {
  expect(cosineSimilarity(a, b)).toBeCloseTo(expected, 10);
});

test("embeddings of different sizes are refused, because the score would mean nothing", () => {
  expect(() => cosineSimilarity([1, 2], [1, 2, 3])).toThrow("an embedding of 2 numbers with one of 3");
});

test("an embedding of only zeros is refused, instead of giving NaN", () => {
  expect(() => cosineSimilarity([0, 0], [1, 2])).toThrow("all zeros");
});
