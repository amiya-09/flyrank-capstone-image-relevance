// The posts, the job progress and the cost log, from an HTTP request to the rows in a real Postgres.
import request from "supertest";
import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { connectApp } from "../../src/connectApp.js";
import { createLogger } from "../../src/lib/logger.js";
import { createDatabase } from "../../src/repositories/database.js";
import { createReviewerRepository } from "../../src/repositories/reviewerRepository.js";
import { giveNewPassword } from "../../src/services/login.js";
import { testDatabaseUrl } from "./testDatabase.js";

const database = createDatabase(testDatabaseUrl);
const { prisma } = database;
const app = connectApp({ database, logger: createLogger({ level: "silent" }) });
const code = (res: request.Response) => [res.status, res.body.error?.code];

beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE "Image", "Post", "JobRun", "AiCall", "Reviewer" CASCADE`;
});

afterAll(() => database.close());

describe("posts", () => {
  const otters = { title: "Otters", content: "They hold hands.", expectedSubject: "otter" };

  async function addPost(body: object) {
    const { password } = await giveNewPassword("amiya", createReviewerRepository(prisma));
    const { token } = (await request(app).post("/auth/login").send({ name: "amiya", password })).body;
    return request(app).post("/posts").set("Authorization", `Bearer ${token}`).send(body);
  }

  test("a new post is saved and listed, but is not ready for photos yet", async () => {
    const added = await addPost(otters);
    expect(added.status).toBe(201);
    const { content: _, ...summary } = otters;
    expect(added.body).toEqual({ id: expect.any(String), createdAt: expect.any(String), ...summary });
    expect(await prisma.post.findFirst()).toMatchObject(otters);

    expect((await request(app).get("/posts")).body).toEqual({ total: 1, posts: [added.body] });
    expect(code(await request(app).get(`/posts/${added.body.id}/images`))).toEqual([409, "POST_NOT_READY"]);
  });

  test.each([
    ["no title", { ...otters, title: undefined }, "title"],
    ["an empty subject", { ...otters, expectedSubject: " " }, "expectedSubject"],
    ["a title that is a number", { ...otters, title: 5 }, "title"],
    ["a text that Postgres cannot store", { ...otters, content: "a\0b" }, "content"],
  ])("%s gets a 400 that names the field", async (_what, body, field) => {
    const res = await addPost(body);
    expect(code(res)).toEqual([400, "INVALID_INPUT"]);
    expect(res.body.error.details[0].field).toBe(field);
    expect(await prisma.post.count()).toBe(0);
  });
});

test("the jobs come newest first, with their progress", async () => {
  const day = (n: number) => new Date(Date.UTC(2026, 11, n));
  await prisma.jobRun.createMany({
    data: [
      { kind: "TAGGING", status: "COMPLETED", total: 50, succeeded: 49, failed: 1, startedAt: day(1), finishedAt: day(2) },
      { kind: "EMBEDDING", total: 74, succeeded: 12, startedAt: day(3) },
    ],
  });
  const { body } = await request(app).get("/jobs");
  expect(body.jobs).toMatchObject([
    { kind: "EMBEDDING", status: "RUNNING", total: 74, succeeded: 12, failed: 0, finishedAt: null },
    { kind: "TAGGING", status: "COMPLETED", total: 50, succeeded: 49, failed: 1 },
  ]);
});

describe("costs", () => {
  test("every call is listed with what it was for, and the total covers calls that are not listed", async () => {
    const image = await prisma.image.create({ data: { imagePath: "fox.jpg" } });
    const vision = { kind: "VISION", model: "v", imageId: image.id } as const;
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 0, minute));
    await prisma.aiCall.createMany({
      data: [
        { ...vision, status: "ERROR", estimatedCostUsd: 0, errorMessage: "busy", createdAt: at(1) },
        { ...vision, status: "SUCCEEDED", attempt: 2, estimatedCostUsd: "0.00061980", createdAt: at(2) },
        { kind: "EMBEDDING", model: "e", status: "SUCCEEDED", estimatedCostUsd: "0.00000420", createdAt: at(3) },
      ],
    });
    const { body } = await request(app).get("/costs?limit=2");
    expect(body.total).toEqual({ calls: 3, estimatedCostUsd: "0.00062400" });
    expect(body.byModel).toEqual([
      { kind: "VISION", model: "v", calls: 2, estimatedCostUsd: "0.00061980" },
      { kind: "EMBEDDING", model: "e", calls: 1, estimatedCostUsd: "0.00000420" },
    ]);
    expect(body.calls).toMatchObject([
      { kind: "EMBEDDING", estimatedCostUsd: "0.00000420" },
      { kind: "VISION", attempt: 2, imageId: image.id },
    ]);
    expect(body.calls).toHaveLength(2);
  });

  test("no calls cost nothing", async () => {
    const { body } = await request(app).get("/costs");
    expect(body).toEqual({ total: { calls: 0, estimatedCostUsd: "0.00000000" }, byModel: [], calls: [] });
  });
});

test.each(["/posts", "/jobs", "/costs"])("%s refuses a limit that makes no sense", async (address) => {
  for (const limit of ["0", "201", "-1", "1.5", "many", "", "1&limit=2"]) {
    expect(code(await request(app).get(`${address}?limit=${limit}`))).toEqual([400, "INVALID_INPUT"]);
  }
});
