import { execFileSync } from "node:child_process";
import { expect, test } from "vitest";
import { testDatabaseUrl } from "./testDatabase.js";

test("the migrations build exactly the database that schema.prisma describes", () => {
  const difference = execFileSync(
    "npx",
    ["prisma", "migrate", "diff", "--from-config-datasource", "--to-schema=prisma/schema.prisma", "--script"],
    { env: { ...process.env, DATABASE_URL: testDatabaseUrl }, encoding: "utf8", stdio: "pipe" },
  );
  expect(difference.trim()).toBe("-- This is an empty migration.");
});
