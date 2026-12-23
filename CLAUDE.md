# AI Image Understanding & Content Matching Engine

FlyRank backend capstone by Amiya Singh. A service that looks at about 50 images, works out what is
in each one, and matches the right image to the right blog post. A red fox post gets the red fox
photo, never the wolf. If nothing fits, it says "no confident match" and explains why.

**The rule behind every decision:** a wrong image is worse than no image. When unsure, refuse and
give a reason. But a guard that refuses everything is also a failure, so thresholds are tuned on
labelled data, never guessed.

## Sources of truth

1. The capstone brief (PDF): scope, the 14 Definition of Done boxes (section 6), the 6 acceptance
   probes and the 8 shared requirements (section 12).
2. `docs/DESIGN.md`: the agreed design, tables and planned API.
3. Notion project "AI Image Understanding & Context Matching Engine": design notes and logs.
4. This file: rules for working in the repo.

If they disagree, the brief wins. Say so and log the decision.

## How we work

One piece at a time, each on its own branch and pull request.

1. Explain the piece in plain language and wait for the go-ahead.
2. Build it, run the tests, show the real output.
3. Suggest a commit message.
4. Squash and merge, then tick the matching boxes in `EVIDENCE.md` with pasted proof.
5. Update Notion.

Commits and pull requests credit Amiya Singh only, with no co-author lines. Commit messages say what
changed ("Add mismatch guard with reasons"), not "update stuff". `main` always runs. Never
force-push `main`.

`BUILDLOG.md` is in Amiya's own voice: plain, first person, honest about where AI helped, where it
was wrong and what was changed.

## Build order

| # | Piece | Brief phase |
|---|---|---|
| 0 | Finish the skeleton | 1 |
| 1 | Design doc and database | 1 |
| 2 | Image corpus, posts and answer key | 1 |
| 3 | Tag one image (vision call, validation, flagging, cost) | 2 |
| 4 | Batch job (retries, progress, budget cap) | 2 |
| 5 | Embeddings and ranking | 3 |
| 6 | Mismatch guard | 3 |
| 7 | Review API and login | 4 |
| 8 | Eval and threshold tuning | 4 |
| 9 | Submission pack | 4 |
| 10 | Demo prep | 5 |

## Stack

- Node.js, strict TypeScript, Express, Zod
- PostgreSQL in Docker, with Prisma **7** (`prisma` and `@prisma/client`, both 7.10.x, configured by
  `prisma7.config.ts`, run as `npx prisma`). Stay on 7: `npm install prisma@latest` installs the
  version 8 release candidate, which has a different schema, migration and client workflow.
- Gemini free tier for vision and embeddings. Model names come from `.env`, because free models
  change often. Check the current docs before choosing or changing one.
- Embeddings are plain `Float[]` columns. pgvector is not needed at 50 images.
- $0, no credit card, ever. If a tool asks for a card, it is the wrong tool.

## Commands

- `docker compose up --build`: Postgres, then migrations, then the app on port 3000
- `docker compose up -d --wait db`, then `npm test`: all tests. `npm run test:unit` needs no database.
- `docker compose run --rm --build seed-demo` (or `npm run db:seed:demo`): loads the demo photos and posts, and the AI
  answers from an earlier run. Everything except the AI jobs then works without a key
- `docker compose run --rm --build seed` (or `npm run db:seed`): only the photos and posts, for the real AI jobs
- `npm run tag -- data/images/image-005.jpg`: tags one photo with the real AI. Needs `GEMINI_API_KEY`
- `npm run tag:all` (or `docker compose run --rm --build tag`): tags every waiting photo. Needs the key
- `npm run embed` (or `docker compose run --rm --build embed`): makes the missing or outdated embeddings. Needs the key
- `npm run rank -- how-red-foxes-hunt-in-winter`: the closest photos for one post. Add `--all` for every photo. No AI, no key
- `npm run match -- how-red-foxes-hunt-in-winter`: what the guard says about the closest photos. Add
  `image-029.jpg` to check only that photo. No AI, no key
- `npm run eval`: the final score on the 12 "test" posts, from saved AI answers. No AI, no key, no database.
  Add `-- --database` to score your own tagging run
- `npm run eval:tune`: tries many limits on the 12 "tune" posts. No AI, no key
- `npm run eval:record -- run-1`: saves the AI answers in the database for the eval. The name `demo` saves them for
  `seed-demo` instead, in `data/saved-answers.json`
- `npm run reviewer -- amiya`: adds a reviewer, or gives them a new password. Shows it once
- `. ./demo.sh`: the short commands for the live demo. The script is `DEMO.md`
- `npm run typecheck`, `npm run dev`, `npm run db:migrate`

The Prisma client is generated into `generated/` and is not committed. Imports end in `.js`, because
the project uses ES modules.

## Architecture

```
src/
  routes/        HTTP only: validate input, call a service, send the answer
  jobs/          background entry points: tagging and embedding
  services/      business rules: tagging, matching, mismatch guard, review
  repositories/  the only place that touches Prisma
  lib/           generic helpers: AI clients, retry, cost tracker, logger
  schemas/       Zod schemas for model output and API input
  config/        env validation, thresholds
data/            demo photos, their ids and credits, the posts, and saved AI answers for the demo
eval/            the answer key, the saved AI answers and the scoring. Nothing in src/ may read it
```

- `routes/` and `jobs/` are both entry points. They call `services/`, and never import Prisma.
- `lib/` or `services/`? If the code still makes sense with FlyRank's rules deleted, it is `lib/`.
- Vision and embedding providers sit behind interfaces, so swapping Gemini for Ollama changes one
  adapter and nothing in `services/`.
- Slow AI work runs offline in jobs. `GET /posts/:id/images` makes no AI calls, only maths and rules
  over stored data.

## Rules that must not break

**AI output**
- Every model response goes through a Zod schema before anything uses it. Invalid means retry, then
  mark as failed. It is never silently accepted.
- Low confidence is stored as flagged. Flagged images are never suggested.
- Every AI call writes a cost row, including failed calls and retries. A budget cap stops the batch.

**Guard**
- An image must pass all three checks: subject matches the post, similarity over the threshold,
  confidence over the threshold.
- Check the top few ranked images, not just the first. If a wolf ranks first and a fox second, the
  wolf is refused and the fox is still found.
- Every decision has a reason a person can read, including suggestions.
- Thresholds live in `config/`, not inside the guard. So do the names that mean the same thing
  (`config/subjectNames.ts`), which are written by hand and never by the AI.

**Data**
- Schema changes are migrations. Never edit one that has been merged.
- `imageId` always means `Image.id`, in every table.
- Prisma does not undo a migration that fails halfway. Put a step that existing data can break first.
- The ids of the demo photos and posts are fixed, because the README and `capstone.yaml` use them. Never change one.
- `seed-demo` only fills in what is missing, and writes nothing to the cost log, because no AI was asked.
- Running a job twice must not create duplicates or pay for the same image twice.
- A decision keeps the score and reason it was made with. Changing a threshold never rewrites
  history.

**API and secrets**
- Bad input gets a clean 4xx in JSON, never a 500.
- Only a photo that the guard suggested can be reviewed. A rejected photo is not suggested for that post again.
- The eval scores the guard, so it must not let saved reviews change the answers.
- Limits and names are chosen with the "tune" posts only. Never change them to improve the "test" score.
- Review actions need a logged-in reviewer. The reviewer comes from the token, not the body.
- Secrets live in `.env` only. Never commit or log them. New variables go in `.env.example` too.

## Tests

- The normal test run makes no real AI calls: it uses fake providers and gives the same result every
  time. `tests/unit/accuracy.test.ts` scores the saved AI answers, so a worse guard fails the tests.
- If the text of an embedding or the demo posts change, the saved answers are out of date and have to be made
  again: tag and embed in an empty database, then `npm run eval:record`. The same goes for the demo's saved answers.
- Database tests use a real, separate test database.
- Always cover the scary cases: malformed model output, wolf on a fox post, nothing fits, the job
  run twice, the AI provider down.

## Out of scope

No frontend beyond a minimal review page if needed, no image search engine, no model comparison, no
image generation. Stretch goals only after all 14 boxes are ticked.
