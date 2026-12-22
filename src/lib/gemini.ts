// Talks to Google's Gemini API. The only file that knows what its requests and replies look like.
// It uses plain HTTP instead of Google's package, because that one can retry on its own, and then
// some calls would be missing from the cost log.
import { z } from "zod";
import { AiProviderError, type ModelReply, type VisionModel } from "./aiClient.js";

const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta";

const TEMPORARY_STATUSES = new Set([408, 429]);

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

const errorSchema = z.object({ error: z.object({ message: z.string() }) });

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

      if (status !== 200) {
        const isTemporary = status >= 500 || TEMPORARY_STATUSES.has(status);
        throw new AiProviderError(`Gemini answered ${status}: ${errorMessage(text)}`, isTemporary);
      }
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

function errorMessage(body: string): string {
  const parsed = errorSchema.safeParse(parseJson(body));
  return parsed.success ? parsed.data.error.message.slice(0, 300) : "no reason given";
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
