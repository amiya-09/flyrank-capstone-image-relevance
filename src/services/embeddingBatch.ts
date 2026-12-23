// Makes the embeddings that are missing or out of date, first for the photos and then for the posts.
// batchRun.ts decides how fast, when to wait and when to stop.
import type { EmbeddingInput, EmbeddingModel } from "../lib/aiClient.js";
import type { ModelPrice } from "../lib/costTracker.js";
import type { Sleep } from "../lib/retry.js";
import type { AiCallRepository } from "../repositories/aiCallRepository.js";
import type { EmbeddingRepository, StoredVector, VectorStamp } from "../repositories/embeddingRepository.js";
import type { JobRunRepository } from "../repositories/jobRunRepository.js";
import { checkEmbedding } from "../schemas/embeddingOutput.schema.js";
import { askAi } from "./askAi.js";
import { type ItemOutcome, type RunLimits, type RunReport, runBatch } from "./batchRun.js";
import { fingerprint, photoInput, postInput } from "./embeddingText.js";

/** One photo or post that needs an embedding. */
interface Item {
  kind: "photo" | "post";
  id: string;
  /** What a person knows it by: the photo's path or the post's title. */
  name: string;
  input: EmbeddingInput;
  sourceHash: string;
}

interface ItemPosition extends Pick<Item, "kind" | "name"> {
  /** Counts from 1. */
  position: number;
  total: number;
}

export type EmbeddingEvent =
  | (ItemPosition & { type: "retrying"; reason: string; waitMs: number })
  | (ItemPosition & { type: "finished"; result: ItemOutcome; reason?: string });

export interface EmbeddingReport extends RunReport {
  /** Photos and posts that already had an up-to-date embedding when the run started. */
  alreadyDone: number;
  /** Photos without tags. They have no text to embed yet. */
  untaggedPhotos: number;
}

export interface EmbeddingBatch {
  run(options?: { signal?: AbortSignal; onEvent?: (event: EmbeddingEvent) => void }): Promise<EmbeddingReport>;
}

/** Two runs at once would pay for the same texts, so the second one does not start. */
export class AnotherRunError extends Error {
  override name = "AnotherRunError";
}

interface EmbeddingBatchDependencies extends RunLimits {
  model: EmbeddingModel;
  price: ModelPrice;
  embeddings: EmbeddingRepository;
  aiCalls: Pick<AiCallRepository, "record">;
  jobRuns: JobRunRepository;
  /** How many answers may break the rules before we leave a text for the next run. */
  maxAttempts: number;
  sleep: Sleep;
}

export function createEmbeddingBatch(deps: EmbeddingBatchDependencies): EmbeddingBatch {
  const { model, price, embeddings, jobRuns, maxAttempts } = deps;

  async function findItems(): Promise<{ items: Item[]; alreadyDone: number }> {
    const [photos, posts] = await Promise.all([embeddings.findTaggedPhotos(), embeddings.findPosts()]);
    const all = [
      ...photos.map((photo) => ({
        kind: "photo" as const,
        id: photo.imageId,
        name: photo.imagePath,
        input: photoInput(photo),
        vector: photo.vector,
      })),
      ...posts.map((post) => ({
        kind: "post" as const,
        id: post.postId,
        name: post.title,
        input: postInput(post),
        vector: post.vector,
      })),
    ];
    const items = all.flatMap(({ vector, ...item }) => {
      const sourceHash = fingerprint(item.input);
      const isDone = vector?.model === model.space && vector.sourceHash === sourceHash;
      return isDone ? [] : [{ ...item, sourceHash }];
    });
    return { items, alreadyDone: all.length - items.length };
  }

  const isStored = ({ kind, id }: Item, stamp: VectorStamp) =>
    kind === "photo" ? embeddings.hasPhotoVector(id, stamp) : embeddings.hasPostVector(id, stamp);

  const save = ({ kind, id }: Item, vector: StoredVector) =>
    kind === "photo" ? embeddings.savePhotoVector(id, vector) : embeddings.savePostVector(id, vector);

  return {
    async run({ signal, onEvent = () => {} } = {}) {
      await jobRuns.closeAbandoned("EMBEDDING");
      const { items, alreadyDone } = await findItems();
      const total = items.length;

      const report = await runBatch({
        ...deps,
        items,
        itemsName: "texts",
        async startRun() {
          const id = await jobRuns.startAlone("EMBEDDING", total);
          if (id) return id;
          throw new AnotherRunError(
            "Another embedding run is still working, so this one did not start.\n" +
              "If that run was killed, try again 15 minutes after it stopped.",
          );
        },
        signal,
        onRetry: ({ kind, name }, position, reason, waitMs) =>
          onEvent({ type: "retrying", kind, name, position, total, reason, waitMs }),
        async doItem(item, position, { beforeCall, aiCalls, retry }) {
          const { kind, name, id, input, sourceHash } = item;
          const finish = (result: ItemOutcome, reason?: string) => {
            onEvent({ type: "finished", kind, name, position, total, result, ...(reason && { reason }) });
            return result;
          };

          // Another run may have finished between making the list and starting this run.
          const stamp = { model: model.space, sourceHash };
          if (await isStored(item, stamp)) return finish({ outcome: "skipped" });

          const answer = await askAi({
            async call() {
              await beforeCall();
              return model.embed(input);
            },
            check: (reply) => checkEmbedding(reply.embedding, model.dimensions),
            log: { kind: "EMBEDDING", model: model.name, ...(kind === "photo" ? { imageId: id } : { postId: id }) },
            price,
            aiCalls,
            maxAttempts,
            retry,
          });
          if (answer.outcome === "provider-error") return finish(answer);
          if (answer.outcome === "no-valid-answer") return finish({ outcome: "failed" }, answer.reason);

          await save(item, { ...stamp, embedding: answer.value });
          return finish({ outcome: "succeeded" });
        },
      });
      return { ...report, alreadyDone, untaggedPhotos: await embeddings.countUntaggedPhotos() };
    },
  };
}
