// Writes one row for each run of a background job, with its progress.
import type { JobKind, JobStatus, PrismaClient } from "../../generated/prisma/client.js";

/** A run that is still working makes an AI call far more often than this. */
const ABANDONED_AFTER_MS = 15 * 60 * 1000;

export interface JobRunRepository {
  /** Returns the id of the new run. */
  start(kind: JobKind, total: number): Promise<string>;
  saveProgress(id: string, counts: { succeeded: number; failed: number }): Promise<void>;
  finish(id: string, status: Exclude<JobStatus, "RUNNING">, stopReason?: string): Promise<void>;
  /** Closes the runs that were killed, because a killed run cannot do that itself. */
  closeAbandoned(kind: JobKind): Promise<void>;
}

export function createJobRunRepository(prisma: PrismaClient): JobRunRepository {
  return {
    async start(kind, total) {
      const { id } = await prisma.jobRun.create({ data: { kind, total } });
      return id;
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
