// Writes and reads the cost log: one row for every call to an AI model.
import type { AiCallKind, AiCallStatus, Prisma, PrismaClient } from "../../generated/prisma/client.js";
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

/** Costs are text with 8 decimals, because one call costs far less than a cent. */
export interface AiCallLog {
  id: string;
  kind: AiCallKind;
  model: string;
  status: AiCallStatus;
  attempt: number;
  inputTokens: number | null;
  outputTokens: number | null;
  estimatedCostUsd: string;
  errorMessage: string | null;
  /** What the call was for: a photo or a post. */
  imageId: string | null;
  postId: string | null;
  jobRunId: string | null;
  createdAt: Date;
}

export interface CostTotal {
  kind: AiCallKind;
  model: string;
  calls: number;
  estimatedCostUsd: string;
}

export interface AiCallRepository {
  findNewest(limit: number): Promise<AiCallLog[]>;
  /** Adds up every call, also the ones that failed. */
  addUp(): Promise<{ total: Pick<CostTotal, "calls" | "estimatedCostUsd">; byModel: CostTotal[] }>;
  record(call: NewAiCall): Promise<void>;
}

export function createAiCallRepository(prisma: PrismaClient): AiCallRepository {
  return {
    async findNewest(limit) {
      const calls = await prisma.aiCall.findMany({ orderBy: { createdAt: "desc" }, take: limit });
      return calls.map((call) => ({ ...call, estimatedCostUsd: toText(call.estimatedCostUsd) }));
    },

    async addUp() {
      const [all, groups] = await prisma.$transaction([
        prisma.aiCall.aggregate({ _count: true, _sum: { estimatedCostUsd: true } }),
        prisma.aiCall.groupBy({
          by: ["kind", "model"],
          _count: true,
          _sum: { estimatedCostUsd: true },
          orderBy: [{ kind: "asc" }, { model: "asc" }],
        }),
      ]);
      const sumUp = ({ _count, _sum }: { _count: number; _sum: { estimatedCostUsd: Prisma.Decimal | null } }) => ({
        calls: _count,
        estimatedCostUsd: toText(_sum.estimatedCostUsd),
      });
      return {
        total: sumUp(all),
        byModel: groups.map(({ kind, model, ...group }) => ({ kind, model, ...sumUp(group) })),
      };
    },

    async record({ usage, estimatedCostUsd, ...call }) {
      await prisma.aiCall.create({
        // The column keeps 8 decimals, because one call costs far less than a cent.
        data: { ...call, ...usage, estimatedCostUsd: estimatedCostUsd.toFixed(8) },
      });
    },
  };
}

function toText(cost: Prisma.Decimal | null): string {
  return cost?.toFixed(8) ?? "0.00000000";
}
