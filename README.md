# AI Image Understanding & Content Matching Engine

A backend that looks at a small image library, works out what is in each picture, and matches the
right image to the right blog post. A post about red foxes gets the red fox photo, never the wolf.
If nothing fits, it says "no confident match" and explains why.

FlyRank backend capstone by Amiya Singh.

> **Status: the skeleton, the design, the database tables and the demo data are done. The features are
> not.** Today the app starts, answers `GET /health`, and has 50 photos and 24 posts to work with. The
> parts marked *planned* below do not exist yet.

## Run it

You need Docker.

```sh
docker compose up --build
```

This starts Postgres, brings the database tables up to date, then starts the app. In another
terminal:

```sh
curl http://localhost:3000/health
# {"status":"ok","checks":{"app":"ok","database":"ok"}}
```

Then load the demo photos and posts:

```sh
docker compose run --rm --build seed
```

Running it again adds nothing twice and never changes what is already there. To start again from an
empty database, use `docker compose down -v` first.

`docker compose down` stops it. Add `-v` to delete the database as well.

## Run the tests

You need Node 22.12 or newer, and Docker for the test database.

```sh
npm ci
docker compose up -d --wait db
npm test
```

`npm run test:unit` runs only the tests that need no database.

## Work on it

```sh
cp .env.example .env
docker compose up -d --wait db
npm run db:migrate
npm run db:seed      # the demo photos and posts
npm run dev          # restarts when a file changes
```

If the app is also running in Docker, stop it first with `docker compose stop app`, because both use
port 3000. Every setting is explained in [.env.example](.env.example). A missing or wrong setting
stops the app at startup and names the setting.

## How it fits together

```
Images --(batch job)--> vision model --> tags + caption + confidence      planned
                                              |
                                              +--> embedding of the caption
Posts --------------------------------------> embedding of the text       planned

GET /posts/:id/images                                                     planned
    --> rank images by similarity
        --> mismatch guard: subject + similarity + confidence
            --> a suggested image, with the reason
            --> or "no confident match", with the reasons
                --> a person approves or rejects it

GET /health --> is the app up, and does the database answer?              works
```

The code is split into layers, so the database or the AI provider can change without touching the
rules:

| Folder | Job |
|---|---|
| `src/routes/` | HTTP only: read the request, call a service, send the answer |
| `src/jobs/` | Slow background work (planned) |
| `src/services/` | The rules |
| `src/repositories/` | The only place that talks to the database |
| `src/lib/` | General helpers, such as the logger |
| `src/schemas/` | Checks on data coming from outside (planned) |
| `src/config/` | Settings |

Every error has the same shape:

```json
{ "error": { "code": "NOT_FOUND", "message": "No route for GET /nope" } }
```

## The demo data

| Where | What |
|---|---|
| `data/images/` | 50 photos, up to 800 pixels a side: red foxes, wolves, dogs, bears, deer, other animals, everyday things, and a few unclear shots |
| `data/images.json` | Who took each photo and where it came from |
| `data/posts.json` | 24 short posts, each with the subject I typed in |
| `eval/answer-key.json` | Which photos I say are right for each post, or none |

- **The names give nothing away.** A photo is called `image-017.jpg`, not `wolf.jpg`, so a match has
  to come from what is in the picture.
- **The app cannot see the answers.** The answer key is outside `src/` and `data/`, it is not in the
  Docker image, and the seed command does not load it.
- **Half the posts are kept back.** 12 are for tuning the thresholds and 12 are only for the final
  score, so the score is not measured on the posts I tuned with. For some posts, the right answer is
  "no confident match".

The photos are from [Unsplash](https://unsplash.com) under the
[Unsplash License](https://unsplash.com/license). The MIT licence of this repo covers the code, not
the photos. Thank you to every photographer named in [data/images.json](data/images.json).

## Limitations

- No tagging, matching or review features yet. See the status note above.
- The answer key is one person's judgement, on a small and mostly animal set of photos.
- The database password in `docker-compose.yml` is for local use only. Postgres and the app are
  reachable only from your own machine.

## Other files

[docs/DESIGN.md](docs/DESIGN.md) is the one-page design: the tables, the matching rules and the planned
API. [EVIDENCE.md](EVIDENCE.md) has the proof for each requirement, [BUILDLOG.md](BUILDLOG.md) is the
honest build story, and [capstone.yaml](capstone.yaml) is read by the evaluator.

[MIT licence](LICENSE).
