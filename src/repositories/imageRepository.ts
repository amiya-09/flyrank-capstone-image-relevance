// Reads and writes images and their tags.
import type { PrismaClient } from "../../generated/prisma/client.js";
import type { ImageTags } from "../schemas/visionOutput.schema.js";

/**
 * A run that crashed leaves its image IN_PROGRESS. After this long, another run may take it over.
 * It is far longer than tagging one image can take.
 */
const STALE_CLAIM_MS = 15 * 60 * 1000;

export type TaggingClaim =
  | { outcome: "claimed"; imageId: string }
  | { outcome: "already-tagged"; tags: ImageTags; isFlagged: boolean }
  | { outcome: "busy" }
  | { outcome: "unknown-image" };

export interface ImageRepository {
  /** Adds the paths that are not there yet, waiting to be tagged. Returns how many were added. */
  addMissing(imagePaths: string[]): Promise<number>;
  /** Marks the image as IN_PROGRESS. Of two runs at the same moment, only one gets the claim. */
  claimForTagging(imagePath: string): Promise<TaggingClaim>;
  /** Saves the tags and marks the image as COMPLETED, both or neither. */
  saveTags(imageId: string, tags: ImageTags, isFlagged: boolean): Promise<void>;
  markFailed(imageId: string, reason: string): Promise<void>;
  /** Gives a claimed image back, so it is waiting to be tagged again. */
  release(imageId: string): Promise<void>;
}

export function createImageRepository(prisma: PrismaClient): ImageRepository {
  return {
    async addMissing(imagePaths) {
      // The database skips paths it already has, so two runs at the same time are safe too.
      const { count } = await prisma.image.createMany({
        data: imagePaths.map((imagePath) => ({ imagePath })),
        skipDuplicates: true,
      });
      return count;
    },

    async claimForTagging(imagePath) {
      const image = await prisma.image.findUnique({ where: { imagePath }, include: { metadata: true } });
      if (!image) return { outcome: "unknown-image" };

      const { id, taggingStatus, updatedAt, metadata } = image;
      if (taggingStatus === "COMPLETED" && metadata) {
        const { subject, category, attributes, caption, confidence, isFlagged } = metadata;
        const tags = { subject, category, attributes, caption, confidence } as ImageTags;
        return { outcome: "already-tagged", tags, isFlagged };
      }
      const isStale = Date.now() - updatedAt.getTime() > STALE_CLAIM_MS;
      if (taggingStatus === "IN_PROGRESS" && !isStale) return { outcome: "busy" };

      // Only works if nobody changed the row since we read it. That is what makes two runs safe.
      const { count } = await prisma.image.updateMany({
        where: { id, taggingStatus, updatedAt },
        data: { taggingStatus: "IN_PROGRESS", taggingError: null },
      });
      return count === 1 ? { outcome: "claimed", imageId: id } : { outcome: "busy" };
    },

    async saveTags(imageId, tags, isFlagged) {
      const data = { ...tags, isFlagged };
      await prisma.$transaction([
        prisma.imageMetadata.upsert({ where: { imageId }, create: { imageId, ...data }, update: data }),
        prisma.image.update({
          where: { id: imageId },
          data: { taggingStatus: "COMPLETED", taggingError: null },
        }),
      ]);
    },

    async markFailed(imageId, reason) {
      await prisma.image.update({
        where: { id: imageId },
        data: { taggingStatus: "FAILED", taggingError: reason },
      });
    },

    async release(imageId) {
      await prisma.image.updateMany({
        where: { id: imageId, taggingStatus: "IN_PROGRESS" },
        data: { taggingStatus: "PENDING" },
      });
    },
  };
}
