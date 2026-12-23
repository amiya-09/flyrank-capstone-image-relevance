// Reads and writes the reviewers and their logins.
import type { PrismaClient } from "../../generated/prisma/client.js";

export interface Reviewer {
  id: string;
  name: string;
}

export interface ReviewerRepository {
  findByName(name: string): Promise<(Reviewer & { passwordHash: string }) | undefined>;
  /** Adds the reviewer, or gives an existing one a new password. That also ends their logins. */
  setPassword(name: string, passwordHash: string): Promise<"added" | "changed">;
  /** Saves a login, and removes the ones of this reviewer that have run out. */
  addLogin(login: { reviewerId: string; tokenHash: string; createdAt: Date; expiresAt: Date }): Promise<void>;
  findByToken(tokenHash: string, now: Date): Promise<Reviewer | undefined>;
}

export function createReviewerRepository(prisma: PrismaClient): ReviewerRepository {
  return {
    async findByName(name) {
      const select = { id: true, name: true, passwordHash: true } as const;
      return (await prisma.reviewer.findUnique({ where: { name }, select })) ?? undefined;
    },

    setPassword(name, passwordHash) {
      return prisma.$transaction(async (tx) => {
        const before = await tx.reviewer.findUnique({ where: { name }, select: { id: true } });
        await tx.reviewer.upsert({ where: { name }, create: { name, passwordHash }, update: { passwordHash } });
        if (!before) return "added";
        await tx.reviewerLogin.deleteMany({ where: { reviewerId: before.id } });
        return "changed";
      });
    },

    async addLogin(login) {
      await prisma.$transaction([
        prisma.reviewerLogin.deleteMany({
          where: { reviewerId: login.reviewerId, expiresAt: { lte: login.createdAt } },
        }),
        prisma.reviewerLogin.create({ data: login }),
      ]);
    },

    async findByToken(tokenHash, now) {
      const login = await prisma.reviewerLogin.findUnique({
        where: { tokenHash, expiresAt: { gt: now } },
        select: { reviewer: { select: { id: true, name: true } } },
      });
      return login?.reviewer;
    },
  };
}
