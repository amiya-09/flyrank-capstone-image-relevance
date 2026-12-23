import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { InvalidDatasetError, loadDataset } from "../../src/services/dataset.js";

describe("the real dataset in data/", () => {
  test("has 50 photos with credits and 24 posts with a subject, and passes every check", async () => {
    const { images, posts } = await loadDataset("data");
    expect(images).toHaveLength(50);
    expect(posts).toHaveLength(24);
  });
});

describe("a dataset with mistakes", () => {
  let folder: string;

  beforeEach(async () => {
    folder = await mkdtemp(path.join(tmpdir(), "dataset-"));
    await cp("data", folder, { recursive: true });
  });

  afterEach(() => rm(folder, { recursive: true }));

  async function problems(): Promise<string> {
    const error: unknown = await loadDataset(folder).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(InvalidDatasetError);
    return (error as InvalidDatasetError).message;
  }

  async function edit(name: string, change: (json: any) => void) {
    const file = path.join(folder, name);
    const json: unknown = JSON.parse(await readFile(file, "utf8"));
    change(json);
    await writeFile(file, JSON.stringify(json));
  }

  test("a listed photo that is missing", async () => {
    await rm(path.join(folder, "images/image-007.jpg"));
    expect(await problems()).toContain("images/image-007.jpg is missing");
  });

  test("a photo without a credit", async () => {
    await cp(path.join(folder, "images/image-001.jpg"), path.join(folder, "images/image-999.jpg"));
    expect(await problems()).toContain("images/image-999.jpg has no entry in images.json");
  });

  test("a web page saved as a photo", async () => {
    await writeFile(path.join(folder, "images/image-003.jpg"), "<html>403 Forbidden</html>");
    expect(await problems()).toContain("images/image-003.jpg is not a JPEG");
  });

  test("a file name that gives the answer away", async () => {
    await edit("images.json", (json) => (json.images[0].file = "red-fox.jpg"));
    expect(await problems()).toContain("images.json, images.0.file: must look like image-001.jpg");
  });

  test("a post without a subject", async () => {
    await edit("posts.json", (json) => (json[0].expectedSubject = " "));
    expect(await problems()).toContain("posts.json, 0.expectedSubject");
  });

  test("two posts with the same id", async () => {
    await edit("posts.json", (json) => (json[1].id = json[0].id));
    expect(await problems()).toContain("two posts have the id");
  });

  test("two photos with the same id", async () => {
    await edit("images.json", (json) => (json.images[1].id = json.images[0].id));
    expect(await problems()).toContain("two photos have the id");
  });

  test("broken JSON is named, and other problems are still listed with it", async () => {
    await writeFile(path.join(folder, "posts.json"), "[{");
    await rm(path.join(folder, "images/image-007.jpg"));
    const message = await problems();
    expect(message).toContain("posts.json could not be read");
    expect(message).toContain("images/image-007.jpg is missing");
  });
});
