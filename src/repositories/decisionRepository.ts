// Saves what the guard decided. Decisions are history: a row is added, and never changed.
import { randomUUID } from "node:crypto";
import type { MatchStatus, PrismaClient } from "../../generated/prisma/client.js";

/** One row of a check. `rank` and `imageId` are empty where they do not apply (see schema.prisma). */
export interface NewDecision {
  rank: number | null;
  imageId: string | null;
  status: MatchStatus;
  reason: string;
  similarityScore: number | null;
  confidence: number | null;
  similarityThreshold: number;
  confidenceThreshold: number;
}

export interface SavedDecision extends Omit<NewDecision, "similarityThreshold" | "confidenceThreshold"> {
  id: string;
  createdAt: Date;
  /** Empty only on decisions made before thresholds were recorded. */
  similarityThreshold: number | null;
  confidenceThreshold: number | null;
}

export interface DecisionRepository {
  /**
   * Saves all rows of one check of the closest photos, or none. If the last such check of this post had
   * exactly the same result, nothing is added and the rows of that check are returned.
   */
  saveCheck(postId: string, rows: readonly NewDecision[]): Promise<SavedDecision[]>;
  /** The same for one photo that somebody picked. It is compared with the last check of that photo. */
  savePickedPhoto(postId: string, row: NewDecision & { imageId: string }): Promise<SavedDecision>;
}

const columns = {
  id: true,
  createdAt: true,
  rank: true,
  imageId: true,
  status: true,
  reason: true,
  similarityScore: true,
  confidence: true,
  similarityThreshold: true,
  confidenceThreshold: true,
} as const;

/** A picked photo has no rank, and is never NO_MATCH. That is how the two kinds of check are told apart. */
const isPicked = { rank: null, status: { not: "NO_MATCH" } } as const;

export function createDecisionRepository(prisma: PrismaClient): DecisionRepository {
  function saveIfChanged(postId: string, picked: { imageId: string } | undefined, rows: readonly NewDecision[]) {
    return prisma.$transaction(async (tx) => {
      // Two identical questions at the same moment wait for each other here, so only one is saved.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${postId}))`;

      const last = await tx.matchDecision.findFirst({
        where: { postId, ...(picked ? { ...isPicked, ...picked } : { NOT: isPicked }) },
        orderBy: { createdAt: "desc" },
        select: { checkId: true },
      });
      const lastRows = last ? await tx.matchDecision.findMany({ where: last, select: columns }) : [];
      const before = inOrder(lastRows);
      const after = inOrder(rows);
      if (before.length === after.length && after.every((row, i) => isSame(row, before[i]))) return before;

      const shared = { postId, checkId: randomUUID(), createdAt: new Date() };
      return inOrder(
        await tx.matchDecision.createManyAndReturn({
          data: after.map((row) => ({ ...row, ...shared })),
          select: columns,
        }),
      );
    });
  }

  return {
    saveCheck: (postId, rows) => saveIfChanged(postId, undefined, rows),

    async savePickedPhoto(postId, row) {
      const [saved] = await saveIfChanged(postId, { imageId: row.imageId }, [row]);
      if (!saved) throw new Error("The decision was not saved");
      return saved;
    },
  };
}

/** By rank, with the row that has no rank last. */
function inOrder<Row extends { rank: number | null }>(rows: readonly Row[]): Row[] {
  return [...rows].sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity));
}

function isSame(a: NewDecision, b: SavedDecision | undefined): boolean {
  return (
    b !== undefined &&
    a.rank === b.rank &&
    a.imageId === b.imageId &&
    a.status === b.status &&
    a.reason === b.reason &&
    a.similarityScore === b.similarityScore &&
    a.confidence === b.confidence &&
    a.similarityThreshold === b.similarityThreshold &&
    a.confidenceThreshold === b.confidenceThreshold
  );
}
