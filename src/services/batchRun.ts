// Runs a list of AI work, one item at a time: how fast, when to wait and when to stop. It is shared by
// the tagging job and the embedding job. What happens to one item is up to them.
import { createPacer, type Sleep } from "../lib/retry.js";
import type { AiCallRepository } from "../repositories/aiCallRepository.js";
import type { JobRunRepository } from "../repositories/jobRunRepository.js";
import type { BusyRetry } from "./askAi.js";

/** What the run needs to know about an item once it is finished. */
export type ItemOutcome =
  | { outcome: "succeeded" }
  | { outcome: "failed" }
  /** Another run did it, or it is gone. */
  | { outcome: "skipped" }
  /** The provider is down or refused us. The item is not at fault, so the next run picks it up. */
  | { outcome: "provider-error"; reason: string; isTemporary: boolean };

/** What an item's AI calls must go through, so that the run can pace, count and stop them. */
export interface RunTools {
  /** Call this right before every AI call. It waits for its turn, and throws when the budget is used up. */
  beforeCall(): Promise<void>;
  aiCalls: Pick<AiCallRepository, "record">;
  retry: BusyRetry;
}

export interface RunLimits {
  /** How long to wait before each new try when the provider is busy. */
  retryWaitsMs: readonly number[];
  /** The least time between the start of two AI calls. */
  gapMs: number;
  /** After this many items in a row without an answer, the provider is down and the run stops. */
  maxUnansweredInARow: number;
  budgetUsd: number;
}

export interface RunReport {
  /** FAILED means the run stopped early. An item that failed does not make the run fail. */
  status: "COMPLETED" | "STOPPED_BY_BUDGET" | "FAILED";
  stopReason?: string;
  /** How many items were waiting when the run started. */
  total: number;
  succeeded: number;
  failed: number;
  /** Items of this run that are not done, and will be picked up by the next one. */
  stillWaiting: number;
  spentUsd: number;
}

interface Batch<Item> extends RunLimits {
  items: readonly Item[];
  /** What the items are called in a message, such as "photos". */
  itemsName: string;
  /** Saves the new run, and returns its id. Not called when there is nothing to do. */
  startRun: () => Promise<string>;
  jobRuns: Pick<JobRunRepository, "saveProgress" | "finish">;
  aiCalls: Pick<AiCallRepository, "record">;
  sleep: Sleep;
  signal?: AbortSignal | undefined;
  onRetry: (item: Item, position: number, reason: string, waitMs: number) => void;
  /** `position` counts from 1. */
  doItem: (item: Item, position: number, tools: RunTools) => Promise<ItemOutcome>;
}

/** Thrown instead of making a call that the budget does not allow. */
class BudgetReachedError extends Error {
  override name = "BudgetReachedError";
}

type Ending = Pick<RunReport, "status" | "stopReason">;

export async function runBatch<Item>(batch: Batch<Item>): Promise<RunReport> {
  const { items, jobRuns, sleep, signal, budgetUsd, maxUnansweredInARow } = batch;
  const total = items.length;
  let succeeded = 0;
  let failed = 0;
  let skipped = 0;
  let spentUsd = 0;

  const report = (ending: Ending): RunReport => ({
    ...ending,
    total,
    succeeded,
    failed,
    stillWaiting: total - succeeded - failed - skipped,
    spentUsd,
  });
  if (total === 0) return report({ status: "COMPLETED" });

  const jobRunId = await batch.startRun();
  const waitForTurn = createPacer({ gapMs: batch.gapMs, sleep });

  const toolsFor = (item: Item, position: number): RunTools => ({
    async beforeCall() {
      if (spentUsd >= budgetUsd) throw new BudgetReachedError(`The budget of $${budgetUsd} is used up`);
      await waitForTurn(signal);
    },
    aiCalls: {
      async record(call) {
        spentUsd += call.estimatedCostUsd;
        await batch.aiCalls.record({ ...call, jobRunId });
      },
    },
    retry: {
      waitsMs: batch.retryWaitsMs,
      sleep: (ms) => sleep(ms, signal),
      onWait: (reason, waitMs) => batch.onRetry(item, position, reason, waitMs),
    },
  });

  async function doAll(): Promise<Ending> {
    let unansweredInARow = 0;
    for (const [index, item] of items.entries()) {
      if (signal?.aborted) return { status: "FAILED", stopReason: "Stopped by hand" };

      const position = index + 1;
      const result = await batch.doItem(item, position, toolsFor(item, position));

      if (result.outcome === "provider-error") {
        if (!result.isTemporary) return { status: "FAILED", stopReason: result.reason };
        unansweredInARow++;
        if (unansweredInARow === maxUnansweredInARow) {
          const stopReason = `${unansweredInARow} ${batch.itemsName} in a row got no answer. Last problem: ${result.reason}`;
          return { status: "FAILED", stopReason };
        }
        continue;
      }
      unansweredInARow = 0;

      if (result.outcome === "succeeded") succeeded++;
      if (result.outcome === "failed") failed++;
      if (result.outcome === "skipped") skipped++;
      await jobRuns.saveProgress(jobRunId, { succeeded, failed });
    }
    return { status: "COMPLETED" };
  }

  let ending: Ending;
  try {
    ending = await doAll();
  } catch (error) {
    // The item that was being worked on is not counted, so it shows up as still waiting.
    if (error instanceof BudgetReachedError) {
      ending = { status: "STOPPED_BY_BUDGET", stopReason: error.message };
    } else if (signal?.aborted && error instanceof Error && error.name === "AbortError") {
      ending = { status: "FAILED", stopReason: "Stopped by hand" };
    } else {
      // Try to close the run. If the database is what broke, the next run closes it.
      const stopReason = `Unexpected error: ${error instanceof Error ? error.message : String(error)}`;
      await jobRuns.finish(jobRunId, "FAILED", stopReason).catch(() => {});
      throw error;
    }
  }
  await jobRuns.finish(jobRunId, ending.status, ending.stopReason);
  return report(ending);
}
