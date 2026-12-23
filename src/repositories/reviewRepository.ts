// Saves what people said about a suggestion. Reviews are history: a row is added, and never changed.
import type { PrismaClient, ReviewStatus } from "../../generated/prisma/client.js";
import type { Reviewer } from "./reviewerRepository.js";

export interface Review {
  id: string;
  /** The decision the reviewer was looking at. */
  decisionId: string;
  status: ReviewStatus;
  note: string | null;
  /** Empty only on reviews made before there was a login. */
  reviewedBy: string | null;
  reviewedAt: Date;
}

export interface NewReview {
  decisionId: string;
  status: ReviewStatus;
  note: string | null;
  reviewer: Reviewer;
}

/** A photo can get a new decision for the same post, for example after a limit changed. Reviews are about
 * the photo and the post, so they still count then. */
export interface PhotoForPost {
  postId: string;
  imageId: string;
}

export interface ReviewRepository {
  /**
   * Adds a review. If the newest review of this photo for this post is the same one, by the same
   * reviewer, nothing is added and that review is returned.
   */
  add(photo: PhotoForPost, review: NewReview): Promise<{ review: Review; added: boolean }>;
  /** All reviews of this photo for this post. The first one is the newest, and that one counts. */
  findAll(photo: PhotoForPost): Promise<Review[]>;
  /** The review that counts for each photo of a post, by image id. */
  findCurrent(postId: string): Promise<Map<string, Review>>;
}

const columns = {
  id: true,
  decisionId: true,
  reviewStatus: true,
  note: true,
  reviewedBy: true,
  reviewedAt: true,
} as const;

const newestFirst = { reviewedAt: "desc" } as const;

export function createReviewRepository(prisma: PrismaClient): ReviewRepository {
  return {
    add({ postId, imageId }, { decisionId, status, note, reviewer }) {
      return prisma.$transaction(async (tx) => {
        // Reviews of the same photo and post wait for each other here, so a double click is saved once.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`Review ${postId} ${imageId}`}))`;

        const last = await tx.reviewAction.findFirst({
          where: { decision: { postId, imageId } },
          orderBy: newestFirst,
          select: { ...columns, reviewerId: true },
        });
        const isSame =
          last?.decisionId === decisionId &&
          last.reviewStatus === status &&
          last.note === note &&
          last.reviewerId === reviewer.id;
        if (last && isSame) return { review: toReview(last), added: false };

        // Always later than the last one, so "the newest" is never a tie.
        const reviewedAt = new Date(Math.max(Date.now(), (last?.reviewedAt.getTime() ?? 0) + 1));
        const saved = await tx.reviewAction.create({
          data: { decisionId, reviewStatus: status, note, reviewerId: reviewer.id, reviewedBy: reviewer.name, reviewedAt },
          select: columns,
        });
        return { review: toReview(saved), added: true };
      });
    },

    async findAll(photo) {
      const rows = await prisma.reviewAction.findMany({
        where: { decision: photo },
        orderBy: newestFirst,
        select: columns,
      });
      return rows.map(toReview);
    },

    async findCurrent(postId) {
      const rows = await prisma.reviewAction.findMany({
        where: { decision: { postId } },
        orderBy: newestFirst,
        select: { ...columns, decision: { select: { imageId: true } } },
      });
      const current = new Map<string, Review>();
      for (const { decision, ...row } of rows) {
        if (decision.imageId && !current.has(decision.imageId)) current.set(decision.imageId, toReview(row));
      }
      return current;
    },
  };
}

type Row = Omit<Review, "status"> & { reviewStatus: ReviewStatus };

function toReview({ id, decisionId, reviewStatus, note, reviewedBy, reviewedAt }: Row): Review {
  return { id, decisionId, status: reviewStatus, note, reviewedBy, reviewedAt };
}
