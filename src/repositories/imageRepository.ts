// Reads and writes images.
import type { PrismaClient } from "../../generated/prisma/client.js";

export interface ImageRepository {
  /** Adds the paths that are not there yet, waiting to be tagged. Returns how many were added. */
  addMissing(imagePaths: string[]): Promise<number>;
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
  };
}
