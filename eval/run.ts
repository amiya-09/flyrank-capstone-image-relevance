// Prints the final score: `npm run eval`. It uses the 12 "test" posts, which had no part in choosing the
// limits, and the saved AI answers, so it asks no AI and needs no key or database.
// `npm run eval -- --database` scores what your own tagging run put in the database instead.
import { config as loadDotenv } from "dotenv";
import { CONFIDENCE_THRESHOLD } from "../src/config/ai.js";
import { InvalidEnvError, loadEnv } from "../src/config/env.js";
import { SIMILARITY_THRESHOLD } from "../src/config/matching.js";
import { createDatabase } from "../src/repositories/database.js";
import { createEmbeddingRepository } from "../src/repositories/embeddingRepository.js";
import { loadDataset } from "../src/services/dataset.js";
import { loadAnswerKey } from "./answerKey.js";
import { loadRecordings, readRecording } from "./recording.js";
import { mistakes, OUTCOME_COLUMNS, outcomeCells, percent, precisionLine, table } from "./report.js";
import {
  answerPosts,
  type LabelledPost,
  labelledPosts,
  NotReadyError,
  type RankedPost,
  rankPosts,
  scoreOf,
  scoreWithoutGuard,
} from "./scoring.js";

loadDotenv({ quiet: true });

const args = process.argv.slice(2);

if (args.some((arg) => arg !== "--database")) {
  console.error("Use `npm run eval`, or `npm run eval -- --database` to score your own database.");
  process.exitCode = 1;
} else {
  try {
    console.log(await scoreEverything(args.length > 0));
  } catch (error) {
    // These two already say what to fix. Anything else is unexpected, so show all of it.
    const isExplained = error instanceof InvalidEnvError || error instanceof NotReadyError;
    console.error(isExplained ? error.message : error);
    process.exitCode = 1;
  }
}

async function scoreEverything(useDatabase: boolean): Promise<string> {
  const limits = { similarity: SIMILARITY_THRESHOLD, confidence: CONFIDENCE_THRESHOLD };
  const dataset = await loadDataset("data");
  const posts = labelledPosts(await loadAnswerKey(), "test", dataset.posts);

  const ranked = useDatabase
    ? await rankFromDatabase(posts)
    : (
        await Promise.all(
          (await loadRecordings()).map((run) =>
            rankPosts(run.name, readRecording(run, dataset.posts, limits.confidence), posts),
          ),
        )
      ).flat();
  const answers = await answerPosts(ranked, limits);

  const score = scoreOf(answers);
  const withoutGuard = scoreWithoutGuard(ranked);
  const runs = [...new Set(answers.map(({ run }) => run))];
  const rows = runs.map((run) => [run, ...outcomeCells(scoreOf(answers.filter((answer) => answer.run === run)))]);
  const nothingFits = answers.filter(({ correctImages }) => correctImages.length === 0).length;

  return [
    `${posts.length} posts that were kept back, ${useDatabase ? "with the photos in the database" : `in ${runs.length} saved AI runs`}`,
    `Limits: similarity ${limits.similarity.toFixed(2)}, confidence ${limits.confidence.toFixed(2)}`,
    "",
    precisionLine(score),
    `Nothing fits: refused ${score.rightlyRefused} of ${nothingFits}`,
    `A right photo exists, but none was suggested: ${score.missed} of ${answers.length - nothingFits}`,
    `Without the guard: ${percent(withoutGuard.right, ranked.length)} (${withoutGuard.right} of ${ranked.length} closest photos were right)`,
    "",
    table(["run", ...OUTCOME_COLUMNS], runs.length > 1 ? [...rows, ["all", ...outcomeCells(score)]] : rows),
    ...mistakes(answers).map((mistake) => `\n${mistake}`),
  ].join("\n");
}

async function rankFromDatabase(posts: readonly LabelledPost[]): Promise<RankedPost[]> {
  const database = createDatabase(loadEnv(process.env).DATABASE_URL);
  try {
    return await rankPosts("database", createEmbeddingRepository(database.prisma), posts);
  } catch (error) {
    if (!(error instanceof NotReadyError)) throw error;
    throw new NotReadyError(`${error.message}.\nRun "npm run db:seed", "npm run tag:all" and "npm run embed" first.`);
  } finally {
    await database.close();
  }
}
