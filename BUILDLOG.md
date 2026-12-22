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

## Piece 1: design doc and database

**What I built.** A one-page design ([docs/DESIGN.md](docs/DESIGN.md)) and the database tables the
rest of the project needs. New in the database: a log of what every AI call costs, a record of each
background job, the subject each post expects, and room to save every image the guard checks, not
just the winner. There is still no AI in the app.

**Choices I agreed to before any code was written.** I type in what a post is about, instead of
asking an AI to work it out. The guard's most important check should not rest on another guess. And
when the guard checks several images, each one gets its own row with its own reason, so "why was the
wolf refused?" is one simple lookup.

**Where AI helped.** The assistant compared my schema with the brief and my notes, listed what was
missing, and wrote the migration, the tests and the first draft of the design doc.

It also found a mistake in my schema. `imageId` meant two different things: in the tags table it was
the image's id, but in the embeddings and decisions tables it was the id of the tags. That was left
over from before I added the `Image` table. Now it always means the image, and the migration moves
old rows across.

**Where AI was wrong.** Its first version of the migration had a comment saying that if it failed,
nothing would change. When we tried it with the same file added twice, that was false: half the new
tables were left behind and the migration could not run again. Its first fix worked but hid the real
error message. The final version does the one step that can fail first, so a failure changes nothing
and says exactly what is wrong. A test now checks this.
