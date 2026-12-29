# Cricket captain

A 2D T20 cricket game in the browser, driven by real men's T20 international statistics.

- **Fielding:** you are the captain. Pick a bowler each over, set the length, line and variation for
  each ball, and drag fielders into place. The bowler's real record decides how well the plan is carried out.
- **Batting:** you are the batter's brain. Choose how hard to go, where to aim and which length to
  expect. You see the field, not the plan. You also make the call on risky runs.

## Run it

```
npm install
npm run dev      # play locally
npm test         # laws, scorebook, save/replay and scoring checks
npm run build    # writes dist/, which the Azure Static Web Apps workflow deploys from master
```

## Update the stats

```
pip install pandas pyreadr
npm run data     # downloads the latest data and rewrites src/data/teams.json
npm run calibrate && npm run policies   # check the game still plays realistically
```

Stats cover the three years up to the latest match. Squads are the players picked most in the last 12 months.
`calibrate` compares simulated scoring with the real numbers. `policies` checks that no single
repeated choice (always slog, always yorkers) beats playing the situation. `npm run probe` shows what each shot is worth.

## How it fits together

| Path | What it does |
|---|---|
| `scripts/build_data.py` | Turns ball-by-ball data into `src/data/teams.json` |
| `src/engine/ratings.js` | Player ratings and matchups from raw counts |
| `src/engine/ball.js` | One delivery: execution, read, contact, fielding |
| `src/engine/match.js` | Match state and laws |
| `src/engine/ai.js` | Computer captain and batter |
| `src/main.js`, `src/ui/` | Interface |

## Known limits

- There is no open line, length or shot-direction data. Short-ball weakness is estimated from results
  against quick bowling, and shown in the game as an estimate. The effects of length, line and field are game design, tuned to real scoring rates.
- Afghanistan is missing because Cricsheet withholds their matches.
- No-balls, free hits, byes, reviews, weather, pitch conditions and super overs are not modelled.

## Data credits

Match data from [Cricsheet](https://cricsheet.org/), under the
[Open Data Commons Attribution License](https://opendatacommons.org/licenses/by/1-0/). Batting hand
and bowling type from [cricketdata](https://github.com/robjhyndman/cricketdata) (GPL-3), originally from
ESPNcricinfo. Check the rights to that data, and to player names, before any commercial use.
