"""Turn build/games.jsonl into the aggregate JSON the web app loads.

Output (web/public/data/): index.json and teams/<team_id>.json. They hold counts, rates and pools only, no
per-game draft records, so the hosted demo stays within the data license's "results and statistics" use. Teams and
patch filters with fewer than MIN_SERIES series are left out: an aggregate over one or two series is close to the
drafts themselves.
Run `python3 etl/aggregate.py --with-series-log` for a local build that also keeps each team's series log
(web/data-local/, outside public/ so it never reaches a production build; the dev server serves it).
Both outputs are derived from the licensed feeds and are git-ignored.

Draft order: seq 1-6 bans F S F S F S, 7-12 picks F1 S1 S2 F2 F3 S3, 13-16 bans S F S F, 17-20 picks
S4 F4 F5 S5, where F is the first-pick team. Up to 2025 that was always blue; in the 2026 LEC and LCS data
(the "first selection" rule) red has first pick in about 40% of games, so this code never equates F with blue.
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
LEAGUE_NAMES = {"LTA Cross-Conference": "LTA"}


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
    """Give every player a role. The feed's player order matches top/jng/mid/bot/sup only about 75% of
    the time, so: champion-role prior from that order -> each player's main role over all their games ->
    per game, the unique role assignment that best fits the players' histories."""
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
    return [w for w in out if len(w[3]) >= MIN_SERIES]


def tally_rows(t: model.Tally, league_champs: list[str]) -> dict:
    """The champions they used plus those the league uses: for the second kind the app needs to know how often
    they were open and still left alone."""
    champs = list(t.hits.most_common()) + [(c, 0) for c in sorted(league_champs) if c not in t.hits]
    return {"n": t.n, "nw": round(t.nw, 4),
            "champs": [{"champ": c, "k": k, "open": t.open(c), "kw": round(t.hits_w.get(c, 0.0), 4),
                        "ow": round(t.nw - t.closed_w.get(c, 0.0), 4)} for c, k in champs]}


def team_window(team_id: str, series: list[Series], league: League, league_key: str, shifts: dict,
                track: dict[tuple, list[int]]) -> dict:
    games = [g for s in series for g in s.games]
    drafts = [g for g in games if g.full_draft]
    names = {s.opponent["id"]: s.opponent["name"] for s in series}  # latest name wins (series are by date)
    history = History(team_id, series)
    by_number: dict[int, dict] = {}
    for n in range(1, 6):
        gs = [g for g in games if g.number == n]
        if not gs:
            continue
        ds = [g for g in gs if g.full_draft]
        by_number[n] = {
            "games": len(gs),  # denominator for wins, blue and picks
            "drafts": len(ds),  # denominator for first pick and bans
            "wins": sum(g.team["won"] for g in gs),
            "blue": sum(g.side == "blue" for g in gs),
            "first_pick": sum(g.first_pick for g in ds),
            "picks": Counter(c for g in gs for c in g.lineup_champs(g.team)).most_common(),
            "bans": Counter(a["champ"] for g in ds for a in g.bans(team_id)).most_common(),
        }

    def record(gs) -> list[int]:
        gs = list(gs)
        return [len(gs), sum(g.team["won"] for g in gs)]

    lines = []
    for x in model.lines(history, league):
        hits, opened = track.get(x.key, (0, 0))
        lines.append({"kind": x.kind, "champ": x.champ,
                      "player": history.names[x.player] if x.player else None,
                      "role": history.roles[x.player] if x.player else None,
                      "hits": x.hits, "open": x.open, "league": round(x.league, 4),
                      "expected": round(x.expected, 4), "track": [hits, opened],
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
        "opponents": [{"id": i, "name": names[i], "series": n} for i, n in
                      Counter(s.opponent["id"] for s in series).most_common()],
        "league": league_key,
        "by_game_number": by_number,
        "shift": model.shift_sum([(g.number, shifts[g.raw["game_id"], team_id]) for g in games]),
        "results_by": {  # facts for the header, never used for advice: see METHODOLOGY.md
            "blue": record(g for g in games if g.side == "blue"),
            "red": record(g for g in games if g.side == "red"),
            "first_pick": record(g for g in drafts if g.first_pick),
            "second_pick": record(g for g in drafts if not g.first_pick),
        },
        "lines": lines,
        "bans": tally_rows(history.bans, list(league.bans)),
        "banned": tally_rows(history.banned, list(league.bans)),
        "players": player_pools(team_id, series, history, league, shifts),
    }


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
        pools.append({"id": p["id"], "name": p["name"].strip(), "role": p["role"], "comfort": comfort,
                      **tally_rows(history.players[p["id"]], [c for c, r in league.picks.items() if r[p["role"]]])})
    return pools


def champion_roles(games: list[dict]) -> dict[str, dict[str, int]]:
    roles: dict[str, Counter] = defaultdict(Counter)
    for g in games:
        for a in g["draft"]:
            roles[a["champ"]]  # banned-only champions still need an entry: the app checks names against this list
        for t in g["teams"]:
            for p in t["players"]:
                roles[p["champ"]][p["role"]] += 1
    return {c: dict(r.most_common()) for c, r in sorted(roles.items())}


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
        (out / "teams" / f"{team_id}.json").write_text(json.dumps(profile, ensure_ascii=False), encoding="utf-8")
        league_name = series[-1].event.split(" - ")[0]
        index.append({"id": team_id, "name": name, "series": len(series),
                      "league": LEAGUE_NAMES.get(league_name, league_name), "last": series[-1].date})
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
