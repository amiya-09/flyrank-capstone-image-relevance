// Logging in as a reviewer, from an HTTP request to the rows in a real Postgres.
import request from "supertest";
import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { connectApp } from "../../src/connectApp.js";
import { createLogger } from "../../src/lib/logger.js";
import { createDatabase } from "../../src/repositories/database.js";
import { createReviewerRepository } from "../../src/repositories/reviewerRepository.js";
import { giveNewPassword } from "../../src/services/login.js";
import { testDatabaseUrl } from "./testDatabase.js";

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;

const database = createDatabase(testDatabaseUrl);
const { prisma } = database;
const reviewers = createReviewerRepository(prisma);
const logLines: string[] = [];
const logger = createLogger({ level: "debug", destination: { write: (line) => logLines.push(line) } });

let clock: number;
let app: ReturnType<typeof connectApp>;
let password: string;

const logIn = (body: object) => request(app).post("/auth/login").send(body);
const code = (res: request.Response) => [res.status, res.body.error?.code];
/** Adding a post is the simplest request that needs a login. */
const addPost = (authorization?: string) => {
  const req = request(app).post("/posts");
  if (authorization !== undefined) req.set("Authorization", authorization);
  return req.send({ title: "Otters", content: "They hold hands.", expectedSubject: "otter" });
};

beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE "Image", "Post", "Reviewer" CASCADE`;
  logLines.length = 0;
  clock = Date.now();
  app = connectApp({ database, logger, now: () => clock });
  ({ password } = await giveNewPassword("amiya", reviewers));
});

afterAll(() => database.close());

describe("POST /auth/login", () => {
  test("the right name and password give a token that works for 8 hours", async () => {
    const res = await logIn({ name: "amiya", password });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      token: expect.stringMatching(/^[\w-]{43}$/),
      expiresAt: new Date(clock + 8 * HOUR).toISOString(),
      reviewer: "amiya",
    });
    expect(res.headers["cache-control"]).toBe("no-store");

    const authorization = `Bearer ${res.body.token}`;
    clock += 8 * HOUR - 1;
    expect((await addPost(authorization)).status).toBe(201);
    clock += 1;
    expect(code(await addPost(authorization))).toEqual([401, "NOT_LOGGED_IN"]);
  });

  test("capitals in the name do not matter", async () => {
    expect((await logIn({ name: " Amiya ", password })).status).toBe(200);
  });

  test("a wrong password and an unknown name get exactly the same answer", async () => {
    const wrongPassword = await logIn({ name: "amiya", password: "guess" });
    const unknownName = await logIn({ name: "nobody", password: "guess" });
    expect(code(wrongPassword)).toEqual([401, "WRONG_LOGIN"]);
    expect(unknownName.status).toBe(401);
    expect(unknownName.body).toEqual(wrongPassword.body);
  });

  test.each([
    ["no body", undefined],
    ["no password", { name: "amiya" }],
    ["a password that is not text", { name: "amiya", password: { $ne: "" } }],
    ["a name with strange characters", { name: "a'; DROP TABLE", password: "x" }],
    ["a list instead of an object", []],
  ])("%s gets a 400", async (_what, body) => {
    expect(code(await logIn(body as object))).toEqual([400, "INVALID_INPUT"]);
  });
});

describe("guessing a password", () => {
  test("after 5 wrong ones the name has to wait 15 minutes, even with the right password", async () => {
    for (let i = 0; i < 5; i++) expect((await logIn({ name: "amiya", password: "guess" })).status).toBe(401);

    const blocked = await logIn({ name: "amiya", password });
    expect(code(blocked)).toEqual([429, "TOO_MANY_TRIES"]);
    expect(blocked.headers["retry-after"]).toBe("900");

    clock += 15 * MINUTE;
    expect((await logIn({ name: "amiya", password })).status).toBe(200);
  });

  test("twenty guesses at the same moment do not slip through together", async () => {
    const answers = await Promise.all(Array.from({ length: 20 }, () => logIn({ name: "amiya", password: "guess" })));
    expect(answers.filter((res) => res.status === 401)).toHaveLength(5);
    expect(answers.filter((res) => res.status === 429)).toHaveLength(15);
  });
});

describe("a request that needs a login", () => {
  test.each([
    ["no header", undefined],
    ["an empty token", "Bearer "],
    ["a made-up token", "Bearer abcdefghijklmnopqrstuvwxyz"],
    ["a name and password instead of a token", "Basic YW1peWE6cGFzc3dvcmQ="],
  ])("%s gets a 401, and nothing is saved", async (_what, authorization) => {
    expect(code(await addPost(authorization))).toEqual([401, "NOT_LOGGED_IN"]);
    expect(await prisma.post.count()).toBe(0);
  });

  test("the hash from the database does not work as a token", async () => {
    await logIn({ name: "amiya", password });
    const { tokenHash } = await prisma.reviewerLogin.findFirstOrThrow();
    expect(code(await addPost(`Bearer ${tokenHash}`))).toEqual([401, "NOT_LOGGED_IN"]);
  });
});

describe("secrets", () => {
  test("neither the password nor the token is in the database or the log", async () => {
    const { token } = (await logIn({ name: "amiya", password })).body;
    await addPost(`Bearer ${token}`);
    await logIn({ name: "amiya", password: "a wrong one" });

    const stored = JSON.stringify([await prisma.reviewer.findMany(), await prisma.reviewerLogin.findMany()]);
    for (const secret of [password, token]) {
      expect(stored).not.toContain(secret);
      expect(logLines.join("")).not.toContain(secret);
    }
  });

  test("a new password replaces the old one, and ends the logins made with it", async () => {
    const { token } = (await logIn({ name: "amiya", password })).body;
    const { password: newPassword, change } = await giveNewPassword("amiya", reviewers);
    expect(change).toBe("changed");
    expect(await prisma.reviewer.count()).toBe(1);

    expect(code(await addPost(`Bearer ${token}`))).toEqual([401, "NOT_LOGGED_IN"]);
    expect((await logIn({ name: "amiya", password })).status).toBe(401);
    expect((await logIn({ name: "amiya", password: newPassword })).status).toBe(200);
  });

  test("logging in clears away the logins that have run out", async () => {
    await logIn({ name: "amiya", password });
    await logIn({ name: "amiya", password });
    expect(await prisma.reviewerLogin.count()).toBe(2);
    clock += 9 * HOUR;
    await logIn({ name: "amiya", password });
    expect(await prisma.reviewerLogin.count()).toBe(1);
  });
});
