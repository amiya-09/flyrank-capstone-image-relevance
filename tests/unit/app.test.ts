import express from "express";
import request from "supertest";
import { describe, expect, test } from "vitest";
import { createApp } from "../../src/app.js";
import { HttpError } from "../../src/lib/httpError.js";
import { createLogger } from "../../src/lib/logger.js";
import { createErrorHandler } from "../../src/routes/errorHandler.js";
import type { HealthReport } from "../../src/services/health.js";
import type { SuggestionService } from "../../src/services/suggestions.js";

const healthy: HealthReport = { status: "ok", checks: { app: "ok", database: "ok" } };
const unhealthy: HealthReport = { status: "error", checks: { app: "ok", database: "down" } };
const silent = createLogger({ level: "silent" });

/** These tests never ask for photos. */
const noSuggestions: SuggestionService = {
  suggestFor: async () => ({ outcome: "unknown-post" }),
  checkPhoto: async () => ({ outcome: "unknown-post" }),
};

function appWith(report: HealthReport) {
  return createApp({ health: { check: async () => report }, suggestions: noSuggestions, logger: silent });
}

/** A tiny app whose only route fails with the given error. */
function appThatThrows(error: unknown, logger = silent) {
  const app = express();
  app.get("/boom", () => {
    throw error;
  });
  app.use(createErrorHandler(logger));
  return app;
}

describe("GET /health", () => {
  test("answers 200 when everything works", async () => {
    const res = await request(appWith(healthy)).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual(healthy);
  });

  test("answers 503 when the database is down", async () => {
    const res = await request(appWith(unhealthy)).get("/health");
    expect(res.status).toBe(503);
    expect(res.body).toEqual(unhealthy);
  });
});

describe("errors come back as clean JSON", () => {
  test("unknown route gives 404", async () => {
    const res = await request(appWith(healthy)).get("/nope");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: "NOT_FOUND", message: "No route for GET /nope" },
    });
  });

  test("broken JSON gives 400, not 500", async () => {
    const res = await request(appWith(healthy))
      .post("/health")
      .set("Content-Type", "application/json")
      .send('{"title": ');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: { code: "INVALID_JSON", message: "The request body is not valid JSON" },
    });
  });

  test("a body that is too large gives 413", async () => {
    const res = await request(appWith(healthy))
      .post("/health")
      .send({ text: "x".repeat(200_000) });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("BODY_TOO_LARGE");
  });

  test("a malformed address gives 400", async () => {
    const app = express();
    app.get("/posts/:id", (_req, res) => void res.json({}));
    app.use(createErrorHandler(silent));
    const res = await request(app).get("/posts/%E0%A4%A");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("BAD_REQUEST");
  });

  test("an HttpError keeps its status, code, message and details", async () => {
    const error = new HttpError(422, "BAD_THING", "That will not work", { field: "title" });
    const res = await request(appThatThrows(error)).get("/boom");
    expect(res.status).toBe(422);
    expect(res.body).toEqual({
      error: { code: "BAD_THING", message: "That will not work", details: { field: "title" } },
    });
  });

  test("an unexpected error gives a 500 that hides the cause from the caller but logs it", async () => {
    const lines: string[] = [];
    const logger = createLogger({ level: "info", destination: { write: (l) => lines.push(l) } });
    const res = await request(
      appThatThrows(new Error("password authentication failed for hunter2"), logger),
    ).get("/boom");
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: { code: "INTERNAL_ERROR", message: "Something went wrong on our side" },
    });
    expect(lines.join("")).toContain("password authentication failed");
  });

  test("a thrown value that is not an Error still gives a clean 500", async () => {
    const res = await request(appThatThrows("just a string")).get("/boom");
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe("INTERNAL_ERROR");
  });
});

test("does not advertise Express in the response headers", async () => {
  const res = await request(appWith(healthy)).get("/health");
  expect(res.headers).not.toHaveProperty("x-powered-by");
});
