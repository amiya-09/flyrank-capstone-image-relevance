import { Router } from "express";
import type { ActivityService } from "../services/activity.js";
import { readLimit } from "./readInput.js";

export function activityRoutes(activity: ActivityService): Router {
  const router = Router();

  router.get("/jobs", async (req, res) => {
    res.json({ jobs: await activity.jobs(readLimit(req)) });
  });

  router.get("/costs", async (req, res) => {
    res.json(await activity.costs(readLimit(req)));
  });

  return router;
}
