/**
 * How alike two embeddings are, from -1 to 1. Higher means closer in meaning.
 * It compares the direction the numbers point in, and ignores how big they are.
 */
export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) {
    throw new Error(`Cannot compare an embedding of ${a.length} numbers with one of ${b.length}`);
  }
  let dot = 0;
  let sizeA = 0;
  let sizeB = 0;
  for (const [i, x] of a.entries()) {
    const y = b[i] as number;
    dot += x * y;
    sizeA += x * x;
    sizeB += y * y;
  }
  if (sizeA === 0 || sizeB === 0) throw new Error("Cannot compare an embedding that is all zeros");
  return dot / Math.sqrt(sizeA * sizeB);
}
