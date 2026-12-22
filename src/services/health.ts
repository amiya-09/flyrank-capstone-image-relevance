// Decides whether the app is healthy. It is handed a way to ping the database, so it does not
// know which database or library is behind it.

export interface HealthReport {
  status: "ok" | "error";
  checks: { app: "ok"; database: "ok" | "down" };
}

export interface HealthService {
  check(): Promise<HealthReport>;
}

interface HealthDependencies {
  pingDatabase: () => Promise<void>;
  /** Called with the real cause, so it can be logged without showing it to the caller. */
  onDatabaseError?: (error: unknown) => void;
  /** A database that hangs counts as down after this long. */
  timeoutMs?: number;
}

export function createHealthService({
  pingDatabase,
  onDatabaseError,
  timeoutMs = 2000,
}: HealthDependencies): HealthService {
  return {
    async check() {
      try {
        await withTimeout(pingDatabase(), timeoutMs);
        return { status: "ok", checks: { app: "ok", database: "ok" } };
      } catch (error) {
        onDatabaseError?.(error);
        return { status: "error", checks: { app: "ok", database: "down" } };
      }
    },
  };
}

async function withTimeout(work: Promise<void>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`No answer from the database after ${ms} ms`)), ms);
  });
  try {
    await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
