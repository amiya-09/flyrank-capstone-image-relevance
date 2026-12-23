import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { loadDataset } from "../../src/services/dataset.js";
import { fingerprint, photoInput, postInput } from "../../src/services/embeddingText.js";
import { InvalidSavedAnswersError, loadSavedAnswers } from "../../src/services/savedAnswers.js";

const FILE = "data/saved-answers.json";

test("the saved answers cover every photo and post, and were made from the texts as they are now", async () => {
  const [{ images, posts }, answers] = await Promise.all([loadDataset("data"), loadSavedAnswers(FILE)]);
  expect(answers.photos.map(({ file }) => file)).toEqual(images.map(({ file }) => file));
  for (const photo of answers.photos) expect(photo.sourceHash, photo.file).toBe(fingerprint(photoInput(photo)));
  expect(answers.posts.map(({ slug, sourceHash }) => [slug, sourceHash])).toEqual(
    posts.map((post) => [post.slug, fingerprint(postInput(post))]),
  );
});

test("a file with an answer that breaks the rules is refused, and the problem is named", async () => {
  const file = path.join(await mkdtemp(path.join(tmpdir(), "answers-")), "answers.json");
  const json = JSON.parse(await readFile(FILE, "utf8"));
  json.photos[3].confidence = 47;
  await writeFile(file, JSON.stringify(json));
  await expect(loadSavedAnswers(file)).rejects.toThrow(/photos\.3\.confidence/);

  await writeFile(file, "[{");
  await expect(loadSavedAnswers(file)).rejects.toBeInstanceOf(InvalidSavedAnswersError);
});

test("every photo and post that DEMO.md uses is in the demo data", async () => {
  const { images, posts } = await loadDataset("data");
  const demo = await readFile("DEMO.md", "utf8");
  const photosUsed = demo.match(/image-\d+\.jpg/g) ?? [];
  const postsUsed = [...demo.matchAll(/(?:demo rank|demo match|review) ([a-z]+(?:-[a-z]+)+)/g)].map(([, slug]) => slug);
  expect(photosUsed.length).toBeGreaterThan(0);
  expect(postsUsed.length).toBeGreaterThan(0);
  expect(images.map(({ file }) => file)).toEqual(expect.arrayContaining(photosUsed));
  expect(posts.map(({ slug }) => slug)).toEqual(expect.arrayContaining(postsUsed));
});

test("every id in the README and capstone.yaml is a real photo or post", async () => {
  const { images, posts } = await loadDataset("data");
  const known = new Set([...images, ...posts].map(({ id }) => id));
  for (const name of ["README.md", "capstone.yaml"]) {
    const ids = (await readFile(name, "utf8")).match(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g) ?? [];
    expect(ids.length, name).toBeGreaterThan(0);
    expect(ids.filter((id) => !known.has(id)), name).toEqual([]);
  }
});
