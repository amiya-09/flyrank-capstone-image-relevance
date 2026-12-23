// Ranking the photos for a post, on a real Postgres. The embeddings are small and made by hand, so it is
// easy to see which photo should win. No AI is involved, because the ranking never asks one.
import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { createDatabase } from "../../src/repositories/database.js";
import { createEmbeddingRepository } from "../../src/repositories/embeddingRepository.js";
import { fingerprint, photoInput, postInput } from "../../src/services/embeddingText.js";
import { createMatchingService, type RankingResult } from "../../src/services/matching.js";
import { testDatabaseUrl } from "./testDatabase.js";

const database = createDatabase(testDatabaseUrl);
const { prisma } = database;
const matching = createMatchingService({ embeddings: createEmbeddingRepository(prisma) });

const MODEL = "fake-model/2";
const post = { id: "fox-post", title: "Red foxes in winter", content: "They listen for mice." };

interface Photo {
  embedding?: number[];
  isFlagged?: boolean;
  model?: string;
}

async function addPhoto(name: string, subject: string, { embedding, isFlagged = false, model = MODEL }: Photo) {
  const caption = `A ${subject}`;
  const sourceHash = fingerprint(photoInput({ subject, caption }));
  await prisma.image.create({
    data: {
      imagePath: `${name}.jpg`,
      taggingStatus: "COMPLETED",
      metadata: {
        create: { subject, category: "animal", attributes: [], caption, confidence: 0.9, isFlagged },
      },
      ...(embedding && { imageVector: { create: { embedding, model, sourceHash } } }),
    },
  });
}

async function rank() {
  const result = await matching.rankPhotos(post.id);
  if (result.outcome !== "ranked") throw new Error(`expected a ranking, got ${result.outcome}`);
  return result;
}

const subjects = (result: Extract<RankingResult, { outcome: "ranked" }>) =>
  result.photos.map(({ subject }) => subject);

beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE "Image", "Post", "JobRun", "AiCall" CASCADE`;
  await prisma.post.create({
    data: {
      ...post,
      expectedSubject: "red fox",
      // The post points straight along the first number.
      postVector: { create: { embedding: [1, 0], model: MODEL, sourceHash: fingerprint(postInput(post)) } },
    },
  });
});

afterAll(() => database.close());

test("the closest photo comes first, with its rank and score", async () => {
  await addPhoto("a", "coffee", { embedding: [0, 1] });
  await addPhoto("b", "gray wolf", { embedding: [0.8, 0.6] });
  await addPhoto("c", "red fox", { embedding: [0.96, 0.28] });

  const result = await rank();
  expect(subjects(result)).toEqual(["red fox", "gray wolf", "coffee"]);
  expect(result.photos[0]).toEqual({
    rank: 1,
    imageId: expect.any(String),
    imagePath: "c.jpg",
    subject: "red fox",
    confidence: 0.9,
    similarity: expect.closeTo(0.96, 10),
    caption: "A red fox",
    isFlagged: false,
  });
  expect(result.photos.map((photo) => photo.rank)).toEqual([1, 2, 3]);
});

test("a flagged photo is left out, even when it is the closest", async () => {
  await addPhoto("a", "fox", { embedding: [1, 0], isFlagged: true });
  await addPhoto("b", "red fox", { embedding: [0.8, 0.6] });
  const result = await rank();
  expect(subjects(result)).toEqual(["red fox"]);
  expect(result.leftOut).toEqual({ flagged: 1, notEmbedded: 0, untagged: 0 });
});

describe("a photo is left out and counted", () => {
  beforeEach(() => addPhoto("good", "red fox", { embedding: [0.8, 0.6] }));

  test("when it has no embedding yet", async () => {
    await addPhoto("new", "red fox", {});
    expect((await rank()).leftOut).toEqual({ flagged: 0, notEmbedded: 1, untagged: 0 });
  });

  test("when it has no tags yet", async () => {
    await prisma.image.create({ data: { imagePath: "new.jpg" } });
    expect((await rank()).leftOut).toEqual({ flagged: 0, notEmbedded: 0, untagged: 1 });
  });

  test("when its embedding came from another model", async () => {
    await addPhoto("other", "red fox", { embedding: [1, 0], model: "other-model/2" });
    const result = await rank();
    expect(result.photos.map(({ imagePath }) => imagePath)).toEqual(["good.jpg"]);
    expect(result.leftOut.notEmbedded).toBe(1);
  });

  test("when its label changed after it was embedded", async () => {
    await addPhoto("changed", "red fox", { embedding: [1, 0] });
    await prisma.imageMetadata.updateMany({
      where: { image: { imagePath: "changed.jpg" } },
      data: { subject: "gray wolf" },
    });
    const result = await rank();
    expect(result.photos.map(({ imagePath }) => imagePath)).toEqual(["good.jpg"]);
    expect(result.leftOut.notEmbedded).toBe(1);
  });
});

test("equal scores always come back in the same order", async () => {
  for (const name of ["c", "a", "b"]) await addPhoto(name, "red fox", { embedding: [0.6, 0.8] });
  expect((await rank()).photos.map(({ imagePath }) => imagePath)).toEqual(["a.jpg", "b.jpg", "c.jpg"]);
});

test("no photos at all is an empty ranking, not an error", async () => {
  expect((await rank()).photos).toEqual([]);
});

describe("a post that cannot be ranked says why", () => {
  test("it does not exist", async () => {
    expect(await matching.rankPhotos("nope")).toEqual({ outcome: "unknown-post" });
  });

  test("it has no embedding yet", async () => {
    await prisma.postVector.deleteMany();
    expect(await matching.rankPhotos(post.id)).toEqual({ outcome: "post-not-embedded", title: post.title });
  });

  test("its text changed after it was embedded", async () => {
    await prisma.post.update({ where: { id: post.id }, data: { content: "They like coffee." } });
    expect(await matching.rankPhotos(post.id)).toEqual({ outcome: "post-not-embedded", title: post.title });
  });
});

test("ranking makes no AI call and writes nothing", async () => {
  await addPhoto("a", "red fox", { embedding: [1, 0] });
  await rank();
  expect(await prisma.aiCall.count()).toBe(0);
  expect(await prisma.matchDecision.count()).toBe(0);
});
