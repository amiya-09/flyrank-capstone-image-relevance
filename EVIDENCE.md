# Evidence

One pasted proof for each Definition of Done box in section 6 of the brief. A box is ticked only
when its piece has been merged and the real output is pasted under it.

**Ticked so far: 6 of 14.**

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

- [ ] Image and post embeddings are stored; posts return ranked image suggestions.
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

- [ ] The mismatch guard rejects incorrect recommendations: the wolf-on-a-fox-post scenario provably fails.
- [ ] Rejections include a human-readable explanation.
- [ ] When no image clears the bar, the system answers "no confident match" with reasons.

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

- [ ] API endpoints validated; the review workflow (approve / reject / inspect why) exists.

## Quality and documentation

- [ ] Automated tests cover schema validation, mismatch rejection, and matching accuracy.
- [ ] A small labeled evaluation dataset measures top-1 precision; the number is in the README.
- [ ] README with architecture explanation and diagram; submission-pack files from section 11 present.
