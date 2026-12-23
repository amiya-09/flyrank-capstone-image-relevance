import { describe, expect, test } from "vitest";
import { checkVisionOutput, visionAnswerJsonSchema } from "../../src/schemas/visionOutput.schema.js";

const fox = {
  subject: "red fox",
  category: "animal",
  attributes: ["orange fur", "wild", "forest"],
  caption: "A red fox standing in a forest",
  confidence: 0.94,
};

function problemWith(answer: unknown): string {
  const check = checkVisionOutput(typeof answer === "string" ? answer : JSON.stringify(answer));
  if (check.ok) throw new Error("expected this answer to be refused");
  return check.problem;
}

test("accepts the example from the brief", () => {
  expect(checkVisionOutput(JSON.stringify(fox))).toEqual({ ok: true, value: fox });
});

test("saves subjects the same way, however the model writes them", () => {
  const check = checkVisionOutput(JSON.stringify({ ...fox, subject: " Red Fox " }));
  expect(check).toMatchObject({ ok: true, value: { subject: "red fox" } });
});

describe("refuses", () => {
  test.each([
    ["an empty answer", ""],
    ["plain text", "This is a red fox."],
    ["JSON that was cut off", '{"subject": "red fox", "categ'],
  ])("%s", (_name, answer) => {
    expect(problemWith(answer)).toBe("the answer is not valid JSON");
  });

  test.each([
    ["null", null, "answer"],
    ["a list instead of one answer", [fox], "answer"],
    ["a missing subject", { ...fox, subject: undefined }, "subject"],
    ["an empty subject", { ...fox, subject: "  " }, "subject"],
    ["a category we do not know", { ...fox, category: "mammal" }, "category"],
    ["no attributes", { ...fox, attributes: [] }, "attributes"],
    ["attributes in one string", { ...fox, attributes: "orange, wild" }, "attributes"],
    ["a missing caption", { ...fox, caption: undefined }, "caption"],
    ["a confidence of 47", { ...fox, confidence: 47 }, "confidence"],
    ["a confidence of -3", { ...fox, confidence: -3 }, "confidence"],
    ["a confidence in quotes", { ...fox, confidence: "0.94" }, "confidence"],
  ])("%s, and names the field", (_name, answer, field) => {
    expect(problemWith(answer)).toContain(`${field}:`);
  });
});

test("the model is told about every field and the categories", () => {
  expect(visionAnswerJsonSchema).toMatchObject({
    type: "object",
    required: ["subject", "category", "attributes", "caption", "confidence"],
    properties: {
      category: { enum: expect.arrayContaining(["animal", "food"]) },
      confidence: { type: "number", minimum: 0, maximum: 1 },
    },
  });
});
