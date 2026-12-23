// The numbers behind the matching: how many photos are looked at, and how close is close enough.
// The words that mean the same thing are in subjectNames.ts. The confidence limit is in ai.ts, because
// tagging uses it too.

/** How many of the ranked photos `npm run rank` shows without --all. */
export const RANKED_PHOTOS_SHOWN = 5;

/** How many of the closest photos the guard checks for a post. More than one, so that a wolf in first
 * place does not hide the fox in second. */
export const PHOTOS_CHECKED = 5;

/**
 * A photo that is less similar to the post than this is refused. `npm run eval:tune` tried 0.40 to 0.90 on
 * the tuning posts. Everything up to 0.62 gives the best score, and from 0.63 on right photos get lost.
 */
export const SIMILARITY_THRESHOLD = 0.6;
