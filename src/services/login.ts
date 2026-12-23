// Who may review: checks a name and password, gives out tokens, and knows who a token belongs to.
import type { AttemptLimiter } from "../lib/attemptLimiter.js";
import { hashPassword, hashToken, isPassword, randomSecret } from "../lib/secrets.js";
import type { Reviewer, ReviewerRepository } from "../repositories/reviewerRepository.js";

export type LoginResult =
  | { outcome: "logged-in"; token: string; expiresAt: Date; reviewer: Reviewer }
  /** The same for a wrong password and an unknown name, so nobody can find out which names exist. */
  | { outcome: "wrong-details" }
  | { outcome: "too-many-tries"; waitMs: number };

export interface LoginService {
  logIn(name: string, password: string): Promise<LoginResult>;
  /** The reviewer behind a token, or undefined if the token is unknown or has run out. */
  whoIs(token: string): Promise<Reviewer | undefined>;
}

interface LoginDependencies {
  reviewers: Pick<ReviewerRepository, "findByName" | "addLogin" | "findByToken">;
  limiter: AttemptLimiter;
  tokenLifetimeMs: number;
  now?: () => number;
}

export function createLoginService(deps: LoginDependencies): LoginService {
  const { reviewers, limiter, tokenLifetimeMs, now = Date.now } = deps;
  // Nobody has this password. An unknown name is checked against it, so it takes as long as a known one.
  const nobodysHash = hashPassword(randomSecret());

  return {
    async logIn(name, password) {
      const waitMs = limiter.start(name);
      if (waitMs > 0) return { outcome: "too-many-tries", waitMs };

      const found = await reviewers.findByName(name);
      const isRight = await isPassword(password, found?.passwordHash ?? (await nobodysHash));
      if (!found || !isRight) return { outcome: "wrong-details" };
      limiter.succeeded(name);

      const token = randomSecret();
      const createdAt = new Date(now());
      const expiresAt = new Date(now() + tokenLifetimeMs);
      await reviewers.addLogin({ reviewerId: found.id, tokenHash: hashToken(token), createdAt, expiresAt });
      return { outcome: "logged-in", token, expiresAt, reviewer: { id: found.id, name: found.name } };
    },

    whoIs: (token) => reviewers.findByToken(hashToken(token), new Date(now())),
  };
}

/** Gives a reviewer a new random password, and adds the reviewer if needed. Only the command uses this. */
export async function giveNewPassword(
  name: string,
  reviewers: Pick<ReviewerRepository, "setPassword">,
): Promise<{ password: string; change: "added" | "changed" }> {
  const password = randomSecret();
  const change = await reviewers.setPassword(name, await hashPassword(password));
  return { password, change };
}
