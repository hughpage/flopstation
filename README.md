# Club match stats

Prototype of a rugby stats platform for clubs and schools: team, player and timeline views,
where every number opens the moments behind it.

```bash
npm start        # build and serve at http://localhost:8080
npm test
```

- `src/app.js`: routing, match reports and clips. `src/pages.js`: match list, team sheet, season, squad and club pages.
- `src/club.js`: club records and season sums. `src/stats.js`: stats for one match. `src/store.js`: browser storage.
- `src/demo.js`: generates the made-up demo season. It's the same every time and is never saved.
- `data/match.json`: one real match with made-up team and player names, used in the demo.
- `scripts/`: converts an analyst's XML export into `match.json`.

To import another export, give the label group that names your squad, then the video
seconds at which each half starts and ends:

```bash
npm run import -- match.xml "Squad group" 303,4278 3560,7249
```

**Never commit raw XML exports.** They contain real player names, and this repository is public.
`.gitignore` excludes them, and the importer always replaces names.

Each event has a `level`: 2 is what a volunteer could capture from video, 3 needs a trained analyst.

## Scoring a match

**Score a match** records twelve kinds of event against a local video or a running clock.
`src/scoring.js` holds the rules (what each button asks, minutes played, the match file format)
and `src/scorer.js` the screen.

## How records work

Each player has one permanent id. A match's team sheet maps shirt numbers to those ids, and events
store the shirt number, so history follows the person whatever they wore. Season figures only count
matches with all four half markers set.

Without shared storage set up, records stay in one browser and **Save a backup** on the Club page
exports everything.

## Logins and shared storage

People sign in with a code sent to their email. `supabase/schema.sql` holds the tables and every
access rule; `src/cloud.js` keeps a copy in the browser and syncs it, so scoring works offline.

| Role | Sees | Changes |
|---|---|---|
| Admin | Everything | Everything, including the club and its people |
| Coach or scorer | All matches and players | Matches and players |
| Player | Team stats and their own | Nothing |

If two people change the same match, the first save stands and the other is kept as a "Second copy",
which season figures ignore. Videos are never uploaded.

### Setting it up

1. Create a project at supabase.com. Choose the region with your clubs' data rules in mind: it can't be changed later.
2. In the SQL editor, run all of `supabase/schema.sql` once.
3. Under Authentication, set up custom SMTP. Supabase's own email only reaches your Supabase team, two an hour.
4. In the email templates, paste `supabase/email-code.html` into both **Magic link** and **Confirm sign up**.
5. Put the project URL and the publishable (anon) key in `src/config.js`. Both are safe to publish. Never use a secret or service key: the build refuses one.

### Checking the access rules

`supabase/checks/` runs the real login service and database API locally and tries the rules as each role:

```bash
AUTH_BIN=… AUTH_MIGRATIONS=… REST_BIN=… node supabase/checks/stack.mjs   # prints a url and key
node supabase/checks/rules.mjs <url> <key>
```
