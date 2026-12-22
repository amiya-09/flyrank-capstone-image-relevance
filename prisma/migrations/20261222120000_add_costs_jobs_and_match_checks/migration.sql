-- Piece 1. Adds the cost log (AiCall), job runs (JobRun), the subject each post expects, and what is
-- needed to save a check of several images. It also makes "imageId" mean the image in every table.
--
-- `prisma migrate diff` wrote the tables and constraints. The parts marked "by hand" keep existing
-- data, because the generated version fails on a database that already holds embeddings or decisions.
--
-- The unique index comes first on purpose. It is the only step that existing data can break (if the
-- same imagePath was added twice), and Prisma does not undo the steps before a failed one. Failing
-- first leaves the database unchanged. Then remove the duplicate, run
-- `npx prisma migrate resolve --rolled-back <this folder's name>`, and migrate again.

-- CreateIndex
CREATE UNIQUE INDEX "Image_imagePath_key" ON "Image"("imagePath");

-- CreateEnum
CREATE TYPE "JobKind" AS ENUM ('TAGGING', 'EMBEDDING');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('RUNNING', 'COMPLETED', 'STOPPED_BY_BUDGET', 'FAILED');

-- CreateEnum
CREATE TYPE "AiCallKind" AS ENUM ('VISION', 'EMBEDDING');

-- CreateEnum
CREATE TYPE "AiCallStatus" AS ENUM ('SUCCEEDED', 'INVALID_OUTPUT', 'ERROR');

-- AlterEnum
ALTER TYPE "TaggingStatus" ADD VALUE 'FAILED';

-- DropForeignKey
ALTER TABLE "ImageVector" DROP CONSTRAINT "ImageVector_imageId_fkey";

-- DropForeignKey
ALTER TABLE "MatchDecision" DROP CONSTRAINT "MatchDecision_imageId_fkey";

-- Move existing links by hand: "imageId" used to hold the id of the tags, now it holds the id of the
-- image. The tags know which image they belong to.
UPDATE "ImageVector" SET "imageId" = "ImageMetadata"."imageId"
FROM "ImageMetadata" WHERE "ImageVector"."imageId" = "ImageMetadata"."id";

UPDATE "MatchDecision" SET "imageId" = "ImageMetadata"."imageId"
FROM "ImageMetadata" WHERE "MatchDecision"."imageId" = "ImageMetadata"."id";

-- DropIndex
DROP INDEX "MatchDecision_postId_idx";

-- AlterTable
ALTER TABLE "Image" ADD COLUMN     "taggingError" TEXT;

-- AlterTable
-- By hand: nobody recorded the model or text of older embeddings. "unknown" never matches a real
-- model, so the embedding job will see them as out of date and make them again.
ALTER TABLE "ImageVector" ADD COLUMN     "model" TEXT NOT NULL DEFAULT 'unknown',
ADD COLUMN     "sourceHash" TEXT NOT NULL DEFAULT 'unknown';
ALTER TABLE "ImageVector" ALTER COLUMN "model" DROP DEFAULT,
ALTER COLUMN "sourceHash" DROP DEFAULT;

-- AlterTable
ALTER TABLE "MatchDecision" ADD COLUMN     "checkId" TEXT,
ADD COLUMN     "confidence" DOUBLE PRECISION,
ADD COLUMN     "confidenceThreshold" DOUBLE PRECISION,
ADD COLUMN     "rank" INTEGER,
ADD COLUMN     "similarityThreshold" DOUBLE PRECISION;

-- By hand: each older decision becomes a check of its own. Its confidence and thresholds were never
-- recorded, so they stay empty instead of being guessed.
UPDATE "MatchDecision" SET "checkId" = "id", "rank" = CASE WHEN "imageId" IS NULL THEN NULL ELSE 1 END;
ALTER TABLE "MatchDecision" ALTER COLUMN "checkId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Post" ADD COLUMN     "expectedSubject" TEXT;

-- AlterTable
ALTER TABLE "PostVector" ADD COLUMN     "model" TEXT NOT NULL DEFAULT 'unknown',
ADD COLUMN     "sourceHash" TEXT NOT NULL DEFAULT 'unknown';
ALTER TABLE "PostVector" ALTER COLUMN "model" DROP DEFAULT,
ALTER COLUMN "sourceHash" DROP DEFAULT;

-- CreateTable
CREATE TABLE "JobRun" (
    "id" TEXT NOT NULL,
    "kind" "JobKind" NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'RUNNING',
    "total" INTEGER NOT NULL,
    "succeeded" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "stopReason" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "JobRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiCall" (
    "id" TEXT NOT NULL,
    "kind" "AiCallKind" NOT NULL,
    "model" TEXT NOT NULL,
    "status" "AiCallStatus" NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "estimatedCostUsd" DECIMAL(12,8) NOT NULL,
    "errorMessage" TEXT,
    "imageId" TEXT,
    "postId" TEXT,
    "jobRunId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiCall_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AiCall_jobRunId_idx" ON "AiCall"("jobRunId");

-- CreateIndex
CREATE INDEX "AiCall_imageId_idx" ON "AiCall"("imageId");

-- CreateIndex
CREATE INDEX "AiCall_postId_idx" ON "AiCall"("postId");

-- CreateIndex
CREATE INDEX "AiCall_createdAt_idx" ON "AiCall"("createdAt");

-- CreateIndex
CREATE INDEX "Image_taggingStatus_idx" ON "Image"("taggingStatus");

-- CreateIndex
CREATE INDEX "MatchDecision_postId_createdAt_idx" ON "MatchDecision"("postId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "MatchDecision_checkId_rank_key" ON "MatchDecision"("checkId", "rank");

-- CreateIndex
CREATE INDEX "ReviewAction_decisionId_idx" ON "ReviewAction"("decisionId");

-- AddForeignKey
ALTER TABLE "ImageVector" ADD CONSTRAINT "ImageVector_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES "Image"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchDecision" ADD CONSTRAINT "MatchDecision_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES "Image"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiCall" ADD CONSTRAINT "AiCall_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES "Image"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiCall" ADD CONSTRAINT "AiCall_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiCall" ADD CONSTRAINT "AiCall_jobRunId_fkey" FOREIGN KEY ("jobRunId") REFERENCES "JobRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;
