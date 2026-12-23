import { expect, test } from "vitest";
import { createBackoff, createPacer } from "../../src/lib/retry.js";

test("the waits get longer, and then it gives up", () => {
  const backoff = createBackoff([2000, 4000, 8000]);
  expect([1, 2, 3, 4].map(() => backoff.nextWait())).toEqual([2000, 4000, 8000, undefined]);
});

test("waits longer when the provider asks for it, but never shorter than planned", () => {
  const backoff = createBackoff([2000, 4000]);
  expect(backoff.nextWait(30_000)).toBe(30_000);
  expect(backoff.nextWait(1000)).toBe(4000);
});

test("calls start at least the gap apart, and a slow call does not add a wait", async () => {
  let clock = 0;
  const waits: number[] = [];
  const waitForTurn = createPacer({
    gapMs: 4000,
    now: () => clock,
    sleep: async (ms) => {
      waits.push(ms);
      clock += ms;
    },
  });

  await waitForTurn(); // the first call goes straight away
  clock += 1000;
  await waitForTurn(); // 1 second later, so 3 are left
  clock += 9000;
  await waitForTurn(); // long enough ago
  expect(waits).toEqual([3000]);
});
