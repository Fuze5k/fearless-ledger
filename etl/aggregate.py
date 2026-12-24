"""Turn build/games.jsonl into the aggregate JSON the web app loads.

Output (web/public/data/): index.json and teams/<team_id>.json. They hold counts, rates and pools only, so the hosted
demo stays within the data license's "results and statistics" use. No entry may rest on a single game, because such an
entry is that game's draft and not a statistic:
- teams and patch filters with fewer than MIN_SERIES series are left out;
- values by game number need MIN_GAMES games, and list only champions seen at least twice there;
- a champion open in fewer than model.MIN_OPEN games is published without a record;
- windows that differ by one or two games are not offered side by side, and series share their weights
  (model.series_weights), so subtracting one table from another does not give a game back.
thin_entries() checks the first three on every file before it is written; main() stops if it finds one.

Run `python3 etl/aggregate.py --with-series-log` for a local build that also keeps each team's series log
(web/data-local/, outside public/ so it never reaches a production build; the dev server serves it).
Both outputs are derived from the licensed feeds and are git-ignored.

Draft order: seq 1-6 bans F S F S F S, 7-12 picks F1 S1 S2 F2 F3 S3, 13-16 bans S F S F, 17-20 picks
S4 F4 F5 S5, where F is the first-pick team. Up to 2025 that was always blue. In 2026 (the "first selection" rule)
red has first pick in 41% of the LEC games (99 of 239) and 67% of the LCS games (143 of 212), so this code never
equates F with blue.
"""
from __future__ import annotations

import argparse
import json
import shutil
import sys
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import timedelta
from itertools import permutations
from pathlib import Path

import model
from model import DEFAULT_SERIES, ROLES, History, League, Leagues, is_full

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "build" / "games.jsonl"
MIN_SERIES = 5       # fewer series than this is not an aggregate and not enough to scout
LONG_SERIES = 15
MIN_GAMES = 3        # fewer games than this at one game number is not published
MIN_COUNT = 2        # ... and a champion seen once there is left out of its list


@dataclass
class Game:
    raw: dict
    team: dict
    opp: dict

    @property
    def number(self) -> int:
        return self.raw["game_number"]

    @property
    def side(self) -> str:
        return self.team["side"]

    @property
    def full_draft(self) -> bool:
        return is_full(self.raw)

    @property
    def first_pick(self) -> bool:
        """Only meaningful for a full draft (seq 7 is the first pick)."""
        return self.full_draft and self.raw["draft"][6]["team"] == self.team["id"]

    def lineup_champs(self, side: dict) -> list[str]:
        return [p["champ"] for p in side["players"]]

    def bans(self, team_id: str) -> list[dict]:
        return [a for a in self.raw["draft"] if a["type"] == "ban" and a["team"] == team_id]


@dataclass
class Series:
    series_id: str
    date: str
    event: str
    stage: str
    format: str
    opponent: dict
    games: list[Game] = field(default_factory=list)

    @property
    def won(self) -> bool | None:
        wins = sum(g.team["won"] for g in self.games)
        losses = sum(g.opp["won"] for g in self.games)
        return None if wins == losses else wins > losses


def load_games() -> list[dict]:
    if not SRC.exists():
        sys.exit(f"{SRC} not found: run etl/extract.py first")
    with SRC.open(encoding="utf-8") as f:
        games = [json.loads(line) for line in f]
    # Keep finished games with two full lineups: they carry the result and the picks. Draft-order stats
    # (bans, first pick, slots) use only the games whose draft has all 20 actions.
    keep = [g for g in games if g["finished"] and len(g["teams"]) == 2
            and all(len(t["players"]) == 5 for t in g["teams"])]
    print(f"games: {len(games)} read, {len(keep)} kept (finished, 5v5 lineups), "
          f"{sum(map(is_full, keep))} with a full draft")
    infer_roles(keep)
    return keep


def infer_roles(games: list[dict]) -> None:
    """Give every player a role. The feed lists players in role order in the first events of 2025 and later stops:
    over all games 56% of players stand in the slot of their role, in 2026 27% (chance is 20%). So: champion-role
    prior from that order -> each player's main role over all their games -> per game, the unique role assignment
    that best fits the players' histories."""
    prior: dict[str, Counter] = defaultdict(Counter)
    for g in games:
        for t in g["teams"]:
            for p in t["players"]:
                prior[p["champ"]][p["role"]] += 1
    player_score: dict[str, Counter] = defaultdict(Counter)
    for g in games:
        for t in g["teams"]:
            for p in t["players"]:
                total = sum(prior[p["champ"]].values())
                for role in ROLES:
                    player_score[p["id"]][role] += prior[p["champ"]][role] / total
    for g in games:
        for t in g["teams"]:
            ps = t["players"]
            best = max(permutations(ROLES), key=lambda perm: sum(
                player_score[p["id"]][r] for p, r in zip(ps, perm)))
            for p, r in zip(ps, best):
                p["role"] = r


def series_by_team(games: list[dict]) -> dict[str, list[Series]]:
    out: dict[str, dict[str, Series]] = defaultdict(dict)
    for g in games:
        for i, team in enumerate(g["teams"]):
            opp = g["teams"][1 - i]
            s = out[team["id"]].get(g["series_id"])
            if s is None:
                s = Series(g["series_id"], g["date"], g["event"], g["stage"], g["format"],
                           {"id": opp["id"], "name": opp["name"]})
                out[team["id"]][g["series_id"]] = s
            s.games.append(Game(g, team, opp))
    result = {}
    for team_id, by_id in out.items():
        for s in by_id.values():
            s.games.sort(key=lambda g: g.number)
            s.date = s.games[0].raw["date"]
        result[team_id] = sorted(by_id.values(), key=lambda s: s.date)
    return result


def only_patch(series: list[Series], patch: str) -> list[Series]:
    """The team's games on one patch, still grouped by series."""
    out = []
    for s in series:
        games = [g for g in s.games if g.raw["patch"] == patch]
        if games:
            out.append(Series(s.series_id, s.date, s.event, s.stage, s.format, s.opponent, games))
    return out


def window_choices(series: list[Series]) -> list[tuple[str, str, str, list[Series]]]:
    """(key, group, label, series) for every stretch of games worth offering for this team."""
    out = [("recent", "Recent", f"last {min(DEFAULT_SERIES, len(series))} series", series[-DEFAULT_SERIES:])]
    if len(series) > DEFAULT_SERIES:
        out.append(("long", "Recent", f"last {min(LONG_SERIES, len(series))} series", series[-LONG_SERIES:]))
    years = sorted({s.date[:4] for s in series}, reverse=True)
    for year in years:
        out.append((f"y{year}", "Season", f"all of {year}", [s for s in series if s.date.startswith(year)]))
    patches = sorted({g.raw["patch"] for s in series for g in s.games if g.raw["patch"]},
                     key=model.patch_key, reverse=True)
    for patch in patches:
        out.append((f"p{patch}", "Patch", f"patch {patch}", only_patch(series, patch)))
    kept: list[tuple[str, str, str, list[Series]]] = []
    for w in (w for w in out if len(w[3]) >= MIN_SERIES):
        if all(apart(w[3], k[3]) for k in kept):
            kept.append(w)
    return kept


def apart(a: list[Series], b: list[Series]) -> bool:
    """Whether two windows can stand side by side: what only one of them has is nothing or at least MIN_GAMES games."""
    ids_a, ids_b = ({g.raw["game_id"] for s in w for g in s.games} for w in (a, b))
    return all(not d or len(d) >= MIN_GAMES for d in (ids_a - ids_b, ids_b - ids_a))


def tally_rows(t: model.Tally, league_champs: list[str]) -> dict:
    """The champions they used plus those the league uses: for the second kind the app needs to know how often
    they were open and still left alone. Too few open games: the row says "no record", as model.Tally.expected does."""
    rows = []
    for c in [c for c, _ in t.hits.most_common()] + sorted(set(league_champs) - set(t.hits)):
        if t.open(c) >= model.MIN_OPEN:
            rows.append({"champ": c, "k": t.hits[c], "open": t.open(c), "kw": round(t.hits_w.get(c, 0.0), 4),
                         "ow": round(t.nw - t.closed_w.get(c, 0.0), 4)})
        else:
            rows.append({"champ": c, "k": 0, "open": 0, "kw": 0, "ow": 0})
    return {"n": t.n, "nw": round(t.nw, 4), "champs": rows}


def team_window(team_id: str, series: list[Series], league: League, league_key: str, shifts: dict,
                track: dict[tuple, list[int]]) -> dict:
    games = [g for s in series for g in s.games]
    drafts = [g for g in games if g.full_draft]
    history = History(team_id, series)
    by_number: dict[int, dict] = {}
    for n in range(1, 6):
        gs = [g for g in games if g.number == n]
        if len(gs) < MIN_GAMES:
            continue  # the app says "too few games"
        ds = [g for g in gs if g.full_draft]
        by_number[n] = {
            "games": len(gs),  # denominator for picks
            "drafts": len(ds) if len(ds) >= MIN_GAMES else 0,  # denominator for bans
            "picks": repeated(c for g in gs for c in g.lineup_champs(g.team)),
            "bans": repeated(a["champ"] for g in ds for a in g.bans(team_id)) if len(ds) >= MIN_GAMES else [],
        }

    lines = []
    for x in model.lines(history, league):
        hits, opened = track.get(x.key, (0, 0))
        lines.append({"kind": x.kind, "champ": x.champ,
                      "player": history.names[x.player] if x.player else None,
                      "role": history.roles[x.player] if x.player else None,
                      "hits": x.hits, "open": x.open, "league": round(x.league, 4),
                      "expected": round(x.expected, 4), "track": [hits, opened] if opened != 1 else None,
                      "status": model.track_status(hits, opened, x.league)})
    return {
        "series": len(series),
        "games": len(games),
        "series_won": sum(1 for s in series if s.won is True),
        "series_lost": sum(1 for s in series if s.won is False),  # the rest have a tied or partial record
        "games_won": sum(g.team["won"] for g in games),
        "from": series[0].date,
        "to": series[-1].date,
        "patches": sorted({g.raw["patch"] for g in games if g.raw["patch"]}, key=model.patch_key),
        "events": sorted({s.event for s in series}),
        "opponents": [i for i, _ in Counter(s.opponent["id"] for s in series).most_common()],  # met most often first
        "league": league_key,
        "by_game_number": by_number,
        "shift": model.shift_sum([(g.number, shifts[g.raw["game_id"], team_id]) for g in games], MIN_GAMES),
        "blue": sum(g.side == "blue" for g in games),
        "drafts": len(drafts),
        "first_pick": sum(g.first_pick for g in drafts),
        "lines": lines,
        "bans": tally_rows(history.bans, list(league.bans)),
        "banned": tally_rows(history.banned, list(league.bans)),
        "players": player_pools(team_id, series, history, league, shifts),
    }


def repeated(champs) -> list[tuple[str, int]]:
    return [(c, k) for c, k in Counter(champs).most_common() if k >= MIN_COUNT]


def player_pools(team_id: str, series: list[Series], history: History, league: League, shifts: dict) -> list[dict]:
    """The players of the team's latest lineup: their champions, plain and weighted by recency, and by game number
    how often they were on one of their five most-played champions of the series before."""
    latest = sorted(series[-1].games[-1].team["players"], key=lambda q: ROLES.index(q["role"]))
    pools = []
    for p in latest:
        comfort: dict[int, list[int]] = {}
        for g in (g for s in series for g in s.games):
            hit = shifts[g.raw["game_id"], team_id]["players"].get(p["id"])
            if hit is not None:
                at = comfort.setdefault(g.number, [0, 0])
                at[0] += hit
                at[1] += 1
        tally = history.players[p["id"]]
        pools.append({"id": p["id"], "name": p["name"].strip(), "role": p["role"],
                      "comfort": {n: v for n, v in sorted(comfort.items()) if v[1] >= MIN_GAMES},
                      "used": len(tally.hits), "once": sum(k == 1 for k in tally.hits.values()),
                      **tally_rows(tally, [c for c, r in league.picks.items() if r[p["role"]]])})
    return pools


def thin_entries(profile: dict) -> list[str]:
    """Every entry of a team file that rests on too few games to be a statistic. Must be empty: see the top of the file."""
    out = []
    for key, w in profile["windows"].items():
        at = f"{profile['name']}/{key}"
        if w["series"] < MIN_SERIES:
            out.append(f"{at}: {w['series']} series")
        for n, g in w["by_game_number"].items():
            if g["games"] < MIN_GAMES or 0 < g["drafts"] < MIN_GAMES:
                out.append(f"{at}: game {n} rests on {g['games']} games, {g['drafts']} drafts")
            out += [f"{at}: game {n} lists {c} seen {k} time" for c, k in [*g["picks"], *g["bans"]] if k < MIN_COUNT]
            if g["bans"] and not g["drafts"]:
                out.append(f"{at}: game {n} bans without drafts")
        for n, row in w["shift"].items():
            out += [f"{at}: game {n} {k} could be one game ({v[1]})" for k, v in row.items()
                    if 0 < v[1] <= model.SHIFT_KEYS[k]]
        for p in w["players"]:
            out += [f"{at}: {p['name']} game {n} rests on {v[1]} games" for n, v in p["comfort"].items() if v[1] < MIN_GAMES]
        for owner, table in [("bans", w["bans"]), ("banned", w["banned"]), *((p["name"], p) for p in w["players"])]:
            out += [f"{at}: {owner} {r['champ']} rests on one open game" for r in table["champs"]
                    if 0 < r["open"] < model.MIN_OPEN or r["k"] > r["open"]]
        out += [f"{at}: record of {x['champ']} rests on one game" for x in w["lines"] if x["track"] and x["track"][1] == 1]
    return out


def league_of(series: list[Series]) -> str:
    """The league a team plays in: its latest event, and for a joint LTA event the conference it came from."""
    names = [model.league_name(s.event) for s in reversed(series)]
    return next((n for n in names if n != "LTA"), names[0])


def champion_roles(games: list[dict]) -> dict[str, dict[str, int]]:
    """champion -> role -> games over all data, for champions the current league does not pick. A role seen in one
    game only is left out, like everywhere else."""
    roles: dict[str, Counter] = defaultdict(Counter)
    for g in games:
        for a in g["draft"]:
            roles[a["champ"]]  # banned-only champions still need an entry: the app checks names against this list
        for t in g["teams"]:
            for p in t["players"]:
                roles[p["champ"]][p["role"]] += 1
    return {c: dict(repeated(r.elements())) for c, r in sorted(roles.items())}


def series_log(team_id: str, series: list[Series]) -> list[dict]:
    return [{
        "series_id": s.series_id, "date": s.date, "event": s.event, "stage": s.stage,
        "opponent": s.opponent, "won": s.won,
        "games": [{"n": g.number, "side": g.side, "won": g.team["won"], "patch": g.raw["patch"],
                   "draft": [{"seq": a["seq"], "type": a["type"], "us": a["team"] == team_id,
                              "champ": a["champ"]} for a in g.raw["draft"]],
                   "lineup": [{"name": q["name"], "role": q["role"], "champ": q["champ"]}
                              for q in g.team["players"]],
                   "opp_lineup": [{"name": q["name"], "role": q["role"], "champ": q["champ"]}
                                  for q in g.opp["players"]]}
                  for g in s.games]} for s in series]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--with-series-log", action="store_true")
    args = parser.parse_args()
    out = ROOT / "web" / ("data-local" if args.with_series_log else "public/data")
    games = model.prepare(load_games())
    leagues = Leagues(games)
    shifts = model.shift_rows(games, leagues)
    teams = series_by_team(games)
    if out.exists():
        shutil.rmtree(out)
    (out / "teams").mkdir(parents=True)
    index = []
    for team_id, series in teams.items():
        if len(series) < MIN_SERIES:
            continue
        track: dict[tuple, list[int]] = defaultdict(lambda: [0, 0])
        for _, line, (hits, opened) in model.walk_forward(team_id, series, leagues):
            track[line.key][0] += hits
            track[line.key][1] += opened
        name = series[-1].games[-1].team["name"]
        windows, tables, choices = {}, {}, []
        for key, group, label, chosen in window_choices(series):
            # The league as it stood right after this window: what the team's next opponent would compare with.
            day = chosen[-1].games[-1].raw["day"] + timedelta(days=1)
            league = leagues.before(day)
            tables.setdefault(str(day), league.to_json())
            windows[key] = team_window(team_id, chosen, league, str(day), shifts, track)
            choices.append({"key": key, "group": group, "label": label, "series": len(chosen)})
        profile = {"id": team_id, "name": name, "choices": choices, "windows": windows, "leagues": tables}
        if args.with_series_log:
            profile["series_log"] = series_log(team_id, series)
        thin = thin_entries(profile)
        if thin:
            sys.exit("not written, entries that rest on too few games:\n" + "\n".join(thin[:20]))
        (out / "teams" / f"{team_id}.json").write_text(json.dumps(profile, ensure_ascii=False), encoding="utf-8")
        index.append({"id": team_id, "name": name, "series": len(series), "league": league_of(series),
                      "last": series[-1].date})
    index.sort(key=lambda t: t["last"], reverse=True)
    # Each season has its own league curve: how early supports are picked, for one, changed between the two years.
    shift = {year: model.shift_sum([(g["game_number"], shifts[g["game_id"], t["id"]])
                                    for g in games if str(g["day"].year) == year for t in g["teams"]])
             for year in sorted({str(g["day"].year) for g in games})}
    meta = {"teams": index, "champions": champion_roles(games), "games": len(games),
            "series": len({g["series_id"] for g in games}), "from": str(games[0]["day"]), "to": str(games[-1]["day"]),
            "shift": shift, "local": args.with_series_log}
    (out / "index.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    print(f"{len(index)} teams -> {out.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
