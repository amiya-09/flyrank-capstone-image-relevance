// Reads the settings from the environment and checks them once, when the app starts.
// Everything else receives settings from here and never reads process.env itself.
import { z } from "zod";

const portRule = { error: "must be a whole number from 1 to 65535" };

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number(portRule).int(portRule).min(1, portRule).max(65535, portRule).default(3000),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error", "silent"]).default("info"),
  DATABASE_URL: z
    .string({ error: "is missing" })
    .regex(/^postgres(ql)?:\/\//, "must start with postgresql://"),
});

export type Env = z.infer<typeof envSchema>;

export class InvalidEnvError extends Error {
  override name = "InvalidEnvError";
}

export function loadEnv(source: Record<string, string | undefined>): Env {
  // `PORT=` in a .env file arrives as an empty string. Treat that as "not set".
  const given = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ""));

  const result = envSchema.safeParse(given);
  if (result.success) return result.data;

  // Name the setting and the rule, never the value: it could be a password.
  const problems = result.error.issues.map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`);
  throw new InvalidEnvError(
    ["The app cannot start because some settings are wrong:", ...problems, "See .env.example."].join(
      "\n",
    ),
  );
}
