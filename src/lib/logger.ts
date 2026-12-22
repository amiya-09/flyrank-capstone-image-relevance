// Application-wide logger: one JSON line per message, with secrets hidden.
import { pino, type DestinationStream, type Logger } from "pino";

export type { Logger };

const SECRET_KEYS = ["password", "apiKey", "token", "authorization", "DATABASE_URL", "GEMINI_API_KEY"];

interface LoggerOptions {
  level: string;
  /** Where the lines go. Standard output unless a test wants to read them. */
  destination?: DestinationStream;
}

export function createLogger({ level, destination }: LoggerOptions): Logger {
  const options = {
    level,
    // "info" is easier to read than pino's default of 30.
    formatters: { level: (label: string) => ({ level: label }) },
    redact: {
      paths: SECRET_KEYS.flatMap((key) => [key, `*.${key}`]),
      censor: "[hidden]",
    },
  };
  return destination ? pino(options, destination) : pino(options);
}
