// The numbers behind the AI calls: when to doubt an answer, when to give up, and what a call costs.
import type { ModelPrice } from "../lib/costTracker.js";

/**
 * An image the model is less sure about than this is flagged, and never suggested.
 * This is a starting point. Piece 8 tunes it on the labelled posts.
 */
export const CONFIDENCE_THRESHOLD = 0.7;

/** How many answers we ask for before giving up on an image, when they keep failing the checks. */
export const MAX_TAGGING_ATTEMPTS = 3;

/** Paid prices from https://ai.google.dev/gemini-api/docs/pricing, checked on 2026-12-22. */
const VISION_PRICES: Record<string, ModelPrice> = {
  "gemini-3.5-flash-lite": { inputPerMillion: 0.3, outputPerMillion: 2.5 },
  "gemini-3.1-flash-lite": { inputPerMillion: 0.25, outputPerMillion: 1.5 },
};

export class UnknownModelPriceError extends Error {
  override name = "UnknownModelPriceError";
}

/** Fails for a model without a price, because its calls would look free in the cost log. */
export function visionPriceOf(model: string): ModelPrice {
  const price = VISION_PRICES[model];
  if (price) return price;
  throw new UnknownModelPriceError(
    `There is no price for the model "${model}". Add it to src/config/ai.ts, or set GEMINI_VISION_MODEL ` +
      `to one of: ${Object.keys(VISION_PRICES).join(", ")}.`,
  );
}
