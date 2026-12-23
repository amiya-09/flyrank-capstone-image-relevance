# AI Image Understanding & Content Matching Engine

A backend that looks at a small image library, works out what is in each picture, and matches the
right image to the right blog post. A post about red foxes gets the red fox photo, never the wolf.
If nothing fits, it says "no confident match" and explains why.

FlyRank backend capstone by Amiya Singh.

> **Status: it suggests photos for a post, and refuses the wrong ones with a reason.** Approving or
> rejecting a suggestion, and the final score on the posts I kept back, come next. The parts marked
> *planned* below do not exist yet.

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

## Tag the photos

This needs the demo data from "Run it" and a free Gemini key from
[Google AI Studio](https://aistudio.google.com/apikey). It does not need a credit card. Copy
`.env.example` to `.env`, put the key in it as `GEMINI_API_KEY`, then:

```sh
docker compose run --rm --build tag
```

With Node, `npm run tag:all` does the same. The job goes through the waiting photos one at a time, at
most 15 a minute, so 50 photos take about 4 minutes:

```
45/50  image-045.jpg  arctic fox  0.95
46/50  image-046.jpg  Gemini answered 503: This model is currently experiencing high demand. [...] Trying again in 2 s
46/50  image-046.jpg  dog  0.95
...
This run: 50 tagged (1 flagged), 0 failed, 0 still waiting. It would cost $0.0319 at paid prices.
```

| What happens | What the job does |
|---|---|
| Gemini is busy | Waits 2, 4, 8, 16, then 32 seconds, or longer if Google asks for it |
| Still no answer after that | Leaves the photo waiting and goes on. After 3 photos in a row it stops |
| The key is refused, or the daily limit is used up | Stops at once, because trying again cannot help |
| The budget is used up (`AI_BUDGET_USD`, $0.10 for one run) | Stops before the next call |
| You press Ctrl+C | Finishes the photo it is on, then stops |
| You run it again | Continues with the photos that are still waiting |

If a photo failed or the job stopped early, it ends with `PROBLEM`, what to do about it, and exit code
1. Each run is a row in the `JobRun` table with its progress, and every AI call is linked to its run.

### One photo

`npm run tag -- data/images/image-005.jpg` tags one photo and shows everything the AI said. It is also
how you try a `FAILED` photo again, because the batch job leaves those alone. These rules are the same
for both commands:

| What happens | What you get |
|---|---|
| The answer passes the checks | The tags are saved |
| The answer is valid, but the AI is less than 0.7 sure | The tags are saved and flagged, so the photo is never suggested |
| The answer breaks a rule, such as a confidence of 47 | It asks again. After 3 bad answers the photo is marked `FAILED` |
| Gemini is down, or refuses the key | The photo stays waiting |
| The photo already has tags | Nothing is sent, so nothing is paid twice |

Every call gets a row in the `AiCall` table with its tokens and what it would cost at paid prices, also
when it fails. On the free tier Google may use what you send to improve its products, so do not use
private photos.

## Rank the photos for a post

This needs the tags from the step above and the same key. First turn the photos and posts into embeddings,
lists of numbers where a similar meaning gives similar numbers:

```sh
docker compose run --rm --build embed
```

With Node, `npm run embed` does the same. It takes about 5 minutes. The free tier charges nothing, and at
paid prices it is less than a tenth of a cent. Running it again only pays for texts that are new or
changed. It waits, retries and stops in the same way as the tagging job, but only one embedding run can
work at a time.

Then ask for the photos that are closest to a post. This asks no AI, so it is free and needs no key:

```sh
docker compose run --rm --build rank how-red-foxes-hunt-in-winter
# or: npm run rank -- how-red-foxes-hunt-in-winter
```

```
How red foxes hunt in winter
1  image-048.jpg  red fox     0.785
2  image-016.jpg  red fox     0.751
3  image-045.jpg  arctic fox  0.724
4  image-009.jpg  red fox     0.723
5  image-030.jpg  red fox     0.720

48 photos ranked.
2 left out: the AI was not sure what they show.
```

- **A high place is not a yes.** There is always a closest photo, also when nothing fits. The post about red
  pandas gets a red fox with 0.692, because the library has no red panda. That is higher than the 0.627 of
  the best photo for a post about dogs, which is right. So the score alone cannot decide. That is the
  guard's job, in the next step.
- **Flagged photos are never ranked.**
- **The subject I typed in is not used here.** The guard compares it with the photo as a separate check.

## Ask which photos fit a post

This needs the tags and embeddings from the steps above. It asks no AI, so it is free, fast and needs no key.
With the app running, ask for the fox post. The ids of the demo posts are in `data/posts.json`:

```sh
curl http://localhost:3000/posts/793ced29-5255-587b-83f4-bc43cf401a9d/images
```

The answer has the photos that passed (`suggestions`, closest first), the ones that did not (`refused`), and
a reason for each. The same in the terminal:

```sh
docker compose run --rm --build match how-red-foxes-hunt-in-winter
# or: npm run match -- how-red-foxes-hunt-in-winter
```

The guard looks at the 5 closest photos, not only the first, so a wolf in first place does not hide the fox in
second. A photo has to pass three checks:

| Check | What a refusal says |
|---|---|
| It shows what the post is about | `Subject mismatch: expected red fox, detected gray wolf` |
| Its similarity is at least 0.60 | `Similarity 0.564 is below 0.60` |
| The AI was at least 0.70 sure | `The AI was not sure what this is: confidence 0.40 is below 0.70` |

**Force a photo.** This sends one photo through the same guard, however far down the ranking it is:

```sh
npm run match -- how-red-foxes-hunt-in-winter image-029.jpg
# or: curl -X POST http://localhost:3000/posts/<post id>/images/<image id>/check
```

```
How red foxes hunt in winter (should show: red fox)
REJECTED   image-029.jpg  gray wolf  0.636
Subject mismatch: expected red fox, detected gray wolf
```

The wolf's 0.636 is above the similarity limit, so only the subject check stops it.

**Nothing fits.** The library has no red panda, so the post about red pandas gets this, with a reason for each
of the 5 photos:

```
No confident match: none of the 5 closest photos passed (5 not showing red panda).
```

- **Other words for the same thing count.** The AI writes "gray wolf", "corgi" or "grizzly bear" where I
  typed "wolf", "dog" or "brown bear". A longer name counts by itself, and the rest is a list written by hand
  in [src/config/subjectNames.ts](src/config/subjectNames.ts). A less exact name does not count: "fox" is
  refused for "red fox".
- **Every decision is saved** with its score, limits and reason, and is never changed. Asking again adds
  nothing unless the answer changed.
- **"Not ready" is not "no match".** A post without an up-to-date embedding gets a 409 that says which job to
  run. An unknown id gets a 404, and an id that is not a UUID a 400.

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
Images -----------------> vision model --> tags + caption + confidence    works
                                              |
                                              +--> embedding of the tags  works
Posts --------------------------------------> embedding of the text       works

GET /posts/:id/images                                                     works
    --> rank images by similarity                                         works
        --> mismatch guard: subject + similarity + confidence             works
            --> suggested images, each with the reason                    works
            --> or "no confident match", with the reasons                 works
                --> a person approves or rejects it                       planned

GET /health --> is the app up, and does the database answer?              works
```

The code is split into layers, so the database or the AI provider can change without touching the
rules:

| Folder | Job |
|---|---|
| `src/routes/` | HTTP only: read the request, call a service, send the answer |
| `src/jobs/` | Commands and slow background work |
| `src/services/` | The rules |
| `src/repositories/` | The only place that talks to the database |
| `src/lib/` | General helpers, such as the logger and the Gemini client |
| `src/schemas/` | Checks on data coming from outside, such as the AI's answers |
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

- No review features yet. See the status note above.
- The list of other names is written by hand. If a name is missing, a good photo is refused. That is the safer
  mistake, but a post about a new subject may need a new line in the list.
- The guard only compares the subject, not what is happening. The post about teaching a dog to come gets a
  photo of two dogs playing first, which I did not pick as a right answer.
- The 0.60 for similarity is a starting point. Some right photos score only just above it.
- If an embedding run is killed, the next one has to wait 15 minutes. Stopping it with Ctrl+C has no wait.
- The confidence is the AI's own opinion of itself, and the 0.7 is a starting point. It gets tuned on
  the labelled posts later.
- The AI does not always give the same photo the same confidence. A horse in thick fog got 0.4 in one
  run and 0.85 in another, so it is flagged in some runs and not in others.
- The budget is checked before each call, so a run can go over it by the price of one call.
- If the job is killed while it is on a photo, that photo is left alone for 15 minutes. After that, the
  next run picks it up.
- A call that times out is logged with a cost of 0, because Google did not say how many tokens it used.
- The answer key is one person's judgement, on a small and mostly animal set of photos.
- The database password in `docker-compose.yml` is for local use only. Postgres and the app are
  reachable only from your own machine.

## Other files

[docs/DESIGN.md](docs/DESIGN.md) is the one-page design: the tables, the matching rules and the planned
API. [EVIDENCE.md](EVIDENCE.md) has the proof for each requirement, [BUILDLOG.md](BUILDLOG.md) is the
honest build story, and [capstone.yaml](capstone.yaml) is read by the evaluator.

[MIT licence](LICENSE).
