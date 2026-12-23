import request from "supertest";
import { afterAll, expect, test } from "vitest";
import { createApp } from "../../src/app.js";
import { connectSuggestions } from "../../src/connectSuggestions.js";
import { createLogger } from "../../src/lib/logger.js";
import { createDatabase, type Database } from "../../src/repositories/database.js";
import { createHealthService } from "../../src/services/health.js";
import { testDatabaseUrl } from "./testDatabase.js";

const opened: Database[] = [];

function appOn(databaseUrl: string) {
  const database = createDatabase(databaseUrl);
  opened.push(database);
  return createApp({
    health: createHealthService({ pingDatabase: database.ping }),
    suggestions: connectSuggestions(database),
    logger: createLogger({ level: "silent" }),
  });
}

afterAll(() => Promise.all(opened.map((database) => database.close())));

test("GET /health is 200 with a real database", async () => {
  const res = await request(appOn(testDatabaseUrl)).get("/health");
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ status: "ok", checks: { app: "ok", database: "ok" } });
});

test("GET /health is 503, not a crash, when nothing is listening at the database address", async () => {
  const res = await request(appOn("postgresql://app:app@localhost:1/nowhere")).get("/health");
  expect(res.status).toBe(503);
  expect(res.body).toEqual({ status: "error", checks: { app: "ok", database: "down" } });
});
