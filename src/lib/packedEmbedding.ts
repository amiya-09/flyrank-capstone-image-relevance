// Writes the numbers of an embedding as one short text, for files that hold many of them. 768 numbers written
// out would make those files 3 times as big.
import { z } from "zod";

export function packEmbedding(embedding: readonly number[]): string {
  const bytes = Buffer.alloc(embedding.length * 4);
  embedding.forEach((value, index) => bytes.writeFloatLE(value, index * 4));
  return bytes.toString("base64");
}

function unpackEmbedding(text: string): number[] {
  const bytes = Buffer.from(text, "base64");
  return Array.from({ length: bytes.length / 4 }, (_, index) => bytes.readFloatLE(index * 4));
}

/** Reads the short text back into numbers. */
export const packedEmbeddingSchema = z
  .base64()
  .refine((text) => Buffer.from(text, "base64").length % 4 === 0, "is cut off")
  .transform(unpackEmbedding);
