import { Router } from "express";
import { HttpError } from "../lib/httpError.js";
import { loginSchema } from "../schemas/api.schema.js";
import type { LoginService } from "../services/login.js";
import { readBody } from "./readInput.js";

export function loginRoutes(login: LoginService): Router {
  const router = Router();

  router.post("/auth/login", async (req, res) => {
    const { name, password } = readBody(req, loginSchema);
    const result = await login.logIn(name, password);
    switch (result.outcome) {
      case "wrong-details":
        throw new HttpError(401, "WRONG_LOGIN", "The name or the password is wrong");
      case "too-many-tries": {
        const seconds = Math.ceil(result.waitMs / 1000);
        res.set("Retry-After", String(seconds));
        const minutes = Math.ceil(seconds / 60);
        throw new HttpError(429, "TOO_MANY_TRIES", `Too many wrong passwords. Try again in ${minutes} min`);
      }
      case "logged-in": {
        const { token, expiresAt, reviewer } = result;
        // Nothing on the way may keep a copy of the token.
        res.set("Cache-Control", "no-store").json({ token, expiresAt, reviewer: reviewer.name });
      }
    }
  });

  return router;
}
