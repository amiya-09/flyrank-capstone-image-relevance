// Works out what an AI call would cost at paid prices.
import type { TokenUsage } from "./aiClient.js";

export interface ModelPrice {
  /** US dollars for one million tokens. */
  inputPerMillion: number;
  outputPerMillion: number;
}

/** A call that reported no tokens counts as 0: there is nothing to multiply. */
export function estimateCostUsd(price: ModelPrice, usage: TokenUsage | undefined): number {
  if (!usage) return 0;
  return (
    (usage.inputTokens * price.inputPerMillion + usage.outputTokens * price.outputPerMillion) / 1_000_000
  );
}
