// The seed command's rules, on a real Postgres.
import { afterAll, beforeEach, expect, test } from "vitest";
import { createDatabase } from "../../src/repositories/database.js";
import { createImageRepository } from "../../src/repositories/imageRepository.js";
import { createPostRepository } from "../../src/repositories/postRepository.js";
import { loadDataset } from "../../src/services/dataset.js";
import { seedDataset } from "../../src/services/seeding.js";
import { testDatabaseUrl } from "./testDatabase.js";

const database = createDatabase(testDatabaseUrl);
const { prisma } = database;
const dataset = await loadDataset("data");

function seed() {
  return seedDataset(dataset, "data/images", {
    images: createImageRepository(prisma),
    posts: createPostRepository(prisma),
  });
}

beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE "Image", "Post", "JobRun", "AiCall" CASCADE`;
});

afterAll(() => database.close());

test("adds every photo, waiting to be tagged, and every post with its subject", async () => {
  expect(await seed()).toEqual({
    images: { added: 50, alreadyThere: 0 },
    posts: { added: 24, alreadyThere: 0 },
  });
  expect(await prisma.image.count({ where: { taggingStatus: "PENDING" } })).toBe(50);
  expect(await prisma.post.count({ where: { expectedSubject: { not: null } } })).toBe(24);
});

test("running it twice adds nothing twice and leaves finished work alone", async () => {
  await seed();
  const imagePath = "data/images/image-001.jpg";
  await prisma.image.update({ where: { imagePath }, data: { taggingStatus: "COMPLETED" } });

  expect(await seed()).toEqual({
    images: { added: 0, alreadyThere: 50 },
    posts: { added: 0, alreadyThere: 24 },
  });
  expect(await prisma.image.count()).toBe(50);
  expect(await prisma.post.count()).toBe(24);
  const image = await prisma.image.findUniqueOrThrow({ where: { imagePath } });
  expect(image.taggingStatus).toBe("COMPLETED");
});

test("two runs at the same moment do not add anything twice", async () => {
  await Promise.all([seed(), seed()]);
  expect(await prisma.image.count()).toBe(50);
  expect(await prisma.post.count()).toBe(24);
});
