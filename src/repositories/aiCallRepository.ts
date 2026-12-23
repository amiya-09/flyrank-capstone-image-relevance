// Writes the cost log: one row for every call to an AI model.
import type { AiCallKind, AiCallStatus, PrismaClient } from "../../generated/prisma/client.js";
import type { TokenUsage } from "../lib/aiClient.js";

export interface NewAiCall {
  kind: AiCallKind;
  model: string;
  status: AiCallStatus;
  attempt: number;
  imageId?: string | undefined;
  postId?: string | undefined;
  jobRunId?: string;
  usage?: TokenUsage | undefined;
  estimatedCostUsd: number;
  errorMessage?: string | undefined;
}

export interface AiCallRepository {
  record(call: NewAiCall): Promise<void>;
}

export function createAiCallRepository(prisma: PrismaClient): AiCallRepository {
  return {
    async record({ usage, estimatedCostUsd, ...call }) {
      await prisma.aiCall.create({
        // The column keeps 8 decimals, because one call costs far less than a cent.
        data: { ...call, ...usage, estimatedCostUsd: estimatedCostUsd.toFixed(8) },
      });
    },
  };
}
