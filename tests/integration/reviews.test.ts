// A person approves or rejects a suggestion, from an HTTP request to the rows in a real Postgres.
import request from "supertest";
import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { connectApp } from "../../src/connectApp.js";
import { createLogger } from "../../src/lib/logger.js";
import { createDatabase } from "../../src/repositories/database.js";
import { createReviewerRepository } from "../../src/repositories/reviewerRepository.js";
import { giveNewPassword } from "../../src/services/login.js";
import { NOBODY, photoLibrary, POST_ID } from "./photoLibrary.js";
import { testDatabaseUrl } from "./testDatabase.js";

const database = createDatabase(testDatabaseUrl);
const { prisma } = database;
const app = connectApp({ database, logger: createLogger({ level: "silent" }) });
const { addPost, addPhoto } = photoLibrary(prisma);

let amiya: string;

async function tokenFor(name: string): Promise<string> {
  const { password } = await giveNewPassword(name, createReviewerRepository(prisma));
  return (await request(app).post("/auth/login").send({ name, password })).body.token;
}

const ask = async () => (await request(app).get(`/posts/${POST_ID}/images`)).body;
const force = async (imageId: string) => (await request(app).post(`/posts/${POST_ID}/images/${imageId}/check`)).body;
const inspect = (decisionId: string) => request(app).get(`/decisions/${decisionId}`);
const review = (decisionId: string, body: unknown, token = amiya) =>
  request(app).post(`/decisions/${decisionId}/review`).set("Authorization", `Bearer ${token}`).send(body as object);
const code = (res: request.Response) => [res.status, res.body.error?.code];

const yes = { verdict: "APPROVED" };
const no = { verdict: "REJECTED", note: "Wrong moment" };

/** A post with one red fox that the guard suggests. */
async function suggestFox() {
  await addPost();
  const fox = await addPhoto("fox", "red fox", 0.9);
  const { suggestions } = await ask();
  return { fox, decisionId: suggestions[0].decisionId as string };
}

beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE "Image", "Post", "JobRun", "AiCall", "Reviewer" CASCADE`;
  amiya = await tokenFor("amiya");
});

afterAll(() => database.close());

describe("approving", () => {
  test("saves who said yes and when, and shows it with the suggestion", async () => {
    const { decisionId } = await suggestFox();
    const res = await review(decisionId, { ...yes, note: "Clear and sharp" });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      reviewId: expect.any(String),
      decisionId,
      verdict: "APPROVED",
      note: "Clear and sharp",
      reviewedBy: "amiya",
      reviewedAt: expect.any(String),
    });

    const { status, suggestions } = await ask();
    expect(status).toBe("SUGGESTED");
    expect(suggestions[0].review).toEqual(res.body);
  });

  test("needs no note", async () => {
    const { decisionId } = await suggestFox();
    expect((await review(decisionId, yes)).body.note).toBeNull();
  });
});

describe("rejecting", () => {
  test("moves the photo to the refused ones, with the reviewer's reason", async () => {
    const { decisionId } = await suggestFox();
    await addPhoto("second", "red fox", 0.8);
    await review(decisionId, no);

    const answer = await ask();
    expect(answer.status).toBe("SUGGESTED");
    expect(answer.reason).toBe("1 of the 2 closest photos passed every check. A reviewer rejected 1 more");
    expect(answer.suggestions.map((photo: { imagePath: string }) => photo.imagePath)).toEqual(["second.jpg"]);
    expect(answer.refused).toMatchObject([
      { imagePath: "fox.jpg", status: "REJECTED", reason: "Rejected by amiya: Wrong moment", review: no },
    ]);
  });

  test("the only suggestion leaves 'no confident match', and saves no new decision", async () => {
    const { decisionId } = await suggestFox();
    await addPhoto("wolf", "gray wolf", 0.8);
    await ask();
    const before = await prisma.matchDecision.count();
    await review(decisionId, no);

    const answer = await ask();
    expect(answer).toMatchObject({
      status: "NO_MATCH",
      reason:
        "No confident match: none of the 2 closest photos passed (1 not showing red fox, 1 rejected by a reviewer)",
      suggestions: [],
    });
    expect(answer).not.toHaveProperty("decisionId");
    expect(await prisma.matchDecision.count()).toBe(before);
  });

  test("still counts when the photo is forced, and after it gets a new decision", async () => {
    const { fox, decisionId } = await suggestFox();
    await review(decisionId, no);
    expect(await force(fox)).toMatchObject({ status: "REJECTED", reason: "Rejected by amiya: Wrong moment" });

    // Another photo changes the answer, so every photo gets a new decision.
    await addPhoto("closer", "red fox", 0.95);
    const [refused] = (await ask()).refused;
    expect(refused).toMatchObject({ imageId: fox, reason: "Rejected by amiya: Wrong moment" });
    expect(refused.decisionId).not.toBe(decisionId);
    expect((await inspect(refused.decisionId)).body.reviews).toMatchObject([{ decisionId, ...no }]);
  });

  test("counts for this post only", async () => {
    const { fox, decisionId } = await suggestFox();
    await review(decisionId, no);
    const vector = await prisma.postVector.findUniqueOrThrow({ where: { postId: POST_ID } });
    const { title, content, expectedSubject } = await prisma.post.findUniqueOrThrow({ where: { id: POST_ID } });
    const { embedding, model, sourceHash } = vector;
    const other = await prisma.post.create({
      data: { title, content, expectedSubject, postVector: { create: { embedding, model, sourceHash } } },
    });
    const { body } = await request(app).get(`/posts/${other.id}/images`);
    expect(body.suggestions).toMatchObject([{ imageId: fox }]);
  });
});

describe("the history", () => {
  test("the newest review counts, and the old one stays", async () => {
    const { decisionId } = await suggestFox();
    await review(decisionId, no);
    await review(decisionId, yes, await tokenFor("sam"));

    expect((await ask()).suggestions).toHaveLength(1);
    const { reviews } = (await inspect(decisionId)).body;
    expect(reviews).toMatchObject([
      { verdict: "APPROVED", reviewedBy: "sam" },
      { verdict: "REJECTED", reviewedBy: "amiya", note: "Wrong moment" },
    ]);
  });

  test("the same review twice is saved once, also at the same moment", async () => {
    const { decisionId } = await suggestFox();
    const answers = await Promise.all(Array.from({ length: 10 }, () => review(decisionId, no)));
    expect(answers.map((res) => res.status).sort()).toEqual([...Array(9).fill(200), 201]);
    expect(new Set(answers.map((res) => res.body.reviewId)).size).toBe(1);
    expect(await prisma.reviewAction.count()).toBe(1);
  });

  test("no, yes, no again are three reviews", async () => {
    const { decisionId } = await suggestFox();
    for (const body of [no, yes, no]) expect((await review(decisionId, body)).status).toBe(201);
    expect(await prisma.reviewAction.count()).toBe(3);
    expect((await ask()).status).toBe("NO_MATCH");
  });

  test("a review never changes the decision itself", async () => {
    const { decisionId } = await suggestFox();
    const before = await prisma.matchDecision.findUniqueOrThrow({ where: { id: decisionId } });
    await review(decisionId, no);
    expect(await prisma.matchDecision.findUniqueOrThrow({ where: { id: decisionId } })).toEqual(before);
  });
});

describe("a photo that the guard refused", () => {
  test("cannot be approved, and the answer says why it was refused", async () => {
    await addPost();
    const { decisionId } = await force(await addPhoto("wolf", "gray wolf", 0.9));
    const res = await review(decisionId, yes);
    expect(code(res)).toEqual([409, "NOT_A_SUGGESTION"]);
    expect(res.body.error.message).toContain("Subject mismatch: expected red fox, detected gray wolf");
    expect(await prisma.reviewAction.count()).toBe(0);
  });

  test("stays refused when the guard changes its mind after an approval", async () => {
    const { fox, decisionId } = await suggestFox();
    await review(decisionId, yes);
    await prisma.post.update({ where: { id: POST_ID }, data: { expectedSubject: "wolf" } });
    expect((await ask()).refused).toMatchObject([
      { imageId: fox, reason: "Subject mismatch: expected wolf, detected red fox", review: yes },
    ]);
  });

  test("a 'no confident match' cannot be reviewed either", async () => {
    await addPost();
    await addPhoto("wolf", "gray wolf", 0.9);
    const { decisionId } = await ask();
    expect(code(await review(decisionId, yes))).toEqual([409, "NOT_A_SUGGESTION"]);
  });
});

describe("GET /decisions/:decisionId", () => {
  test("shows why the wolf was refused, without a login", async () => {
    await addPost();
    const wolf = await addPhoto("wolf", "gray wolf", 0.9);
    const { decisionId } = (await ask()).refused[0];
    const res = await inspect(decisionId);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      decisionId,
      status: "REJECTED",
      reason: "Subject mismatch: expected red fox, detected gray wolf",
      rank: 1,
      post: { id: POST_ID, title: "The behavior of red foxes", expectedSubject: "red fox" },
      image: { id: wolf, imagePath: "wolf.jpg", subject: "gray wolf", caption: "A gray wolf" },
      similarity: expect.closeTo(0.9, 10),
      confidence: 0.95,
      thresholds: { similarity: 0.6, confidence: 0.7 },
      decidedAt: expect.any(String),
      reviews: [],
    });
  });

  test("a 'no confident match' has no image", async () => {
    await addPost();
    await addPhoto("wolf", "gray wolf", 0.9);
    const { body } = await inspect((await ask()).decisionId);
    expect(body).toMatchObject({ status: "NO_MATCH", image: null, similarity: null, reviews: [] });
  });
});

describe("a bad request gets a clean error, and nothing is saved", () => {
  test("without a login", async () => {
    const { decisionId } = await suggestFox();
    const res = await request(app).post(`/decisions/${decisionId}/review`).send(yes);
    expect(code(res)).toEqual([401, "NOT_LOGGED_IN"]);
    expect(await prisma.reviewAction.count()).toBe(0);
  });

  test.each([
    ["no verdict", {}, "verdict"],
    ["an unknown verdict", { verdict: "MAYBE" }, "verdict"],
    ["a rejection without a note", { verdict: "REJECTED" }, "note"],
    ["a rejection with an empty note", { verdict: "REJECTED", note: "   " }, "note"],
    ["a note that is too long", { ...yes, note: "x".repeat(501) }, "note"],
    ["a note that Postgres cannot store", { ...yes, note: "a\0b" }, "note"],
    ["someone else's name", { ...yes, reviewedBy: "sam" }, ""],
  ])("%s", async (_what, body, field) => {
    const { decisionId } = await suggestFox();
    const res = await review(decisionId, body);
    expect(code(res)).toEqual([400, "INVALID_INPUT"]);
    expect(res.body.error.details[0].field).toBe(field);
    expect(await prisma.reviewAction.count()).toBe(0);
  });

  test("a missing note is explained in plain words", async () => {
    const { decisionId } = await suggestFox();
    const { details } = (await review(decisionId, { verdict: "REJECTED" })).body.error;
    expect(details).toEqual([{ field: "note", message: "is required, and must be text" }]);
  });

  test("a decision that does not exist, or an id that is not a UUID", async () => {
    expect(code(await review(NOBODY, yes))).toEqual([404, "DECISION_NOT_FOUND"]);
    expect(code(await inspect(NOBODY))).toEqual([404, "DECISION_NOT_FOUND"]);
    expect(code(await review("nope", yes))).toEqual([400, "INVALID_ID"]);
    expect(code(await inspect("nope"))).toEqual([400, "INVALID_ID"]);
  });
});
