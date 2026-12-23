// From an HTTP request to the rows in a real Postgres, with the real guard, word lists and limits. The
// embeddings are small and made by hand, so it is easy to see how close each photo is.
import request from "supertest";
import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { createApp } from "../../src/app.js";
import { connectSuggestions } from "../../src/connectSuggestions.js";
import { createLogger } from "../../src/lib/logger.js";
import { createDatabase } from "../../src/repositories/database.js";
import { fingerprint, photoInput, postInput } from "../../src/services/embeddingText.js";
import { testDatabaseUrl } from "./testDatabase.js";

const database = createDatabase(testDatabaseUrl);
const { prisma } = database;
const app = createApp({
  health: { check: async () => ({ status: "ok", checks: { app: "ok", database: "ok" } }) },
  suggestions: connectSuggestions(database),
  logger: createLogger({ level: "silent" }),
});

const MODEL = "fake-model/2";
const POST_ID = "3f0c4b43-55c9-4f6e-9d3a-0b8a4a1f0001";
const NOBODY = "3f0c4b43-55c9-4f6e-9d3a-0b8a4a1f9999";

/** An embedding with exactly this similarity to the post, which points along [1, 0]. */
const at = (similarity: number) => [similarity, Math.sqrt(1 - similarity ** 2)];

async function addPost(expectedSubject: string | null = "red fox") {
  const text = { title: "The behavior of red foxes", content: "They listen for mice." };
  const sourceHash = fingerprint(postInput(text));
  await prisma.post.create({
    data: {
      id: POST_ID,
      ...text,
      expectedSubject,
      postVector: { create: { embedding: [1, 0], model: MODEL, sourceHash } },
    },
  });
}

async function addPhoto(name: string, subject: string, similarity: number, confidence = 0.95) {
  const caption = `A ${subject}`;
  const image = await prisma.image.create({
    data: {
      imagePath: `${name}.jpg`,
      taggingStatus: "COMPLETED",
      metadata: {
        create: { subject, category: "animal", attributes: [], caption, confidence, isFlagged: confidence < 0.7 },
      },
      imageVector: {
        create: { embedding: at(similarity), model: MODEL, sourceHash: fingerprint(photoInput({ subject, caption })) },
      },
    },
  });
  return image.id;
}

const ask = (postId = POST_ID) => request(app).get(`/posts/${postId}/images`);
const force = (imageId: string, postId = POST_ID) => request(app).post(`/posts/${postId}/images/${imageId}/check`);
const savedRows = () =>
  prisma.matchDecision.findMany({ orderBy: [{ createdAt: "asc" }, { rank: { sort: "asc", nulls: "last" } }] });

beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE "Image", "Post", "JobRun", "AiCall" CASCADE`;
});

afterAll(() => database.close());

describe("GET /posts/:postId/images", () => {
  test("a wolf in first place is refused, and the fox in second is still found", async () => {
    await addPost();
    const wolf = await addPhoto("a", "gray wolf", 0.9);
    const fox = await addPhoto("b", "red fox", 0.8);

    const res = await ask();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      post: { id: POST_ID, title: "The behavior of red foxes", expectedSubject: "red fox" },
      status: "SUGGESTED",
      reason: "1 of the 2 closest photos passed every check",
      suggestions: [
        {
          decisionId: expect.any(String),
          status: "SUGGESTED",
          reason: "Shows red fox; similarity 0.800 and confidence 0.95 are high enough",
          rank: 2,
          imageId: fox,
          imagePath: "b.jpg",
          subject: "red fox",
          similarity: expect.closeTo(0.8, 10),
          confidence: 0.95,
        },
      ],
      refused: [
        expect.objectContaining({
          status: "REJECTED",
          reason: "Subject mismatch: expected red fox, detected gray wolf",
          rank: 1,
          imageId: wolf,
        }),
      ],
      thresholds: { similarity: 0.6, confidence: 0.7 },
      leftOut: { flagged: 0, notEmbedded: 0, untagged: 0 },
    });
  });

  test("suggestions come closest first", async () => {
    await addPost();
    await addPhoto("a", "red fox", 0.7);
    await addPhoto("b", "red fox", 0.9);
    const { suggestions } = (await ask()).body;
    expect(suggestions.map((photo: { imagePath: string }) => photo.imagePath)).toEqual(["b.jpg", "a.jpg"]);
  });

  test("when nothing fits, it says 'no confident match' with the reasons", async () => {
    await addPost();
    await addPhoto("a", "gray wolf", 0.9);
    await addPhoto("b", "red fox", 0.5);

    const { body, status } = await ask();
    expect(status).toBe(200);
    expect(body).toMatchObject({
      status: "NO_MATCH",
      reason:
        "No confident match: none of the 2 closest photos passed (1 not showing red fox, 1 below the similarity limit)",
      suggestions: [],
    });
    expect(body.refused.map((photo: { reason: string }) => photo.reason)).toEqual([
      "Subject mismatch: expected red fox, detected gray wolf",
      "Similarity 0.500 is below 0.60",
    ]);
  });

  test("only the 5 closest photos are checked", async () => {
    await addPost();
    for (const [i, name] of ["a", "b", "c", "d", "e"].entries()) await addPhoto(name, "gray wolf", 0.9 - i / 100);
    await addPhoto("f", "red fox", 0.8);
    const { body } = await ask();
    expect(body.status).toBe("NO_MATCH");
    expect(body.refused).toHaveLength(5);
  });

  test("a flagged photo is not even looked at", async () => {
    await addPost();
    await addPhoto("a", "red fox", 0.99, 0.4);
    const { body } = await ask();
    expect(body).toMatchObject({
      status: "NO_MATCH",
      reason: "No confident match: there are no photos to check yet",
      refused: [],
      leftOut: { flagged: 1 },
    });
  });

  test("a post without an expected subject gets no suggestion", async () => {
    await addPost(null);
    await addPhoto("a", "red fox", 0.9);
    expect((await ask()).body).toMatchObject({
      status: "NO_MATCH",
      reason: "No confident match: the post does not say what its photo should show",
      suggestions: [],
      refused: [],
    });
  });
});

describe("POST /posts/:postId/images/:imageId/check", () => {
  test("forcing a wolf onto the fox post is refused, and says why", async () => {
    await addPost();
    const wolf = await addPhoto("a", "gray wolf", 0.99);
    const { status, body } = await force(wolf);
    expect(status).toBe(200);
    expect(body).toMatchObject({
      status: "REJECTED",
      reason: "Subject mismatch: expected red fox, detected gray wolf",
      imageId: wolf,
      post: { id: POST_ID, expectedSubject: "red fox" },
    });
    expect(body).not.toHaveProperty("rank");
  });

  test("a good photo passes the same guard", async () => {
    await addPost();
    expect((await force(await addPhoto("a", "red fox", 0.8))).body.status).toBe("SUGGESTED");
  });

  test("a flagged photo is refused, because the AI was not sure", async () => {
    await addPost();
    const { body } = await force(await addPhoto("a", "red fox", 0.8, 0.4));
    expect(body).toMatchObject({
      status: "REJECTED",
      reason: "The AI was not sure what this is: confidence 0.40 is below 0.70",
    });
  });
});

describe("decisions are saved", () => {
  test("one row for each photo, with the numbers it was decided on, and a last row for 'no match'", async () => {
    await addPost();
    const wolf = await addPhoto("a", "gray wolf", 0.9);
    const { body } = await ask();

    const rows = await savedRows();
    const shared = { postId: POST_ID, similarityThreshold: 0.6, confidenceThreshold: 0.7 };
    expect(rows).toMatchObject([
      { ...shared, id: body.refused[0].decisionId, rank: 1, imageId: wolf, status: "REJECTED", confidence: 0.95 },
      { ...shared, id: body.decisionId, rank: null, imageId: null, status: "NO_MATCH", similarityScore: null },
    ]);
    expect(rows[0]?.similarityScore).toBe(body.refused[0].similarity);
    expect(new Set(rows.map((row) => row.checkId)).size).toBe(1);
  });

  test("asking again adds nothing, and gives the same decisions", async () => {
    await addPost();
    await addPhoto("a", "gray wolf", 0.9);
    const first = await ask();
    const second = await ask();
    expect(second.body).toEqual(first.body);
    expect(await prisma.matchDecision.count()).toBe(2);
  });

  test("a changed answer is added, and the old one stays as it was", async () => {
    await addPost();
    await addPhoto("a", "gray wolf", 0.9);
    await ask();
    const before = await savedRows();

    await addPhoto("b", "red fox", 0.8);
    expect((await ask()).body.status).toBe("SUGGESTED");
    const after = await savedRows();
    expect(after).toHaveLength(4);
    expect(after.slice(0, 2)).toEqual(before);
  });

  test("ten identical questions at the same moment save one check", async () => {
    await addPost();
    await addPhoto("a", "red fox", 0.9);
    const answers = await Promise.all(Array.from({ length: 10 }, () => ask()));
    expect(answers.map((res) => res.status)).toEqual(Array(10).fill(200));
    expect(await prisma.matchDecision.count()).toBe(1);
  });

  test("forcing a photo and asking for the closest ones do not get in each other's way", async () => {
    await addPost();
    const wolf = await addPhoto("a", "gray wolf", 0.9);
    const bear = await addPhoto("b", "brown bear", 0.7);
    for (let i = 0; i < 2; i++) {
      await ask();
      await force(wolf);
      await force(bear);
    }
    // 2 photos and the "no match" row, then one row for each forced photo.
    expect(await prisma.matchDecision.count()).toBe(5);
  });

  test("no question makes an AI call", async () => {
    await addPost();
    const wolf = await addPhoto("a", "gray wolf", 0.9);
    await ask();
    await force(wolf);
    expect(await prisma.aiCall.count()).toBe(0);
  });
});

describe("a question that cannot be answered gets a clean error", () => {
  const code = (res: request.Response) => [res.status, res.body.error?.code];

  test("an id that is not a UUID", async () => {
    expect(code(await ask("nope"))).toEqual([400, "INVALID_ID"]);
    expect(code(await force("nope"))).toEqual([400, "INVALID_ID"]);
    expect(code(await ask("%00"))).toEqual([400, "INVALID_ID"]);
  });

  test("a post or an image that does not exist", async () => {
    expect(code(await ask(NOBODY))).toEqual([404, "POST_NOT_FOUND"]);
    await addPost();
    expect(code(await force(NOBODY))).toEqual([404, "IMAGE_NOT_FOUND"]);
  });

  test("a post without an embedding is not ready. That is not the same as 'no match'", async () => {
    await addPost();
    await prisma.postVector.deleteMany();
    expect(code(await ask())).toEqual([409, "POST_NOT_READY"]);
  });

  test("a photo without tags or without an embedding is not ready", async () => {
    await addPost();
    const untagged = await prisma.image.create({ data: { imagePath: "new.jpg" } });
    expect(code(await force(untagged.id))).toEqual([409, "IMAGE_NOT_READY"]);

    const fox = await addPhoto("a", "red fox", 0.9);
    await prisma.imageVector.deleteMany();
    expect(code(await force(fox))).toEqual([409, "IMAGE_NOT_READY"]);
  });

  test("nothing is saved for any of them", async () => {
    await addPost();
    await prisma.postVector.deleteMany();
    await ask();
    await force(NOBODY);
    expect(await prisma.matchDecision.count()).toBe(0);
  });
});
