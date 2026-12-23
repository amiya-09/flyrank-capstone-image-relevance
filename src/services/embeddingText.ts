// Decides which words of a photo and a post are turned into an embedding.
import { createHash } from "node:crypto";
import type { EmbeddingInput } from "../lib/aiClient.js";
import type { PostText, TaggedPhoto } from "../repositories/embeddingRepository.js";

/** The label is included because a caption can leave out the exact animal. */
export function photoInput({ subject, caption }: Pick<TaggedPhoto, "subject" | "caption">): EmbeddingInput {
  return { role: "document", title: subject, text: caption };
}

/**
 * The subject a person typed in is left out on purpose. The guard compares it with the photo later, and
 * that is only a second opinion if the ranking did not use it too.
 */
export function postInput({ title, content }: Pick<PostText, "title" | "content">): EmbeddingInput {
  return { role: "query", text: `${title}\n\n${content}` };
}

/** Changes when any of the words change, so an embedding of the old words can be spotted. */
export function fingerprint(input: EmbeddingInput): string {
  const words = input.role === "document" ? [input.role, input.title, input.text] : [input.role, input.text];
  return createHash("sha256").update(JSON.stringify(words)).digest("hex");
}
