// The demo seed: the saved AI answers have to give a working demo without a key. This uses the real files in
// data/ and a real Postgres. It fails when the saved answers no longer fit the photos or the posts.
import { afterAll, beforeEach, expect, test } from "vitest";
import { CONFIDENCE_THRESHOLD } from "../../src/config/ai.js";
import { connectSuggestions } from "../../src/connectSuggestions.js";
import { createDatabase } from "../../src/repositories/database.js";
import { createEmbeddingRepository } from "../../src/repositories/embeddingRepository.js";
import { createImageRepository } from "../../src/repositories/imageRepository.js";
import { createPostRepository } from "../../src/repositories/postRepository.js";
import { loadDataset } from "../../src/services/dataset.js";
import { addSavedAnswers, loadSavedAnswers } from "../../src/services/savedAnswers.js";
import { seedDataset } from "../../src/services/seeding.js";
import { testDatabaseUrl } from "./testDatabase.js";

const IMAGE_FOLDER = "data/images";
const database = createDatabase(testDatabaseUrl);
const { prisma } = database;
const images = createImageRepository(prisma);
const dataset = await loadDataset("data");
const answers = await loadSavedAnswers("data/saved-answers.json");

const seed = () => seedDataset(dataset, IMAGE_FOLDER, { images, posts: createPostRepository(prisma) });
const addAnswers = () =>
  addSavedAnswers(answers, dataset, IMAGE_FOLDER, {
    images,
    embeddings: createEmbeddingRepository(prisma),
    confidenceThreshold: CONFIDENCE_THRESHOLD,
  });

const postId = (slug: string) => dataset.posts.find((post) => post.slug === slug)?.id ?? "";
const imageId = (file: string) => dataset.images.find((image) => image.file === file)?.id ?? "";

beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE "Image", "Post", "JobRun", "AiCall" CASCADE`;
  await seed();
});

afterAll(() => database.close());

test("fills in all tags and embeddings, and no AI call appears in the cost log", async () => {
  expect(await addAnswers()).toEqual({ photosTagged: 50, photosEmbedded: 50, postsEmbedded: 24 });
  expect(await images.countLibrary()).toMatchObject({ tagged: 50, failed: 0, waiting: 0 });
  expect(await prisma.aiCall.count()).toBe(0);
  expect(await prisma.jobRun.count()).toBe(0);
});

test("the demo works: the fox is first, the wolf is refused, and nothing fits the red panda post", async () => {
  await addAnswers();
  const suggestions = connectSuggestions(database);
  const foxPost = postId("how-red-foxes-hunt-in-winter");

  expect(await suggestions.suggestFor(foxPost)).toMatchObject({
    status: "SUGGESTED",
    suggestions: expect.arrayContaining([expect.objectContaining({ rank: 1, subject: "red fox" })]),
  });
  expect(await suggestions.checkPhoto(foxPost, imageId("image-029.jpg"))).toMatchObject({
    photo: { status: "REJECTED", reason: expect.stringMatching(/^Subject mismatch: expected red fox, detected .*wolf/) },
  });
  expect(await suggestions.suggestFor(postId("red-pandas-are-not-pandas"))).toMatchObject({
    status: "NO_MATCH",
    suggestions: [],
  });
});

test("a photo the AI was not sure about is flagged", async () => {
  await addAnswers();
  const unsure = answers.photos.filter(({ confidence }) => confidence < CONFIDENCE_THRESHOLD);
  expect(unsure.length).toBeGreaterThan(0);
  expect(await prisma.imageMetadata.count({ where: { isFlagged: true } })).toBe(unsure.length);
});

test("running it twice adds nothing the second time", async () => {
  await addAnswers();
  expect(await addAnswers()).toEqual({ photosTagged: 0, photosEmbedded: 0, postsEmbedded: 0 });
});

test("answers from a real AI run are kept, and get no embedding of other words", async () => {
  const id = imageId("image-029.jpg");
  const tags = { subject: "timber wolf", category: "animal", attributes: ["grey fur"], confidence: 0.9 } as const;
  await images.saveTags(id, { ...tags, attributes: ["grey fur"], caption: "My own run." }, false);

  expect(await addAnswers()).toEqual({ photosTagged: 49, photosEmbedded: 49, postsEmbedded: 24 });
  expect(await prisma.imageMetadata.findUnique({ where: { imageId: id } })).toMatchObject({ caption: "My own run." });
});

test("a post that was changed gets no embedding of the old text", async () => {
  await prisma.post.update({ where: { id: postId("fix-a-dripping-tap") }, data: { content: "Something else." } });
  expect(await addAnswers()).toMatchObject({ postsEmbedded: 23 });
});
