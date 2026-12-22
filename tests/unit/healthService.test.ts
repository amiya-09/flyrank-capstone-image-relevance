import { describe, expect, test } from "vitest";
import { createHealthService } from "../../src/services/health.js";

describe("health service", () => {
  test("is ok when the database answers", async () => {
    const health = createHealthService({ pingDatabase: async () => {} });
    expect(await health.check()).toEqual({ status: "ok", checks: { app: "ok", database: "ok" } });
  });

  test("reports the database as down when it fails", async () => {
    const health = createHealthService({
      pingDatabase: async () => {
        throw new Error("connection refused");
      },
    });
    expect(await health.check()).toEqual({
      status: "error",
      checks: { app: "ok", database: "down" },
    });
  });

  test("reports the database as down when it never answers", async () => {
    const health = createHealthService({
      pingDatabase: () => new Promise(() => {}),
      timeoutMs: 20,
    });
    expect((await health.check()).checks.database).toBe("down");
  });

  test("passes the cause of a failure on, so it can be logged", async () => {
    const seen: unknown[] = [];
    const failure = new Error("connection refused");
    const health = createHealthService({
      pingDatabase: () => Promise.reject(failure),
      onDatabaseError: (error) => seen.push(error),
    });
    await health.check();
    expect(seen).toEqual([failure]);
  });
});
