-- Piece 7. Adds the people who may review (Reviewer) and their logins (ReviewerLogin), and links each
-- review to its reviewer. Written by `prisma migrate diff`. Old reviews keep an empty reviewer, so no
-- existing data can break it.

-- AlterTable
ALTER TABLE "ReviewAction" ADD COLUMN     "reviewerId" TEXT;

-- CreateTable
CREATE TABLE "Reviewer" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Reviewer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewerLogin" (
    "id" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReviewerLogin_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Reviewer_name_key" ON "Reviewer"("name");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewerLogin_tokenHash_key" ON "ReviewerLogin"("tokenHash");

-- CreateIndex
CREATE INDEX "ReviewerLogin_reviewerId_idx" ON "ReviewerLogin"("reviewerId");

-- AddForeignKey
ALTER TABLE "ReviewAction" ADD CONSTRAINT "ReviewAction_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "Reviewer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewerLogin" ADD CONSTRAINT "ReviewerLogin_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "Reviewer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

