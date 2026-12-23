// The checks an answer from the vision model has to pass before anything uses it.
import { z } from "zod";

export const IMAGE_CATEGORIES = ["animal", "food", "object", "place", "person", "vehicle", "other"] as const;

export const visionOutputSchema = z.object({
  // Lower case, so "Red Fox" and "red fox" are saved the same way.
  subject: z.string().trim().toLowerCase().min(1).max(60),
  category: z.enum(IMAGE_CATEGORIES),
  attributes: z.array(z.string().trim().min(1).max(60)).min(1).max(10),
  caption: z.string().trim().min(1).max(300),
  // Not turned into a number for the model: "0.9" in quotes is a wrong answer.
  confidence: z.number().min(0).max(1),
});

export type ImageTags = z.infer<typeof visionOutputSchema>;

/** The same rules as JSON Schema, sent along so the model knows what we expect. */
export const visionAnswerJsonSchema = z.toJSONSchema(visionOutputSchema, { io: "input" });

export type VisionOutputCheck = { ok: true; value: ImageTags } | { ok: false; problem: string };

export function checkVisionOutput(text: string): VisionOutputCheck {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, problem: "the answer is not valid JSON" };
  }
  const result = visionOutputSchema.safeParse(json);
  if (result.success) return { ok: true, value: result.data };
  const problems = result.error.issues.map(
    (issue) => `${issue.path.join(".") || "answer"}: ${issue.message}`,
  );
  return { ok: false, problem: problems.join("; ") };
}
