// What the app needs from an AI provider. The rules in services/ only know these types, so changing
// provider means writing one new adapter (see gemini.ts) and nothing else.

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface VisionRequest {
  instructions: string;
  image: { data: Buffer; mimeType: string };
  /** The JSON Schema the answer should follow. A model can still ignore it, so check the answer. */
  answerSchema: unknown;
}

export interface ModelReply {
  /** What the model wrote, exactly as it came. Not checked yet. */
  text: string;
  /** Set when the model did not finish its answer, for example because of a safety filter. */
  stoppedBecause?: string;
  /** Missing when the provider did not report it. */
  usage?: TokenUsage;
}

export interface VisionModel {
  /** The model's name, saved with every call in the cost log. */
  readonly name: string;
  /** Makes exactly one call. Rejects with AiProviderError when there is no reply to use. */
  describeImage(request: VisionRequest): Promise<ModelReply>;
}

/** The provider could not be reached, or refused the call. */
export class AiProviderError extends Error {
  override name = "AiProviderError";

  constructor(
    message: string,
    /**
     * True when the same call may work within a minute or so, such as after a timeout.
     * False for a bad key or a daily limit.
     */
    readonly isTemporary: boolean,
    { retryAfterMs, ...options }: ErrorOptions & { retryAfterMs?: number | undefined } = {},
  ) {
    super(message, options);
    this.retryAfterMs = retryAfterMs;
  }

  /** How long the provider asked us to wait, if it said so. */
  readonly retryAfterMs: number | undefined;
}
