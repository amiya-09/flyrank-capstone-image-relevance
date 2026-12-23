// Waiting and trying again, for calls that can fail for a moment.

/** Waits this long. Rejects straight away if the signal says to stop. */
export type Sleep = (ms: number, signal?: AbortSignal) => Promise<void>;

export interface Backoff {
  /**
   * How long to wait before the next try, or undefined when it is time to give up.
   * `askedMs` is how long the other side asked us to wait. We never wait less than that.
   */
  nextWait(askedMs?: number): number | undefined;
}

/**
 * Goes through the list of waits once, so its length is how often we try again.
 * There is no random part in the waits. That helps when many workers retry at the same moment, and
 * this app has one.
 */
export function createBackoff(waitsMs: readonly number[]): Backoff {
  let used = 0;
  return {
    nextWait(askedMs = 0) {
      const planned = waitsMs[used++];
      return planned === undefined ? undefined : Math.max(planned, askedMs);
    },
  };
}

interface PacerOptions {
  gapMs: number;
  sleep: Sleep;
  now?: () => number;
}

/** Call the result before each request. It waits until the last one started at least `gapMs` ago. */
export function createPacer({ gapMs, sleep, now = Date.now }: PacerOptions) {
  let lastStart = -Infinity;
  return async (signal?: AbortSignal): Promise<void> => {
    const waitMs = lastStart + gapMs - now();
    if (waitMs > 0) await sleep(waitMs, signal);
    lastStart = now();
  };
}
