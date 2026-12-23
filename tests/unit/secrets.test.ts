import { scryptSync } from "node:crypto";
import { expect, test } from "vitest";
import { hashPassword, hashToken, isPassword, randomSecret } from "../../src/lib/secrets.js";

test("a password fits its own hash, and nothing else does", async () => {
  const hash = await hashPassword("correct horse");
  expect(await isPassword("correct horse", hash)).toBe(true);
  expect(await isPassword("correct horsf", hash)).toBe(false);
  expect(await isPassword("", hash)).toBe(false);
});

test("the hash does not contain the password, and the same password never gives the same hash", async () => {
  const [first, second] = await Promise.all([hashPassword("correct horse"), hashPassword("correct horse")]);
  expect(first).not.toContain("correct");
  expect(first).not.toBe(second);
});

test("a hash made with older settings still works", async () => {
  const salt = Buffer.from("salt");
  const hash = scryptSync("old", salt, 32, { N: 16, r: 1, p: 1 });
  const old = `scrypt$16$1$1$${salt.toString("base64url")}$${hash.toString("base64url")}`;
  expect(await isPassword("old", old)).toBe(true);
  expect(await isPassword("new", old)).toBe(false);
});

test("a damaged hash is an error, not a wrong password", async () => {
  await expect(isPassword("x", "not a hash")).rejects.toThrow("not in the expected format");
});

test("secrets are long and never repeat, and a token always has the same hash", () => {
  const secrets = Array.from({ length: 100 }, randomSecret);
  expect(new Set(secrets).size).toBe(100);
  for (const secret of secrets) expect(secret).toMatch(/^[\w-]{43}$/);
  expect(hashToken("abc")).toBe(hashToken("abc"));
  expect(hashToken("abc")).not.toBe(hashToken("abd"));
});
