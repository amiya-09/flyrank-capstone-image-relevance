// Who is asking? The only answer that counts is the token, never a name in the body.
import type { Request } from "express";
import { HttpError } from "../lib/httpError.js";
import type { Reviewer } from "../repositories/reviewerRepository.js";
import type { LoginService } from "../services/login.js";

/** Reads "Authorization: Bearer <token>". Without a token that works, the caller gets a 401. */
export async function readReviewer(req: Request, login: LoginService): Promise<Reviewer> {
  const [, token] = /^Bearer +(\S+)$/i.exec(req.get("authorization") ?? "") ?? [];
  const reviewer = token && (await login.whoIs(token));
  if (reviewer) return reviewer;

  const message = token
    ? "This token is not known or has run out. Log in again"
    : 'Log in first. Send the token from POST /auth/login in the header "Authorization: Bearer <token>"';
  throw new HttpError(401, "NOT_LOGGED_IN", message);
}
