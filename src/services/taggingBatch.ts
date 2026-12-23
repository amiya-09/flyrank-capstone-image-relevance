// Tags every waiting photo. tagging.ts knows how to tag one photo, and batchRun.ts decides how fast, when
// to wait and when to stop.
import type { VisionModel } from "../lib/aiClient.js";
import type { ModelPrice } from "../lib/costTracker.js";
import type { Sleep } from "../lib/retry.js";
import type { AiCallRepository } from "../repositories/aiCallRepository.js";
import type { ImageRepository, LibraryCounts } from "../repositories/imageRepository.js";
import type { JobRunRepository } from "../repositories/jobRunRepository.js";
import { type ItemOutcome, type RunLimits, type RunReport, runBatch } from "./batchRun.js";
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

export interface BatchReport extends RunReport {
  /** How many of the succeeded ones are flagged. */
  flagged: number;
  /** The whole library after the run, not only the photos of this run. */
  library: LibraryCounts;
}

export interface TaggingBatch {
  run(options?: { signal?: AbortSignal; onEvent?: (event: BatchEvent) => void }): Promise<BatchReport>;
}

interface TaggingBatchDependencies extends RunLimits {
  vision: VisionModel;
  price: ModelPrice;
  images: ImageRepository;
  aiCalls: Pick<AiCallRepository, "record">;
  jobRuns: JobRunRepository;
  readImage: (imagePath: string) => Promise<Buffer>;
  confidenceThreshold: number;
  maxAttempts: number;
  sleep: Sleep;
}

export function createTaggingBatch(deps: TaggingBatchDependencies): TaggingBatch {
  const { vision, images, jobRuns } = deps;

  return {
    async run({ signal, onEvent = () => {} } = {}) {
      await jobRuns.closeAbandoned("TAGGING");
      const paths = await images.findWaiting();
      const total = paths.length;
      let flagged = 0;

      const report = await runBatch({
        ...deps,
        items: paths,
        itemsName: "photos",
        startRun: () => jobRuns.start("TAGGING", total),
        signal,
        onRetry: (imagePath, position, reason, waitMs) =>
          onEvent({ type: "retrying", position, total, imagePath, reason, waitMs }),
        async doItem(imagePath, position, { beforeCall, aiCalls, retry }) {
          const tagging = createTaggingService({
            ...deps,
            vision: {
              name: vision.name,
              async describeImage(request) {
                await beforeCall();
                return vision.describeImage(request);
              },
            },
            aiCalls,
            retry,
          });
          const result = await tagging.tagImage(imagePath);
          onEvent({ type: "finished", position, total, imagePath, result });
          if (result.outcome === "tagged" && result.isFlagged) flagged++;
          return toItemOutcome(result);
        },
      });
      return { ...report, flagged, library: await images.countLibrary() };
    },
  };
}

function toItemOutcome(result: TaggingResult): ItemOutcome {
  switch (result.outcome) {
    case "tagged":
      return { outcome: "succeeded" };
    case "failed":
      return { outcome: "failed" };
    case "provider-error":
      return result;
    case "busy":
    case "already-tagged":
    case "unknown-image":
      return { outcome: "skipped" };
  }
}
