// Finds the limits for the guard: `npm run eval:tune`. It only looks at the 12 "tune" posts, and it only
// prints what it found. A person puts the numbers in src/config/.
import { CONFIDENCE_THRESHOLD } from "../src/config/ai.js";
import { SIMILARITY_THRESHOLD } from "../src/config/matching.js";
import { loadDataset } from "../src/services/dataset.js";
import { loadAnswerKey } from "./answerKey.js";
import { loadRecordings, readRecording } from "./recording.js";
import { mistakes, OUTCOME_COLUMNS, outcomeCells, precisionLine, table } from "./report.js";
import { answerPosts, labelledPosts, rankPosts, scoreOf } from "./scoring.js";
import { chooseLimits, CONFIDENCE_LIMITS, SIMILARITY_LIMITS, type Tried } from "./tuning.js";

const current = { similarity: SIMILARITY_THRESHOLD, confidence: CONFIDENCE_THRESHOLD };
const { posts } = await loadDataset("data");
const tunePosts = labelledPosts(await loadAnswerKey(), "tune", posts);
const recordings = await loadRecordings();

const rankAll = async (confidence: number) =>
  (await Promise.all(recordings.map((run) => rankPosts(run.name, readRecording(run, posts, confidence), tunePosts)))).flat();

const tried: Tried[] = [];
for (const confidence of CONFIDENCE_LIMITS) {
  const ranked = await rankAll(confidence);
  for (const similarity of SIMILARITY_LIMITS) {
    const limits = { similarity, confidence };
    tried.push({ limits, score: scoreOf(await answerPosts(ranked, limits)) });
  }
}
const chosen = chooseLimits(tried, current);
const answers = await answerPosts(await rankAll(chosen.confidence), chosen);

console.log(`${tunePosts.length} tuning posts in ${recordings.length} AI runs, ${tried.length} pairs of limits tried.\n`);
console.log(`Similarity limit, with confidence at ${chosen.confidence.toFixed(2)}`);
console.log(showRanges("similarity", tried.filter(({ limits }) => limits.confidence === chosen.confidence)));
console.log(`\nConfidence limit, with similarity at ${chosen.similarity.toFixed(2)}`);
console.log(showRanges("confidence", tried.filter(({ limits }) => limits.similarity === chosen.similarity)));

const show = ({ similarity, confidence }: typeof current) =>
  `similarity ${similarity.toFixed(2)}, confidence ${confidence.toFixed(2)}`;
console.log(`\nCurrent limits: ${show(current)}`);
console.log(`Best limits:    ${show(chosen)}`);
console.log(`\nWith the best limits, on the tuning posts:\n${precisionLine(scoreOf(answers))}`);
console.log(["", ...mistakes(answers)].join("\n"));

/** One row for each range of limits that gives the same score. */
function showRanges(limit: "similarity" | "confidence", results: readonly Tried[]): string {
  const ranges: { from: number; to: number; cells: number[] }[] = [];
  for (const { limits, score } of results) {
    const cells = [...outcomeCells(score), score.points];
    const last = ranges.at(-1);
    if (last && last.cells.join() === cells.join()) last.to = limits[limit];
    else ranges.push({ from: limits[limit], to: limits[limit], cells });
  }
  return table(
    ["limit", ...OUTCOME_COLUMNS, "points"],
    ranges.map(({ from, to, cells }) => [
      from === to ? from.toFixed(2) : `${from.toFixed(2)} to ${to.toFixed(2)}`,
      ...cells,
    ]),
  );
}
