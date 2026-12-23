# AI Image Understanding & Content Matching Engine

A backend that looks at a small image library, works out what is in each picture, and matches the
right image to the right blog post. A post about red foxes gets the red fox photo, never the wolf.
If nothing fits, it says "no confident match" and explains why.

FlyRank backend capstone by Amiya Singh.

> **Top-1 precision: 93% (25 of 27 first suggestions were right)**, on 12 posts that I kept back while
> building. For the posts where no photo fits, it refused every time. [How I measured it](#how-good-is-it).

[Run it](#run-it) | [Check it yourself](#check-it-yourself) | [How it fits together](#how-it-fits-together) |
[Tests](#run-the-tests) | [Score](#how-good-is-it) | [Limitations](#limitations) | [Live demo](DEMO.md)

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

Then load the demo data:

```sh
docker compose run --rm --build seed-demo
```

This adds the 50 photos, the 24 posts, and **what the AI said about them in an earlier run of mine**. So you can
try everything below without a key and without waiting. The matching and the guard are not saved: they run live on
your computer.

To let the AI look at the photos itself, load only the photos and posts with
`docker compose run --rm --build seed`, and go on with [Tag the photos](#tag-the-photos).

Running a seed again adds nothing twice and never changes what is already there. To start again from an
empty database, use `docker compose down -v` first.

`docker compose down` stops it. Add `-v` to delete the database as well.

## Check it yourself

These are the six checks from the capstone brief. Checks 2 to 4 work right after `seed-demo`. Check 5 needs only
Node. Checks 1 and 6 are about real AI calls, so they need a free Gemini key.

**1. The batch job tags every photo.** The demo seed has already filled in the tags, so start with an empty
database. [Tag the photos](#tag-the-photos) says how to get a key.

```sh
docker compose down -v
docker compose up --build                 # and the rest in another terminal
docker compose run --rm --build seed      # not seed-demo
docker compose run --rm --build tag       # 4 to 6 minutes
docker compose run --rm --build embed     # about 5 minutes
```

**2. The red fox post gets a red fox.** `suggestions` has red foxes only, closest first. No wolf or dog is among the
5 closest photos. The arctic fox is, and it is in `refused`:

```sh
curl http://localhost:3000/posts/793ced29-5255-587b-83f4-bc43cf401a9d/images
```

**3. A wolf forced onto the red fox post is refused.** The reason is `Subject mismatch: expected red fox, detected gray wolf`:

```sh
curl -X POST http://localhost:3000/posts/793ced29-5255-587b-83f4-bc43cf401a9d/images/278c325e-106e-57de-9d1c-14861cf8868a/check
```

**4. Nothing fits the red panda post.** The answer is `No confident match: none of the 5 closest photos passed (5 not
showing red panda)`, with a reason for each photo:

```sh
curl http://localhost:3000/posts/5284504b-7a67-534b-962c-c9eb07c4182d/images
```

**5. The score is the one at the top of this page.**

```sh
npm ci
npm run eval
```

**6. Every AI call is in the cost log.** After check 1, this shows the total and the newest calls. After only
`seed-demo` it is empty, because no AI was asked on your computer:

```sh
curl http://localhost:3000/costs
```

## How it fits together

```
IN THE BACKGROUND (slow, asks the AI)

  photos --> tag job --> vision model --> check the answer --> tags + caption + confidence
                                                                     |
                                                                     v
  posts ---------------------------------------------------------> embed job --> embeddings

  Every AI call gets a row in the cost log, also when it fails.


WHEN SOMEONE ASKS (fast, asks no AI)

  GET /posts/:id/images
    --> rank the photos: whose embedding is closest to the post's?
      --> mismatch guard, for each of the 5 closest photos:
          right subject?  close enough?  was the AI sure?
            --> three times yes:  suggested --> a person approves or rejects it
            --> one no:           refused
            --> no photo passed:  "no confident match"
          Every answer comes with its reason.
```

The code is split into layers, so the database or the AI provider can change without touching the
rules:

```
routes/ (HTTP)  --+
                  +--> services/ (the rules) --> repositories/ --> Postgres
jobs/ (commands) -+          |
                             +--> lib/ (Gemini client, retries, costs, logger)
```

| Folder | Job |
|---|---|
| `src/routes/` | HTTP only: read the request, call a service, send the answer |
| `src/jobs/` | Commands and slow background work |
| `src/services/` | The rules |
| `src/repositories/` | The only place that talks to the database |
| `src/lib/` | General helpers, such as the logger and the Gemini client |
| `src/schemas/` | Checks on data coming from outside, such as the AI's answers |
| `src/config/` | Settings, such as the limits and the list of names |

Every error has the same shape:

```json
{ "error": { "code": "NOT_FOUND", "message": "No route for GET /nope" } }
```

## Run the tests

You need Node 22.12 or newer, and Docker for the test database.

```sh
npm ci
docker compose up -d --wait db
npm test
```

`npm run test:unit` runs only the tests that need no database.

## Tag the photos

This needs the photos from `docker compose run --rm --build seed`, and a free Gemini key from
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

`seed-demo` has done this step too. To do it with the real AI, you need the tags from the step above and the same
key. First turn the photos and posts into embeddings,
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

48 photos ranked. Add --all to see every one.
2 left out: the AI was not sure what they show.
```

With `--all` after the name of the post you see the whole list. After `seed-demo`, the first wolf is in place 8 and the
first dog in place 25.

- **A high place is not a yes.** There is always a closest photo, also when nothing fits. The post about red
  pandas gets a red fox with 0.692, because the library has no red panda. That is higher than the 0.627 of
  the best photo for a post about dogs, which is right. So the score alone cannot decide. That is the
  guard's job, in the next step.
- **Flagged photos are never ranked.**
- **The subject I typed in is not used here.** The guard compares it with the photo as a separate check.

## Ask which photos fit a post

This needs tags and embeddings, from `seed-demo` or from the two steps above. It asks no AI, so it is free, fast
and needs no key. With the app running, ask for the fox post. The ids of the demo posts are in `data/posts.json`,
and those of the photos in `data/images.json`:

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
# or: docker compose run --rm --build match how-red-foxes-hunt-in-winter image-029.jpg
# or: curl -X POST http://localhost:3000/posts/<post id>/images/<photo id>/check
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

## Approve or reject a suggestion

The guard only knows that a photo shows a dog. A person has to say if it is the right moment. Anyone can look
up why a photo was suggested or refused, but a review needs a login.

**Add yourself as a reviewer.** This shows a random password once. There is no public sign-up:

```sh
docker compose run --rm --build reviewer amiya
# or: npm run reviewer -- amiya
```

If you lose the password, run it again. That makes a new one and ends the logins made with the old one.

**Log in.** The answer has a token that works for 8 hours:

```sh
curl -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" -d '{"name":"amiya","password":"<password>"}'
```

**Review.** Every photo in the answer of `GET /posts/:id/images` has a `decisionId`. A rejection needs a note, an
approval does not:

```sh
curl -X POST http://localhost:3000/decisions/<decision id>/review \
  -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
  -d '{"verdict":"REJECTED","note":"Two dogs playing, nobody is calling them"}'
```

The photo then moves to `refused` for that post:

```
"4 of the 5 closest photos passed every check. A reviewer rejected 1 more"

image-001.jpg  Rejected by amiya: Two dogs playing, nobody is calling them
```

`GET /decisions/<decision id>` shows what the guard decided, the numbers it used, and every review.

| What you do | What you get |
|---|---|
| Approve a photo that the guard refused, such as the wolf | 409 with the guard's reason. A person cannot push a photo past the guard. If a good photo is refused, the fix is the list in `src/config/subjectNames.ts` |
| Change your mind | Review it again. The newest review counts, and the old one stays in the history |
| Send the same review twice | It is saved once. The first time is a 201, after that a 200 |
| Send no token, or one that has run out | 401 |
| Put a name in the review yourself | 400. The name always comes from the token |
| Give 5 wrong passwords in a row | 429. That name has to wait 15 minutes |

The database keeps only hashes of the passwords and tokens, so there is no secret to put in `.env` for this.

### The lists

| Address | What it shows |
|---|---|
| `GET /posts` | The posts and their ids |
| `GET /jobs` | Every run of a background job, with its progress |
| `GET /costs` | What the AI calls cost: the total, the total for each model, and the newest calls |

Each shows the newest 50. Add `?limit=200` for more, which is the most you can get. With a login you can also add a
post: `POST /posts` with a `title`, `content` and `expectedSubject`. It gets photos after the next `embed` run.

## How good is it?

`npm run eval` compares the answers with [my answer key](eval/answer-key.json). It asks no AI, and needs no key
and no database:

```sh
npm ci
npm run eval
```

```
12 posts that were kept back, in 3 saved AI runs
Limits: similarity 0.60, confidence 0.70

Top-1 precision: 93% (25 of 27 first suggestions were right)
Nothing fits: refused 9 of 9
A right photo exists, but none was suggested: 0 of 27
Without the guard: 69% (25 of 36 closest photos were right)

run    right  wrong  rightly refused  missed
run-1      9      0                3       0
run-2      8      1                3       0
run-3      8      1                3       0
all       25      2                9       0
```

- **Top-1 precision** is about the posts that got a suggestion: how often was the first photo one that I picked?
- **Without the guard,** every post simply gets its closest photo. The guard found the same 25 right photos. What
  it adds is that it says no to the rest.
- **Both mistakes are the same post.** "Why wolves howl" got a wolf that is not howling. The guard checks that it
  is a wolf, not what it is doing.
- **Three runs, because the AI is not steady.** It describes the photos a little differently each time, so one
  run could be lucky. I tagged and embedded everything three times and saved the answers in `eval/recordings/`.
  That is also why you get the same number as I do.
- **It is a small test.** The 27 are 9 posts in 3 runs, not 27 different posts. One post that changes its answer
  in every run moves the score by 11 points.
- **One of the 12 was not fully kept back.** I looked at "Vulpes vulpes: a species profile" earlier, because the brief
  asks for that example, and the list of names has it. Without that post it is 22 of 24, which is 92%.

**How the limits were chosen.** `npm run eval:tune` tries 510 pairs of limits on the 12 *other* posts, the ones for
tuning. A right answer is 1 point, refusing when there is a right photo is 0, and a wrong photo is -2, because a
wrong image is worse than no image. I wrote these rules down before I saw a score:

| Similarity limit | Right | Wrong | Rightly refused | Missed | Points |
|---|---|---|---|---|---|
| 0.40 to 0.62 | 26 | 1 | 9 | 0 | **33** |
| 0.63 | 24 | 1 | 9 | 2 | 31 |
| 0.64 to 0.65 | 22 | 0 | 9 | 5 | 31 |
| 0.70 | 13 | 0 | 9 | 14 | 22 |
| 0.81 and up | 0 | 0 | 9 | 27 | 9 |

- **0.60 stays,** because nothing scores better. A limit of 0.64 does stop the one wrong photo, but it
  also loses 4 right ones.
- **The similarity limit did not stop a single mistake here.** At 0.40 the score is the same as at 0.60. On these
  posts the subject check does the work. The limit is a second net, for a photo with the right name that has nothing to do
  with the post, and my posts do not have such a case.
- **0.70 for confidence stays too.** Every limit from 0.50 to 0.95 gives the same score, so my posts cannot say
  which one is best.

**Score your own run.** After tagging and embedding, `npm run eval -- --database` scores what is in your
database. It can be a little different from the number above. Reviews are left out, because the score is about the
guard. After `seed-demo` it says 100% (8 of 8), with one right photo missed. That is one run, and one run can be lucky.

`npm test` checks the score too, so a change that makes the answers worse fails the tests.

## Work on it

```sh
cp .env.example .env
docker compose up -d --wait db
npm run db:migrate
npm run db:seed:demo # the demo photos and posts, with the saved AI answers
npm run dev          # restarts when a file changes
```

If the app is also running in Docker, stop it first with `docker compose stop app`, because both use
port 3000. Every setting is explained in [.env.example](.env.example). A missing or wrong setting
stops the app at startup and names the setting.

## The demo data

| Where | What |
|---|---|
| `data/images/` | 50 photos, up to 800 pixels a side: red foxes, wolves, dogs, bears, deer, other animals, everyday things, and a few unclear shots |
| `data/images.json` | The id of each photo, who took it and where it came from |
| `data/posts.json` | 24 short posts, each with the subject I typed in |
| `data/saved-answers.json` | What the AI said about all photos and posts in one run, for `seed-demo` |
| `eval/answer-key.json` | Which photos I say are right for each post, or none |
| `eval/recordings/` | What the AI said about all photos and posts in three runs, for the score |

- **The names give nothing away.** A photo is called `image-017.jpg`, not `wolf.jpg`, so a match has
  to come from what is in the picture.
- **The app cannot see the answers.** The `eval/` folder is outside `src/` and `data/`, it is not in the
  Docker image, and the seed command does not load it.
- **Half the posts are kept back.** 12 are for tuning the thresholds and 12 are only for the final
  score, so the score is not measured on the posts I tuned with. For some posts, the right answer is
  "no confident match".

The photos are from [Unsplash](https://unsplash.com) under the
[Unsplash License](https://unsplash.com/license). The MIT licence of this repo covers the code, not
the photos. Thank you to every photographer named in [data/images.json](data/images.json).

## Limitations

- `seed-demo` shows answers from an earlier AI run, not from yours. They go through the same checks when they are
  loaded, but the real AI job is only tested when you run it with a key.
- Every reviewer can do the same things, and can change what another one decided. The history shows who did what.
- Rejecting a photo does not bring in the sixth closest one. The guard still looks at the same 5.
- The count of wrong passwords is kept in memory, so restarting the app starts it again. Someone could also use it
  to lock a reviewer out for 15 minutes on purpose.
- The list of other names is written by hand. If a name is missing, a good photo is refused. That is the safer
  mistake, but a post about a new subject may need a new line in the list.
- The guard only compares the subject, not what is happening. All 3 wrong first photos, in the final score
  and on the tuning posts, are of this kind: a wolf that is not howling, twice, and two dogs playing for the post
  about teaching a dog to come.
- Some right photos score only just above the 0.60 for similarity. With other posts, or another embedding model,
  the limit has to be tuned again.
- If an embedding run is killed, the next one has to wait 15 minutes. Stopping it with Ctrl+C has no wait.
- The confidence is the AI's own opinion of itself. My posts could not show which limit is best, so the 0.7 is
  still a choice and not a measured number.
- The AI does not always give the same photo the same confidence. A horse in thick fog got 0.4 in one
  run and 0.85 in another, so it is flagged in some runs and not in others.
- The budget is checked before each call, so a run can go over it by the price of one call.
- If the job is killed while it is on a photo, that photo is left alone for 15 minutes. After that, the
  next run picks it up.
- A call that times out is logged with a cost of 0, because Google did not say how many tokens it used.
- The answer key is one person's judgement, on a small and mostly animal set of photos. A score of 93% there does
  not promise 93% on other photos.
- The database password in `docker-compose.yml` is for local use only. Postgres and the app are
  reachable only from your own machine.

## Other files

[docs/DESIGN.md](docs/DESIGN.md) is the one-page design: the tables, the matching rules and the
API. [EVIDENCE.md](EVIDENCE.md) has the proof for each requirement, [BUILDLOG.md](BUILDLOG.md) is the
honest build story, [DEMO.md](DEMO.md) is the script for showing it live in 6 minutes, and [capstone.yaml](capstone.yaml) is read by the evaluator.

[MIT licence](LICENSE).
