// The answer key: which photos a person says are right for each demo post.
// It lives outside src/ and data/, and is left out of the Docker image, so the app cannot read it.
import { readFile } from "node:fs/promises";
import { z } from "zod";

const answerKeySchema = z.array(
  z.object({
    /** The post's slug in data/posts.json. */
    post: z.string(),
    /** "tune" posts are for setting the thresholds. "test" posts are only for the final score. */
    split: z.enum(["tune", "test"]),
    /** Any of these is a right answer. Empty means the right answer is "no confident match". */
    correctImages: z.array(z.string()),
  }),
);

export type AnswerKey = z.infer<typeof answerKeySchema>;

export async function loadAnswerKey(): Promise<AnswerKey> {
  const file = new URL("./answer-key.json", import.meta.url);
  return answerKeySchema.parse(JSON.parse(await readFile(file, "utf8")));
}
