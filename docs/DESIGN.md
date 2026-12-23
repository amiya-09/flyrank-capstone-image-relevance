# Design

## Problem

Blog posts need pictures, and picking them by hand is slow. This service looks at about 50 images,
works out what is in each one, and suggests the right image for a post.

A wrong image is worse than no image. A wolf on a red fox post can sit there unnoticed and cost
trust, while "no confident match" costs a person about a minute. So when the system is unsure, it
refuses and says why. Refusing everything would be useless too, so the thresholds are tuned on
labelled examples, not guessed.

## How a match is made

1. **In the background, once per image:** a vision model returns the tags below. They are checked
   against a schema. An invalid answer is retried, then the image is marked `FAILED`. Low confidence
   is flagged, and flagged images are never suggested. The subject and the caption are turned into an
   embedding. The subject is included because a caption can leave out the exact animal.
2. **In the background, once per post:** the post's title and text are turned into an embedding. The
   subject the person typed in is left out, so that the guard's check on it stays a second opinion.
3. **When someone asks for images:** rank the images by similarity, then run the guard on the top
   few. No AI is called here, so it is fast and free.

```json
{
  "subject": "red fox",
  "category": "animal",
  "attributes": ["orange fur", "wild", "forest"],
  "caption": "A red fox standing in a forest",
  "confidence": 0.94
}
```

**The guard.** An image must pass all three checks:

| Check | Example of a refusal |
|---|---|
| Its subject is the one the post expects | "expected red fox, detected wolf" |
| Similarity is over the threshold | "similarity below the threshold" |
| Confidence is over the threshold | "the model was not sure what this is" |

It checks the top few images, not just the first. If a wolf ranks first and a fox second, the wolf is
refused and the fox is still found. A longer name counts ("gray wolf" for "wolf"), and so do other names
for the same thing, such as "Vulpes vulpes", or a corgi for a dog. A less exact name does not: "fox" is
refused for "red fox". The thresholds, the other names and how many images to check are settings in
`config/`.

**The score.** `npm run eval` sends 12 labelled posts, kept back while building, through the same ranking and
guard, and compares the first suggestion with the answer key. It uses saved answers from three AI runs, so the
number is always the same. The limits come from 12 other posts, where a wrong photo costs 2 points and a right
answer earns 1.

## Data model

```
Image ──1:1── ImageMetadata   the tags                Post ──1:1── PostVector   its embedding
  ├────1:1── ImageVector      its embedding             │
  │                                                     │
  └────1:n── MatchDecision ──n:1────────────────────────┘
                  └──1:n── ReviewAction   a person approved or rejected it
                                └──n:1── Reviewer ──1:n── ReviewerLogin

JobRun ──1:n── AiCall   one row per AI call, linked to the image or post it was for
```

- **One row per image checked.** Every image the guard looks at gets a `MatchDecision` row with its
  rank and reason. Rows from the same check share a `checkId`. If nothing passes, a last `NO_MATCH`
  row gives the overall reason. An image somebody picked by hand is a check of its own, without a rank.
- **Decisions are history.** Each row keeps the score, confidence and thresholds it was made with, and
  is never updated. Asking again saves new rows only if the answer changed.
- **Reviews are history too.** Only a photo that the guard suggested can be reviewed. A review is about the photo
  and the post, so it still counts after the photo gets a new decision. The newest one wins, and a rejected photo
  is not suggested for that post again. The guard's own decision is not changed.
- **Passwords and tokens are stored as hashes.** A login lasts 8 hours.
- **The post's subject is typed in** by whoever adds the post. A post without one gets no suggestion.
- **Embeddings remember** their model and a fingerprint of their text. An old one is not used for ranking,
  and is made again on the next run.
- **Costs are what the call would cost at paid prices.** The free tier charges $0, and the budget cap
  needs a number to count. Failed calls and retries are logged too.
- **A job knows when to stop.** It waits and tries again when the AI is busy. It stops when the budget
  is used up, when the key is refused, or when three images in a row get no answer. Images it did not
  reach stay waiting for the next run.
- **Running a job twice is safe.** A file can only be added once, and an image can only have one set of
  tags and one embedding.

## API

| Endpoint | What it does |
|---|---|
| `GET /health` | Is the app up, and does the database answer? |
| `GET /posts`, `POST /posts` | List the posts, add one with its expected subject. Adding needs a login |
| `GET /posts/:id/images` | The suggested images with their reasons, or "no confident match" with reasons |
| `POST /posts/:id/images/:imageId/check` | Run the guard on one chosen image, such as the wolf |
| `GET /decisions/:id` | Why an image was suggested or refused, and what reviewers said |
| `POST /decisions/:id/review` | Approve, or reject with a note. Needs a login |
| `POST /auth/login` | Get a reviewer token |
| `GET /jobs`, `GET /costs` | Job progress and the cost log |

Bad input always gets a 4xx in JSON. Tagging and embedding are commands, not endpoints.

## Layers

```
routes/ (HTTP)  ─┐
                 ├─> services/ (the rules) ─> repositories/ (the only code that uses Prisma)
jobs/ (batch)   ─┘         └──> lib/ (AI clients, retry, logger)
```

The AI clients sit behind an interface, so changing Gemini for a local model does not touch the rules.

## Choices I made

| Question | Picked | Instead of |
|---|---|---|
| How to save a check of several images | One row per image, sharing a `checkId` | A separate candidates table (reasons end up in two places), or one JSON column (hard to search and review) |
| Who says what a post is about | The person adding it | AI reading the post: one more call, and a wrong guess weakens the guard's main check |
| Who knows that a corgi is a dog | A list written by hand | AI listing other names: in a test it called a coyote a dog. A name missing from the list refuses a good photo, which is the safer mistake |
| Can a reviewer overrule a refusal | No. The fix is the list of names, which helps every post | Letting a person approve the wolf: one careless click undoes the guard |
| How a login works | Random tokens, with their hashes in the database | Signed tokens (JWT), which need one more secret in `.env` and cannot be ended early |
| What the score is measured on | AI answers saved in the repo, from three runs | The database, which gives another number after each tagging run |
| How to try it without a key | A demo seed with AI answers saved in the repo. It leaves the cost log empty, because no AI was asked | Copying the old cost rows too, which would show calls that never happened on that computer |
| Where embeddings live | Plain number arrays in Postgres | pgvector, which 50 images do not need |

## What this is not

**It is not an image search engine.** It gives one careful answer for one post, or none.

It also serves one image library and has no customer accounts, so there is no tenant separation. The
labelled answers used for the eval stay in a file (`eval/answer-key.json`), not in the database, so
the matcher cannot see them.
