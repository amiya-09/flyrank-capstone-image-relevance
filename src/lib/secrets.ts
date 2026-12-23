// Makes passwords and tokens, and the hashes that are stored instead of them.
import { createHash, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

/** One of the settings OWASP recommends for scrypt. One hash takes about 32 MB of memory. */
const COST = { N: 2 ** 15, r: 8, p: 3 };
const HASH_BYTES = 32;

/** Random text that cannot be guessed, safe to use in a header or an address. */
export function randomSecret(): string {
  return randomBytes(32).toString("base64url");
}

/** A hash for text that is already random, such as a token. It is fast, so never use it for a password. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** A slow, salted hash. The settings are part of the result, so they can change later. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await derive(password, salt, HASH_BYTES, COST);
  return ["scrypt", COST.N, COST.r, COST.p, salt.toString("base64url"), hash.toString("base64url")].join("$");
}

export async function isPassword(password: string, stored: string): Promise<boolean> {
  const [method, N, r, p, salt, hash] = stored.split("$");
  if (method !== "scrypt" || !salt || !hash) throw new Error("A stored password hash is not in the expected format");
  const expected = Buffer.from(hash, "base64url");
  const cost = { N: Number(N), r: Number(r), p: Number(p) };
  const actual = await derive(password, Buffer.from(salt, "base64url"), expected.length, cost);
  // Takes the same time wherever the first difference is.
  return timingSafeEqual(actual, expected);
}

function derive(password: string, salt: Buffer, length: number, cost: Required<Pick<ScryptOptions, "N" | "r" | "p">>) {
  // Node allows 32 MB by default, which is just too little for these settings.
  const options = { ...cost, maxmem: 256 * cost.N * cost.r };
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, length, options, (error, key) => (error ? reject(error) : resolve(key)));
  });
}
