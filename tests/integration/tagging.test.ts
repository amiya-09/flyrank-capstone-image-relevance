// Tagging one image, on a real Postgres with a fake AI that answers whatever the test tells it to.
import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { AiProviderError, type ModelReply, type VisionRequest } from "../../src/lib/aiClient.js";
import { createAiCallRepository } from "../../src/repositories/aiCallRepository.js";
import { createDatabase } from "../../src/repositories/database.js";
import { createImageRepository } from "../../src/repositories/imageRepository.js";
import { createTaggingService } from "../../src/services/tagging.js";
import { testDatabaseUrl } from "./testDatabase.js";

const database = createDatabase(testDatabaseUrl);
const { prisma } = database;

const PHOTO = "data/images/image-005.jpg";
const usage = { inputTokens: 1000, outputTokens: 200 };
const fox = {
  subject: "red fox",
  category: "animal",
  attributes: ["orange fur", "wild"],
  caption: "A red fox standing in a forest",
  confidence: 0.94,
};

const says = (answer: unknown): ModelReply => ({ text: JSON.stringify(answer), usage });

/** The fake AI gives these answers in order. An error in the list is thrown. */
function setUp(answers: Array<ModelReply | Error>, readImage = async () => Buffer.from("photo")) {
  const requests: VisionRequest[] = [];
  const tagging = createTaggingService({
    vision: {
      name: "fake-model",
      async describeImage(request) {
        requests.push(request);
        const answer = answers[requests.length - 1];
        if (!answer) throw new Error("the fake AI was asked too often");
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
    price: { inputPerMillion: 0.3, outputPerMillion: 2.5 },
    images: createImageRepository(prisma),
    aiCalls: createAiCallRepository(prisma),
    readImage,
    confidenceThreshold: 0.7,
    maxAttempts: 3,
  });
  return { tagging, requests };
}

const savedImage = () =>
  prisma.image.findUniqueOrThrow({ where: { imagePath: PHOTO }, include: { metadata: true } });
const savedCalls = () => prisma.aiCall.findMany({ orderBy: { attempt: "asc" } });

beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE "Image", "Post", "JobRun", "AiCall" CASCADE`;
  await prisma.image.create({ data: { imagePath: PHOTO } });
});

afterAll(() => database.close());

describe("a good answer", () => {
  test("is saved as the image's tags, with one cost row", async () => {
    const { tagging } = setUp([says(fox)]);
    expect(await tagging.tagImage(PHOTO)).toEqual({ outcome: "tagged", tags: fox, isFlagged: false });

    const image = await savedImage();
    expect(image.taggingStatus).toBe("COMPLETED");
    expect(image.metadata).toMatchObject({ ...fox, isFlagged: false });

    const calls = await savedCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      kind: "VISION",
      model: "fake-model",
      status: "SUCCEEDED",
      attempt: 1,
      imageId: image.id,
      ...usage,
    });
    expect(calls[0]?.estimatedCostUsd.toString()).toBe("0.0008");
  });

  test("the AI never sees the file name", async () => {
    const { tagging, requests } = setUp([says(fox)]);
    await tagging.tagImage(PHOTO);
    expect(JSON.stringify({ ...requests[0], image: undefined })).not.toContain("image-005");
    expect(Object.keys(requests[0]?.image ?? {})).toEqual(["data", "mimeType"]);
  });
});

test.each([
  [0.69, true],
  [0.7, false],
])("a confidence of %d with a threshold of 0.7: flagged is %s", async (confidence, isFlagged) => {
  const { tagging } = setUp([says({ ...fox, confidence })]);
  expect(await tagging.tagImage(PHOTO)).toMatchObject({ outcome: "tagged", isFlagged });
  expect((await savedImage()).metadata?.isFlagged).toBe(isFlagged);
});

describe("a bad answer", () => {
  test("is asked again, and both calls are in the cost log", async () => {
    const { tagging } = setUp([says({ ...fox, confidence: 47 }), says(fox)]);
    expect(await tagging.tagImage(PHOTO)).toMatchObject({ outcome: "tagged" });

    const calls = await savedCalls();
    expect(calls.map((call) => call.status)).toEqual(["INVALID_OUTPUT", "SUCCEEDED"]);
    expect(calls[0]?.errorMessage).toContain("confidence");
    expect(calls[0]?.estimatedCostUsd.toNumber()).toBeGreaterThan(0);
  });

  test("three times in a row marks the image as FAILED, and saves no tags", async () => {
    const { tagging, requests } = setUp([
      { text: "It is a fox!", usage },
      { text: "", stoppedBecause: "SAFETY" },
      says({ ...fox, category: "mammal" }),
    ]);
    expect(await tagging.tagImage(PHOTO)).toMatchObject({ outcome: "failed" });

    expect(requests).toHaveLength(3);
    const image = await savedImage();
    expect(image).toMatchObject({ taggingStatus: "FAILED", metadata: null });
    expect(image.taggingError).toContain("No valid answer in 3 attempts. Last problem: category");
    expect(await savedCalls()).toHaveLength(3);
  });
});

describe("when the AI provider is down", () => {
  test("the image goes back to waiting, and the call is logged", async () => {
    const { tagging, requests } = setUp([new AiProviderError("Gemini answered 503: overloaded", true)]);
    expect(await tagging.tagImage(PHOTO)).toEqual({
      outcome: "provider-error",
      reason: "Gemini answered 503: overloaded",
      isTemporary: true,
    });

    expect(requests).toHaveLength(1);
    expect(await savedImage()).toMatchObject({ taggingStatus: "PENDING", metadata: null });
    const [call] = await savedCalls();
    expect(call).toMatchObject({ status: "ERROR", inputTokens: null, errorMessage: "Gemini answered 503: overloaded" });
  });

  test("the image can be tagged once it is back", async () => {
    await setUp([new AiProviderError("down", true)]).tagging.tagImage(PHOTO);
    expect(await setUp([says(fox)]).tagging.tagImage(PHOTO)).toMatchObject({ outcome: "tagged" });
  });
});

describe("running it twice", () => {
  test("does not ask the AI again", async () => {
    await setUp([says(fox)]).tagging.tagImage(PHOTO);
    const { tagging, requests } = setUp([]);
    expect(await tagging.tagImage(PHOTO)).toEqual({ outcome: "already-tagged", tags: fox, isFlagged: false });
    expect(requests).toHaveLength(0);
    expect(await savedCalls()).toHaveLength(1);
  });

  test("at the same moment pays for one call only", async () => {
    const { tagging, requests } = setUp([says(fox)]);
    const outcomes = await Promise.all([1, 2, 3, 4, 5].map(() => tagging.tagImage(PHOTO)));
    expect(outcomes.filter((result) => result.outcome === "tagged")).toHaveLength(1);
    expect(requests).toHaveLength(1);
    expect(await prisma.imageMetadata.count()).toBe(1);
  });

  test("takes over an image that a crashed run left behind, but only after a while", async () => {
    await prisma.image.update({ where: { imagePath: PHOTO }, data: { taggingStatus: "IN_PROGRESS" } });
    expect(await setUp([]).tagging.tagImage(PHOTO)).toEqual({ outcome: "busy" });

    await prisma.$executeRaw`UPDATE "Image" SET "updatedAt" = now() - interval '16 minutes'`;
    expect(await setUp([says(fox)]).tagging.tagImage(PHOTO)).toMatchObject({ outcome: "tagged" });
  });
});

test("an image marked for retagging gets new tags in place of the old ones", async () => {
  await setUp([says({ ...fox, subject: "wolf" })]).tagging.tagImage(PHOTO);
  await prisma.image.update({ where: { imagePath: PHOTO }, data: { taggingStatus: "NEEDS_RETAGGING" } });

  await setUp([says(fox)]).tagging.tagImage(PHOTO);
  expect((await savedImage()).metadata?.subject).toBe("red fox");
  expect(await prisma.imageMetadata.count()).toBe(1);
});

test("a missing file is marked as FAILED without asking the AI", async () => {
  const { tagging, requests } = setUp([], async () => {
    throw new Error("ENOENT: no such file");
  });
  expect(await tagging.tagImage(PHOTO)).toMatchObject({ outcome: "failed" });
  expect(requests).toHaveLength(0);
  expect((await savedImage()).taggingError).toContain("could not be read");
});

test("a photo that is not in the database is not sent to the AI", async () => {
  const { tagging, requests } = setUp([]);
  expect(await tagging.tagImage("data/images/image-999.jpg")).toEqual({ outcome: "unknown-image" });
  expect(requests).toHaveLength(0);
});

test("a surprise error is passed on, and the image is not left stuck", async () => {
  const { tagging } = setUp([new TypeError("a bug")]);
  await expect(tagging.tagImage(PHOTO)).rejects.toThrow("a bug");
  expect((await savedImage()).taggingStatus).toBe("PENDING");
});
