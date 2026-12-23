# Evidence

One pasted proof for each Definition of Done box in section 6 of the brief. A box is ticked only
when its piece has been merged and the real output is pasted under it.

**Ticked: 14 of 14.**

## AI processing

- [x] Vision model produces structured output validated against a schema; invalid responses are never trusted.

  A real call: `npm run tag -- data/images/image-005.jpg` (the log line is shortened)

  ```
  {"status":"SUCCEEDED","attempt":1,"model":"gemini-3.5-flash-lite","inputTokens":1316,"outputTokens":90,"estimatedCostUsd":0.0006198,"msg":"AI call"}
  data/images/image-005.jpg: tagged
  {
    "subject": "red fox",
    "category": "animal",
    "attributes": [
      "orange and white fur",
      "pointed ears",
      "alert expression",
      "outdoor forest setting",
      "side profile view"
    ],
    "caption": "A red fox stands alert in a green forest setting.",
    "confidence": 0.99
  }
  ```

  Answers that break a rule, from `npm test` (some of the 14 cases):

  ```
  ✓ tests/unit/visionOutput.test.ts > refuses > JSON that was cut off
  ✓ tests/unit/visionOutput.test.ts > refuses > a missing subject, and names the field
  ✓ tests/unit/visionOutput.test.ts > refuses > a category we do not know, and names the field
  ✓ tests/unit/visionOutput.test.ts > refuses > a confidence of 47, and names the field
  ✓ tests/integration/tagging.test.ts > a bad answer > is asked again, and both calls are in the cost log
  ✓ tests/integration/tagging.test.ts > a bad answer > three times in a row marks the image as FAILED, and saves no tags
  ```

- [x] Low-confidence classifications are flagged instead of accepted.

  Nine real photos in the database, with a threshold of 0.7. Photo 014 is a horse in thick fog and 034
  is only a black outline:

  ```
           imagePath         |     subject      | confidence | flagged
  ---------------------------+------------------+------------+---------
   data/images/image-005.jpg | red fox          |       0.98 | f
   data/images/image-006.jpg | animal footprint |       0.85 | f
   data/images/image-014.jpg | horse            |        0.4 | t
   data/images/image-029.jpg | gray wolf        |       0.98 | f
   data/images/image-034.jpg | fox              |        0.4 | t
   data/images/image-042.jpg | wolf             |       0.95 | f
   data/images/image-044.jpg | dog              |        0.8 | f
   data/images/image-045.jpg | arctic fox       |       0.98 | f
   data/images/image-050.jpg | coyote           |       0.95 | f
  ```

  From `npm test`:

  ```
  ✓ tests/integration/tagging.test.ts > a confidence of 0.69 with a threshold of 0.7: flagged is true
  ✓ tests/integration/tagging.test.ts > a confidence of 0.7 with a threshold of 0.7: flagged is false
  ```

- [x] Images are processed through a batch background job with retries.

  A real run on all 50 photos: `npm run tag:all` (most lines left out, and the error text shortened). Gemini
  was busy once, and the job waited and tried again by itself:

  ```
   1/50  image-001.jpg  dog  0.95
   2/50  image-002.jpg  pourover coffee maker  0.95
  ...
  34/50  image-034.jpg  fox  0.40  FLAGGED
  ...
  46/50  image-046.jpg  Gemini answered 503: This model is currently experiencing high demand. [...] Trying again in 2 s
  46/50  image-046.jpg  dog  0.95
  ...
  50/50  image-050.jpg  coyote  0.95

  This run: 50 tagged (1 flagged), 0 failed, 0 still waiting. It would cost $0.0319 at paid prices.
  The library: 50 tagged (1 flagged), 0 failed, 0 waiting.
  ```

  The same run in the database, and both calls for photo 046:

  ```
    kind   |  status   | total | succeeded | failed |   took
  ---------+-----------+-------+-----------+--------+----------
   TAGGING | COMPLETED |    50 |        50 |      0 | 00:03:22

           imagePath         | attempt |  status   |    cost
  ---------------------------+---------+-----------+------------
   data/images/image-046.jpg |       1 | ERROR     | 0.00000000
   data/images/image-046.jpg |       2 | SUCCEEDED | 0.00064570
  ```

  A budget of $0.001, on a database where all 50 photos were still waiting:

  ```
  This run: 2 tagged (0 flagged), 0 failed, 48 still waiting. It would cost $0.0013 at paid prices.
  PROBLEM
    The run stopped early: The budget of $0.001 is used up
    Run it again to continue with the photos that are waiting.
  ```

  From `npm test` (some of the 21 cases):

  ```
  ✓ tests/integration/taggingBatch.test.ts > running it twice > the second run asks the AI nothing, and saves no empty run
  ✓ tests/integration/taggingBatch.test.ts > running it twice > two runs at the same moment never pay for the same photo twice
  ✓ tests/integration/taggingBatch.test.ts > when the AI provider is busy > waits longer each time, then carries on, and logs every try
  ✓ tests/integration/taggingBatch.test.ts > when the AI provider is busy > three photos in a row without an answer stop the run
  ✓ tests/integration/taggingBatch.test.ts > a refused key or a used up daily limit stops the run at once
  ✓ tests/integration/taggingBatch.test.ts > the budget > stops the run before the next call, and the next run continues
  ```

- [x] Vision and embedding costs are tracked per call.

  Every call is one row in the `AiCall` table, with its tokens and what it would cost at paid prices. These are
  all the calls for photo 042 and for one post. Gemini was busy on the first try, and that call has a row too:

  ```
     kind    |                  what                  | attempt |  status   | input | output |    cost
  -----------+----------------------------------------+---------+-----------+-------+--------+------------
   VISION    | image-042.jpg                          |       1 | ERROR     |       |        | 0.00000000
   VISION    | image-042.jpg                          |       2 | SUCCEEDED |  1344 |     92 | 0.00063320
   EMBEDDING | image-042.jpg                          |       1 | SUCCEEDED |    21 |      0 | 0.00000420
   EMBEDDING | post: Vulpes vulpes: a species profile |       1 | SUCCEEDED |   119 |      0 | 0.00002380
  ```

  All successful calls in that database. There are 83 embeddings for 74 texts, because 9 were made again on
  purpose to test stopping and continuing:

  ```
     kind    |         model         | calls | input | output |    cost
  -----------+-----------------------+-------+-------+--------+------------
   VISION    | gemini-3.5-flash-lite |    50 | 66527 |   4812 | 0.03198810
   EMBEDDING | gemini-embedding-2    |    83 |  4105 |      0 | 0.00082100
  ```

  From `npm test`:

  ```
  ✓ tests/integration/embeddingBatch.test.ts > a normal run > every call has a cost row, linked to its photo or post and to the run
  ✓ tests/integration/embeddingBatch.test.ts > when something goes wrong > a broken embedding is never saved: it asks again, and logs both calls
  ✓ tests/integration/taggingBatch.test.ts > when the AI provider is busy > waits longer each time, then carries on, and logs every try
  ✓ tests/unit/cost.test.ts > a model without a price is refused, so it cannot look free
  ```

## Matching system

- [x] Image and post embeddings are stored; posts return ranked image suggestions.

  All 50 photos and 24 posts have an embedding of 768 numbers:

  ```
   photos | posts | numbers
  --------+-------+---------
       50 |    24 |     768
  ```

  The red fox post, `GET /posts/793ced29-5255-587b-83f4-bc43cf401a9d/images` (shortened to the main fields):

  ```
  "status": "SUGGESTED"
  "reason": "4 of the 5 closest photos passed every check"

  suggestions
  {"rank":1,"imagePath":"data/images/image-048.jpg","subject":"red fox","similarity":0.7845622144757125}
  {"rank":2,"imagePath":"data/images/image-016.jpg","subject":"red fox","similarity":0.7479629971678614}
  {"rank":3,"imagePath":"data/images/image-005.jpg","subject":"red fox","similarity":0.720124657015736}
  {"rank":4,"imagePath":"data/images/image-033.jpg","subject":"red fox","similarity":0.7119790510196794}

  refused
  {"rank":5,"imagePath":"data/images/image-045.jpg","subject":"arctic fox","similarity":0.7111625194623765}
  ```

- [x] Semantic matching works for equivalent concepts: "red fox" matches "Vulpes vulpes".

  The post "Vulpes vulpes: a species profile" never says "fox". `npm run rank -- vulpes-vulpes-species-profile`:

  ```
  Vulpes vulpes: a species profile
  1  image-005.jpg  red fox     0.739
  2  image-048.jpg  red fox     0.713
  3  image-045.jpg  arctic fox  0.709
  4  image-016.jpg  red fox     0.705
  5  image-009.jpg  red fox     0.697

  48 photos ranked.
  2 left out: the AI was not sure what they show.
  ```

  That post also describes the animal, so I tried the two words "Vulpes vulpes" alone, in a one-time check. The
  library has six red fox photos that are not flagged, and they took the first six places:

  ```
  red fox 0.775, red fox 0.772, red fox 0.764, red fox 0.764, red fox 0.749, red fox 0.738, arctic fox 0.715
  ```

## Safety layer

- [x] The mismatch guard rejects incorrect recommendations: the wolf-on-a-fox-post scenario provably fails.

  A real gray wolf forced onto the red fox post, `POST /posts/:id/images/:imageId/check` (some fields left out).
  Its similarity is above the limit, so the subject check is what stops it:

  ```
  {
    "post": { "title": "How red foxes hunt in winter", "expectedSubject": "red fox" },
    "status": "REJECTED",
    "reason": "Subject mismatch: expected red fox, detected gray wolf",
    "imagePath": "data/images/image-029.jpg",
    "subject": "gray wolf",
    "similarity": 0.6361872695640709,
    "confidence": 0.95,
    "thresholds": { "similarity": 0.6, "confidence": 0.7 }
  }
  ```

  From `npm test`:

  ```
  ✓ tests/unit/mismatchGuard.test.ts > a wolf is refused for a post about red foxes, however close and sure it is
  ✓ tests/integration/suggestions.test.ts > GET /posts/:postId/images > a wolf in first place is refused, and the fox in second is still found
  ✓ tests/integration/suggestions.test.ts > POST /posts/:postId/images/:imageId/check > forcing a wolf onto the fox post is refused, and says why
  ```

- [x] Rejections include a human-readable explanation.

  Real answers from `npm run match`, one for a wrong subject and one that failed two checks:

  ```
  Subject mismatch: expected red fox, detected gray wolf
  Subject mismatch: expected cyclist, detected desk setup; similarity 0.597 is below 0.60
  ```

  From `npm test`, one for each check, and one that failed all three:

  ```
  ✓ tests/unit/mismatchGuard.test.ts > a wolf is refused for a post about red foxes, however close and sure it is
  ✓ tests/unit/mismatchGuard.test.ts > the right animal is refused when it is not close enough to the post
  ✓ tests/unit/mismatchGuard.test.ts > the right animal is refused when the AI was not sure
  ✓ tests/unit/mismatchGuard.test.ts > a refusal names every check that failed
  ```

- [x] When no image clears the bar, the system answers "no confident match" with reasons.

  The library has no red panda. These are the rows that were saved for the post about red pandas:

  ```
   rank |  status  | score |                                      reason
  ------+----------+-------+-----------------------------------------------------------------------------------
      1 | REJECTED | 0.702 | Subject mismatch: expected red panda, detected red fox
      2 | REJECTED | 0.674 | Subject mismatch: expected red panda, detected red fox
      3 | REJECTED | 0.669 | Subject mismatch: expected red panda, detected red fox
      4 | REJECTED | 0.665 | Subject mismatch: expected red panda, detected red fox
      5 | REJECTED | 0.658 | Subject mismatch: expected red panda, detected red fox
        | NO_MATCH |       | No confident match: none of the 5 closest photos passed (5 not showing red panda)
  ```

  The posts about a dripping tap and about sea turtles have no right photo either, and got the same answer.

  From `npm test`:

  ```
  ✓ tests/integration/suggestions.test.ts > GET /posts/:postId/images > when nothing fits, it says 'no confident match' with the reasons
  ✓ tests/integration/suggestions.test.ts > a question that cannot be answered gets a clean error > a post without an embedding is not ready. That is not the same as 'no match'
  ```

## Backend

- [x] Database models for images, tags, embeddings, posts, suggestions, approvals/rejections, with the required indexes.

  | The brief asks for | Table |
  |---|---|
  | Images | `Image` |
  | Tags | `ImageMetadata` |
  | Embeddings | `ImageVector`, `PostVector` |
  | Posts | `Post` |
  | Suggestions | `MatchDecision` |
  | Approvals and rejections | `ReviewAction` |

  The indexes in the running database, after `docker compose up --build`:

  ```
       table     |                       indexes besides the primary key
  ---------------+-----------------------------------------------------------------------------
   AiCall        | ("createdAt"), ("imageId"), ("jobRunId"), ("postId")
   Image         | ("imagePath") unique, ("taggingStatus")
   ImageMetadata | ("imageId") unique
   ImageVector   | ("imageId") unique
   MatchDecision | ("checkId", rank) unique, ("imageId"), ("postId", "createdAt"), (status)
   PostVector    | ("postId") unique
   ReviewAction  | ("decisionId")
  ```

  From `npm test`, on a real Postgres:

  ```
  ✓ tests/integration/migrations.test.ts > the migrations build exactly the database that schema.prisma describes
  ✓ tests/integration/schema.test.ts > the columns we search by have an index
  ✓ tests/integration/schema.test.ts > match decisions > one check can refuse the wolf at rank 1 and still suggest the fox at rank 2
  ✓ tests/integration/upgrade.test.ts > old decisions keep their image, score, reason and review
  ```

- [x] API endpoints validated; the review workflow (approve / reject / inspect why) exists.

  A real run on the real photos, logged in as a reviewer (ids and some fields left out). **Approve** the red fox
  for the fox post with `POST /decisions/:id/review`, then send the same review again:

  ```
  HTTP 201  {"verdict":"APPROVED","note":"Clear, and it is winter","reviewedBy":"amiya","reviewedAt":"2026-12-23T10:00:29.989Z"}
  HTTP 200  {"verdict":"APPROVED","note":"Clear, and it is winter","reviewedBy":"amiya","reviewedAt":"2026-12-23T10:00:29.989Z"}
  ```

  **Reject** two dogs playing for the post about teaching a dog to come. `GET /posts/:id/images` then says:

  ```
  4 of the 5 closest photos passed every check. A reviewer rejected 1 more
  refused:  image-001.jpg  Rejected by amiya: Two dogs playing, nobody is calling them
  ```

  **Inspect why** with `GET /decisions/:id`. The guard's own decision is still there, next to the review:

  ```json
  {
    "status": "SUGGESTED",
    "reason": "Shows dog; similarity 0.612 and confidence 0.95 are high enough",
    "rank": 3,
    "similarity": 0.6123392067833494,
    "confidence": 0.95,
    "thresholds": { "similarity": 0.6, "confidence": 0.7 },
    "reviews": [
      { "verdict": "REJECTED", "note": "Two dogs playing, nobody is calling them", "reviewedBy": "amiya" }
    ]
  }
  ```

  Both reviews in the database:

  ```
       photo     |                post                | verdict  |  by   |                   note
  ---------------+------------------------------------+----------+-------+------------------------------------------
   image-048.jpg | How red foxes hunt in winter       | APPROVED | amiya | Clear, and it is winter
   image-001.jpg | Teach your dog to come when called | REJECTED | amiya | Two dogs playing, nobody is calling them
  ```

  **Requests that are refused:** approving the gray wolf for the fox post, a review without a login, and a review
  in someone else's name:

  ```
  HTTP 409  {"error":{"code":"NOT_A_SUGGESTION","message":"Only a suggested photo can be reviewed. The guard's answer was: Subject mismatch: expected red fox, detected gray wolf"}}
  HTTP 401  {"error":{"code":"NOT_LOGGED_IN","message":"Log in first. Send the token from POST /auth/login in the header \"Authorization: Bearer <token>\""}}
  HTTP 400  {"error":{"code":"INVALID_INPUT","message":"The request body is not valid","details":[{"field":"","message":"Unrecognized key: \"reviewedBy\""}]}}
  ```

  From `npm test` (some of the 54 cases for the reviews, the login and the lists):

  ```
  ✓ tests/integration/reviews.test.ts > rejecting > moves the photo to the refused ones, with the reviewer's reason
  ✓ tests/integration/reviews.test.ts > the history > the newest review counts, and the old one stays
  ✓ tests/integration/reviews.test.ts > the history > the same review twice is saved once, also at the same moment
  ✓ tests/integration/reviews.test.ts > a photo that the guard refused > cannot be approved, and the answer says why it was refused
  ✓ tests/integration/reviews.test.ts > a bad request gets a clean error, and nothing is saved > a rejection without a note
  ✓ tests/integration/login.test.ts > guessing a password > after 5 wrong ones the name has to wait 15 minutes, even with the right password
  ✓ tests/integration/login.test.ts > secrets > neither the password nor the token is in the database or the log
  ✓ tests/integration/lists.test.ts > posts > no title gets a 400 that names the field
  ```

## Quality and documentation

- [x] Automated tests cover schema validation, mismatch rejection, and matching accuracy.

  From `npm test`, some of the tests for each of the three:

  ```
  Schema validation
  ✓ tests/unit/visionOutput.test.ts > refuses > JSON that was cut off
  ✓ tests/unit/visionOutput.test.ts > refuses > a confidence of 47, and names the field

  Mismatch rejection
  ✓ tests/unit/mismatchGuard.test.ts > a wolf is refused for a post about red foxes, however close and sure it is
  ✓ tests/integration/suggestions.test.ts > POST /posts/:postId/images/:imageId/check > forcing a wolf onto the fox post is refused, and says why

  Matching accuracy
  ✓ tests/unit/accuracy.test.ts > the final score is not worse than it was: 25 right, 2 wrong, 9 rightly refused, none missed
  ✓ tests/unit/accuracy.test.ts > the README shows the number that `npm run eval` prints
  ✓ tests/unit/accuracy.test.ts > a post about red foxes never gets a photo of another animal

   Test Files  32 passed (32)
        Tests  369 passed (369)
  ```

  The accuracy test notices a worse guard. With the similarity limit at 0.65 instead of 0.60, on purpose:

  ```
  FAIL  tests/unit/accuracy.test.ts > the final score is not worse than it was: 25 right, 2 wrong, 9 rightly refused, none missed
  FAIL  tests/unit/accuracy.test.ts > the README shows the number that `npm run eval` prints
  ```

- [x] A small labeled evaluation dataset measures top-1 precision; the number is in the README.

  The dataset is `eval/answer-key.json`: 24 posts with the photos I say are right, 12 for tuning the limits and 12
  for the final score. `npm run eval` needs no key and no database:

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

  run-2  why-wolves-howl  WRONG
    got:    image-019.jpg (wolf)
    wanted: image-042.jpg

  run-3  why-wolves-howl  WRONG
    got:    image-019.jpg (wolf)
    wanted: image-042.jpg
  ```

  The same number is at the top of the [README](README.md), with how it was measured in
  [How good is it?](README.md#how-good-is-it) A test fails if the two are different.

- [x] README with architecture explanation and diagram; submission-pack files from section 11 present.

  | File | What is in it |
  |---|---|
  | [README.md](README.md) | [How to run and seed it](README.md#run-it), [a diagram and the layers](README.md#how-it-fits-together), [one command for each check in the brief](README.md#check-it-yourself), [limitations](README.md#limitations) |
  | [capstone.yaml](capstone.yaml) | `run`, `seed`, `test`, `eval`, `base_url`, and the addresses to call |
  | [EVIDENCE.md](EVIDENCE.md) | This file |
  | [BUILDLOG.md](BUILDLOG.md) | Where AI helped, where it was wrong and what I changed, for every piece |
  | [.env.example](.env.example) | Every setting, with safe values |

  The commands from `capstone.yaml` on a fresh copy, with an empty database and no key. First `run`, then `seed`
  (log lines shortened):

  ```
  {"images":{"added":50,"alreadyThere":0},"posts":{"added":24,"alreadyThere":0},"msg":"Demo data is in the database"}
  {"photosTagged":50,"photosEmbedded":50,"postsEmbedded":24,"msg":"Added the AI answers that were saved on 2026-12-23. No AI was asked"}
  ```

  Then the three addresses for the fox, the wolf and the red panda, as they are in the file (only the main fields):

  ```
  GET /posts/793ced29-5255-587b-83f4-bc43cf401a9d/images
    SUGGESTED  4 of the 5 closest photos passed every check
    1  image-048.jpg  red fox     0.785
    2  image-016.jpg  red fox     0.774
    3  image-045.jpg  arctic fox  0.715  Subject mismatch: expected red fox, detected arctic fox
    4  image-005.jpg  red fox     0.715
    5  image-030.jpg  red fox     0.708

  POST /posts/793ced29-5255-587b-83f4-bc43cf401a9d/images/278c325e-106e-57de-9d1c-14861cf8868a/check
    REJECTED   Subject mismatch: expected red fox, detected gray wolf

  GET /posts/5284504b-7a67-534b-962c-c9eb07c4182d/images
    NO_MATCH   No confident match: none of the 5 closest photos passed (5 not showing red panda)
  ```

  All the tests and the score on the same copy:

  ```
  unit         Test Files  20 passed (20)   Tests  216 passed (216)
  integration  Test Files  14 passed (14)   Tests  163 passed (163)

  Top-1 precision: 93% (25 of 27 first suggestions were right)
  ```

  The demo seed asks no AI, so here is the real AI run that its answers come from. Every one of the 132 calls has a
  cost row, linked to its photo or post, also the 8 where Gemini was busy:

  ```
     kind    |  status   | total | succeeded | failed |   took
  -----------+-----------+-------+-----------+--------+----------
   TAGGING   | COMPLETED |    50 |        50 |      0 | 00:05:19
   EMBEDDING | COMPLETED |    74 |        74 |      0 | 00:04:52

     kind    |  status   | calls |    cost    | not_linked
  -----------+-----------+-------+------------+------------
   VISION    | SUCCEEDED |    50 | 0.03199310 |          0
   VISION    | ERROR     |     8 | 0.00000000 |          0
   EMBEDDING | SUCCEEDED |    74 | 0.00077620 |          0
  ```
