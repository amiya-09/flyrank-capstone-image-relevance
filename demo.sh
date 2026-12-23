# Short commands for the live demo in DEMO.md. Load them in the root folder of the project with:  . ./demo.sh
# They only call the Docker commands and the API from the README. They need the app to be running, and Node.

API=http://localhost:3000

# Runs one of the services in docker-compose.yml without Docker's own messages: demo rank <post> --all
# </dev/null, because otherwise Docker swallows the next line when several lines are pasted at once.
demo() { docker compose --progress quiet run --rm --no-deps "$@" </dev/null; }

# Tags one photo with the real AI and shows everything it said: tag_one image-034.jpg
tag_one() { demo -e LOG_LEVEL=warn tag node dist/src/jobs/tagImage.js "data/images/$1"; }

# Reads JSON and prints one JavaScript expression about it. The JSON is `data`, and extra words are in `words`.
json() {
  node -e '
    const [expression, ...words] = process.argv.slice(1);
    const data = JSON.parse(require("fs").readFileSync(0, "utf8"));
    const answer = new Function("data", "words", `return ${expression}`)(data, words);
    console.log(typeof answer === "string" ? answer : JSON.stringify(answer, null, 2));
  ' "$@"
}

# login amiya: makes a new password for this reviewer and logs in with it. The password and the token stay in
# this terminal. They are not shown and not saved.
login() {
  local password
  password=$(demo reviewer "$1" | sed -n 's/^Password: //p')
  TOKEN=$(node -p 'JSON.stringify({ name: process.argv[1], password: process.argv[2] })' "$1" "$password" |
    curl -s "$API/auth/login" -H 'Content-Type: application/json' -d @- | json 'data.token ?? ""')
  if [ -n "$TOKEN" ]; then echo "Logged in as $1."; else echo "The login did not work. Is the app running?"; fi
}

# review why-wolves-howl image-019.jpg REJECTED "Running, not howling": asks the guard about this photo, then sends
# the review of its answer. The note is only required for REJECTED.
review() {
  local post photo decision
  post=$(json 'data.find(({ slug }) => slug === words[0])?.id ?? ""' "$1" <data/posts.json)
  photo=$(json 'data.images.find(({ file }) => file === words[0])?.id ?? ""' "$2" <data/images.json)
  if [ -z "$post" ] || [ -z "$photo" ]; then
    echo "There is no such post or photo."
    return 1
  fi
  shift 2
  decision=$(curl -s -X POST "$API/posts/$post/images/$photo/check" | json 'data.decisionId ?? ""')
  node -p 'JSON.stringify({ verdict: process.argv[1], note: process.argv[2] })' "$@" |
    curl -s -w '\nHTTP %{http_code}\n' "$API/decisions/$decision/review" \
      -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d @-
}

# Shows every saved review, oldest first.
trail() {
  docker compose exec -T db psql -U app -d image_relevance -P footer=off -c '
    SELECT right(i."imagePath", 13) AS photo, p.title AS post, r."reviewStatus" AS verdict, r."reviewedBy" AS by, r.note
    FROM "ReviewAction" r
    JOIN "MatchDecision" d ON d.id = r."decisionId"
    JOIN "Image" i ON i.id = d."imageId"
    JOIN "Post" p ON p.id = d."postId"
    ORDER BY r."reviewedAt"' </dev/null
}

# Shows how many AI calls were made, and what they would cost at paid prices.
costs() { curl -s "$API/costs" | json '({ total: data.total, byModel: data.byModel })'; }
