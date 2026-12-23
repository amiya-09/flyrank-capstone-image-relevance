// Does a photo's label mean what the post asks for? With the real word lists, because they are the rule.
import { describe, expect, test } from "vitest";
import { SUBJECT_NAMES } from "../../src/config/subjectNames.js";
import { createSubjectMatcher, normalizeName } from "../../src/services/subjectMatch.js";

const isSameSubject = createSubjectMatcher(SUBJECT_NAMES);
const matches = (expected: string, subject: string, caption = `A ${subject}`) =>
  isSameSubject(expected, { subject, caption });

describe("fits", () => {
  test.each([
    // expected, detected
    ["red fox", "red fox"],
    ["wolf", "gray wolf"],
    ["deer", "white-tailed deer"],
    ["cat", "tabby cat"],
    ["vulpes vulpes", "red fox"],
    ["red fox", "vulpes vulpes"],
    ["dog", "corgi"],
    ["dog", "pembroke welsh corgi"],
    ["dog", "nova scotia duck tolling retriever"],
    ["dog", "golden retriever puppy"],
    ["golden retriever", "golden retriever puppy"],
    ["deer", "mule deer buck"],
    ["wolf", "wolf pack"],
    ["brown bear", "grizzly bear"],
    ["ursus arctos", "grizzly bear"],
    ["home office", "desk setup"],
    ["red panda", "red panda"],
    ["red panda", "himalayan red panda"],
    ["dripping tap", "leaky faucet"],
  ])("a post about %s, a photo of %s", (expected, detected) => {
    expect(matches(expected, detected)).toBe(true);
  });
});

describe("does not fit", () => {
  test.each([
    ["red fox", "gray wolf"],
    ["red fox", "arctic fox"],
    ["red fox", "dog"],
    ["dog", "coyote"],
    ["wolf", "coyote"],
    ["wolf", "dog"],
    ["brown bear", "polar bear"],
    ["red panda", "red fox"],
    ["deer", "fawn"],
    ["dripping tap", "drip coffee bag"],
    // A name that is less exact than what the post asks for.
    ["red fox", "fox"],
    ["corgi", "dog"],
    ["grizzly bear", "brown bear"],
    // The same last word, but another thing.
    ["panda", "red panda"],
    ["dog", "prairie dog"],
    ["wolf", "maned wolf"],
    ["dog", "african wild dog"],
    // The name is in there, but it does not say what the thing is.
    ["wolf", "wolf spider"],
    ["dog", "dog house"],
    ["cat", "bobcat"],
  ])("a post about %s, a photo of %s", (expected, detected) => {
    expect(matches(expected, detected)).toBe(false);
  });
});

describe("spelling does not matter", () => {
  test.each([
    ["Red Foxes", "red fox"],
    ["the grey wolves", "gray wolf"],
    ["  White-tailed   Deer ", "white tailed deer"],
    ["puppies", "puppy"],
    ["a cat", "cat"],
  ])("%j is read as %j", (written, name) => {
    expect(normalizeName(written)).toBe(name);
  });
});

test("an empty expected subject fits nothing", () => {
  expect(matches("", "red fox")).toBe(false);
  expect(matches(" - ", "red fox")).toBe(false);
});

describe("a person", () => {
  test("is a cyclist when the label says so", () => {
    expect(matches("cyclist", "woman riding bicycle", "A woman in the city.")).toBe(true);
    expect(matches("cyclist", "woman", "A woman in the city.")).toBe(false);
  });

  test.each(["A person rides a bicycle down a street.", "A woman riding her red bike to work.", "A man cycling."])(
    "is a cyclist when the caption says so: %s",
    (caption) => expect(matches("cyclist", "person", caption)).toBe(true),
  );

  test("is not a cyclist when the caption does not say so", () => {
    expect(matches("cyclist", "person", "A person works at a laptop.")).toBe(false);
    expect(matches("cyclist", "person", "A person stands next to a bicycle.")).toBe(false);
  });

  test("the caption never decides for anything that is not a person", () => {
    expect(matches("cyclist", "dog", "A dog is riding a bicycle.")).toBe(false);
    expect(matches("red fox", "gray wolf", "A wolf that looks like a red fox.")).toBe(false);
  });
});
