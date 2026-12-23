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

## Piece 2: images, posts and answer key

**What I built.** The things the system will be tested on: 50 free photos, 24 short blog posts, and an
answer key that says which photos are right for each post. One command puts the photos and posts into
the database. There is still no AI in the app.

**Choices I agreed to before anything was collected.** The photos have plain names like
`image-017.jpg`, so a file name can never give the answer away. The answer key is a separate file the
app never loads. Six posts have no right photo on purpose, because saying "no confident match" is
part of the job. And half the posts are kept back for the final score, so I can't tune the system on
the same posts I grade it with.

**Where AI helped.** It found the photos on Unsplash, wrote the 24 posts, and wrote the seed command
and its tests. It also built me a small page that showed each post next to all 50 photos.

**What I did myself.** I typed the subject of every post and picked its right photos on that page. The
AI did not suggest any answers up front, because then it would be marking its own homework.

**What I got wrong.** When I was done, the AI compared my answers with the photos and asked me to look
at three again. I had put a fawn with no antlers under the post about antlers and said nothing fitted
the post about fawns. I had also missed one brown bear and a photo of two dogs playing. I agreed and
fixed all three. I also shortened my subjects, for example from "flying owls" to "owl", because extra
words could make the guard refuse a photo that is right.

**Where AI was wrong.** It found photos by their titles, and the titles are not always right. One
called "standing wolf near tree" looks like a coyote. It was left out after looking at the picture
itself, because a wrong photo in the data would have made the score wrong too.

## Piece 3: tag one image

**What I built.** The first piece with AI in it. I give one command a photo, Gemini says what is in it,
and the answer is saved only if it passes every check. A bad answer is asked again, up to 3 times. If
the AI is not sure, the photo is flagged so it can never be suggested. Every call is written to the
cost log, also when it fails.

**Choices I agreed to before any code was written.** The AI gets the photo and nothing else: no file
name, no posts, no answer key. Below 0.7 confidence a photo is flagged. That number is only a starting
point, and piece 8 tunes it. If Gemini itself is down, the photo goes back to waiting instead of being
marked as failed, because the photo did nothing wrong.

**Where AI helped.** It checked which free models exist today, because they change often, and wrote the
code and the tests. The tests use a fake AI, so they cost nothing and give the same result every time.

**Where AI was wrong.** The first instructions to the vision model were too soft. Shown the black
outline of an animal at dusk, it said "fox" and was 0.95 sure. It could just as well have been a wolf.
The instructions now tell it to think of the lookalikes first and check that it can see what tells them
apart. After that it gave the same photo 0.4, three times out of three, so it is flagged. The clear
photos I tried again, a red fox, a wolf and a coyote, stayed at 0.95 or higher.

It is not perfect. A very blurry dog went the other way, from 0.4 to 0.8, so it is no longer flagged.
I did not keep changing the words until every photo looked right, because that would be fitting the
instructions to a few photos. Piece 8 measures it properly.

**What went wrong.** Getting a key took three tries. The first belonged to a suspended Google project
and the second was refused because of its service account. The assistant first told me the suspended
project was mine, which was a guess and wrong. Gemini also answered "high demand, try again later" on
3 of my first 22 calls. Nothing was lost, because those photos went back to waiting, but it shows why
the batch job in piece 4 has to wait and try again by itself.

## Piece 4: tag all the photos

**What I built.** One command that goes through every waiting photo and tags it. It shows its progress,
waits when Gemini is busy, and stops when the budget is used up. If I stop it or it breaks, I run it
again and it continues with the photos that are left. The first real run tagged all 50 photos in 3
minutes and 22 seconds. Gemini was busy once, the job waited 2 seconds, and the second try worked.

**Choices I agreed to before any code was written.** One photo at a time, at most 15 a minute, because
Google does not publish the free limit. A budget of $0.10 for each run, counted at paid prices, even
though I pay nothing. And a photo that failed three times is not tried again by itself, because it
would most likely cost the same and fail the same way.

**Where AI helped.** It wrote the job and its tests, and looked up what Google really sends when a limit
is reached. That mattered: when the daily limit is used up, Google still says "try again in 14 seconds".
A job that believes this would keep asking for nothing. Mine reads the name of the limit, and stops.

**Where AI was wrong.** Its first version reported wrong numbers when two runs worked at the same time.
Each photo was tagged and paid for once, which was right, but each run said the photos the other one had
done were "still waiting". A test with two runs at once showed it, and it was fixed before the real run.

**What I noticed.** The AI is not steady. The horse in thick fog got 0.4 in piece 3, 0.85 in the full
run, and 0.4 again in a test run after that. So it is flagged on some days and not on others. The label
itself was right every time. I did not change anything for it, but piece 8 can't treat one confidence as
an exact number. The AI also uses other words than my posts: "gray wolf" where I typed "wolf", and
"person" where I typed "cyclist". The labels are fine, but the guard in piece 6 has to deal with that.

## Piece 5: embeddings and ranking

**What I built.** One command turns every photo's tags and every post into an embedding: 768 numbers that
stand for the meaning of the text. A second command takes a post and lists the photos that are closest to
it. The second one uses no AI, only maths on the stored numbers, so it is free and fast.

**Choices I agreed to before any code was written.** A photo's embedding is made from its label and its
caption, not only the caption, because a caption can leave out the exact animal. The subject I typed in for
a post is not used for the ranking, so the guard can use it later as a separate check. And there is no web
address for the rankings yet, because the app should not offer a photo that no guard has looked at.

**How it did.** I only counted the 12 posts that are for tuning. 9 of them have a right photo in the
library, and all 9 got a right photo in first place. That says little yet, because it is a small set and
the 12 test posts are not scored until piece 8. I looked at one test post early, "Vulpes vulpes", because
the brief asks for that proof. It got a red fox first. The two words "Vulpes vulpes" alone also put all six
clear red fox photos in the first six places.

**What I learned.** The score alone can't tell right from wrong. My post about red pandas has no right
photo, and its closest one is a red fox with 0.692. My post about training a dog has a right photo in first
place, with only 0.627. Any limit that refuses the first would refuse the second too. And the post about a
dripping tap got a drip coffee bag. This is why the guard in piece 6 also has to compare the subject.

**Where AI helped.** It wrote the job, the ranking and the tests, and found that the older Gemini embedding
model does not say how many tokens it used, so its cost could not be logged. It also moved the waiting,
budget and retry rules from piece 4 into shared files, so both jobs follow the same rules. The old tests
for the tagging job still pass without changing what they expect.

**Where AI was wrong.** Its first version called a run a problem if any photo had no tags. A photo that
failed tagging would then have made every later run look broken, even though nothing was wrong with it. Now
it is only a note. It also showed the cost as "$0.0000", because one embedding is so cheap. It now shows
six decimals.

## Piece 6: the mismatch guard

**What I built.** The part that says no. It takes the 5 closest photos for a post and checks each one: does it
show what the post is about, is it close enough, and was the AI sure? A photo has to pass all three. If none
does, the answer is "no confident match" with a reason for every photo. The app now has a web address for this,
and another one to force any photo through the guard. I forced a gray wolf onto my red fox post, and it was
refused with "expected red fox, detected gray wolf".

**Choices I agreed to before any code was written.** The guard looks at 5 photos, so a wolf in first place
doesn't hide the fox in second. A more exact name counts, so "gray wolf" is fine for "wolf", but a plain "fox"
is not enough for "red fox". And the list of other names, like corgi for dog, is written by hand.

**Why the list is not made by the AI.** That was tempting, because the AI knows more names than I do. The
assistant tried it on 14 photos before we decided. With one wording, the AI gave "dog" as another name for a
coyote. That would put a coyote on my dog post. A name that is missing from my list refuses a good photo, and
that is the safer mistake.

**How it did.** On my 12 tuning posts, all 9 that have a right photo got a suggestion, and all 3 that have none
got "no confident match". For 8 of the 9, the first suggestion is one I picked as right. The other is my post
about teaching a dog to come. Its first suggestion is two dogs playing, which is a dog but not the right moment.
The guard can't see that. I left it as it is, and piece 8 will measure it.

**What I learned.** The forced wolf scored 0.636 on the fox post, above my limit of 0.60. A similarity limit
alone would have let it through. The subject check is what stops it.

**Where AI helped.** It wrote the guard, the word list and the tests, and it only used my tuning posts and the
Vulpes vulpes example for the list, so the final score stays fair.

**Where AI was wrong.** Its first version refused my only cyclist photo. The rule was made for the label
"person", which is what that photo had in earlier runs. This time the vision model called it "woman riding
bicycle". The rule now works for any label about a person, and looks at the label and the caption.

## Piece 7: the review API and login

**What I built.** A way for a person to have the last word. I log in, look at a photo the guard suggested, and
approve it or reject it with a note. A rejected photo is not suggested for that post again, and everyone can see
who said no and why. I also added the lists that my design promised: the posts, the job runs and the costs.

**Choices I agreed to before any code was written.** A reviewer can't approve a photo that the guard refused. It
would be handy when the guard is wrong, but then one careless click could put the wolf on the fox post. If a good
photo is refused, I add the missing name to my list, and that helps every other post too. A rejection needs a
note, because "no" without a reason helps nobody later. And there is no sign-up page. A command adds a reviewer
and shows a random password once.

**How the login works.** The app gives out a random token and keeps only its hash, so someone who reads the
database can't log in with what they find. I didn't use JWTs. They need one more secret in the settings, and
they can't be ended early without extra work.

**How it did.** In the test run on my real photos, the red fox in the snow was approved, and the two dogs playing
were rejected for my dog training post. They moved to the refused photos with the note. Approving the gray wolf
for the fox post was not possible: "Subject mismatch: expected red fox, detected gray wolf".

**What I learned.** The guard answers "is this a dog?", and only a person answers "is this the right dog photo?".
Also, a review has to belong to the photo and the post, not to one saved decision. Photos get new decisions when
the answer changes, and my "no" would have been forgotten.

**Where AI helped.** It wrote the code and the tests. It also broke its own code on purpose in five places, such as
removing the lock that stops a double click from saving two reviews, to check that a test fails each time.

**Where AI was wrong.** It told me the two dogs were the first suggestion on my dog post. That was true in piece 6,
but after tagging the photos again they came third, because the AI describes photos a little differently each
time. Its first error message for a missing note was also useless: "expected string, received undefined". Now it
says that the note is required.

## Piece 8: the score and the limits

**What I built.** A command that says how good the answers are. It takes the 12 posts I kept back, sends them
through the same ranking and guard as the app, and compares the first photo with my answer key. A second command
tries many limits on the 12 tuning posts, to find out if my guesses of 0.60 and 0.70 were any good.

**Choices I agreed to before any code was written.** A right answer is 1 point, a wrong photo is minus 2, and
refusing when there was a right photo is 0. So refusing everything can't win. The rules for picking a limit were
fixed before I saw a score. And the kept-back posts were scored only after the limits were decided, with no changes
afterwards to make the number look better.

**Why three runs.** The AI describes the same photo a little differently each time. With one run, I would have
measured luck. So everything was tagged and embedded three times, and the answers are saved in the repo. That is
also why anyone who runs the command gets my number.

**How it did.** 93%: 25 of 27 first suggestions were right. All 9 times that nothing fitted, it said so, and it never
missed a right photo. If every post just got its closest photo, it would be 69%. The first run alone scored 100%, so
the three runs were worth it. I would have written a number in the README that is too good. One of the 12 posts was
not fully kept back: I had already looked at "Vulpes vulpes" in piece 5. Without it, it is 22 of 24, or 92%.

**Both mistakes are my post "Why wolves howl".** It got a wolf that is not howling. It is the same weakness as the two
dogs playing in piece 6: the guard knows what the animal is, but not what it is doing. I left it, because fixing it
now would mean tuning on the posts I grade with.

**What surprised me.** Both limits stayed where they were, but not because I guessed well. On my tuning posts, a
similarity limit of 0.40 scores the same as 0.60, and every confidence limit from 0.50 to 0.95 scores the same too.
The subject check does almost all the work. The one thing I did learn about the 0.60 is that it can't go much
higher: from 0.63 on, right photos get lost.

**Where AI helped.** It wrote the scoring, the tuning and the tests, and it broke the guard on purpose to check that
the new accuracy test notices.

**Where AI was wrong.** It told me that my dog training post would probably be a miss again. It was right in two of
the three runs. Its first text for the README also said that a stricter limit loses 5 right answers. It is 4, and
checking the table again showed it.

## Piece 9: the submission pack

**What I built.** Everything a stranger needs to run and check my project. There is a second seed command that also
loads what the AI said in an earlier run, so the demo works without a key and without waiting. The README has one
command for each of the six checks in the brief, and a new diagram. `capstone.yaml` has real addresses that can be
called as they are.

**How I found out what was missing.** The assistant downloaded a fresh copy and followed my README like an evaluator
without a key. All tests passed, but the red fox post only said that it had no embedding yet. The main part of my
project could not be seen without a key and about 9 minutes of waiting.

**The second gap.** To force the wolf onto the fox post, you need the id of the wolf photo. That id was random on every
computer, so I could not write it in the README. You could only find it by asking for the wolf post first and reading
it there, and the README did not say that. Now the photos have fixed ids, the same as the posts always had.

**Choices I agreed to before any code was written.** The saved answers are clearly called saved answers. The seed does
not copy the old cost rows, so the cost log stays empty until the AI is really asked. It would look nicer with rows in
it, but they would be about calls that never happened on that computer. And only the AI's answers are saved: the
ranking and the guard still run live.

**What I learned.** "It works on my machine" was true for me in every piece, because my database was already filled.
Only an empty one shows what a new person sees.

**Where AI helped.** It did the fresh copy test, wrote the seed and its tests, and drafted the README parts.

**Where AI was wrong.** The README it wrote in piece 6 said to put `<image id>` in the address, but not where to find
it, and I didn't notice either. In this piece it first told me that the app never shows a photo's id, which was not true:
the answer for a wolf post has it. Its first version of the new diagram was also harder to follow than
the old one, so it was drawn again.

## Piece 10: the demo

**What I built.** The script for showing this project in 6 minutes: [DEMO.md](DEMO.md). For each step it has what I type,
what appears and what I say. It also has what to do when something breaks, and the questions I expect. `demo.sh` has
short commands for the stage, so that I don't have to copy ids and tokens while people watch. `npm run rank` got one new
option, `--all`, which shows every photo and not only the first five.

**What was missing.** The brief wants to see the wolf and the dog far below the fox. My app only listed the five closest
photos, and there is no wolf or dog in those. The other problem was time: tagging all 50 photos takes about 5 minutes, and
that is almost the whole demo.

**Choices I agreed to before any code was written.** I tag about five photos live, stop the job, and load the saved
answers for the rest. That needed no new code, because the demo seed only fills in what is missing. And I use the terminal
and open the photos next to it, instead of building a web page. The brief does not ask for one, and new code just before
a demo is a new thing that can break.

**The part I like most.** For "approve one, reject one" I use my post about why wolves howl. It is the post that my system
got wrong in the final score. One photo shows a wolf that howls, the other a pack that is running. The guard lets both
through, and a person sees the difference in a second. It is better to show a weak spot than to hide it.

**Where AI helped.** It wrote the option, the short commands, the tests and the first draft of the script, and went
through every step on an empty database with the real AI.

**Where AI was wrong.** Its first version of the short command for reviews sent an empty note when I gave none, so my own
app refused the approval. The checks from piece 7 caught it. And when several lines were pasted at once, Docker swallowed
the second one, so the login never happened. That only came out by typing the script into a real terminal.
