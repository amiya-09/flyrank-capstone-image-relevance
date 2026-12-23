// The eval itself, on a tiny library made by hand. If the scoring were wrong, the number in the README would
// mean nothing.
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { loadRecordings, readRecording, type Recording } from "../../eval/recording.js";
import { answerPosts, labelledPosts, NotReadyError, rankPosts, scoreOf, scoreWithoutGuard } from "../../eval/scoring.js";
import { packEmbedding } from "../../src/lib/packedEmbedding.js";
import type { DemoPost } from "../../src/schemas/dataset.schema.js";
import { fingerprint, photoInput, postInput } from "../../src/services/embeddingText.js";

const limits = { similarity: 0.6, confidence: 0.7 };

const post: DemoPost = {
  id: "3f0c4b43-55c9-4f6e-9d3a-0b8a4a1f0001",
  slug: "red-foxes",
  title: "The behavior of red foxes",
  content: "They listen for mice.",
  expectedSubject: "red fox",
};

/** A photo with exactly this similarity to the post, which points along [1, 0]. */
function photo(file: string, subject: string, similarity: number, confidence = 0.95): Recording["photos"][number] {
  const caption = `A ${subject}`;
  const sourceHash = fingerprint(photoInput({ subject, caption }));
  return { file, subject, caption, confidence, sourceHash, embedding: [similarity, Math.sqrt(1 - similarity ** 2)] };
}

function recording(...photos: Recording["photos"]): Recording {
  const posts = [{ slug: post.slug, sourceHash: fingerprint(postInput(post)), embedding: [1, 0] }];
  return { name: "run-1", recordedAt: "2026-12-23", embeddingModel: "fake-model/2", photos, posts };
}

async function rank(correctImages: string[], ...photos: Recording["photos"]) {
  const labelled = labelledPosts([{ post: post.slug, split: "tune", correctImages }], "tune", [post]);
  return rankPosts("run-1", readRecording(recording(...photos), [post], limits.confidence), labelled);
}

const wolf = photo("wolf.jpg", "gray wolf", 0.9);
const fox = photo("fox.jpg", "red fox", 0.8);
const otherFox = photo("other-fox.jpg", "red fox", 0.85);

describe("one post", () => {
  test.each([
    ["the first suggestion is in the answer key", "right", ["fox.jpg"], [fox]],
    ["a wolf is closest, but the guard refuses it and finds the fox", "right", ["fox.jpg"], [wolf, fox]],
    ["the first suggestion is not in the answer key, but the second is", "wrong", ["fox.jpg"], [otherFox, fox]],
    ["nothing fits, but a photo was suggested", "wrong", [], [fox]],
    ["nothing fits, and nothing was suggested", "rightlyRefused", [], [wolf]],
    ["there is a right photo, but it is not close enough", "missed", ["far.jpg"], [photo("far.jpg", "red fox", 0.5)]],
    ["there is a right photo, but the AI was not sure", "missed", ["dim.jpg"], [photo("dim.jpg", "red fox", 0.8, 0.4)]],
  ])("%s: %s", async (_case, outcome, correctImages, photos) => {
    const [answer] = await answerPosts(await rank(correctImages, ...photos), limits);
    expect(answer?.outcome).toBe(outcome);
  });
});

test("without the guard, the wolf would have been the answer", async () => {
  const ranked = await rank(["fox.jpg"], wolf, fox);
  expect(scoreWithoutGuard(ranked)).toMatchObject({ right: 0, wrong: 1 });
  expect(scoreOf(await answerPosts(ranked, limits))).toMatchObject({ right: 1, wrong: 0 });
});

test("a wrong photo costs more than a right one earns, and a missed one costs nothing", () => {
  expect(scoreOf([{ outcome: "right" }]).points).toBe(1);
  expect(scoreOf([{ outcome: "rightlyRefused" }]).points).toBe(1);
  expect(scoreOf([{ outcome: "missed" }]).points).toBe(0);
  expect(scoreOf([{ outcome: "right" }, { outcome: "wrong" }]).points).toBe(-1);
});

describe("a score that would mean nothing is not given", () => {
  test("when a post was changed after its embedding was made", async () => {
    const changed = { ...post, content: "Something else." };
    const labelled = labelledPosts([{ post: post.slug, split: "tune", correctImages: [] }], "tune", [changed]);
    const ranking = rankPosts("run-1", readRecording(recording(fox), [changed], 0.7), labelled);
    await expect(ranking).rejects.toThrow(NotReadyError);
  });

  test("when a photo has an old embedding", async () => {
    await expect(rank([], fox, { ...wolf, sourceHash: "old" })).rejects.toThrow("photos without an up-to-date embedding: 1");
  });
});

test("an embedding survives being packed into a file", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "recordings-"));
  const saved = { sourceHash: "abc", embedding: packEmbedding([0.25, -0.123456789]) };
  const file = { recordedAt: "2026-12-23", embeddingModel: "fake-model/2", photos: [], posts: [{ slug: "a", ...saved }] };
  await writeFile(path.join(folder, "run-1.json"), JSON.stringify(file));

  const [loaded] = await loadRecordings(folder);
  expect(loaded?.name).toBe("run-1");
  expect(loaded?.posts[0]?.embedding[0]).toBe(0.25);
  expect(loaded?.posts[0]?.embedding[1]).toBeCloseTo(-0.123456789, 8);
});
