#!/usr/bin/env python3
"""Build src/data/teams.json from Cricsheet ball-by-ball data.

    pip install pandas pyreadr
    python3 scripts/build_data.py                 # downloads what it needs
    python3 scripts/build_data.py --cache DIR     # reuses files already in DIR

Match data: https://cricsheet.org (ODC Attribution License).
Batting hand / bowling type: player_meta from the cricketdata R package.
"""
import argparse, csv, datetime, json, os, re, tempfile, urllib.request, zipfile
from collections import Counter, defaultdict

SOURCES = {
    "t20s_male_json.zip": "https://cricsheet.org/downloads/t20s_male_json.zip",
    "people.csv": "https://cricsheet.org/register/people.csv",
    "player_meta.rda": "https://raw.githubusercontent.com/robjhyndman/cricketdata/master/data/player_meta.rda",
}
# Afghanistan is absent because Cricsheet withholds their matches.
TEAMS = {
    "India": "IND", "Australia": "AUS", "England": "ENG", "South Africa": "SA",
    "New Zealand": "NZ", "Pakistan": "PAK", "West Indies": "WI",
    "Sri Lanka": "SL", "Bangladesh": "BAN",
}
WINDOW_DAYS = 3 * 365   # how far back stats go
SQUAD_DAYS = 365        # who counts as a current player
SQUAD_SIZE = 16
NOT_BOWLERS = {"run out", "retired hurt", "retired out", "retired not out",
               "obstructing the field", "timed out", "handled the ball"}
NOT_OUT = {"retired hurt", "retired not out"}


def fetch(cache):
    os.makedirs(cache, exist_ok=True)
    for name, url in SOURCES.items():
        path = os.path.join(cache, name)
        if not os.path.exists(path):
            print("downloading", url)
            urllib.request.urlretrieve(url, path)


def text(v):
    return "" if v is None or v != v or str(v) == "None" else str(v)


def load_styles(cache):
    import pyreadr
    meta = next(iter(pyreadr.read_r(os.path.join(cache, "player_meta.rda")).values()))
    by_id, by_cricinfo = {}, {}
    for r in meta.to_dict("records"):
        rec = {k: text(r[k]) for k in ("name", "batting_style", "bowling_style", "playing_role")}
        by_id[text(r["cricsheet_id"])] = rec
        by_cricinfo[text(r["cricinfo_id"]).split(".")[0]] = rec
    with open(os.path.join(cache, "people.csv"), encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            if r["identifier"] not in by_id and r["key_cricinfo"] in by_cricinfo:
                by_id[r["identifier"]] = by_cricinfo[r["key_cricinfo"]]
    return by_id


def bowl_type(style):
    """(kind, arm, quick, wrist) of a bowler's main style, or None if unknown."""
    s = style.lower().split(",")[0].replace("-", " ").strip()
    if not s:
        return None
    arm = "L" if "left" in s else "R"
    if re.search(r"break|orthodox|spin|googly|chinaman|slow left", s):
        return "spin", arm, False, bool(re.search(r"leg|wrist|googly|chinaman", s))
    return "pace", arm, "fast" in s and not s.endswith("medium fast"), False


def matchup(bt, hand):
    """Which of four matchup buckets this ball belongs to."""
    kind, arm, _, wrist = bt
    if kind == "pace":
        return "paceL" if arm == "L" else "paceR"
    turns_away_from_rhb = (arm == "R") == wrist
    return "spinAway" if turns_away_from_rhb == (hand == "R") else "spinIn"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache")
    ap.add_argument("--out", default=os.path.join(os.path.dirname(__file__), "../src/data/teams.json"))
    args = ap.parse_args()
    cache = args.cache or tempfile.mkdtemp(prefix="cricket-data-")
    fetch(cache)
    styles = load_styles(cache)

    matches = []
    with zipfile.ZipFile(os.path.join(cache, "t20s_male_json.zip")) as z:
        for n in z.namelist():
            if n.endswith(".json"):
                m = json.loads(z.read(n))
                matches.append((m["info"]["dates"][0], m))
    matches.sort(key=lambda x: x[0])
    latest = datetime.date.fromisoformat(matches[-1][0])
    since = (latest - datetime.timedelta(days=WINDOW_DAYS)).isoformat()
    squad_since = (latest - datetime.timedelta(days=SQUAD_DAYS)).isoformat()

    # [runs, balls, outs, fours, sixes, dots]
    new = lambda: defaultdict(lambda: [0] * 6)
    bat, bowl = defaultdict(new), defaultdict(new)
    wides, names = Counter(), {}
    apps, positions = defaultdict(Counter), defaultdict(list)
    keeper = Counter()
    team = {t: Counter() for t in TEAMS}
    league = new()

    def hand(p):
        return "L" if "left" in styles.get(p, {}).get("batting_style", "").lower() else "R"

    for date, m in matches:
        info = m["info"]
        if date < since or not set(info["teams"]) & set(TEAMS):
            continue
        reg = info["registry"]["people"]
        names.update({v: k for k, v in reg.items()})
        # Games against sides outside the nine count half as much towards selection.
        both = set(info["teams"]) <= set(TEAMS)
        outcome = info["outcome"]
        winner = outcome.get("winner") or outcome.get("eliminator")
        for t in info["teams"]:
            if t not in TEAMS:
                continue
            if winner:
                team[t]["played"] += 1
                team[t]["won"] += winner == t
            if date >= squad_since:
                age = (latest - datetime.date.fromisoformat(date)).days
                for p in info["players"][t]:
                    apps[t][reg[p]] += (1.0 if both else 0.5) * 0.5 ** (age / 150)
        for inn in m["innings"]:
            if inn.get("super_over"):
                continue
            bt = inn["team"]
            ft = next(t for t in info["teams"] if t != bt)
            order = []
            for o in inn["overs"]:
                phase = "pp" if o["over"] < 6 else "mid" if o["over"] < 15 else "death"
                for b in o["deliveries"]:
                    x, y = reg[b["batter"]], reg[b["bowler"]]
                    for p in (b["batter"], b["non_striker"]):
                        if p not in order:
                            order.append(p)
                    e = b.get("extras", {})
                    legal = "wides" not in e and "noballs" not in e
                    r = b["runs"]["batter"]
                    outs = [w for w in b.get("wickets", []) if w["kind"] not in NOT_BOWLERS]
                    for w in b.get("wickets", []):
                        if w["kind"] == "stumped":
                            for f in w.get("fielders", []):
                                if f.get("name") in reg:
                                    keeper[reg[f["name"]]] += 1
                    if bt in TEAMS:
                        team[bt]["runs"] += b["runs"]["total"]
                        team[bt]["balls"] += legal
                    if ft in TEAMS:
                        team[ft]["conceded"] += b["runs"]["total"]
                        team[ft]["bowled"] += legal
                    is4 = r == 4 and not b["runs"].get("non_boundary")
                    is6 = r == 6
                    type_ = bowl_type(styles.get(y, {}).get("bowling_style", ""))
                    if "wides" not in e:
                        keys = ["all", phase]
                        if type_:
                            keys += [type_[0], matchup(type_, hand(x))]
                            if type_[2]:
                                keys.append("quick")
                        row = [r, 1, sum(w["player_out"] == b["batter"] for w in outs), is4, is6, r == 0]
                        for k in keys:
                            for i, v in enumerate(row):
                                bat[x][k][i] += v
                                if both:
                                    league[k][i] += v
                    row = [r + e.get("wides", 0) + e.get("noballs", 0), int(legal), len(outs), is4, is6, r == 0 and legal]
                    for k in ("all", phase, "vs" + hand(x)):
                        for i, v in enumerate(row):
                            bowl[y][k][i] += v
                            if both:
                                league["bowl_" + k][i] += v
                    wides[y] += "wides" in e
            for i, p in enumerate(order):
                positions[reg[p]].append(i + 1)

    out = {
        "meta": {"through": latest.isoformat(), "since": since, "format": "Men's T20 internationals"},
        "league": {k: [int(n) for n in v] for k, v in sorted(league.items())},
        "teams": [],
    }
    for t, code in TEAMS.items():
        squad = []
        for p, weight in apps[t].most_common(SQUAD_SIZE):
            st = styles.get(p, {})
            type_ = bowl_type(st.get("bowling_style", ""))
            pos = positions[p][-25:]
            raw = lambda d: {k: [int(n) for n in v] for k, v in sorted(d.items())}
            squad.append({
                "id": p, "name": st.get("name") or names[p], "short": names[p],
                "hand": hand(p), "style": st.get("bowling_style", "").split(",")[0],
                "bowl_type": {"kind": type_[0], "arm": type_[1], "quick": type_[2], "wrist": type_[3]} if type_ else None,
                "keeper": keeper[p] > 0 or "eeper" in st.get("playing_role", ""),
                "stumpings": keeper[p],
                "pos": round(sum(pos) / len(pos), 1) if pos else 11,
                "weight": round(weight, 2),
                "bat": raw(bat[p]), "bowl": raw(bowl[p]), "wides": wides[p],
            })
        s = team[t]
        out["teams"].append({
            "name": t, "code": code, "played": s["played"], "won": s["won"],
            "runRate": round(6 * s["runs"] / s["balls"], 2),
            "economy": round(6 * s["conceded"] / s["bowled"], 2),
            "squad": squad,
        })
    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
        fh.write("\n")
    print("through", latest, "->", args.out, os.path.getsize(args.out), "bytes")


if __name__ == "__main__":
    main()
