import { describe, expect, test } from "vitest";
import { InvalidEnvError, loadAiEnv, loadEnv } from "../../src/config/env.js";

const valid = { DATABASE_URL: "postgresql://app:pw@localhost:5440/image_relevance" };

function errorFrom(source: Record<string, string>): InvalidEnvError {
  try {
    loadEnv(source);
  } catch (error) {
    if (error instanceof InvalidEnvError) return error;
    throw error;
  }
  throw new Error("expected loadEnv to reject these settings");
}

describe("loadEnv", () => {
  test("fills in safe defaults when only the required settings are given", () => {
    expect(loadEnv(valid)).toEqual({
      NODE_ENV: "development",
      PORT: 3000,
      LOG_LEVEL: "info",
      DATABASE_URL: valid.DATABASE_URL,
    });
  });

  test("turns PORT into a number", () => {
    expect(loadEnv({ ...valid, PORT: "8080" }).PORT).toBe(8080);
  });

  test("names the setting that is missing", () => {
    expect(errorFrom({}).message).toContain("DATABASE_URL: is missing");
  });

  test("treats an empty value as missing", () => {
    expect(errorFrom({ DATABASE_URL: "" }).message).toContain("DATABASE_URL: is missing");
  });

  test("lists every problem at once", () => {
    const { message } = errorFrom({ PORT: "abc", LOG_LEVEL: "loud" });
    expect(message).toContain("DATABASE_URL");
    expect(message).toContain("PORT");
    expect(message).toContain("LOG_LEVEL");
  });

  test.each(["0", "65536", "3000.5", "abc"])("rejects PORT=%s", (PORT) => {
    expect(errorFrom({ ...valid, PORT }).message).toContain(
      "PORT: must be a whole number from 1 to 65535",
    );
  });

  test("never repeats a bad value, because it could be a secret", () => {
    const { message } = errorFrom({ DATABASE_URL: "mysql://app:hunter2@localhost/db" });
    expect(message).toContain("DATABASE_URL");
    expect(message).not.toContain("hunter2");
  });
});

describe("loadAiEnv", () => {
  test("names the key when it is missing", () => {
    expect(() => loadAiEnv({})).toThrow("GEMINI_API_KEY: is missing");
    expect(() => loadAiEnv({ GEMINI_API_KEY: "  " })).toThrow("GEMINI_API_KEY: is missing");
  });

  test("the budget is $0.10 unless .env says otherwise", () => {
    expect(loadAiEnv({ GEMINI_API_KEY: "k", AI_BUDGET_USD: "" }).AI_BUDGET_USD).toBe(0.1);
    expect(loadAiEnv({ GEMINI_API_KEY: "k", AI_BUDGET_USD: "0.002" }).AI_BUDGET_USD).toBe(0.002);
  });

  test.each(["0", "-1", "lots", "Infinity"])("refuses a budget of %s", (AI_BUDGET_USD) => {
    expect(() => loadAiEnv({ GEMINI_API_KEY: "k", AI_BUDGET_USD })).toThrow(
      "AI_BUDGET_USD: must be a number above 0",
    );
  });

  test("the app itself starts without a key", () => {
    expect(() => loadEnv(valid)).not.toThrow();
  });
});
