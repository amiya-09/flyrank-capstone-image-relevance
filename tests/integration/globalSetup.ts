import { execFileSync } from "node:child_process";
import { testDatabaseUrl } from "./testDatabase.js";

/** Runs once before the integration tests: brings the test database up to date. */
export default function setup() {
  try {
    execFileSync("npx", ["prisma", "migrate", "deploy"], {
      env: { ...process.env, DATABASE_URL: testDatabaseUrl },
      encoding: "utf8",
      stdio: "pipe",
    });
  } catch (error) {
    const { stdout, stderr } = error as { stdout?: string; stderr?: string };
    throw new Error(
      `Could not prepare the test database. Is it running? Try: docker compose up -d db\n${stdout}\n${stderr}`,
    );
  }
}
