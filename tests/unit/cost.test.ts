import { expect, test } from "vitest";
import { embeddingPriceOf, visionPriceOf } from "../../src/config/ai.js";
import { loadAiEnv } from "../../src/config/env.js";
import { estimateCostUsd } from "../../src/lib/costTracker.js";

test("input and output tokens each have their own price", () => {
  const price = { inputPerMillion: 0.3, outputPerMillion: 2.5 };
  // 1,000 x $0.30 / 1M  +  200 x $2.50 / 1M
  expect(estimateCostUsd(price, { inputTokens: 1000, outputTokens: 200 })).toBeCloseTo(0.0008, 10);
});

test("a call without token counts costs 0", () => {
  expect(estimateCostUsd({ inputPerMillion: 1, outputPerMillion: 1 }, undefined)).toBe(0);
});

test("the default models have a price", () => {
  const { GEMINI_VISION_MODEL, GEMINI_EMBEDDING_MODEL } = loadAiEnv({ GEMINI_API_KEY: "test" });
  expect(visionPriceOf(GEMINI_VISION_MODEL).inputPerMillion).toBeGreaterThan(0);
  expect(embeddingPriceOf(GEMINI_EMBEDDING_MODEL).inputPerMillion).toBeGreaterThan(0);
});

test("a model without a price is refused, so it cannot look free", () => {
  expect(() => visionPriceOf("gemini-99")).toThrow(/no price for the model "gemini-99"/);
  expect(() => embeddingPriceOf("gemini-99")).toThrow(/GEMINI_EMBEDDING_MODEL/);
});
