// Reads the demo photos and posts from a folder and checks them before anything uses them.
import { open, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { z } from "zod";
import { type DemoImage, type DemoPost, imagesFileSchema, postsFileSchema } from "../schemas/dataset.schema.js";

export interface Dataset {
  /** `file` is the name inside the images folder, such as "image-001.jpg". */
  images: DemoImage[];
  posts: DemoPost[];
}

export class InvalidDatasetError extends Error {
  override name = "InvalidDatasetError";

  constructor(folder: string, problems: string[]) {
    super([`The dataset in ${folder} has problems:`, ...problems.map((p) => `  - ${p}`)].join("\n"));
  }
}

/** Throws one InvalidDatasetError that lists everything wrong, so it can all be fixed in one go. */
export async function loadDataset(folder: string): Promise<Dataset> {
  const problems: string[] = [];
  const credits = await readJson(folder, "images.json", imagesFileSchema, problems);
  const posts = await readJson(folder, "posts.json", postsFileSchema, problems);

  const images = credits?.images.map(({ id, file }) => ({ id, file })) ?? [];
  const imageFiles = images.map(({ file }) => file);
  if (credits) {
    problems.push(...repeated(imageFiles).map((file) => `images.json lists ${file} twice`));
    problems.push(...repeated(images.map(({ id }) => id)).map((id) => `two photos have the id ${id}`));
    problems.push(...(await checkImageFolder(path.join(folder, "images"), imageFiles)));
  }
  if (posts) {
    problems.push(...repeated(posts.map((post) => post.id)).map((id) => `two posts have the id ${id}`));
    problems.push(
      ...repeated(posts.map((post) => post.slug)).map((slug) => `two posts have the slug ${slug}`),
    );
  }

  if (!posts || problems.length > 0) throw new InvalidDatasetError(folder, problems);
  return { images, posts };
}

async function readJson<T>(
  folder: string,
  name: string,
  schema: z.ZodType<T>,
  problems: string[],
): Promise<T | undefined> {
  let json: unknown;
  try {
    json = JSON.parse(await readFile(path.join(folder, name), "utf8"));
  } catch (error) {
    problems.push(`${name} could not be read: ${(error as Error).message}`);
    return undefined;
  }
  const result = schema.safeParse(json);
  if (result.success) return result.data;
  problems.push(...result.error.issues.map((i) => `${name}, ${i.path.join(".")}: ${i.message}`));
  return undefined;
}

/** Every listed photo must be a real JPEG, and every photo in the folder must have its credit. */
async function checkImageFolder(folder: string, listed: string[]): Promise<string[]> {
  const present = new Set((await readdir(folder).catch(() => [])).filter((name) => name.endsWith(".jpg")));
  const problems = [...present]
    .filter((file) => !listed.includes(file))
    .map((file) => `images/${file} has no entry in images.json`);

  for (const file of new Set(listed)) {
    if (!present.has(file)) problems.push(`images/${file} is missing`);
    else if (!(await isJpeg(path.join(folder, file)))) problems.push(`images/${file} is not a JPEG`);
  }
  return problems;
}

async function isJpeg(file: string): Promise<boolean> {
  const handle = await open(file);
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(3), 0, 3, 0);
    return bytesRead === 3 && buffer.equals(Buffer.from([0xff, 0xd8, 0xff]));
  } finally {
    await handle.close();
  }
}

function repeated(values: string[]): string[] {
  return [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];
}
