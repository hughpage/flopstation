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

Records are stored in one browser until there is a database. **Save a backup** on the Club page
exports everything, and matches from the first version are carried over automatically.
