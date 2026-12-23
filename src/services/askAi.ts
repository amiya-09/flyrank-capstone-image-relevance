// The one way this app asks an AI something: call it, check the answer, and log what it cost.
// It asks again after a bad answer, and waits first when the provider is busy.
import { AiProviderError, type TokenUsage } from "../lib/aiClient.js";
import { estimateCostUsd, type ModelPrice } from "../lib/costTracker.js";
import { createBackoff } from "../lib/retry.js";
import type { AiCallRepository, NewAiCall } from "../repositories/aiCallRepository.js";

/** What to do when the provider is busy. */
export interface BusyRetry {
  waitsMs: readonly number[];
  sleep: (ms: number) => Promise<void>;
  onWait: (reason: string, waitMs: number) => void;
}

export type Checked<Value> = { ok: true; value: Value } | { ok: false; problem: string };

export type AiAnswer<Value> =
  | { outcome: "answered"; value: Value }
  | { outcome: "no-valid-answer"; reason: string }
  | { outcome: "provider-error"; reason: string; isTemporary: boolean };

interface Question<Reply, Value> {
  /** Makes exactly one call. */
  call: () => Promise<Reply>;
  /** Nothing uses the reply before it has passed this. */
  check: (reply: Reply) => Checked<Value>;
  /** What the cost log says about every call. */
  log: Pick<NewAiCall, "kind" | "model" | "imageId" | "postId">;
  price: ModelPrice;
  aiCalls: Pick<AiCallRepository, "record">;
  /** How many answers may break the rules before we give up. */
  maxAttempts: number;
  /** Without this, a busy provider is reported at once. */
  retry?: BusyRetry | undefined;
}

export async function askAi<Reply extends { usage?: TokenUsage }, Value>({
  call,
  check,
  log,
  price,
  aiCalls,
  maxAttempts,
  retry,
}: Question<Reply, Value>): Promise<AiAnswer<Value>> {
  const backoff = createBackoff(retry?.waitsMs ?? []);
  let badAnswers = 0;
  for (let attempt = 1; ; attempt++) {
    let reply: Reply;
    try {
      reply = await call();
    } catch (error) {
      if (!(error instanceof AiProviderError)) throw error;
      const { message: reason, isTemporary, retryAfterMs } = error;
      await aiCalls.record({ ...log, attempt, status: "ERROR", estimatedCostUsd: 0, errorMessage: reason });

      const waitMs = isTemporary ? backoff.nextWait(retryAfterMs) : undefined;
      if (!retry || waitMs === undefined) return { outcome: "provider-error", reason, isTemporary };
      retry.onWait(reason, waitMs);
      await retry.sleep(waitMs);
      continue;
    }

    const checked = check(reply);
    // Saved before anything is done with the answer. If saving the answer fails, the call was still made.
    await aiCalls.record({
      ...log,
      attempt,
      status: checked.ok ? "SUCCEEDED" : "INVALID_OUTPUT",
      usage: reply.usage,
      estimatedCostUsd: estimateCostUsd(price, reply.usage),
      errorMessage: checked.ok ? undefined : checked.problem,
    });
    if (checked.ok) return { outcome: "answered", value: checked.value };

    badAnswers++;
    if (badAnswers === maxAttempts) {
      const reason = `No valid answer in ${maxAttempts} attempts. Last problem: ${checked.problem}`;
      return { outcome: "no-valid-answer", reason };
    }
  }
}
