// Tags every waiting photo, one at a time. tagging.ts knows how to tag one photo. This file decides
// which photos, how fast, when to wait and when to stop.
import type { VisionModel } from "../lib/aiClient.js";
import type { ModelPrice } from "../lib/costTracker.js";
import { createPacer, type Sleep } from "../lib/retry.js";
import type { AiCallRepository } from "../repositories/aiCallRepository.js";
import type { ImageRepository, LibraryCounts } from "../repositories/imageRepository.js";
import type { JobRunRepository } from "../repositories/jobRunRepository.js";
import { createTaggingService, type TaggingResult } from "./tagging.js";

interface PhotoPosition {
  /** Counts from 1. */
  position: number;
  total: number;
  imagePath: string;
}

export type BatchEvent =
  | (PhotoPosition & { type: "retrying"; reason: string; waitMs: number })
  | (PhotoPosition & { type: "finished"; result: TaggingResult });

export interface BatchReport {
  /** FAILED means the run stopped early. A photo that failed does not make the run fail. */
  status: "COMPLETED" | "STOPPED_BY_BUDGET" | "FAILED";
  stopReason?: string;
  /** How many photos were waiting when the run started. */
  total: number;
  succeeded: number;
  /** How many of the succeeded ones are flagged. */
  flagged: number;
  failed: number;
  /** Photos of this run that still have no tags, and will be picked up by the next one. */
  stillWaiting: number;
  spentUsd: number;
  /** The whole library after the run, not only the photos of this run. */
  library: LibraryCounts;
}

export interface TaggingBatch {
  run(options?: { signal?: AbortSignal; onEvent?: (event: BatchEvent) => void }): Promise<BatchReport>;
}

interface TaggingBatchDependencies {
  vision: VisionModel;
  price: ModelPrice;
  images: ImageRepository;
  aiCalls: AiCallRepository;
  jobRuns: JobRunRepository;
  readImage: (imagePath: string) => Promise<Buffer>;
  confidenceThreshold: number;
  maxAttempts: number;
  /** How long to wait before each new try when the provider is busy. */
  retryWaitsMs: readonly number[];
  /** The least time between the start of two AI calls. */
  gapMs: number;
  /** After this many photos in a row without an answer, the provider is down and the run stops. */
  maxUnansweredInARow: number;
  budgetUsd: number;
  sleep: Sleep;
}

/** Thrown instead of making a call that the budget does not allow. */
class BudgetReachedError extends Error {
  override name = "BudgetReachedError";
}

type Ending = Pick<BatchReport, "status" | "stopReason">;

export function createTaggingBatch(deps: TaggingBatchDependencies): TaggingBatch {
  const { vision, images, aiCalls, jobRuns, budgetUsd, maxUnansweredInARow, sleep } = deps;

  return {
    async run({ signal, onEvent = () => {} } = {}) {
      await jobRuns.closeAbandoned("TAGGING");
      const paths = await images.findWaiting();
      const total = paths.length;
      const counts = { succeeded: 0, flagged: 0, failed: 0 };
      let takenByAnotherRun = 0;
      let spentUsd = 0;

      const report = async (ending: Ending): Promise<BatchReport> => ({
        ...ending,
        total,
        ...counts,
        stillWaiting: total - counts.succeeded - counts.failed - takenByAnotherRun,
        spentUsd,
        library: await images.countLibrary(),
      });
      if (total === 0) return report({ status: "COMPLETED" });

      const jobRunId = await jobRuns.start("TAGGING", total);
      const waitForTurn = createPacer({ gapMs: deps.gapMs, sleep });
      let current: PhotoPosition = { position: 0, total, imagePath: "" };

      const tagging = createTaggingService({
        ...deps,
        vision: {
          name: vision.name,
          async describeImage(request) {
            if (spentUsd >= budgetUsd) throw new BudgetReachedError(`The budget of $${budgetUsd} is used up`);
            await waitForTurn(signal);
            return vision.describeImage(request);
          },
        },
        aiCalls: {
          async record(call) {
            spentUsd += call.estimatedCostUsd;
            await aiCalls.record({ ...call, jobRunId });
          },
        },
        retry: {
          waitsMs: deps.retryWaitsMs,
          sleep: (ms) => sleep(ms, signal),
          onWait: (reason, waitMs) => onEvent({ type: "retrying", ...current, reason, waitMs }),
        },
      });

      async function tagAll(): Promise<Ending> {
        let unansweredInARow = 0;
        for (const [index, imagePath] of paths.entries()) {
          if (signal?.aborted) return { status: "FAILED", stopReason: "Stopped by hand" };

          current = { position: index + 1, total, imagePath };
          const result = await tagging.tagImage(imagePath);
          onEvent({ type: "finished", ...current, result });

          if (result.outcome === "provider-error") {
            if (!result.isTemporary) return { status: "FAILED", stopReason: result.reason };
            unansweredInARow++;
            if (unansweredInARow === maxUnansweredInARow) {
              const stopReason = `${unansweredInARow} photos in a row got no answer. Last problem: ${result.reason}`;
              return { status: "FAILED", stopReason };
            }
            continue;
          }
          unansweredInARow = 0;

          if (result.outcome === "tagged") {
            counts.succeeded++;
            if (result.isFlagged) counts.flagged++;
          }
          if (result.outcome === "failed") counts.failed++;
          if (result.outcome === "busy" || result.outcome === "already-tagged") takenByAnotherRun++;
          await jobRuns.saveProgress(jobRunId, { succeeded: counts.succeeded, failed: counts.failed });
        }
        return { status: "COMPLETED" };
      }

      let ending: Ending;
      try {
        ending = await tagAll();
      } catch (error) {
        // In all of these, tagImage has already put the photo back to waiting.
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
    },
  };
}
