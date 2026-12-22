import { defineConfig } from "vitest/config";

// Unit tests need nothing running. Integration tests need Postgres, and always use a separate
// test database (see tests/integration/testDatabase.ts).
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          globalSetup: ["tests/integration/globalSetup.ts"],
          fileParallelism: false,
        },
      },
    ],
  },
});
