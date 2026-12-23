// The shape of a file with saved AI answers: what the AI said about every demo photo, and the embeddings of the
// photos and posts. The demo seed loads one, and the eval has its own three.
import { z } from "zod";
import { packedEmbeddingSchema } from "../lib/packedEmbedding.js";
import { visionOutputSchema } from "./visionOutput.schema.js";

const vectorColumns = {
  /** Fingerprint of the text that was embedded. */
  sourceHash: z.string(),
  embedding: packedEmbeddingSchema,
};

// The tags go through the same checks as an answer that comes straight from the AI.
export const savedPhotoSchema = visionOutputSchema.extend({ file: z.string(), ...vectorColumns });

export const savedAnswersSchema = z.object({
  recordedAt: z.iso.date(),
  embeddingModel: z.string(),
  photos: z.array(savedPhotoSchema),
  posts: z.array(z.object({ slug: z.string(), ...vectorColumns })),
});

export type SavedAnswers = z.output<typeof savedAnswersSchema>;

/** How it is written to the file. */
export type SavedAnswersFile = z.input<typeof savedAnswersSchema>;
