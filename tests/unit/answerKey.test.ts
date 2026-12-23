import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { loadAnswerKey } from "../../eval/answerKey.js";
import { loadDataset } from "../../src/services/dataset.js";

const key = await loadAnswerKey();
const { images, posts } = await loadDataset("data");
const imageFiles = images.map(({ file }) => file);

describe("the answer key", () => {
  test("answers every post exactly once", () => {
    expect(key.map((entry) => entry.post).sort()).toEqual(posts.map((post) => post.slug).sort());
  });

  test("only names photos that exist, each once per post", () => {
    for (const { post, correctImages } of key) {
      expect(imageFiles, post).toEqual(expect.arrayContaining(correctImages));
      expect(new Set(correctImages).size, post).toBe(correctImages.length);
    }
  });

  test.each(["tune", "test"] as const)(
    "the %s half has 12 posts, some with a right photo and some where nothing fits",
    (split) => {
      const half = key.filter((entry) => entry.split === split);
      expect(half).toHaveLength(12);
      expect(half.some((entry) => entry.correctImages.length > 0)).toBe(true);
      expect(half.some((entry) => entry.correctImages.length === 0)).toBe(true);
    },
  );
});

describe("the app cannot see the answers", () => {
  test("nothing in src/ mentions the eval folder or the answer key", async () => {
    const files = await readdir("src", { recursive: true });
    for (const file of files.filter((name) => name.endsWith(".ts"))) {
      expect(await readFile(path.join("src", file), "utf8"), file).not.toMatch(/eval\/|answer-?key/i);
    }
  });

  test("the Docker image leaves out the eval folder", async () => {
    expect((await readFile(".dockerignore", "utf8")).split("\n")).toContain("eval");
  });
});
