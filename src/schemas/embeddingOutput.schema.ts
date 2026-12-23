// The checks an embedding has to pass before it is saved. One bad embedding would quietly spoil every
// ranking it is part of, because the numbers mean nothing to a person looking at them.
import { z } from "zod";

export type EmbeddingCheck = { ok: true; value: number[] } | { ok: false; problem: string };

export function checkEmbedding(values: unknown, dimensions: number): EmbeddingCheck {
  const schema = z
    // Zod's number() already refuses NaN and Infinity.
    .array(z.number({ error: "has a value that is not a number" }), { error: "is not a list of numbers" })
    .length(dimensions, { error: `does not have ${dimensions} numbers` })
    .refine((numbers) => numbers.some((number) => number !== 0), { error: "is all zeros" });

  const result = schema.safeParse(values);
  if (result.success) return { ok: true, value: result.data };
  return { ok: false, problem: `the embedding ${result.error.issues[0]?.message}` };
}
