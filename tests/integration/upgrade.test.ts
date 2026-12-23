// Runs the piece 1 migration, and every one after it, on a database that already holds data, to prove
// nothing is lost.
// It uses its own scratch database, because the shared test database is already up to date.
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createDatabase, type Database } from "../../src/repositories/database.js";
import { testDatabaseUrl } from "./testDatabase.js";

const MIGRATION = "20261222120000_add_costs_jobs_and_match_checks";
const SCRATCH_NAME = "image_relevance_upgrade_test";

const scratchUrl = new URL(testDatabaseUrl);
scratchUrl.pathname = `/${SCRATCH_NAME}`;

const admin = createDatabase(testDatabaseUrl);
let scratch: Database;

function runSql(args: string[], input?: string) {
  execFileSync("npx", ["prisma", "db", "execute", ...args], {
    env: { ...process.env, DATABASE_URL: scratchUrl.href },
    input,
    encoding: "utf8",
    stdio: "pipe",
  });
}

const allMigrations = readdirSync("prisma/migrations")
  .filter((name) => /^\d+_/.test(name))
  .sort();

const applyMigration = (name: string) => runSql(["--file", `prisma/migrations/${name}/migration.sql`]);

const addImageSql = (id: string, path: string) =>
  `INSERT INTO "Image" ("id", "imagePath", "taggingStatus", "updatedAt")
     VALUES ('${id}', '${path}', 'COMPLETED', now());`;

beforeAll(async () => {
  await admin.prisma.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${SCRATCH_NAME}" WITH (FORCE)`);
  await admin.prisma.$executeRawUnsafe(`CREATE DATABASE "${SCRATCH_NAME}"`);

  for (const name of allMigrations.filter((name) => name < MIGRATION)) applyMigration(name);

  // The image and its tags have different ids on purpose. That is the case the migration must fix.
  runSql(
    ["--stdin"],
    `${addImageSql("image-1", "images/fox-1.jpg")}
     INSERT INTO "ImageMetadata" ("id", "imageId", "subject", "category", "caption", "confidence", "isFlagged", "updatedAt")
       VALUES ('tags-1', 'image-1', 'red fox', 'animal', 'A red fox', 0.94, false, now());
     INSERT INTO "ImageVector" ("id", "imageId", "embedding") VALUES ('vector-1', 'tags-1', '{0.1,0.2}');
     INSERT INTO "Post" ("id", "title", "content", "updatedAt") VALUES ('post-1', 'Red foxes', '...', now());
     INSERT INTO "PostVector" ("id", "postId", "embedding") VALUES ('vector-2', 'post-1', '{0.1,0.2}');
     INSERT INTO "MatchDecision" ("id", "postId", "imageId", "status", "reason", "similarityScore")
       VALUES ('decision-1', 'post-1', 'tags-1', 'SUGGESTED', 'It fits', 0.8),
              ('decision-2', 'post-1', NULL, 'NO_MATCH', 'Nothing fits', NULL);
     INSERT INTO "ReviewAction" ("id", "decisionId", "reviewStatus") VALUES ('review-1', 'decision-1', 'APPROVED');`,
  );

  scratch = createDatabase(scratchUrl.href);

  // A file that was added twice makes the migration fail. That must leave nothing behind, so the
  // real run below only works if the failed one was undone completely.
  runSql(["--stdin"], addImageSql("copy", "images/fox-1.jpg"));
  expect(() => applyMigration(MIGRATION)).toThrow();
  runSql(["--stdin"], `DELETE FROM "Image" WHERE "id" = 'copy'`);

  applyMigration(MIGRATION);
  for (const name of allMigrations.filter((name) => name > MIGRATION)) applyMigration(name);
}, 60_000);

afterAll(async () => {
  await scratch?.close();
  await admin.prisma.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${SCRATCH_NAME}" WITH (FORCE)`);
  await admin.close();
});

test("old embeddings now point at the image, and count as out of date", async () => {
  const image = await scratch.prisma.imageVector.findUniqueOrThrow({ where: { id: "vector-1" } });
  expect(image).toMatchObject({ imageId: "image-1", embedding: [0.1, 0.2], model: "unknown", sourceHash: "unknown" });

  const post = await scratch.prisma.postVector.findUniqueOrThrow({ where: { id: "vector-2" } });
  expect(post).toMatchObject({ postId: "post-1", model: "unknown", sourceHash: "unknown" });
});

test("old decisions keep their image, score, reason and review", async () => {
  const decision = await scratch.prisma.matchDecision.findUniqueOrThrow({
    where: { id: "decision-1" },
    include: { image: true, reviewActions: true },
  });
  expect(decision).toMatchObject({
    checkId: "decision-1",
    rank: 1,
    reason: "It fits",
    similarityScore: 0.8,
    // Nobody recorded these at the time, so they stay empty instead of being guessed.
    confidence: null,
    similarityThreshold: null,
    confidenceThreshold: null,
    image: { imagePath: "images/fox-1.jpg" },
  });
  // There was no login yet, so nobody knows who this was.
  expect(decision.reviewActions).toMatchObject([
    { id: "review-1", reviewStatus: "APPROVED", reviewedBy: null, reviewerId: null },
  ]);
});

test("an old 'no match' decision still has no image and no rank", async () => {
  const decision = await scratch.prisma.matchDecision.findUniqueOrThrow({ where: { id: "decision-2" } });
  expect(decision).toMatchObject({ checkId: "decision-2", imageId: null, rank: null });
});
