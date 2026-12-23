// What `npm run rank` prints: the closest few photos, or every photo with --all.
import { describe, expect, test } from "vitest";
import { readRankArguments, rankingText } from "../../src/jobs/rankingText.js";
import type { RankedPhoto, RankingResult } from "../../src/services/matching.js";

const photo = (rank: number, subject: string): RankedPhoto => ({
  rank,
  imageId: `id-${rank}`,
  imagePath: `data/images/image-0${String(rank).padStart(2, "0")}.jpg`,
  subject,
  caption: `A ${subject}`,
  confidence: 0.95,
  isFlagged: false,
  similarity: 0.8 - rank / 100,
});

// Seven foxes, then a wolf in place 8 and a dog in place 12: the same shape as the real red fox post.
const subjects = [...Array<string>(7).fill("red fox"), "wolf", "deer", "deer", "deer", "dog"];
const ranked: RankingResult = {
  outcome: "ranked",
  post: { postId: "post", title: "How red foxes hunt in winter", expectedSubject: "red fox" },
  photos: subjects.map((subject, index) => photo(index + 1, subject)),
  leftOut: { flagged: 2, notEmbedded: 0, untagged: 0 },
};

describe("the ranking of a post", () => {
  test("shows only the 5 closest photos, and says how to see the rest", () => {
    const text = rankingText("the-fox-post", ranked, { showAll: false });
    expect(text).toContain("5  image-005.jpg  red fox  0.750");
    expect(text).not.toContain("wolf");
    expect(text).toContain("12 photos ranked. Add --all to see every one.");
    expect(text).toContain("2 left out: the AI was not sure what they show.");
  });

  test("with --all it shows the wolf and the dog too, far below the foxes and in straight columns", () => {
    const lines = rankingText("the-fox-post", ranked, { showAll: true }).split("\n");
    expect(lines).toContain(" 1  image-001.jpg  red fox  0.790");
    expect(lines).toContain(" 8  image-008.jpg  wolf     0.720");
    expect(lines).toContain("12  image-012.jpg  dog      0.680");
    expect(lines).toContain("12 photos ranked.");
  });
});

describe("the words after the command", () => {
  test.each([
    [["fox"], { post: "fox", showAll: false }],
    [["fox", "--all"], { post: "fox", showAll: true }],
    [["--all", "fox"], { post: "fox", showAll: true }],
  ])("%j", (given, expected) => {
    expect(readRankArguments(given)).toEqual(expected);
  });

  test.each([[[]], [["--all"]], [["fox", "wolf"]], [["fox", "--al"]]])("%j is refused", (given) => {
    expect(readRankArguments(given)).toBeUndefined();
  });
});
