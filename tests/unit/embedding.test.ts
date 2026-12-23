// What is turned into an embedding, and what an embedding has to look like before it is saved.
import { describe, expect, test } from "vitest";
import { checkEmbedding } from "../../src/schemas/embeddingOutput.schema.js";
import { fingerprint, photoInput, postInput } from "../../src/services/embeddingText.js";

describe("the check", () => {
  test("accepts the right number of numbers", () => {
    expect(checkEmbedding([0.1, -0.2, 0], 3)).toEqual({ ok: true, value: [0.1, -0.2, 0] });
  });

  test.each([
    ["nothing", undefined, "is not a list of numbers"],
    ["an empty list", [], "does not have 3 numbers"],
    ["too few numbers", [1, 2], "does not have 3 numbers"],
    ["too many numbers", [1, 2, 3, 4], "does not have 3 numbers"],
    ["text between the numbers", [1, "2", 3], "has a value that is not a number"],
    ["NaN", [1, NaN, 3], "has a value that is not a number"],
    ["only zeros", [0, 0, 0], "is all zeros"],
  ])("refuses %s", (_name, values, problem) => {
    expect(checkEmbedding(values, 3)).toEqual({ ok: false, problem: `the embedding ${problem}` });
  });
});

describe("the text", () => {
  test("a photo is its label and its caption", () => {
    expect(photoInput({ subject: "red fox", caption: "An animal in the snow" })).toEqual({
      role: "document",
      title: "red fox",
      text: "An animal in the snow",
    });
  });

  test("a post is its title and text, without the subject a person typed in", () => {
    const post = { title: "Hunting", content: "It listens.", expectedSubject: "red fox" };
    expect(postInput(post)).toEqual({ role: "query", text: "Hunting\n\nIt listens." });
  });

  test("the fingerprint changes with the words, and only then", () => {
    const fox = { subject: "red fox", caption: "In the snow" };
    const original = fingerprint(photoInput(fox));
    expect(fingerprint(photoInput({ ...fox }))).toBe(original);
    expect(fingerprint(photoInput({ ...fox, subject: "gray wolf" }))).not.toBe(original);
    expect(fingerprint(photoInput({ ...fox, caption: "In the rain" }))).not.toBe(original);
  });
});
