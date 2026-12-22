# Build log

My notes on how I built this: where AI helped, where it was wrong, and what I changed.

## Piece 0: finish the skeleton

**What I started with.** I had set up the folder layout, Prisma and a first database schema myself.
The files in `src/` were only one-line comments, so nothing could run yet.

**What I built.** The app now starts. It checks its settings first, connects to Postgres, and has
one endpoint, `GET /health`, which tells you if the app and the database are working. Errors come
back as clean JSON. `docker compose up` starts all of it with one command.

**Where AI helped.** I used an AI assistant to plan the build order and to write most of the code in
this piece. I read the plan and agreed to it before any code was written.

**Where AI was wrong.** It guessed from a screenshot that I had two versions of Prisma installed.
After reading the real code it took that back: I only have version 7.

**What went wrong.** My migration was older than my schema. I had added an `Image` table to
`schema.prisma` and never made a migration for it, so a new database would have been missing that
table. I added a second migration instead of editing the first one, and a test that compares the
database with the schema, so this can't happen quietly again.

The migration Prisma generated would have failed on a database that already had tagged images,
because it adds a required column with nothing to put in it. The one in this repo copies the old
data across first.
