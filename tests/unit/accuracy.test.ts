// How good are the answers? This scores the real guard, limits and word lists on the saved AI answers, so it
// asks no AI and gives the same result every time. It fails when a change makes the answers worse.
import { readFile } from "node:fs/promises";
import { beforeAll, expect, test } from "vitest";
import { type AnswerKey, loadAnswerKey } from "../../eval/answerKey.js";
import { loadRecordings, readRecording, type Recording } from "../../eval/recording.js";
import { precisionLine } from "../../eval/report.js";
import { type Answer, answerPosts, labelledPosts, rankPosts, scoreOf } from "../../eval/scoring.js";
import { CONFIDENCE_THRESHOLD } from "../../src/config/ai.js";
import { SIMILARITY_THRESHOLD } from "../../src/config/matching.js";
import { type Dataset, loadDataset } from "../../src/services/dataset.js";

let key: AnswerKey;
let dataset: Dataset;
let recordings: Recording[];

beforeAll(async () => {
  [key, dataset, recordings] = await Promise.all([loadAnswerKey(), loadDataset("data"), loadRecordings()]);
});

async function answers(split: "tune" | "test"): Promise<Answer[]> {
  const posts = labelledPosts(key, split, dataset.posts);
  const ranked = await Promise.all(
    recordings.map((run) => rankPosts(run.name, readRecording(run, dataset.posts, CONFIDENCE_THRESHOLD), posts)),
  );
  return answerPosts(ranked.flat(), { similarity: SIMILARITY_THRESHOLD, confidence: CONFIDENCE_THRESHOLD });
}

test("there are three AI runs, and each has every photo and every post", () => {
  expect(recordings.map(({ name }) => name)).toEqual(["run-1", "run-2", "run-3"]);
  for (const { name, photos, posts } of recordings) {
    expect(photos.map(({ file }) => file), name).toEqual(dataset.images.map(({ file }) => file));
    expect(posts.map(({ slug }) => slug), name).toEqual(dataset.posts.map(({ slug }) => slug));
  }
});

// If a change makes the score better, raise these numbers and the one in the README.
test("the final score is not worse than it was: 25 right, 2 wrong, 9 rightly refused, none missed", async () => {
  const score = scoreOf(await answers("test"));
  expect(score.right).toBeGreaterThanOrEqual(25);
  expect(score.wrong).toBeLessThanOrEqual(2);
  expect(score.rightlyRefused).toBe(9);
  expect(score.missed).toBe(0);
});

test("the README shows the number that `npm run eval` prints", async () => {
  const shown = (await readFile("README.md", "utf8")).match(/Top-1 precision: \d[^)]*\)/g);
  expect(new Set(shown)).toEqual(new Set([precisionLine(scoreOf(await answers("test")))]));
});

test("the score I say out loud in DEMO.md is the real one", async () => {
  const { right, wrong } = scoreOf(await answers("test"));
  const said = `${Math.round((100 * right) / (right + wrong))}%: ${right} of ${right + wrong} first suggestions were right`;
  expect((await readFile("DEMO.md", "utf8")).replace(/\n> /g, " ")).toContain(said);
});

test("a post about red foxes never gets a photo of another animal", async () => {
  const slugs = ["how-red-foxes-hunt-in-winter", "foxes-in-the-city", "vulpes-vulpes-species-profile"];
  const foxPosts = [...(await answers("tune")), ...(await answers("test"))].filter(({ post }) => slugs.includes(post));
  expect(foxPosts).toHaveLength(slugs.length * recordings.length);
  for (const { run, post, given } of foxPosts) expect(given, `${run}, ${post}`).toContain("(red fox)");
});
