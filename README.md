# Club match stats

Prototype of a rugby stats platform for clubs and schools: team, player and timeline views,
where every number opens the moments behind it.

```bash
npm start        # build and serve at http://localhost:8080
npm test
```

- `src/`: the static site. `stats.js` holds the stat calculations.
- `data/match.json`: one real match with made-up team and player names.
- `scripts/`: converts an analyst's XML export into `match.json`.

To import another export, give the label group that names your squad, then the video
seconds at which each half starts and ends:

```bash
npm run import -- match.xml "Squad group" 303,4278 3560,7249
```

**Never commit raw XML exports.** They contain real player names, and this repository is public.
`.gitignore` excludes them, and the importer always replaces names.

Each event has a `level`: 2 is what a volunteer could capture from video, 3 needs a trained analyst.
