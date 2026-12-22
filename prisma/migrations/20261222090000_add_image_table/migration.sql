-- Gives every image its own row, so an image can exist (and wait to be tagged) before it has tags.
-- Before this, the file path lived on the tags themselves (ImageMetadata.imagePath).
--
-- `prisma migrate diff` wrote the table and constraints. The copy step in the middle is by hand,
-- because the generated version fails on a database that already holds tagged images.

-- CreateEnum
CREATE TYPE "TaggingStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'NEEDS_RETAGGING');

-- CreateTable
CREATE TABLE "Image" (
    "id" TEXT NOT NULL,
    "imagePath" TEXT NOT NULL,
    "taggingStatus" "TaggingStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Image_pkey" PRIMARY KEY ("id")
);

-- Copy: each existing set of tags gets an Image row, and points to it. Reusing the same id keeps
-- the two easy to pair up. They already have tags, so their tagging is COMPLETED.
ALTER TABLE "ImageMetadata" ADD COLUMN "imageId" TEXT;

INSERT INTO "Image" ("id", "imagePath", "taggingStatus", "createdAt", "updatedAt")
SELECT "id", "imagePath", 'COMPLETED', "createdAt", "updatedAt" FROM "ImageMetadata";

UPDATE "ImageMetadata" SET "imageId" = "id";

-- AlterTable
ALTER TABLE "ImageMetadata" ALTER COLUMN "imageId" SET NOT NULL;
ALTER TABLE "ImageMetadata" DROP COLUMN "imagePath";

-- CreateIndex
CREATE UNIQUE INDEX "ImageMetadata_imageId_key" ON "ImageMetadata"("imageId");

-- AddForeignKey
ALTER TABLE "ImageMetadata" ADD CONSTRAINT "ImageMetadata_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES "Image"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
