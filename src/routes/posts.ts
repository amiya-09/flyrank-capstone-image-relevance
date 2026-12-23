import { Router } from "express";
import { newPostSchema } from "../schemas/api.schema.js";
import type { LoginService } from "../services/login.js";
import type { PostService } from "../services/posts.js";
import { readBody, readLimit } from "./readInput.js";
import { readReviewer } from "./readReviewer.js";

export function postRoutes(posts: PostService, login: LoginService): Router {
  const router = Router();

  router.get("/posts", async (req, res) => {
    res.json(await posts.list(readLimit(req)));
  });

  router.post("/posts", async (req, res) => {
    await readReviewer(req, login);
    res.status(201).json(await posts.add(readBody(req, newPostSchema)));
  });

  return router;
}
