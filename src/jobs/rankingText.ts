// What `npm run rank` understands and prints. It is apart from the command itself, so that tests can use it.
import path from "node:path";
import { RANKED_PHOTOS_SHOWN } from "../config/matching.js";
import type { RankingResult } from "../services/matching.js";

export interface RankArguments {
  post: string;
  /** Show every ranked photo, not only the closest few. */
  showAll: boolean;
}

/** Reads one post and, if it is there, --all. Undefined means that the words make no sense. */
export function readRankArguments(words: string[]): RankArguments | undefined {
  const [post, ...extra] = words.filter((word) => word !== "--all");
  if (!post || extra.length > 0) return undefined;
  return { post, showAll: words.includes("--all") };
}

export function rankingText(
  asked: string,
  result: RankingResult,
  { showAll }: Pick<RankArguments, "showAll">,
): string {
  if (result.outcome === "unknown-post") {
    return `${asked}: no such post. Use a slug from data/posts.json, and run "npm run db:seed" first.`;
  }
  if (result.outcome === "post-not-embedded") {
    return `${result.title}: this post has no up-to-date embedding. Run "npm run embed" first.`;
  }

  const { post, photos, leftOut } = result;
  const shown = showAll ? photos : photos.slice(0, RANKED_PHOTOS_SHOWN);
  const subjectWidth = Math.max(0, ...shown.map(({ subject }) => subject.length));
  const placeWidth = String(shown.length).length;
  const lines = shown.map(({ rank, imagePath, subject, similarity }) =>
    [
      String(rank).padStart(placeWidth),
      path.basename(imagePath),
      subject.padEnd(subjectWidth),
      similarity.toFixed(3),
    ].join("  "),
  );
  const notes = [
    `${photos.length} photos ranked.${shown.length < photos.length ? " Add --all to see every one." : ""}`,
    leftOut.flagged > 0 && `${leftOut.flagged} left out: the AI was not sure what they show.`,
    leftOut.notEmbedded > 0 && `${leftOut.notEmbedded} left out: no up-to-date embedding. Run "npm run embed".`,
    leftOut.untagged > 0 && `${leftOut.untagged} left out: no tags yet. Run "npm run tag:all", then "npm run embed".`,
  ].filter(Boolean);
  return [post.title, ...lines, "", ...notes].join("\n");
}
