// The shape of the files in data/: which photos we have, who took them, and the demo posts. The saved AI
// answers are in savedAnswers.schema.ts.
import { z } from "zod";

const text = z.string().trim().min(1);

export const imagesFileSchema = z.object({
  source: text,
  license: text,
  licenseUrl: z.url(),
  images: z
    .array(
      z.object({
        // Fixed ids, so the same photo has the same address in the API on every computer.
        id: z.uuid(),
        // Plain numbers on purpose: a name like "fox-1.jpg" would give the answer away.
        file: z.string().regex(/^image-\d{3}\.jpg$/, "must look like image-001.jpg"),
        photographer: text,
        photographerUrl: z.url(),
        sourceUrl: z.url(),
      }),
    )
    .min(1),
});

export const postsFileSchema = z
  .array(
    z.object({
      // Fixed ids, so seeding twice finds the same post instead of adding it again.
      id: z.uuid(),
      slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
      title: text,
      content: text,
      expectedSubject: text,
    }),
  )
  .min(1);

export type DemoImage = Pick<z.infer<typeof imagesFileSchema>["images"][number], "id" | "file">;

export type DemoPost = z.infer<typeof postsFileSchema>[number];
