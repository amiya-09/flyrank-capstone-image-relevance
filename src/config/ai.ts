// The numbers behind the AI calls: when to doubt an answer, when to give up, and what a call costs.
import type { ModelPrice } from "../lib/costTracker.js";

/**
 * An image the model is less sure about than this is flagged, and never suggested.
 * `npm run eval:tune` tried 0.50 to 0.95 on the tuning posts, and every limit gave the same score. So the
 * labelled posts give no reason to move it, but they do not prove it either.
 */
export const CONFIDENCE_THRESHOLD = 0.7;

/** How many answers we ask for before giving up on an image, when they keep failing the checks. */
export const MAX_TAGGING_ATTEMPTS = 3;

/** How many embeddings we ask for before leaving a text for the next run, when they keep failing the checks. */
export const MAX_EMBEDDING_ATTEMPTS = 3;

/**
 * The least time between the start of two AI calls, so at most 15 a minute. Google does not publish
 * the free limit, so this is a careful guess. Your own limit is shown in Google AI Studio.
 */
export const AI_CALL_GAP_MS = 4_000;

/** How long to wait before each new try when the AI provider is busy. After the last one we give up. */
export const RETRY_WAITS_MS = [2_000, 4_000, 8_000, 16_000, 32_000];

/** After this many photos or posts in a row without an answer, a batch job stops: the provider is down. */
export const MAX_UNANSWERED_IN_A_ROW = 3;

/** Paid prices from https://ai.google.dev/gemini-api/docs/pricing, checked on 2026-12-22. */
const VISION_PRICES: Record<string, ModelPrice> = {
  "gemini-3.5-flash-lite": { inputPerMillion: 0.3, outputPerMillion: 2.5 },
  "gemini-3.1-flash-lite": { inputPerMillion: 0.25, outputPerMillion: 1.5 },
};

/** From the same page, checked on 2026-12-23. An embedding has no output tokens to pay for. */
const EMBEDDING_PRICES: Record<string, ModelPrice> = {
  "gemini-embedding-2": { inputPerMillion: 0.2, outputPerMillion: 0 },
};

export class UnknownModelPriceError extends Error {
  override name = "UnknownModelPriceError";
}

/** Fails for a model without a price, because its calls would look free in the cost log. */
export function visionPriceOf(model: string): ModelPrice {
  return priceOf(model, VISION_PRICES, "GEMINI_VISION_MODEL");
}

export function embeddingPriceOf(model: string): ModelPrice {
  return priceOf(model, EMBEDDING_PRICES, "GEMINI_EMBEDDING_MODEL");
}

function priceOf(model: string, prices: Record<string, ModelPrice>, setting: string): ModelPrice {
  const price = prices[model];
  if (price) return price;
  throw new UnknownModelPriceError(
    `There is no price for the model "${model}". Add it to src/config/ai.ts, or set ${setting} ` +
      `to one of: ${Object.keys(prices).join(", ")}.`,
  );
}
