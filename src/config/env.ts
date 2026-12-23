// Reads the settings from the environment and checks them once, when the app starts.
// Everything else receives settings from here and never reads process.env itself.
import { z } from "zod";

const portRule = { error: "must be a whole number from 1 to 65535" };

const budgetRule = { error: "must be a number above 0" };

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number(portRule).int(portRule).min(1, portRule).max(65535, portRule).default(3000),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error", "silent"]).default("info"),
  DATABASE_URL: z
    .string({ error: "is missing" })
    .regex(/^postgres(ql)?:\/\//, "must start with postgresql://"),
});

export type Env = z.infer<typeof envSchema>;

/** Only the commands that call an AI need these. The app starts and answers without them. */
const aiEnvSchema = z.object({
  GEMINI_API_KEY: z.string({ error: "is missing" }).trim(),
  GEMINI_VISION_MODEL: z.string().trim().default("gemini-3.5-flash-lite"),
  GEMINI_EMBEDDING_MODEL: z.string().trim().default("gemini-embedding-2"),
  /** The most one run of a background job may spend, counted at paid prices. */
  AI_BUDGET_USD: z.coerce.number(budgetRule).positive(budgetRule).default(0.1),
});

export type AiEnv = z.infer<typeof aiEnvSchema>;

export class InvalidEnvError extends Error {
  override name = "InvalidEnvError";
}

export function loadEnv(source: Record<string, string | undefined>): Env {
  return readSettings(envSchema, source, "The app cannot start because some settings are wrong:");
}

export function loadAiEnv(source: Record<string, string | undefined>): AiEnv {
  return readSettings(aiEnvSchema, source, "The AI cannot be used because some settings are wrong:");
}

function readSettings<T>(
  schema: z.ZodType<T>,
  source: Record<string, string | undefined>,
  headline: string,
): T {
  // `PORT=` in a .env file arrives as an empty string. Treat that as "not set".
  const given = Object.fromEntries(Object.entries(source).filter(([, value]) => value?.trim() !== ""));

  const result = schema.safeParse(given);
  if (result.success) return result.data;

  // Name the setting and the rule, never the value: it could be a password.
  const problems = result.error.issues.map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`);
  throw new InvalidEnvError([headline, ...problems, "See .env.example."].join("\n"));
}
