import { expect, test } from "vitest";
import { createLogger } from "../../src/lib/logger.js";

function capture() {
  const lines: string[] = [];
  const logger = createLogger({ level: "info", destination: { write: (l) => lines.push(l) } });
  return { logger, output: () => lines.join("") };
}

test("writes one JSON line per message", () => {
  const { logger, output } = capture();
  logger.info({ port: 3000 }, "listening");
  expect(JSON.parse(output())).toMatchObject({ level: "info", port: 3000, msg: "listening" });
});

test.each(["password", "apiKey", "token", "authorization", "DATABASE_URL", "GEMINI_API_KEY"])(
  "hides %s, at the top level or one level down",
  (key) => {
    const { logger, output } = capture();
    logger.info({ [key]: "hunter2", nested: { [key]: "hunter2" } }, "careful");
    expect(output()).not.toContain("hunter2");
    expect(output()).toContain("[hidden]");
  },
);
