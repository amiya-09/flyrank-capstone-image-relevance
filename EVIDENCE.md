# Evidence

One pasted proof for each Definition of Done box in section 6 of the brief. A box is ticked only
when its piece has been merged and the real output is pasted under it.

**Ticked so far: 1 of 14.**

## AI processing

- [ ] Vision model produces structured output validated against a schema; invalid responses are never trusted.
- [ ] Low-confidence classifications are flagged instead of accepted.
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
