-- CreateEnum
CREATE TYPE "MatchStatus" AS ENUM ('SUGGESTED', 'REJECTED', 'NO_MATCH');

-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "Post" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Post_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImageMetadata" (
    "id" TEXT NOT NULL,
    "imagePath" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "attributes" TEXT[],
    "caption" TEXT NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,
    "isFlagged" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImageMetadata_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImageVector" (
    "id" TEXT NOT NULL,
    "imageId" TEXT NOT NULL,
    "embedding" DOUBLE PRECISION[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImageVector_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PostVector" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "embedding" DOUBLE PRECISION[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PostVector_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatchDecision" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "imageId" TEXT,
    "status" "MatchStatus" NOT NULL,
    "reason" TEXT NOT NULL,
    "similarityScore" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MatchDecision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewAction" (
    "id" TEXT NOT NULL,
    "decisionId" TEXT NOT NULL,
    "reviewStatus" "ReviewStatus" NOT NULL,
    "note" TEXT,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReviewAction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ImageVector_imageId_key" ON "ImageVector"("imageId");

-- CreateIndex
CREATE UNIQUE INDEX "PostVector_postId_key" ON "PostVector"("postId");

-- CreateIndex
CREATE INDEX "MatchDecision_postId_idx" ON "MatchDecision"("postId");

-- CreateIndex
CREATE INDEX "MatchDecision_imageId_idx" ON "MatchDecision"("imageId");

-- CreateIndex
CREATE INDEX "MatchDecision_status_idx" ON "MatchDecision"("status");

-- AddForeignKey
ALTER TABLE "ImageVector" ADD CONSTRAINT "ImageVector_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES "ImageMetadata"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostVector" ADD CONSTRAINT "PostVector_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchDecision" ADD CONSTRAINT "MatchDecision_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchDecision" ADD CONSTRAINT "MatchDecision_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES "ImageMetadata"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewAction" ADD CONSTRAINT "ReviewAction_decisionId_fkey" FOREIGN KEY ("decisionId") REFERENCES "MatchDecision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
