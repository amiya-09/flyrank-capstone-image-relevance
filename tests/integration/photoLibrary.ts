// A small photo library for the tests. The embeddings are short and made by hand, so it is easy to see how
// close each photo is to the post.
import type { PrismaClient } from "../../generated/prisma/client.js";
import { fingerprint, photoInput, postInput } from "../../src/services/embeddingText.js";

export const POST_ID = "3f0c4b43-55c9-4f6e-9d3a-0b8a4a1f0001";
/** An id that is not in the database. */
export const NOBODY = "3f0c4b43-55c9-4f6e-9d3a-0b8a4a1f9999";

const MODEL = "fake-model/2";

/** An embedding with exactly this similarity to the post, which points along [1, 0]. */
const at = (similarity: number) => [similarity, Math.sqrt(1 - similarity ** 2)];

export function photoLibrary(prisma: PrismaClient) {
  return {
    async addPost(expectedSubject: string | null = "red fox") {
      const text = { title: "The behavior of red foxes", content: "They listen for mice." };
      const sourceHash = fingerprint(postInput(text));
      await prisma.post.create({
        data: {
          id: POST_ID,
          ...text,
          expectedSubject,
          postVector: { create: { embedding: [1, 0], model: MODEL, sourceHash } },
        },
      });
    },

    async addPhoto(name: string, subject: string, similarity: number, confidence = 0.95) {
      const caption = `A ${subject}`;
      const sourceHash = fingerprint(photoInput({ subject, caption }));
      const image = await prisma.image.create({
        data: {
          imagePath: `${name}.jpg`,
          taggingStatus: "COMPLETED",
          metadata: {
            create: { subject, category: "animal", attributes: [], caption, confidence, isFlagged: confidence < 0.7 },
          },
          imageVector: { create: { embedding: at(similarity), model: MODEL, sourceHash } },
        },
      });
      return image.id;
    },
  };
}
