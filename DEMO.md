# The demo, in 6 minutes

My script for showing this project live. It follows section 13 of the brief: what I type, what appears, and what I say.

**The idea in one sentence:** a wrong photo is worse than no photo, so this system says no when it is not sure, and
tells you why.

## Before the demo

Do this about 15 minutes before. You need Docker, Node 22.12 or newer, internet, and a free Gemini key in `.env` as
`GEMINI_API_KEY`.

**1. Start with an empty database.** The first line deletes the project's local database, with any earlier reviews in it:

```sh
docker compose down -v
docker compose --profile '*' build
docker compose up -d --wait
npm ci
```

**2. Load the short commands and the photos, and log in.** Use this same terminal for the whole demo, because the login
only lives there:

```sh
. ./demo.sh
demo seed
login amiya
```

The last line should be `Logged in as amiya.` What each short command does is written in [demo.sh](demo.sh). They only
call the Docker commands and the API from the README.

**3. Get the screen ready.**

- Make the text big, and the window high enough for about 50 lines.
- Close other apps and turn off notifications.
- Do not tag any photo yet. The first step needs photos that are still waiting.

`open` works on a Mac. On Linux it is `xdg-open`, one photo at a time.

## The script

### 1. The AI looks at photos (1 min 45 s)

```sh
demo tag
```

A line appears for each photo, about every 4 seconds. **After `5/50`, press Ctrl+C.** It says `PROBLEM` and
`Stopped by hand`. That is right.

> "I have 50 photos, and the file names say nothing about what is in them. A background job sends each one to the AI and
> gets back what it shows, and how sure it is. It goes slowly on purpose, to stay inside the free limit. All 50 take
> about 5 minutes, so I stop it here. It finished the photo it was on, and the next run would go on from there."

If a line says that Gemini is busy, that is a gift:

> "The AI was busy just now. The job waits and tries again by itself."

Now one difficult photo:

```sh
open data/images/image-034.jpg
tag_one image-034.jpg
```

You see the tags, a caption, a low confidence such as `0.4`, and `FLAGGED`.

> "This is only a black shape. The AI thinks it is a fox, but it is not sure. So the photo is flagged, and it will never be
> suggested."

Then bring in the other photos:

```sh
demo seed-demo
```

> "Like in a cooking show, here are the others that I prepared earlier. These are real AI answers from an earlier run. From
> here on everything runs live, and it needs no AI."

### 2. The red fox post gets a red fox (1 min)

```sh
demo rank how-red-foxes-hunt-in-winter --all
open data/images/image-048.jpg
```

Scroll up to the first line. Red foxes are at the top with about 0.78. The first wolf is around place 7 with 0.66, and the
first dog is around place 20 with about 0.60.

> "This post is about red foxes in winter. The system compares the meaning of the post with the meaning of every photo. A
> fox in the snow comes first, the wolves are further down, and the dogs are far below. It never looks at file names."

### 3. Force the wolf (45 s)

```sh
open data/images/image-029.jpg
demo match how-red-foxes-hunt-in-winter image-029.jpg
```

```
REJECTED   image-029.jpg  gray wolf  0.639
Subject mismatch: expected red fox, detected gray wolf
```

> "Now I force a wolf onto the fox post. Look at the number: 0.639 is above my limit of 0.60. If I only used the number,
> this wolf would be published. The guard also checks what the animal is, and says no, with the reason."

### 4. Nothing fits (30 s)

```sh
demo match fix-a-dripping-tap
```

The last line is `No confident match: none of the 5 closest photos passed (5 not showing dripping tap, 4 below the
similarity limit).`

> "This post is about a dripping tap, and I have no photo of one. The closest is a drip coffee bag, because of the word
> drip. A simple search would show that. This says that there is no confident match, and gives a reason for each photo."

### 5. A person has the last word (1 min)

```sh
open data/images/image-042.jpg data/images/image-019.jpg
review why-wolves-howl image-042.jpg APPROVED
review why-wolves-howl image-019.jpg REJECTED "Running, not howling"
trail
demo match why-wolves-howl
```

Both reviews answer `HTTP 201`. `trail` shows both of them with my name. In the last list, photo 019 is now
`Rejected by amiya: Running, not howling`.

> "This post asks why wolves howl. Both photos show wolves, so the guard lets both through. But only one wolf is howling.
> The guard knows what the animal is, not what it is doing. That is why a person decides at the end. I approve one and
> reject the other. Both are saved with my name, and the rejected photo is not suggested for this post again."

### 6. The score, and the last line (45 s)

```sh
npm run eval
```

> "How good is it? I wrote down the right photos for 24 posts, and kept 12 of them back for the final score. Top-1 precision is
> 93%: 25 of 27 first suggestions were right. When nothing fits, it said so 9 out of 9 times. Without the guard it would be
> 69%. Both mistakes are the wolf post you just saw, with a wolf that is not howling."

> **"Good suggestions when confident, safe rejection when uncertain. That's production AI."**

## If something goes wrong

| What happens | What to do |
|---|---|
| Gemini stays busy, or there is no internet | Press Ctrl+C, run `demo seed-demo`, and go on with step 2. Say: "The AI is down, and the rest still works, because suggestions never wait for it." |
| `API key not valid` | The same. Check `GEMINI_API_KEY` in `.env` later |
| I tagged more than 5 photos | No problem. Some numbers and places are a little different |
| `No photos are waiting` | The database was already filled. Go on with step 2, and show the saved run in [EVIDENCE.md](EVIDENCE.md) |
| `command not found: demo` | This is a new terminal. Run `. ./demo.sh` and `login amiya` again |
| A review says `HTTP 401` | Run `login amiya` again |
| The app does not answer | `docker compose up -d --wait`, then try again |
| Everything is broken | Open [EVIDENCE.md](EVIDENCE.md). The real output of every step is in there |

## Questions I should expect

**Isn't the demo fake, if the answers are saved?**
Only what the AI said about each photo and post is saved, from a real run. The ranking, the guard, the reasons and the
reviews run live. And you just saw the AI tag photos live.

**Why 0.60 and 0.70?**
I tried 510 pairs of limits on 12 posts for tuning. Nothing scored better than these two. To be honest, the subject check
does most of the work: a similarity limit of 0.40 gets the same score. From 0.63 on, right photos get lost.

**Why is the similarity number not enough?**
The red panda post is the best example. Its closest photo is a red fox with almost 0.70. The right photos for a post about
dogs only get 0.60 to 0.64. So a wrong photo can have a higher number than a right one.

**Is 93% a lot of posts?**
No. It is 9 posts in 3 AI runs, because the AI answers a little differently each time. One of the 12 posts was not fully
kept back: I looked at "Vulpes vulpes" earlier. Without it the score is 22 of 24, or 92%.

**Can a person push the wolf through anyway?**
No. Try it: `review how-red-foxes-hunt-in-winter image-029.jpg APPROVED` answers `HTTP 409` with the guard's reason.

**Does it understand "Vulpes vulpes"?**
Yes: `demo rank vulpes-vulpes-species-profile`. That post never says "fox", and red foxes come first.

**What if the AI sends nonsense?**
Every answer is checked before it is saved. A bad one is asked again, up to 3 times. Then the photo is marked as failed.

**What if the job runs twice?**
A photo that already has tags is skipped, so nothing is paid twice. If two runs start at the same moment, only one gets
each photo.

**What does it cost?**
Nothing on the free tier. Every call is still logged with its price: `costs`. All 50 photos would be about 3 cents, and a
run stops when it reaches its budget.

**Where did AI help you, and where was it wrong?**
It wrote most of the code, and I agreed to the plan for each piece first. [BUILDLOG.md](BUILDLOG.md) has the mistakes.
For example, its first migration left half the tables behind when it failed.

## Code I should be able to explain

The brief says that the evaluator picks 2 or 3 lines. These are the likely ones:

| Where | What it does, in plain words |
|---|---|
| [mismatchGuard.ts](src/services/mismatchGuard.ts), `check` | Runs all three checks and collects every problem. No problems means the photo may be suggested |
| the same file, `!(similarity >= limit)` | Written this way so that a broken number is refused. "Too low" would let it through |
| [subjectMatch.ts](src/services/subjectMatch.ts), `endsInName` | A "gray wolf" is a "wolf", because the last word says what it is. A "wolf dog" is not |
| [visionOutput.schema.ts](src/schemas/visionOutput.schema.ts) | The rules for an AI answer. A confidence of 47, or a missing subject, is refused |
| [imageRepository.ts](src/repositories/imageRepository.ts), `claimForTagging` | Takes a photo only if nobody changed it since we looked. That is why two runs never pay twice |
| [similarity.ts](src/lib/similarity.ts) | Compares the direction of two lists of numbers. The same direction means a similar meaning |

## Rehearse it twice

The brief asks for two full rehearsals. Start each one from "Before the demo", talk out loud, and use a timer. In a test
run, the commands themselves took about 45 seconds, and the live tagging was more than half of that. The rest is talking.
