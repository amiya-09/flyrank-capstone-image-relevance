// The batch job, on a real Postgres with a fake AI and a clock that never really waits.
import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { AiProviderError, type ModelReply } from "../../src/lib/aiClient.js";
import { createAiCallRepository } from "../../src/repositories/aiCallRepository.js";
import { createDatabase } from "../../src/repositories/database.js";
import { createImageRepository } from "../../src/repositories/imageRepository.js";
import { createJobRunRepository } from "../../src/repositories/jobRunRepository.js";
import { type BatchEvent, createTaggingBatch } from "../../src/services/taggingBatch.js";
import { testDatabaseUrl } from "./testDatabase.js";

const database = createDatabase(testDatabaseUrl);
const { prisma } = database;

// At the price below, one answer costs $0.0008.
const usage = { inputTokens: 1000, outputTokens: 200 };
const fox = {
  subject: "red fox",
  category: "animal",
  attributes: ["orange fur"],
  caption: "A red fox in a forest",
  confidence: 0.94,
};
const says = (answer: unknown): ModelReply => ({ text: JSON.stringify(answer), usage });
const good = says(fox);
const nonsense: ModelReply = { text: "It is a fox!", usage };
const busy = () => new AiProviderError("Gemini answered 503: high demand", true);

const photo = (number: number) => `photo-${number}.jpg`;

/**
 * `answer` plays the AI: it gets the photo's path and which call for that photo this is.
 * The fake file reader returns the path as the photo's content, which is how the AI knows it.
 */
function setUp(
  answer: (path: string, call: number) => ModelReply | Error | Promise<ModelReply>,
  { budgetUsd = 1 } = {},
) {
  const calls: string[] = [];
  const waits: number[] = [];
  const events: BatchEvent[] = [];
  const batch = createTaggingBatch({
    vision: {
      name: "fake-model",
      async describeImage({ image }) {
        const path = image.data.toString();
        calls.push(path);
        const result = await answer(path, calls.filter((call) => call === path).length);
        if (result instanceof Error) throw result;
        return result;
      },
    },
    price: { inputPerMillion: 0.3, outputPerMillion: 2.5 },
    images: createImageRepository(prisma),
    aiCalls: createAiCallRepository(prisma),
    jobRuns: createJobRunRepository(prisma),
    readImage: async (path) => Buffer.from(path),
    confidenceThreshold: 0.7,
    maxAttempts: 3,
    retryWaitsMs: [2000, 4000],
    gapMs: 0,
    maxUnansweredInARow: 3,
    budgetUsd,
    sleep: async (ms, signal) => {
      waits.push(ms);
      signal?.throwIfAborted();
    },
  });
  const run = (signal?: AbortSignal) => batch.run({ signal, onEvent: (event) => events.push(event) });
  return { run, calls, waits, events };
}

const addPhotos = (count: number) =>
  prisma.image.createMany({ data: Array.from({ length: count }, (_, i) => ({ imagePath: photo(i + 1) })) });

const statuses = async () =>
  (await prisma.image.findMany({ orderBy: { imagePath: "asc" } })).map((image) => image.taggingStatus);

const onlyRun = () => prisma.jobRun.findFirstOrThrow({ include: { aiCalls: true } });

beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE "Image", "Post", "JobRun", "AiCall" CASCADE`;
});

afterAll(() => database.close());

describe("a normal run", () => {
  test("tags every waiting photo in order, and links every AI call to the run", async () => {
    await addPhotos(3);
    const { run, calls } = setUp((path) => (path === photo(2) ? says({ ...fox, confidence: 0.4 }) : good));

    expect(await run()).toMatchObject({
      status: "COMPLETED",
      total: 3,
      succeeded: 3,
      flagged: 1,
      failed: 0,
      stillWaiting: 0,
      spentUsd: expect.closeTo(0.0024, 8),
    });

    expect(calls).toEqual([photo(1), photo(2), photo(3)]);
    expect(await statuses()).toEqual(["COMPLETED", "COMPLETED", "COMPLETED"]);
    const saved = await onlyRun();
    expect(saved).toMatchObject({ kind: "TAGGING", status: "COMPLETED", total: 3, succeeded: 3, failed: 0 });
    expect(saved.finishedAt).not.toBeNull();
    expect(saved.aiCalls).toHaveLength(3);
  });

  test("saves its progress while it works", async () => {
    await addPhotos(3);
    const seen: Array<[number, number, string]> = [];
    const { run } = setUp(async () => {
      const { succeeded, total, status } = await onlyRun();
      seen.push([succeeded, total, status]);
      return good;
    });
    await run();
    expect(seen).toEqual([
      [0, 3, "RUNNING"],
      [1, 3, "RUNNING"],
      [2, 3, "RUNNING"],
    ]);
  });

  test("one bad photo is marked as FAILED, and the rest are still tagged", async () => {
    await addPhotos(3);
    const { run } = setUp((path) => (path === photo(2) ? nonsense : good));
    expect(await run()).toMatchObject({ status: "COMPLETED", succeeded: 2, failed: 1, stillWaiting: 0 });
    expect(await statuses()).toEqual(["COMPLETED", "FAILED", "COMPLETED"]);
    expect(await onlyRun()).toMatchObject({ succeeded: 2, failed: 1 });
  });
});

test("the report also counts the whole library", async () => {
  await addPhotos(5);
  await prisma.image.update({ where: { imagePath: photo(5) }, data: { taggingStatus: "FAILED" } });
  const { run } = setUp((path) => {
    if (path === photo(2)) return says({ ...fox, confidence: 0.4 });
    return path === photo(3) ? busy() : good;
  });
  expect((await run()).library).toEqual({ tagged: 3, flagged: 1, failed: 1, waiting: 1 });
});

describe("running it twice", () => {
  test("the second run asks the AI nothing, and saves no empty run", async () => {
    await addPhotos(3);
    await setUp(() => good).run();

    const second = setUp(() => good);
    expect(await second.run()).toMatchObject({ status: "COMPLETED", total: 0, spentUsd: 0 });
    expect(second.calls).toEqual([]);
    expect(await prisma.jobRun.count()).toBe(1);
    expect(await prisma.imageMetadata.count()).toBe(3);
  });

  test("two runs at the same moment never pay for the same photo twice", async () => {
    await addPhotos(5);
    const first = setUp(() => good);
    const second = setUp(() => good);
    const reports = await Promise.all([first.run(), second.run()]);

    expect([...first.calls, ...second.calls].sort()).toEqual([1, 2, 3, 4, 5].map(photo));
    expect(await prisma.imageMetadata.count()).toBe(5);
    expect(reports[0].succeeded + reports[1].succeeded).toBe(5);
    // A photo the other run took care of is not reported as left over.
    expect(reports.map((report) => report.stillWaiting)).toEqual([0, 0]);
  });

  test("picks up new, retag and crashed photos, but not failed ones or one in use right now", async () => {
    await addPhotos(5);
    const mark = (number: number, taggingStatus: "NEEDS_RETAGGING" | "IN_PROGRESS" | "FAILED") =>
      prisma.image.update({ where: { imagePath: photo(number) }, data: { taggingStatus } });
    await mark(2, "NEEDS_RETAGGING");
    await mark(3, "IN_PROGRESS");
    await prisma.$executeRaw`
      UPDATE "Image" SET "updatedAt" = now() - interval '16 minutes' WHERE "imagePath" = ${photo(3)}`;
    await mark(4, "IN_PROGRESS");
    await mark(5, "FAILED");

    const { run, calls } = setUp(() => good);
    await run();
    expect(calls).toEqual([photo(1), photo(2), photo(3)]);
  });

  test("a run that was killed is closed by the next one, but a run that is still working is not", async () => {
    const long = new Date(Date.now() - 60 * 60 * 1000);
    const killed = await prisma.jobRun.create({ data: { kind: "TAGGING", total: 9, startedAt: long } });
    const working = await prisma.jobRun.create({ data: { kind: "TAGGING", total: 9, startedAt: long } });
    await prisma.aiCall.create({
      data: { kind: "VISION", model: "m", status: "SUCCEEDED", estimatedCostUsd: "0", jobRunId: working.id },
    });

    await addPhotos(1);
    await setUp(() => good).run();

    const after = (id: string) => prisma.jobRun.findUniqueOrThrow({ where: { id } });
    expect(await after(killed.id)).toMatchObject({
      status: "FAILED",
      stopReason: "It stopped without finishing, for example because the computer was turned off",
    });
    expect((await after(working.id)).status).toBe("RUNNING");
  });
});

describe("when the AI provider is busy", () => {
  test("waits longer each time, then carries on, and logs every try", async () => {
    await addPhotos(2);
    const { run, waits, events } = setUp((path, call) => (path === photo(1) && call < 3 ? busy() : good));

    expect(await run()).toMatchObject({ status: "COMPLETED", succeeded: 2 });
    expect(waits).toEqual([2000, 4000]);
    expect(events[0]).toEqual({
      type: "retrying",
      position: 1,
      total: 2,
      imagePath: photo(1),
      reason: "Gemini answered 503: high demand",
      waitMs: 2000,
    });

    const calls = await prisma.aiCall.findMany({
      where: { image: { imagePath: photo(1) } },
      orderBy: { attempt: "asc" },
    });
    expect(calls.map((call) => [call.attempt, call.status])).toEqual([
      [1, "ERROR"],
      [2, "ERROR"],
      [3, "SUCCEEDED"],
    ]);
  });

  test("waits as long as the provider asks", async () => {
    await addPhotos(1);
    const slowDown = new AiProviderError("too many calls", true, { retryAfterMs: 30_000 });
    const { run, waits } = setUp((_path, call) => (call === 1 ? slowDown : good));
    await run();
    expect(waits).toEqual([30_000]);
  });

  test("a busy moment does not use up the tries for bad answers", async () => {
    await addPhotos(1);
    const answers = [nonsense, busy(), nonsense, good];
    const { run } = setUp((_path, call) => answers[call - 1] ?? new Error("asked too often"));
    expect(await run()).toMatchObject({ succeeded: 1, failed: 0 });
  });

  test("a photo that never gets an answer stays waiting, and the rest are tagged", async () => {
    await addPhotos(3);
    const { run, calls } = setUp((path) => (path === photo(2) ? busy() : good));
    expect(await run()).toMatchObject({ status: "COMPLETED", succeeded: 2, failed: 0, stillWaiting: 1 });
    expect(calls.filter((path) => path === photo(2))).toHaveLength(3);
    expect(await statuses()).toEqual(["COMPLETED", "PENDING", "COMPLETED"]);
  });

  test("three photos in a row without an answer stop the run", async () => {
    await addPhotos(6);
    const { run, calls } = setUp((path) => (path === photo(1) ? good : busy()));
    expect(await run()).toMatchObject({ status: "FAILED", succeeded: 1, failed: 0, stillWaiting: 5 });
    expect(new Set(calls)).toEqual(new Set([1, 2, 3, 4].map(photo)));
    const saved = await onlyRun();
    expect(saved).toMatchObject({ status: "FAILED", succeeded: 1 });
    expect(saved.stopReason).toBe("3 photos in a row got no answer. Last problem: Gemini answered 503: high demand");
  });

  test("photos without an answer only count when they are in a row", async () => {
    await addPhotos(6);
    const { run } = setUp((path) => ([1, 2, 4, 5].map(photo).includes(path) ? busy() : good));
    expect(await run()).toMatchObject({ status: "COMPLETED", succeeded: 2, stillWaiting: 4 });
  });
});

test("a refused key or a used up daily limit stops the run at once", async () => {
  await addPhotos(3);
  const { run, calls, waits } = setUp(() => new AiProviderError("Gemini answered 403: bad key", false));
  expect(await run()).toMatchObject({
    status: "FAILED",
    stopReason: "Gemini answered 403: bad key",
    stillWaiting: 3,
  });
  expect(calls).toHaveLength(1);
  expect(waits).toEqual([]);
  expect(await statuses()).toEqual(["PENDING", "PENDING", "PENDING"]);
});

describe("the budget", () => {
  test("stops the run before the next call, and the next run continues", async () => {
    await addPhotos(4);
    // One answer costs $0.0008, so the budget is reached after the second.
    const { run, calls } = setUp(() => good, { budgetUsd: 0.0015 });
    expect(await run()).toMatchObject({
      status: "STOPPED_BY_BUDGET",
      stopReason: "The budget of $0.0015 is used up",
      succeeded: 2,
      stillWaiting: 2,
    });
    expect(calls).toHaveLength(2);
    expect(await statuses()).toEqual(["COMPLETED", "COMPLETED", "PENDING", "PENDING"]);
    expect((await onlyRun()).status).toBe("STOPPED_BY_BUDGET");

    const next = setUp(() => good);
    await next.run();
    expect(next.calls).toEqual([photo(3), photo(4)]);
  });

  test("counts bad answers too, and can stop in the middle of a photo", async () => {
    await addPhotos(1);
    const { run, calls } = setUp(() => nonsense, { budgetUsd: 0.0015 });
    expect(await run()).toMatchObject({ status: "STOPPED_BY_BUDGET", failed: 0, stillWaiting: 1 });
    expect(calls).toHaveLength(2);
    expect(await statuses()).toEqual(["PENDING"]);
    // The call that was never made has no cost row.
    expect(await prisma.aiCall.count()).toBe(2);
  });

  test("reached exactly on the last photo is still a complete run", async () => {
    await addPhotos(2);
    const { run } = setUp(() => good, { budgetUsd: 0.0016 });
    expect(await run()).toMatchObject({ status: "COMPLETED", succeeded: 2 });
  });
});

describe("stopping it by hand", () => {
  test("finishes the photo it already paid for, then stops", async () => {
    await addPhotos(3);
    const stop = new AbortController();
    const { run } = setUp(() => {
      stop.abort();
      return good;
    });
    expect(await run(stop.signal)).toMatchObject({
      status: "FAILED",
      stopReason: "Stopped by hand",
      succeeded: 1,
      stillWaiting: 2,
    });
    expect(await statuses()).toEqual(["COMPLETED", "PENDING", "PENDING"]);
  });

  test("does not sit out a long wait first", async () => {
    await addPhotos(2);
    const stop = new AbortController();
    const { run, calls } = setUp(() => {
      stop.abort();
      return busy();
    });
    expect(await run(stop.signal)).toMatchObject({ status: "FAILED", stopReason: "Stopped by hand" });
    expect(calls).toHaveLength(1);
    expect(await statuses()).toEqual(["PENDING", "PENDING"]);
  });
});

test("a surprise error is passed on, and neither the run nor the photo is left hanging", async () => {
  await addPhotos(2);
  const { run } = setUp(() => new TypeError("a bug"));
  await expect(run()).rejects.toThrow("a bug");
  expect(await onlyRun()).toMatchObject({ status: "FAILED", stopReason: "Unexpected error: a bug" });
  expect(await statuses()).toEqual(["PENDING", "PENDING"]);
});
