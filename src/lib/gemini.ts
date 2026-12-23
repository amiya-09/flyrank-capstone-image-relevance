// Talks to Google's Gemini API. The only file that knows what its requests and replies look like.
// It uses plain HTTP instead of Google's package, because that one can retry on its own, and then
// some calls would be missing from the cost log.
import { z } from "zod";
import { AiProviderError, type ModelReply, type VisionModel } from "./aiClient.js";

const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta";

const TEMPORARY_STATUSES = new Set([408, 429]);

/** The limits per minute never ask for more than this. A longer wait is not worth sitting through. */
const LONGEST_WAIT_MS = 60_000;

interface GeminiOptions {
  apiKey: string;
  model: string;
  timeoutMs?: number;
  /** Only tests change this. */
  baseUrl?: string;
}

/** Only the parts of a reply we read. */
const replySchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z.object({ parts: z.array(z.object({ text: z.string().optional() })).optional() }).optional(),
        finishReason: z.string().optional(),
      }),
    )
    .optional(),
  promptFeedback: z.object({ blockReason: z.string().optional() }).optional(),
  usageMetadata: z
    .object({
      promptTokenCount: z.number().optional(),
      candidatesTokenCount: z.number().optional(),
      thoughtsTokenCount: z.number().optional(),
    })
    .optional(),
});

/** The details are a mix of different things. The two we read are which limit was hit, and the wait. */
const errorSchema = z.object({
  error: z.object({
    message: z.string(),
    details: z
      .array(
        z.object({
          violations: z.array(z.object({ quotaId: z.string().optional() })).optional(),
          retryDelay: z.string().optional(),
        }),
      )
      .optional()
      .catch(undefined),
  }),
});

export function createGeminiVision({
  apiKey,
  model,
  timeoutMs = 60_000,
  baseUrl = GEMINI_URL,
}: GeminiOptions): VisionModel {
  return {
    name: model,

    async describeImage({ instructions, image, answerSchema }) {
      const body = JSON.stringify({
        systemInstruction: { parts: [{ text: instructions }] },
        contents: [
          {
            role: "user",
            parts: [{ inlineData: { mimeType: image.mimeType, data: image.data.toString("base64") } }],
          },
        ],
        generationConfig: { responseMimeType: "application/json", responseJsonSchema: answerSchema },
      });

      let status: number;
      let text: string;
      try {
        const response = await fetch(`${baseUrl}/models/${encodeURIComponent(model)}:generateContent`, {
          method: "POST",
          // The key goes in a header, never in the address, so it cannot end up in a log of URLs.
          headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
          body,
          signal: AbortSignal.timeout(timeoutMs),
        });
        status = response.status;
        text = await response.text();
      } catch (error) {
        const isTimeout = error instanceof Error && error.name === "TimeoutError";
        const problem = isTimeout ? `did not answer within ${timeoutMs} ms` : "could not be reached";
        throw new AiProviderError(`Gemini ${problem}`, true, { cause: error });
      }

      if (status !== 200) throw toProviderError(status, text);
      return toModelReply(text);
    },
  };
}

function toModelReply(body: string): ModelReply {
  const parsed = replySchema.safeParse(parseJson(body));
  if (!parsed.success) throw new AiProviderError("Gemini sent a reply we could not read", true);

  const { candidates, promptFeedback, usageMetadata } = parsed.data;
  const candidate = candidates?.[0];
  const stopReason = promptFeedback?.blockReason ?? candidate?.finishReason ?? "no answer";

  const reply: ModelReply = {
    text: candidate?.content?.parts?.map((part) => part.text ?? "").join("") ?? "",
  };
  if (stopReason !== "STOP") reply.stoppedBecause = stopReason;
  if (usageMetadata?.promptTokenCount !== undefined) {
    reply.usage = {
      inputTokens: usageMetadata.promptTokenCount,
      // Thinking is billed as output, but reported on its own.
      outputTokens: (usageMetadata.candidatesTokenCount ?? 0) + (usageMetadata.thoughtsTokenCount ?? 0),
    };
  }
  return reply;
}

function toProviderError(status: number, body: string): AiProviderError {
  const parsed = errorSchema.safeParse(parseJson(body));
  const { message, details = [] } = parsed.success ? parsed.data.error : { message: "no reason given" };

  // Google also sends a wait of a few seconds with the daily limit, so the name of the limit decides.
  const isDailyLimit = details.some(({ violations }) =>
    violations?.some(({ quotaId }) => quotaId?.includes("PerDay")),
  );
  if (isDailyLimit) {
    const reset = "It resets at midnight Pacific time";
    return new AiProviderError(`Gemini answered ${status}: the daily limit is used up. ${reset}`, false);
  }

  const retryAfterMs = toMilliseconds(details.find(({ retryDelay }) => retryDelay)?.retryDelay);
  const isTemporary =
    (status >= 500 || TEMPORARY_STATUSES.has(status)) && (retryAfterMs ?? 0) <= LONGEST_WAIT_MS;
  return new AiProviderError(`Gemini answered ${status}: ${message.slice(0, 300)}`, isTemporary, {
    retryAfterMs,
  });
}

/** Google writes a wait as seconds, like "13.5s". */
function toMilliseconds(delay: string | undefined): number | undefined {
  const seconds = /^(\d+(?:\.\d+)?)s$/.exec(delay ?? "")?.[1];
  return seconds === undefined ? undefined : Math.ceil(Number(seconds) * 1000);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
