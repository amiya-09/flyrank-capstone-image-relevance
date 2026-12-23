// The embedding job, on a real Postgres with a fake AI and a clock that never really waits.
import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { AiProviderError, type EmbeddingInput, type EmbeddingReply } from "../../src/lib/aiClient.js";
import { createAiCallRepository } from "../../src/repositories/aiCallRepository.js";
import { createDatabase } from "../../src/repositories/database.js";
import { createEmbeddingRepository } from "../../src/repositories/embeddingRepository.js";
import { createJobRunRepository } from "../../src/repositories/jobRunRepository.js";
import { AnotherRunError, createEmbeddingBatch, type EmbeddingEvent } from "../../src/services/embeddingBatch.js";
import { fingerprint, photoInput } from "../../src/services/embeddingText.js";
import { testDatabaseUrl } from "./testDatabase.js";

const database = createDatabase(testDatabaseUrl);
const { prisma } = database;

// At the price below, one embedding costs $0.0002.
const good: EmbeddingReply = { embedding: [0.6, 0.8], usage: { inputTokens: 1000, outputTokens: 0 } };
const tooShort: EmbeddingReply = { ...good, embedding: [1] };
const busy = () => new AiProviderError("Gemini answered 503: high demand", true);

/** `answer` plays the AI. It gets the text and which call for that text this is. */
function setUp(
  answer: (text: string, call: number) => EmbeddingReply | Error | Promise<EmbeddingReply> = () => good,
  { budgetUsd = 1, space = "fake-model/2" } = {},
) {
  const calls: EmbeddingInput[] = [];
  const waits: number[] = [];
  const events: EmbeddingEvent[] = [];
  const batch = createEmbeddingBatch({
    model: {
      name: "fake-model",
      space,
      dimensions: 2,
      async embed(input) {
        calls.push(input);
        const result = await answer(input.text, calls.filter(({ text }) => text === input.text).length);
        if (result instanceof Error) throw result;
        return result;
      },
    },
    price: { inputPerMillion: 0.2, outputPerMillion: 0 },
    embeddings: createEmbeddingRepository(prisma),
    aiCalls: createAiCallRepository(prisma),
    jobRuns: createJobRunRepository(prisma),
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
  return { run, calls, waits, events, texts: () => calls.map(({ text }) => text) };
}

const caption = (number: number) => `caption ${number}`;

const addPhoto = (number: number, isFlagged = false) =>
  prisma.image.create({
    data: {
      imagePath: `photo-${number}.jpg`,
      taggingStatus: "COMPLETED",
      metadata: {
        create: {
          subject: "red fox",
          category: "animal",
          attributes: [],
          caption: caption(number),
          confidence: 0.9,
          isFlagged,
        },
      },
    },
  });

const addPhotos = async (count: number) => {
  for (let number = 1; number <= count; number++) await addPhoto(number);
};

const addPost = () =>
  prisma.post.create({ data: { title: "Foxes", content: "They hunt.", expectedSubject: "SECRET" } });

beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE "Image", "Post", "JobRun", "AiCall" CASCADE`;
});

afterAll(() => database.close());

describe("a normal run", () => {
  test("embeds the photos, then the posts, and saves how each one was made", async () => {
    await addPhotos(2);
    const post = await addPost();
    const { run, calls } = setUp();
    expect(await run()).toMatchObject({
      status: "COMPLETED",
      total: 3,
      succeeded: 3,
      failed: 0,
      stillWaiting: 0,
      alreadyDone: 0,
      spentUsd: expect.closeTo(0.0006, 8),
    });

    expect(calls).toEqual([
      { role: "document", title: "red fox", text: caption(1) },
      { role: "document", title: "red fox", text: caption(2) },
      { role: "query", text: "Foxes\n\nThey hunt." },
    ]);
    expect(await prisma.imageVector.count()).toBe(2);
    const saved = await prisma.postVector.findUniqueOrThrow({ where: { postId: post.id } });
    expect(saved).toMatchObject({ embedding: [0.6, 0.8], model: "fake-model/2" });
    expect(saved.sourceHash).toMatch(/^[0-9a-f]{64}$/);
  });

  test("the AI never sees the subject a person typed in", async () => {
    await addPost();
    const { run, calls } = setUp();
    await run();
    expect(JSON.stringify(calls)).not.toContain("SECRET");
  });

  test("every call has a cost row, linked to its photo or post and to the run", async () => {
    await addPhotos(1);
    const post = await addPost();
    await setUp().run();

    const image = await prisma.image.findFirstOrThrow();
    const jobRun = await prisma.jobRun.findFirstOrThrow();
    expect(jobRun).toMatchObject({ kind: "EMBEDDING", status: "COMPLETED", total: 2, succeeded: 2 });
    const rows = await prisma.aiCall.findMany({ orderBy: { createdAt: "asc" } });
    expect(rows).toMatchObject([
      { kind: "EMBEDDING", status: "SUCCEEDED", inputTokens: 1000, imageId: image.id, postId: null, jobRunId: jobRun.id },
      { kind: "EMBEDDING", status: "SUCCEEDED", inputTokens: 1000, imageId: null, postId: post.id, jobRunId: jobRun.id },
    ]);
    expect(rows[0]?.estimatedCostUsd.toString()).toBe("0.0002");
  });

  test("photos without tags are counted, not embedded", async () => {
    await addPhotos(1);
    await prisma.image.create({ data: { imagePath: "photo-2.jpg" } });
    await prisma.image.create({ data: { imagePath: "photo-3.jpg", taggingStatus: "FAILED" } });
    expect(await setUp().run()).toMatchObject({ succeeded: 1, untaggedPhotos: 2 });
  });
});

describe("running it twice", () => {
  test("the second run asks the AI nothing, and saves no empty run", async () => {
    await addPhotos(2);
    await addPost();
    await setUp().run();
    const second = setUp();
    expect(await second.run()).toMatchObject({ status: "COMPLETED", total: 0, alreadyDone: 3, spentUsd: 0 });
    expect(second.calls).toEqual([]);
    expect(await prisma.jobRun.count()).toBe(1);
  });

  test("only pays again for a text that changed, and replaces its embedding", async () => {
    await addPhotos(2);
    const post = await addPost();
    await setUp().run();
    await prisma.imageMetadata.updateMany({ where: { caption: caption(2) }, data: { caption: "new caption" } });
    await prisma.post.update({ where: { id: post.id }, data: { content: "They sleep." } });

    const second = setUp(() => ({ ...good, embedding: [1, 0] }));
    expect(await second.run()).toMatchObject({ total: 2, alreadyDone: 1 });
    expect(second.texts()).toEqual(["new caption", "Foxes\n\nThey sleep."]);
    expect(await prisma.imageVector.count()).toBe(2);
    expect((await prisma.postVector.findFirstOrThrow()).embedding).toEqual([1, 0]);
  });

  test("a new model means everything is embedded again", async () => {
    await addPhotos(2);
    await setUp().run();
    expect(await setUp(() => good, { space: "new-model/2" }).run()).toMatchObject({ succeeded: 2, alreadyDone: 0 });
    expect(await prisma.imageVector.count({ where: { model: "new-model/2" } })).toBe(2);
  });

  test("two runs at the same moment: one works, the other does not start", async () => {
    await addPhotos(5);
    const first = setUp();
    const second = setUp();
    const results = await Promise.allSettled([first.run(), second.run()]);

    // Whichever came second either saw the first one working, or found everything done.
    const refused = results.filter((result) => result.status === "rejected");
    for (const { reason } of refused) expect(reason).toBeInstanceOf(AnotherRunError);
    expect([...first.texts(), ...second.texts()].sort()).toEqual([1, 2, 3, 4, 5].map(caption));
  });

  test("while another run is working, nothing is sent", async () => {
    await addPhotos(1);
    await prisma.jobRun.create({ data: { kind: "EMBEDDING", total: 9 } });
    const { run, calls } = setUp();
    await expect(run()).rejects.toThrow("Another embedding run is still working");
    expect(calls).toEqual([]);
    expect(await prisma.jobRun.count()).toBe(1);
  });

  test("a run that was killed long ago does not block the next one, and neither does a tagging run", async () => {
    await addPhotos(1);
    const long = new Date(Date.now() - 60 * 60 * 1000);
    await prisma.jobRun.create({ data: { kind: "EMBEDDING", total: 9, startedAt: long } });
    await prisma.jobRun.create({ data: { kind: "TAGGING", total: 9 } });
    expect(await setUp().run()).toMatchObject({ status: "COMPLETED", succeeded: 1 });
  });

  test("a text that was done after the list was made is not paid for again", async () => {
    await addPhotos(2);
    const { run, calls, events } = setUp(async (text) => {
      // While the first photo is being embedded, the second one appears from somewhere else.
      if (text === caption(1)) {
        const { id: imageId } = await prisma.image.findUniqueOrThrow({ where: { imagePath: "photo-2.jpg" } });
        const sourceHash = fingerprint(photoInput({ subject: "red fox", caption: caption(2) }));
        await prisma.imageVector.create({ data: { imageId, model: "fake-model/2", sourceHash, embedding: [1, 0] } });
      }
      return good;
    });
    expect(await run()).toMatchObject({ succeeded: 1, stillWaiting: 0 });
    expect(calls).toHaveLength(1);
    expect(events.at(-1)).toMatchObject({ type: "finished", result: { outcome: "skipped" } });
  });
});

describe("when something goes wrong", () => {
  test("a broken embedding is never saved: it asks again, and logs both calls", async () => {
    await addPhotos(1);
    const { run } = setUp((_text, call) => (call === 1 ? tooShort : good));
    expect(await run()).toMatchObject({ succeeded: 1, failed: 0 });
    expect((await prisma.imageVector.findFirstOrThrow()).embedding).toEqual([0.6, 0.8]);
    const rows = await prisma.aiCall.findMany({ orderBy: { attempt: "asc" } });
    expect(rows.map(({ status, errorMessage }) => [status, errorMessage])).toEqual([
      ["INVALID_OUTPUT", "the embedding does not have 2 numbers"],
      ["SUCCEEDED", null],
    ]);
  });

  test("three broken embeddings: the text is left for the next run, and the rest go on", async () => {
    await addPhotos(2);
    const { run } = setUp((text) => (text === caption(1) ? tooShort : good));
    expect(await run()).toMatchObject({ status: "COMPLETED", succeeded: 1, failed: 1 });
    expect(await prisma.imageVector.count()).toBe(1);
    expect(await setUp().run()).toMatchObject({ total: 1, succeeded: 1 });
  });

  test("a busy AI: waits longer each time, then carries on", async () => {
    await addPhotos(1);
    const { run, waits, events } = setUp((_text, call) => (call < 3 ? busy() : good));
    expect(await run()).toMatchObject({ status: "COMPLETED", succeeded: 1 });
    expect(waits).toEqual([2000, 4000]);
    expect(events[0]).toMatchObject({ type: "retrying", kind: "photo", name: "photo-1.jpg", waitMs: 2000 });
  });

  test("three texts in a row without an answer stop the run", async () => {
    await addPhotos(5);
    expect(await setUp(busy).run()).toMatchObject({
      status: "FAILED",
      stopReason: "3 texts in a row got no answer. Last problem: Gemini answered 503: high demand",
      stillWaiting: 5,
    });
  });

  test("a refused key stops the run at once", async () => {
    await addPhotos(3);
    const { run, calls } = setUp(() => new AiProviderError("Gemini answered 403: bad key", false));
    expect(await run()).toMatchObject({ status: "FAILED", stopReason: "Gemini answered 403: bad key" });
    expect(calls).toHaveLength(1);
  });

  test("the budget stops the run before the next call, and the next run continues", async () => {
    await addPhotos(4);
    expect(await setUp(() => good, { budgetUsd: 0.0003 }).run()).toMatchObject({
      status: "STOPPED_BY_BUDGET",
      succeeded: 2,
      stillWaiting: 2,
    });
    const next = setUp();
    await next.run();
    expect(next.texts()).toEqual([caption(3), caption(4)]);
  });

  test("stopping it by hand keeps the embedding it already paid for", async () => {
    await addPhotos(3);
    const stop = new AbortController();
    const { run } = setUp(() => {
      stop.abort();
      return good;
    });
    expect(await run(stop.signal)).toMatchObject({ stopReason: "Stopped by hand", succeeded: 1, stillWaiting: 2 });
    expect(await prisma.imageVector.count()).toBe(1);
  });
});
