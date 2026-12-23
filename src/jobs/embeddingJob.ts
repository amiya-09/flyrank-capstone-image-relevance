// Makes the embeddings of the photos and posts that need one, and shows its progress: `npm run embed`.
// Press Ctrl+C to stop it. It finishes the text it is on, and the next run continues from there.
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { config as loadDotenv } from "dotenv";
import {
  AI_CALL_GAP_MS,
  embeddingPriceOf,
  MAX_EMBEDDING_ATTEMPTS,
  MAX_UNANSWERED_IN_A_ROW,
  RETRY_WAITS_MS,
  UnknownModelPriceError,
} from "../config/ai.js";
import { InvalidEnvError, loadAiEnv, loadEnv } from "../config/env.js";
import { createGeminiEmbeddings } from "../lib/gemini.js";
import { createAiCallRepository } from "../repositories/aiCallRepository.js";
import { createDatabase } from "../repositories/database.js";
import { createEmbeddingRepository } from "../repositories/embeddingRepository.js";
import { createJobRunRepository } from "../repositories/jobRunRepository.js";
import {
  AnotherRunError,
  createEmbeddingBatch,
  type EmbeddingEvent,
  type EmbeddingReport,
} from "../services/embeddingBatch.js";

loadDotenv({ quiet: true });

const stop = new AbortController();
// Only the first Ctrl+C is handled here. A second one ends the program at once, as usual.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    console.error("Stopping after this text...");
    stop.abort();
  });
}

try {
  const report = await embedEverything();
  console.log(summary(report));
  const problem = whatWentWrong(report);
  if (problem) {
    console.error(problem);
    process.exitCode = 1;
  }
} catch (error) {
  // These three already say what to fix. Anything else is unexpected, so show all of it.
  const isExplained =
    error instanceof InvalidEnvError ||
    error instanceof UnknownModelPriceError ||
    error instanceof AnotherRunError;
  console.error(isExplained ? error.message : error);
  process.exitCode = 1;
}

async function embedEverything(): Promise<EmbeddingReport> {
  const env = loadEnv(process.env);
  const ai = loadAiEnv(process.env);
  const price = embeddingPriceOf(ai.GEMINI_EMBEDDING_MODEL);

  const database = createDatabase(env.DATABASE_URL);
  try {
    const batch = createEmbeddingBatch({
      model: createGeminiEmbeddings({ apiKey: ai.GEMINI_API_KEY, model: ai.GEMINI_EMBEDDING_MODEL }),
      price,
      embeddings: createEmbeddingRepository(database.prisma),
      aiCalls: createAiCallRepository(database.prisma),
      jobRuns: createJobRunRepository(database.prisma),
      maxAttempts: MAX_EMBEDDING_ATTEMPTS,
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

function progressLine(event: EmbeddingEvent): string {
  const place = `${String(event.position).padStart(String(event.total).length)}/${event.total}`;
  const name = event.kind === "photo" ? path.basename(event.name) : `post "${event.name}"`;
  const text =
    event.type === "retrying"
      ? `${event.reason} Trying again in ${Math.ceil(event.waitMs / 1000)} s`
      : outcomeText(event);
  return `${place}  ${name}  ${text}`;
}

function outcomeText({ result, reason }: Extract<EmbeddingEvent, { type: "finished" }>): string {
  switch (result.outcome) {
    case "succeeded":
      return "embedded";
    case "failed":
      return `FAILED. ${reason}`;
    case "provider-error":
      return `no answer, still waiting. ${result.reason}`;
    case "skipped":
      return "skipped, another run already did this one";
  }
}

function summary(report: EmbeddingReport): string {
  const { total, succeeded, failed, stillWaiting, spentUsd, alreadyDone, untaggedPhotos } = report;
  const thisRun =
    total === 0
      ? "Nothing to embed, so the AI was not asked anything."
      : `This run: ${succeeded} embedded, ${failed} failed, ${stillWaiting} still waiting. ` +
        `It would cost $${spentUsd.toFixed(6)} at paid prices.`;
  const lines = [`\n${thisRun}`, `${alreadyDone} were already up to date.`];
  if (untaggedPhotos > 0) {
    lines.push(`${untaggedPhotos} photos have no tags, so there is nothing to embed for them. Run "npm run tag:all" first.`);
  }
  return lines.join("\n");
}

/** What a person should know or do, or undefined when all went well. */
function whatWentWrong({ status, stopReason, failed, stillWaiting }: EmbeddingReport): string | undefined {
  const problems: string[] = [];
  if (status !== "COMPLETED") problems.push(`The run stopped early: ${stopReason}`);
  if (stillWaiting + failed > 0) problems.push("Run it again to try the ones that are left.");
  return problems.length > 0 ? `PROBLEM\n  ${problems.join("\n  ")}` : undefined;
}
