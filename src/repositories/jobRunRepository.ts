// Writes one row for each run of a background job, with its progress.
import type { JobKind, JobStatus, PrismaClient } from "../../generated/prisma/client.js";

/** A run that is still working makes an AI call far more often than this. */
const ABANDONED_AFTER_MS = 15 * 60 * 1000;

export interface JobRunSummary {
  id: string;
  kind: JobKind;
  status: JobStatus;
  /** The progress: `succeeded` and `failed` go up to `total` while it runs. */
  total: number;
  succeeded: number;
  failed: number;
  stopReason: string | null;
  startedAt: Date;
  finishedAt: Date | null;
}

export interface JobRunRepository {
  findNewest(limit: number): Promise<JobRunSummary[]>;
  /** Returns the id of the new run. */
  start(kind: JobKind, total: number): Promise<string>;
  /** Like start, but returns undefined when another run of the same kind is still working. */
  startAlone(kind: JobKind, total: number): Promise<string | undefined>;
  saveProgress(id: string, counts: { succeeded: number; failed: number }): Promise<void>;
  finish(id: string, status: Exclude<JobStatus, "RUNNING">, stopReason?: string): Promise<void>;
  /** Closes the runs that were killed, because a killed run cannot do that itself. */
  closeAbandoned(kind: JobKind): Promise<void>;
}

export function createJobRunRepository(prisma: PrismaClient): JobRunRepository {
  return {
    findNewest: (limit) => prisma.jobRun.findMany({ orderBy: { startedAt: "desc" }, take: limit }),

    async start(kind, total) {
      const { id } = await prisma.jobRun.create({ data: { kind, total } });
      return id;
    },

    startAlone(kind, total) {
      return prisma.$transaction(async (tx) => {
        // Two runs that start at the same moment take turns here, so the second one sees the first.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`JobRun ${kind}`}))`;
        const other = await tx.jobRun.findFirst({ where: { kind, status: "RUNNING" }, select: { id: true } });
        if (other) return undefined;
        const { id } = await tx.jobRun.create({ data: { kind, total } });
        return id;
      });
    },

    async saveProgress(id, { succeeded, failed }) {
      await prisma.jobRun.update({ where: { id }, data: { succeeded, failed } });
    },

    async finish(id, status, stopReason) {
      await prisma.jobRun.update({
        where: { id },
        data: { status, stopReason: stopReason ?? null, finishedAt: new Date() },
      });
    },

    async closeAbandoned(kind) {
      const cutoff = new Date(Date.now() - ABANDONED_AFTER_MS);
      await prisma.jobRun.updateMany({
        where: {
          kind,
          status: "RUNNING",
          startedAt: { lt: cutoff },
          aiCalls: { none: { createdAt: { gte: cutoff } } },
        },
        data: {
          status: "FAILED",
          stopReason: "It stopped without finishing, for example because the computer was turned off",
          finishedAt: new Date(),
        },
      });
    },
  };
}
