import { expect, test } from "vitest";
import { createAttemptLimiter } from "../../src/lib/attemptLimiter.js";

function limiterAt() {
  const clock = { now: 1_000_000 };
  return { clock, limiter: createAttemptLimiter({ maxTries: 3, waitMs: 60_000, now: () => clock.now }) };
}

test("after the last allowed try, the next one has to wait", () => {
  const { limiter } = limiterAt();
  expect([1, 2, 3, 4].map(() => limiter.start("amiya"))).toEqual([0, 0, 0, 60_000]);
});

test("the wait counts down, does not grow when someone keeps trying, and then ends", () => {
  const { clock, limiter } = limiterAt();
  for (let i = 0; i < 3; i++) limiter.start("amiya");
  clock.now += 45_000;
  expect(limiter.start("amiya")).toBe(15_000);
  clock.now += 15_000;
  expect(limiter.start("amiya")).toBe(0);
});

test("one name does not block another", () => {
  const { limiter } = limiterAt();
  for (let i = 0; i < 4; i++) limiter.start("amiya");
  expect(limiter.start("sam")).toBe(0);
});

test("a success starts the count again", () => {
  const { limiter } = limiterAt();
  limiter.start("amiya");
  limiter.start("amiya");
  limiter.succeeded("amiya");
  expect([1, 2, 3].map(() => limiter.start("amiya"))).toEqual([0, 0, 0]);
});
