// What callers may send. Anything else gets a 400 that names the field.
import { z } from "zod";

/** Text that Postgres can store: it refuses the character with code 0. */
const text = (max: number) =>
  z
    .string("is required, and must be text")
    .trim()
    .min(1, "must not be empty")
    .max(max, `must be at most ${max} characters`)
    .refine((value) => !value.includes("\0"), "must not contain a null character");

/** Capitals do not matter, so "Amiya" and "amiya" are the same reviewer. */
export const reviewerNameSchema = z
  .string("is required, and must be text")
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._-]{1,39}$/, "must be 2 to 40 letters, digits, dots, dashes or underscores");

export const loginSchema = z.strictObject({
  name: reviewerNameSchema,
  password: z.string("is required, and must be text").min(1, "must not be empty").max(200, "must be at most 200 characters"),
});

/** Strict, so a caller who sends "reviewedBy" is told that it is not used, instead of being ignored. */
export const reviewSchema = z.discriminatedUnion("verdict", [
  z.strictObject({ verdict: z.literal("APPROVED"), note: text(500).optional() }),
  // Someone who sees the photo refused later needs to know why.
  z.strictObject({ verdict: z.literal("REJECTED"), note: text(500) }),
]);

export type ReviewInput = z.infer<typeof reviewSchema>;

export const newPostSchema = z.strictObject({
  title: text(200),
  content: text(20_000),
  expectedSubject: text(100),
});

export type NewPostInput = z.infer<typeof newPostSchema>;

/** How many rows a list returns, newest first. */
export const listQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
