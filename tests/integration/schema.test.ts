// Checks the rules the database itself enforces, on a real Postgres.
import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { createDatabase } from "../../src/repositories/database.js";
import { testDatabaseUrl } from "./testDatabase.js";

const database = createDatabase(testDatabaseUrl);
const { prisma } = database;

const UNIQUE_RULE_BROKEN = { code: "P2002" };

beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE "Image", "Post", "JobRun", "AiCall" CASCADE`;
});

afterAll(() => database.close());

function addImage(imagePath: string) {
  return prisma.image.create({ data: { imagePath } });
}

function addFoxPost() {
  return prisma.post.create({
    data: { title: "The behavior of red foxes", content: "...", expectedSubject: "red fox" },
  });
}

describe("images", () => {
  test("the same file cannot be added twice", async () => {
    await addImage("images/fox-1.jpg");
    await expect(addImage("images/fox-1.jpg")).rejects.toMatchObject(UNIQUE_RULE_BROKEN);
  });

  test("an image can be marked as failed, with the reason", async () => {
    const { id } = await addImage("images/blurry.jpg");
    const image = await prisma.image.update({
      where: { id },
      data: { taggingStatus: "FAILED", taggingError: "The model's answer was not valid JSON" },
    });
    expect(image.taggingStatus).toBe("FAILED");
  });

  test("an image has one embedding, so running the job twice cannot store a second", async () => {
    const image = await addImage("images/fox-1.jpg");
    const vector = { imageId: image.id, embedding: [0.1, 0.2], model: "m", sourceHash: "h" };
    await prisma.imageVector.create({ data: vector });
    await expect(prisma.imageVector.create({ data: vector })).rejects.toMatchObject(UNIQUE_RULE_BROKEN);
  });
});

describe("match decisions", () => {
  const thresholds = { similarityThreshold: 0.7, confidenceThreshold: 0.6 };

  test("one check can refuse the wolf at rank 1 and still suggest the fox at rank 2", async () => {
    const post = await addFoxPost();
    const wolf = await addImage("images/wolf-1.jpg");
    const fox = await addImage("images/fox-1.jpg");
    const shared = { checkId: "check-1", postId: post.id, ...thresholds };

    await prisma.matchDecision.createMany({
      data: [
        {
          ...shared,
          rank: 1,
          imageId: wolf.id,
          status: "REJECTED",
          reason: "Subject mismatch: expected red fox, detected wolf",
          similarityScore: 0.83,
          confidence: 0.95,
        },
        {
          ...shared,
          rank: 2,
          imageId: fox.id,
          status: "SUGGESTED",
          reason: "Subject, similarity and confidence all pass",
          similarityScore: 0.81,
          confidence: 0.94,
        },
      ],
    });

    const saved = await prisma.matchDecision.findMany({
      where: { checkId: "check-1" },
      orderBy: { rank: "asc" },
      include: { image: true },
    });
    expect(saved.map((row) => [row.rank, row.image?.imagePath, row.status])).toEqual([
      [1, "images/wolf-1.jpg", "REJECTED"],
      [2, "images/fox-1.jpg", "SUGGESTED"],
    ]);
  });

  test("two images cannot share a rank in the same check", async () => {
    const post = await addFoxPost();
    const decision = {
      checkId: "check-1",
      rank: 1,
      postId: post.id,
      status: "REJECTED",
      reason: "Similarity below the threshold",
    } as const;
    await prisma.matchDecision.create({ data: decision });
    await expect(prisma.matchDecision.create({ data: decision })).rejects.toMatchObject(UNIQUE_RULE_BROKEN);
  });

  test("a 'no match' answer is saved with a reason, and without an image or a rank", async () => {
    const post = await addFoxPost();
    const saved = await prisma.matchDecision.create({
      data: {
        checkId: "check-1",
        postId: post.id,
        status: "NO_MATCH",
        reason: "No confident match: no image passed all three checks",
        ...thresholds,
      },
    });
    expect(saved).toMatchObject({ imageId: null, rank: null, similarityScore: null });
  });
});

describe("AI costs", () => {
  test("failed calls and retries count towards what a job run has spent", async () => {
    const image = await addImage("images/fox-1.jpg");
    const run = await prisma.jobRun.create({ data: { kind: "TAGGING", total: 1 } });
    const call = { kind: "VISION", model: "m", imageId: image.id, jobRunId: run.id } as const;

    await prisma.aiCall.createMany({
      data: [
        { ...call, attempt: 1, status: "INVALID_OUTPUT", estimatedCostUsd: "0.0000015" },
        { ...call, attempt: 2, status: "SUCCEEDED", estimatedCostUsd: "0.0000025" },
      ],
    });

    const spent = await prisma.aiCall.aggregate({
      where: { jobRunId: run.id },
      _sum: { estimatedCostUsd: true },
      _count: true,
    });
    expect(spent._count).toBe(2);
    // Exact, because the column is a decimal. Floats would drift on amounts this small.
    expect(spent._sum.estimatedCostUsd?.toFixed()).toBe("0.000004");
  });
});

test("the columns we search by have an index", async () => {
  const rows = await prisma.$queryRaw<{ indexname: string }[]>`
    SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`;
  expect(rows.map((row) => row.indexname)).toEqual(
    expect.arrayContaining([
      "Image_imagePath_key",
      "Image_taggingStatus_idx",
      "ImageMetadata_imageId_key",
      "ImageVector_imageId_key",
      "PostVector_postId_key",
      "MatchDecision_checkId_rank_key",
      "MatchDecision_postId_createdAt_idx",
      "MatchDecision_imageId_idx",
      "MatchDecision_status_idx",
      "ReviewAction_decisionId_idx",
      "Reviewer_name_key",
      "ReviewerLogin_tokenHash_key",
      "ReviewerLogin_reviewerId_idx",
      "AiCall_jobRunId_idx",
      "AiCall_imageId_idx",
      "AiCall_postId_idx",
      "AiCall_createdAt_idx",
    ]),
  );
});
