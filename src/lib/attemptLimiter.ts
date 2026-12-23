// Stops someone from trying again and again, such as guessing a password. It counts in memory, so a
// restart starts the count again, and it only works for an app that runs as one process.

export interface AttemptLimiter {
  /**
   * Counts one try. Returns 0 if it may go ahead, or else how many milliseconds to wait. It counts before
   * the try is made, so a hundred tries at the same moment cannot slip through together.
   */
  start(key: string): number;
  /** Forgets the tries, because one succeeded. */
  succeeded(key: string): void;
}

interface LimiterSettings {
  maxTries: number;
  waitMs: number;
  now?: () => number;
}

export function createAttemptLimiter({ maxTries, waitMs, now = Date.now }: LimiterSettings): AttemptLimiter {
  const tries = new Map<string, { count: number; lastAt: number }>();

  return {
    start(key) {
      // Without this, made-up names would fill the memory.
      for (const [other, { lastAt }] of tries) if (now() - lastAt >= waitMs) tries.delete(other);

      const { count, lastAt } = tries.get(key) ?? { count: 0, lastAt: now() };
      if (count >= maxTries) return lastAt + waitMs - now();
      tries.set(key, { count: count + 1, lastAt: now() });
      return 0;
    },

    succeeded: (key) => void tries.delete(key),
  };
}
