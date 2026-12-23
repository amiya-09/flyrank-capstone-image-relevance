// The rules for logging in as a reviewer.

/** How long a token works. After that the reviewer logs in again. */
export const TOKEN_LIFETIME_MS = 8 * 60 * 60 * 1000;

/** After this many wrong passwords for one name, that name has to wait. */
export const MAX_WRONG_PASSWORDS = 5;

/** How long it has to wait, counted from the last wrong password. */
export const WRONG_PASSWORD_WAIT_MS = 15 * 60 * 1000;
