// Shows what the background jobs did and what the AI calls cost.
import type { AiCallLog, AiCallRepository, CostTotal } from "../repositories/aiCallRepository.js";
import type { JobRunRepository, JobRunSummary } from "../repositories/jobRunRepository.js";

export interface CostReport {
  /** Over every call ever made, not only the ones listed. */
  total: { calls: number; estimatedCostUsd: string };
  byModel: CostTotal[];
  calls: AiCallLog[];
}

export interface ActivityService {
  jobs(limit: number): Promise<JobRunSummary[]>;
  costs(limit: number): Promise<CostReport>;
}

interface ActivityDependencies {
  jobRuns: Pick<JobRunRepository, "findNewest">;
  aiCalls: Pick<AiCallRepository, "findNewest" | "addUp">;
}

export function createActivityService({ jobRuns, aiCalls }: ActivityDependencies): ActivityService {
  return {
    jobs: (limit) => jobRuns.findNewest(limit),

    async costs(limit) {
      const [{ total, byModel }, calls] = await Promise.all([aiCalls.addUp(), aiCalls.findNewest(limit)]);
      return { total, byModel, calls };
    },
  };
}
