// The numbers behind the matching: how many photos are looked at, and how close is close enough.
// The words that mean the same thing are in subjectNames.ts. The confidence limit is in ai.ts, because
// tagging uses it too.

/** How many of the ranked photos `npm run rank` shows. */
export const RANKED_PHOTOS_SHOWN = 5;

/** How many of the closest photos the guard checks for a post. More than one, so that a wolf in first
 * place does not hide the fox in second. */
export const PHOTOS_CHECKED = 5;

/**
 * A photo that is less similar to the post than this is refused. It is a starting point, just under the
 * right photos with the lowest scores among the "tune" posts. Piece 8 tunes it.
 */
export const SIMILARITY_THRESHOLD = 0.6;
