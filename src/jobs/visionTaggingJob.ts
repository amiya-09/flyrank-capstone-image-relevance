// The batch job. Tags every photo that is waiting, and shows its progress: `npm run tag:all`.
// Press Ctrl+C to stop it. It finishes the photo it is on, and the next run continues from there.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { config as loadDotenv } from "dotenv";
import {
  AI_CALL_GAP_MS,
  CONFIDENCE_THRESHOLD,
  MAX_TAGGING_ATTEMPTS,
  MAX_UNANSWERED_IN_A_ROW,
  RETRY_WAITS_MS,
  UnknownModelPriceError,
  visionPriceOf,
} from "../config/ai.js";
import { InvalidEnvError, loadAiEnv, loadEnv } from "../config/env.js";
import { createGeminiVision } from "../lib/gemini.js";
import { createAiCallRepository } from "../repositories/aiCallRepository.js";
import { createDatabase } from "../repositories/database.js";
import { createImageRepository } from "../repositories/imageRepository.js";
import { createJobRunRepository } from "../repositories/jobRunRepository.js";
import type { TaggingResult } from "../services/tagging.js";
import { type BatchEvent, type BatchReport, createTaggingBatch } from "../services/taggingBatch.js";

loadDotenv({ quiet: true });

const stop = new AbortController();
// Only the first Ctrl+C is handled here. A second one ends the program at once, as usual.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    console.error("Stopping after this photo...");
    stop.abort();
  });
}

try {
  const report = await tagAllPhotos();
  console.log(summary(report));
  const problem = whatWentWrong(report);
  if (problem) {
    console.error(problem);
    process.exitCode = 1;
  }
} catch (error) {
  // These two already say what to fix. Anything else is unexpected, so show all of it.
  const isExplained = error instanceof InvalidEnvError || error instanceof UnknownModelPriceError;
  console.error(isExplained ? error.message : error);
  process.exitCode = 1;
}

async function tagAllPhotos(): Promise<BatchReport> {
  const env = loadEnv(process.env);
  const ai = loadAiEnv(process.env);
  const price = visionPriceOf(ai.GEMINI_VISION_MODEL);

  const database = createDatabase(env.DATABASE_URL);
  try {
    const batch = createTaggingBatch({
      vision: createGeminiVision({ apiKey: ai.GEMINI_API_KEY, model: ai.GEMINI_VISION_MODEL }),
      price,
      images: createImageRepository(database.prisma),
      aiCalls: createAiCallRepository(database.prisma),
      jobRuns: createJobRunRepository(database.prisma),
      readImage: (file) => readFile(file),
      confidenceThreshold: CONFIDENCE_THRESHOLD,
      maxAttempts: MAX_TAGGING_ATTEMPTS,
      retryWaitsMs: RETRY_WAITS_MS,
      gapMs: AI_CALL_GAP_MS,
      maxUnansweredInARow: MAX_UNANSWERED_IN_A_ROW,
      budgetUsd: ai.AI_BUDGET_USD,
      sleep: (ms, signal) => wait(ms, undefined, { signal }),
    });
    return await batch.run({ signal: stop.signal, onEvent: (event) => console.log(progressLine(event)) });
  } finally {
    await database.close();
  }
}

function progressLine(event: BatchEvent): string {
  const place = `${String(event.position).padStart(String(event.total).length)}/${event.total}`;
  const text =
    event.type === "retrying"
      ? `${event.reason} Trying again in ${Math.ceil(event.waitMs / 1000)} s`
      : outcomeText(event.result);
  return `${place}  ${path.basename(event.imagePath)}  ${text}`;
}

function outcomeText(result: TaggingResult): string {
  switch (result.outcome) {
    case "tagged":
      return `${result.tags.subject}  ${result.tags.confidence.toFixed(2)}${result.isFlagged ? "  FLAGGED" : ""}`;
    case "failed":
      return `FAILED. ${result.reason}`;
    case "provider-error":
      return `no answer, still waiting. ${result.reason}`;
    case "busy":
    case "already-tagged":
      return "skipped, another run took this one";
    case "unknown-image":
      return "skipped, it is no longer in the database";
  }
}

function summary({ total, succeeded, flagged, failed, stillWaiting, spentUsd, library }: BatchReport): string {
  const thisRun =
    total === 0
      ? "No photos are waiting, so the AI was not asked anything."
      : `This run: ${succeeded} tagged (${flagged} flagged), ${failed} failed, ${stillWaiting} still waiting. ` +
        `It would cost $${spentUsd.toFixed(4)} at paid prices.`;
  return (
    `\n${thisRun}\nThe library: ${library.tagged} tagged (${library.flagged} flagged), ` +
    `${library.failed} failed, ${library.waiting} waiting.`
  );
}

/** What a person should know or do, or undefined when all went well. */
function whatWentWrong({ status, stopReason, failed, stillWaiting }: BatchReport): string | undefined {
  const problems: string[] = [];
  if (status !== "COMPLETED") problems.push(`The run stopped early: ${stopReason}`);
  if (stillWaiting > 0) problems.push("Run it again to continue with the photos that are waiting.");
  if (failed > 0) problems.push('Failed photos are not retried. Try one again with "npm run tag -- <photo>".');
  return problems.length > 0 ? `PROBLEM\n  ${problems.join("\n  ")}` : undefined;
}
