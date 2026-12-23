// Reads and writes images and their tags.
import type { ImageMetadata, PrismaClient } from "../../generated/prisma/client.js";
import type { ImageTags } from "../schemas/visionOutput.schema.js";

/**
 * A run that crashed leaves its image IN_PROGRESS. After this long, another run may take it over.
 * It is longer than tagging one image can take, even with every retry and every wait.
 */
const STALE_CLAIM_MS = 15 * 60 * 1000;

export type TaggingClaim =
  | { outcome: "claimed"; imageId: string }
  | { outcome: "already-tagged"; tags: ImageTags; isFlagged: boolean }
  | { outcome: "busy" }
  | { outcome: "unknown-image" };

export interface LibraryCounts {
  tagged: number;
  /** How many of the tagged ones are flagged. */
  flagged: number;
  failed: number;
  /** Everything else, so also a photo that another run is tagging right now. */
  waiting: number;
}

export interface NewImage {
  id: string;
  imagePath: string;
}

export interface ImageRepository {
  /**
   * Adds the images whose path is not there yet, waiting to be tagged. An image that is already there keeps
   * its own id. Returns how many were added.
   */
  addMissing(images: NewImage[]): Promise<number>;
  /**
   * The paths that need tags, in order. Leaves out FAILED images: asking again would most likely cost
   * the same and fail the same way, so a person decides.
   */
  findWaiting(): Promise<string[]>;
  countLibrary(): Promise<LibraryCounts>;
  /** The tags of every tagged image, found by its path. */
  findAllTags(): Promise<Map<string, ImageTags>>;
  findId(imagePath: string): Promise<string | undefined>;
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
    async addMissing(images) {
      // The database skips paths it already has, so two runs at the same time are safe too.
      const { count } = await prisma.image.createMany({
        data: images.map(({ id, imagePath }) => ({ id, imagePath })),
        skipDuplicates: true,
      });
      return count;
    },

    async findWaiting() {
      const images = await prisma.image.findMany({
        where: {
          OR: [
            { taggingStatus: { in: ["PENDING", "NEEDS_RETAGGING"] } },
            { taggingStatus: "IN_PROGRESS", updatedAt: { lt: new Date(Date.now() - STALE_CLAIM_MS) } },
          ],
        },
        orderBy: { imagePath: "asc" },
        select: { imagePath: true },
      });
      return images.map((image) => image.imagePath);
    },

    async countLibrary() {
      const [all, tagged, flagged, failed] = await Promise.all([
        prisma.image.count(),
        prisma.image.count({ where: { taggingStatus: "COMPLETED" } }),
        prisma.image.count({ where: { taggingStatus: "COMPLETED", metadata: { isFlagged: true } } }),
        prisma.image.count({ where: { taggingStatus: "FAILED" } }),
      ]);
      return { tagged, flagged, failed, waiting: all - tagged - failed };
    },

    async findAllTags() {
      const images = await prisma.image.findMany({
        where: { taggingStatus: "COMPLETED" },
        select: { imagePath: true, metadata: true },
      });
      return new Map(images.flatMap(({ imagePath, metadata }) => (metadata ? [[imagePath, toTags(metadata)]] : [])));
    },

    async findId(imagePath) {
      return (await prisma.image.findUnique({ where: { imagePath }, select: { id: true } }))?.id;
    },

    async claimForTagging(imagePath) {
      const image = await prisma.image.findUnique({ where: { imagePath }, include: { metadata: true } });
      if (!image) return { outcome: "unknown-image" };

      const { id, taggingStatus, updatedAt, metadata } = image;
      if (taggingStatus === "COMPLETED" && metadata) {
        return { outcome: "already-tagged", tags: toTags(metadata), isFlagged: metadata.isFlagged };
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

/** Only checked answers are ever saved, so the category is one we know. */
function toTags({ subject, category, attributes, caption, confidence }: ImageMetadata): ImageTags {
  return { subject, category, attributes, caption, confidence } as ImageTags;
}
