# Evidence

One pasted proof for each Definition of Done box in section 6 of the brief. A box is ticked only
when its piece has been merged and the real output is pasted under it.

**Ticked so far: 3 of 14.**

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

- [ ] Images are processed through a batch background job with retries.
- [ ] Vision and embedding costs are tracked per call.

## Matching system

- [ ] Image and post embeddings are stored; posts return ranked image suggestions.
- [ ] Semantic matching works for equivalent concepts: "red fox" matches "Vulpes vulpes".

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
