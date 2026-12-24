"""Does the advice hold on series it has not seen? Replays every later series with only what was known before it.

For each team and each series with 15 earlier ones, the team's past and the league of the previous 30 days give the
advice, and the series itself gives the answer. Constants were chosen on 2025 series; 2026 is the check.

Tested here: the four lists of the live draft (their pick, their ban, our pick, our ban) against the league alone and,
for the first two, version 1 of this app; the expected rates for picks and bans; ten names before a draft; the
tendency lines; and the claims version 1 made that did not survive. Not tested, because it is not a forecast: the
record of a window by game number. "Net" in the denial table is a subtraction of two tested rates, not a tested advice.

Usage: python3 etl/backtest.py   -> prints the results and writes web/public/data/backtest.json (statistics only)
"""
from __future__ import annotations

import argparse
import json
import math
import statistics
import sys
from collections import Counter, defaultdict
from datetime import timedelta

import model
from aggregate import LONG_SERIES, MIN_SERIES, ROOT, load_games, series_by_team
from model import DEFAULT_SERIES, History, Leagues, is_full

TOPS = (1, 3, 5, 8)
CHECK_YEAR = 2026
BINS = (0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 1.01)


class Share:
    """hits out of n, with optional sums of what was predicted."""

    def __init__(self) -> None:
        self.n = 0
        self.hits = 0.0
        self.sums: Counter = Counter()

    def add(self, hits: float, n: int = 1, **expected: float) -> None:
        self.n += n
        self.hits += hits
        for k, v in expected.items():
            self.sums[k] += v * n

    def to_json(self) -> dict:
        n = max(self.n, 1)
        return {"n": self.n, "rate": round(self.hits / n, 4), **{k: round(v / n, 4) for k, v in self.sums.items()}}


# ---- Version 1 of the app, kept only to be tested ---------------------------------------------------------------

def v1_z(games: int, wins: int, base: float) -> float:
    return (wins - games * base) / math.sqrt(games * base * (1 - base)) if games and 0 < base < 1 else 0.0


def v1_levers(past) -> dict[str, list[str]]:
    """Version 1's "How to beat them": champions whose win-loss record sat a standard error from the average."""
    games = [g for s in past for g in s.games]
    base = sum(g.team["won"] for g in games) / len(games)
    out = {}
    for side, high, low in (("team", "take away", "leave open"), ("opp", "think twice", "draft this")):
        rec: dict[str, list[int]] = defaultdict(lambda: [0, 0])
        for g in games:
            for c in g.lineup_champs(getattr(g, side)):
                rec[c][0] += 1
                rec[c][1] += g.team["won"]
        z = {c: v1_z(n, w, base) for c, (n, w) in rec.items() if n >= 4}
        out[high] = sorted((c for c in z if z[c] >= (1 if side == "team" else 1.5)), key=lambda c: -z[c])
        out[low] = sorted((c for c in z if z[c] <= -1 and (side == "opp" or rec[c][0] >= 5)), key=lambda c: z[c])
    return {"take away": out["take away"][:3], "leave open": out["leave open"][:2],
            "draft this": out["draft this"][:3], "think twice": out["think twice"][:2]}


def v1_scores(past, number: int) -> dict:
    games = [g for s in past for g in s.games]
    pools: dict[str, Counter] = defaultdict(Counter)
    for g in games:
        for p in g.team["players"]:
            pools[p["id"]][p["champ"]] += 1
    at = [g for g in games if g.number == number]
    picks = Counter(c for g in at for c in g.lineup_champs(g.team))
    drafts = [g for g in at if g.full_draft]
    bans = Counter(a["champ"] for g in drafts for a in g.bans(g.team["id"]))
    return {"pools": pools, "picks": picks, "games": len(at), "bans": bans}


def v1_next_pick(v1: dict, open_players: list[str], taken) -> dict[str, float]:
    out: dict[str, float] = defaultdict(float)
    for pid in open_players:
        pool = v1["pools"].get(pid)
        for c, k in (pool or {}).items():
            if c not in taken:
                out[c] += k / sum(pool.values())
    for c in out:
        out[c] += 0.5 * v1["picks"][c] / max(v1["games"], 1)
    return out


# ---- Tests ------------------------------------------------------------------------------------------------------

DENIAL_WEIGHT = 0.5  # as in web/src/fearless.ts: our pick counts half of what it takes from their later games


def period(day) -> str:
    return "check" if day.year == CHECK_YEAR else "train"


def test_drafts(teams, leagues) -> dict:
    """Replay every draft action of a team: was the real pick or ban among the first 1, 3, 5, 8 options?

    "pick" and "ban" are the lists for the team as the opponent. "our pick" and "our ban" are the lists for the same
    actions seen from the team itself; they also need the enemy's history, so they cover fewer games."""
    place = {(t, s.series_id): i for t, series in teams.items() for i, s in enumerate(series)}
    calib_bans: dict[tuple, Share] = defaultdict(Share)
    names_listed: dict[tuple, Share] = defaultdict(Share)
    hits: dict[tuple, Counter] = defaultdict(Counter)
    calib: dict[tuple, Share] = defaultdict(Share)
    cover: dict[tuple, Share] = defaultdict(Share)
    left_open: dict[str, Share] = defaultdict(Share)
    for team_id, series in teams.items():
        for i in range(LONG_SERIES, len(series)):
            day = series[i].games[0].raw["day"]
            when, league = period(day), leagues.before(day)
            history = History(team_id, series[i - DEFAULT_SERIES:i])
            empty = History(team_id, [])
            # The app cannot know the day of the next series or its lineup: its league ends with the opponent's last
            # series, and it takes the five players of the last game.
            before_now = series[i - 1].games[-1]
            app_league = leagues.before(before_now.raw["day"] + timedelta(days=1))
            app_players = [(p["role"], p["id"]) for p in before_now.team["players"]]
            app_scores = model.player_scores(history, app_league, app_players)
            enemy = series[i].opponent["id"]
            at = place.get((enemy, series[i].series_id), 0)
            their_history = History(enemy, teams[enemy][at - DEFAULT_SERIES:at]) if at >= LONG_SERIES else None
            best_of = int(series[i].format.rsplit("-", 1)[-1])
            for g in series[i].games:
                raw = g.raw
                v1 = v1_scores(series[i - LONG_SERIES:i], g.number)
                by_role = {p["role"]: p["id"] for p in g.team["players"]}
                scores = model.player_scores(history, league, list(by_role.items()))
                base = model.player_scores(empty, league, list(by_role.items()))
                actual = set(g.lineup_champs(g.team))

                # Expected rate of each champion that stayed open to them through this draft, against what happened.
                total = model.next_pick(scores, UniformSlots(league), model.ROLES, 0, raw["closed"][team_id])
                for c, x in total.items():
                    calib[when, sum(x >= b for b in BINS)].add(c in actual, expected=x)

                # Ten names before the draft starts, with the earlier games known.
                before = model.next_pick(scores, UniformSlots(league), model.ROLES, 0, raw["locked"])
                own = {c: k for c, k in v1["picks"].items() if c not in raw["locked"]}
                late = str(min(g.number, 4))
                cover[when, late, "own"].add(len(actual & set(model.ranked(own, 10))), 5)
                cover[when, late, "model"].add(len(actual & set(model.ranked(before, 10))), 5)
                league_only = model.next_pick(base, UniformSlots(league), model.ROLES, 0, raw["locked"])
                cover[when, late, "league"].add(len(actual & set(model.ranked(league_only, 10))), 5)
                played = Counter(c for pool in v1["pools"].values() for c in pool.elements() if c not in raw["locked"])
                cover[when, late, "played"].add(len(actual & set(model.ranked(played, 10))), 5)
                names_listed[when, late].add(min(len(own), 10))
                for c in model.ranked(before, 5):
                    if c not in raw["closed"][team_id]:
                        left_open[when].add(c in actual, expected=before[c])

                if not g.full_draft:
                    continue
                bans = {a["champ"] for a in g.bans(team_id)}
                for c, x in model.next_ban(history, league, raw["locked"]).items():
                    calib_bans[when, sum(x >= b for b in BINS)].add(c in bans, expected=x)

                if their_history:
                    enemies = [(p["role"], p["id"]) for p in g.opp["players"]]
                    their_scores = model.player_scores(their_history, league, enemies)
                    their_base = model.player_scores(History(enemy, []), league, enemies)
                taken, mine, theirs = set(raw["locked"]), [], []
                flat = UniformSlots(league)
                for a in raw["draft"]:
                    if a["team"] == team_id:
                        ours = {}
                        if a["type"] == "pick":
                            open_roles = [r for r in model.ROLES if r not in model.assign_roles(mine, league)]
                            options = {
                                "v1": v1_next_pick(v1, [by_role[r] for r in open_roles], taken),
                                "league": model.next_pick(base, league, open_roles, a["seq"], taken),
                                "model": model.next_pick(scores, league, open_roles, a["seq"], taken),
                                "as_app": model.next_pick(app_scores, app_league, open_roles, a["seq"], taken),
                            }
                            if their_history:
                                later = (model.next_pick(their_scores, flat, model.ROLES, 0, taken)
                                         if g.number < best_of else {})
                                own_rates = model.next_pick(scores, flat, open_roles, 0, taken)
                                ours = {"league": model.next_pick(base, flat, open_roles, 0, taken),
                                        "model": {c: x + DENIAL_WEIGHT * later.get(c, 0.0) for c, x in own_rates.items()}}
                            mine.append(a["champ"])
                        else:
                            options = {
                                "v1": {c: k for c, k in v1["bans"].items() if c not in taken},
                                "league": model.next_ban(empty, league, taken),
                                "model": model.next_ban(history, league, taken),
                                "as_app": model.next_ban(history, app_league, taken),
                            }
                            if their_history:
                                left = [r for r in model.ROLES if r not in model.assign_roles(theirs, league)]
                                ours = {"league": model.next_pick(their_base, flat, left, 0, taken),
                                        "model": model.next_pick(their_scores, flat, left, 0, taken)}
                        for kind, lists in ((a["type"], options), (f"our {a['type']}", ours)):
                            for name, option in lists.items():
                                first = model.ranked(option, TOPS[-1])
                                for key in ((when, kind, name, "all"), (when, kind, name, late)):
                                    hits[key]["n"] += 1
                                    for t in TOPS:
                                        hits[key][t] += a["champ"] in first[:t]
                    elif a["type"] == "pick":
                        theirs.append(a["champ"])
                    taken.add(a["champ"])
    out: dict = {"next": {}, "calibration": {}, "calibration_bans": {}, "cover": {}, "left_open": {k: s.to_json() for k, s in left_open.items()}}
    for (when, kind, name, game), h in sorted(hits.items()):
        node = out["next"].setdefault(when, {}).setdefault(kind, {}).setdefault(game, {})
        node["n"] = h["n"]
        node[name] = [round(h[t] / h["n"], 4) for t in TOPS]
    for name, table in (("calibration", calib), ("calibration_bans", calib_bans)):
        for (when, _), s in sorted(table.items()):
            out[name].setdefault(when, []).append(s.to_json())
    for (when, game, name), s in sorted(cover.items()):
        out["cover"].setdefault(when, {}).setdefault(game, {})[name] = s.to_json()
    for (when, game), s in names_listed.items():
        out["cover"][when][game]["own"]["names"] = round(s.hits / s.n, 1)  # fewer than ten late in a series
    return out


class UniformSlots:
    """The league without draft-position weights: for questions about a whole game, not one position."""

    def __init__(self, league):
        self.league = league

    def slot_weight(self, seq: int, role: str) -> float:
        return 1.0


def test_lines(teams, leagues) -> dict:
    """The tendency lines, and whether a line's own track record says anything about its next series."""
    kinds: dict[tuple, Share] = defaultdict(Share)
    status: dict[tuple, Share] = defaultdict(Share)
    shown = Counter()
    for team_id, series in teams.items():
        track: dict[tuple, list[int]] = defaultdict(lambda: [0, 0])
        for i, line, (hits, opened) in model.walk_forward(team_id, series, leagues):
            when = period(series[i].games[0].raw["day"])
            t = track[line.key]
            rates = {"window": line.hits / line.open, "league": line.league, "expected": line.expected}
            kinds[when, line.kind].add(hits, opened, **rates)
            status[when, model.track_status(*t, line.league)].add(hits, opened, **rates)
            shown[when] += 1
            t[0] += hits
            t[1] += opened
    out = {"kinds": {}, "status": {}, "shown": dict(shown)}
    for name, table in (("kinds", kinds), ("status", status)):
        for (when, k), s in sorted(table.items()):
            out[name].setdefault(when, {})[k] = s.to_json()
    return out


def first_uses(series_list) -> dict[str, Counter]:
    """champion -> game number of its first use per series, over series that reached game 3."""
    out: dict[str, Counter] = defaultdict(Counter)
    for s in series_list:
        if len(s.games) < 3:
            continue
        seen: set[str] = set()
        for g in s.games:
            for c in g.lineup_champs(g.team):
                if c not in seen:
                    seen.add(c)
                    out[c]["all"] += 1
                    out[c]["early"] += g.number == 1
                    out[c]["late"] += g.number >= 3
    return out


def test_dropped(teams, leagues) -> dict:
    """What version 1 claimed and this version does not."""
    levers: dict[tuple, Share] = defaultdict(Share)
    other: dict[tuple, Share] = defaultdict(Share)
    every = sorted((s for series in teams.values() for s in series), key=lambda s: s.date)
    days = [s.games[0].raw["day"] for s in every]
    timing: dict = {}

    def league_timing(day):
        if day not in timing:
            league = leagues.before(day)
            timing[day] = first_uses(s for s, d in zip(every, days) if league.first <= d < day) if league.first else {}
        return timing[day]

    for team_id, series in teams.items():
        for i in range(LONG_SERIES, len(series)):
            past, now = series[i - LONG_SERIES:i], series[i]
            day = now.games[0].raw["day"]
            when, league = period(day), leagues.before(day)
            games = [g for s in past for g in s.games]
            base = sum(g.team["won"] for g in games) / len(games)
            for name, champs in v1_levers(past).items():
                side = "team" if name in ("take away", "leave open") else "opp"
                for g in now.games:
                    for c in set(champs) & set(g.lineup_champs(getattr(g, side))):
                        for w in (when, "all"):
                            levers[w, name].add(g.team["won"], expected=base)

            # "With first pick, takes X first": the favourite, when it was still there.
            firsts = [g for g in games if g.full_draft and g.first_pick]
            if firsts:
                champ, k = Counter(g.raw["draft"][6]["champ"] for g in firsts).most_common(1)[0]
                for g in now.games:
                    if g.full_draft and g.first_pick:
                        gone = g.raw["locked"] | {a["champ"] for a in g.raw["draft"][:6]}
                        if champ not in gone:
                            rate = first_pick_rate(leagues, day, champ)
                            for w in (when, "all"):
                                other[w, "first pick"].add(g.raw["draft"][6]["champ"] == champ,
                                                           window=k / len(firsts), league=rate)

            # "Spends X in game 1", "saves X for game 3+": against how the league times the same champion.
            mine, theirs, then = first_uses(past), league_timing(day), first_uses([now])
            if not then:
                continue
            for name in ("early", "late"):
                overall = sum(c[name] for c in theirs.values()) / max(1, sum(c["all"] for c in theirs.values()))
                for champ, c in mine.items():
                    if c["all"] >= 3 and c[name] / c["all"] >= 0.5 and champ in then:
                        same = theirs.get(champ, Counter())
                        rate = (same[name] + 5 * overall) / (same["all"] + 5)
                        for w in (when, "all"):
                            other[w, name].add(then[champ][name] > 0, window=c[name] / c["all"], league=rate)
    out: dict = {}
    for table in (levers, other):
        for (when, name), s in sorted(table.items()):
            out.setdefault(name, {})[when] = s.to_json()
    return out


_first_picks: dict = {}


def first_pick_rate(leagues, day, champ: str) -> float:
    """How often the league's first pick is this champion when it is still there."""
    if day not in _first_picks:
        league = leagues.before(day)
        taken, there = Counter(), Counter()
        games = [g for g in leagues.games if league.first <= g["day"] < day and is_full(g)] if league.first else []
        for g in games:
            taken[g["draft"][6]["champ"]] += 1
            there.update(g["locked"] | {a["champ"] for a in g["draft"][:6]})
        _first_picks[day] = (len(games), taken, there)
    n, taken, gone = _first_picks[day]
    return taken[champ] / max(1, n - gone[champ])


def test_shift(games, teams, leagues) -> dict:
    """The game 1 to game 5 curves for each year apart: do they repeat? And does a team stay above or below them?"""
    rows = model.shift_rows(games, leagues)
    out = {}
    for when in ("train", "check"):
        out[when] = model.shift_sum([(g["game_number"], rows[g["game_id"], t["id"]])
                                     for g in games if period(g["day"]) == when for t in g["teams"]])
    curve = {n: m["comfort"][0] / m["comfort"][1]
             for n, m in model.shift_sum([(g["game_number"], rows[g["game_id"], t["id"]])
                                          for g in games for t in g["teams"]]).items()}
    first, second = [], []
    for team_id, series in teams.items():
        halves = []
        for part in (series[:len(series) // 2], series[len(series) // 2:]):
            gap = [(rows[g.raw["game_id"], team_id]["comfort"], curve[str(g.number)])
                   for s in part for g in s.games if g.number >= 3]
            n = sum(c[1] for c, _ in gap)
            halves.append(sum(c[0] - c[1] * base for c, base in gap) / n if n >= 25 else None)
        if None not in halves:
            first.append(halves[0])
            second.append(halves[1])
    out["team_gap"] = {"teams": len(first), "correlation": round(statistics.correlation(first, second), 2)}
    return out


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--quiet", action="store_true")
    args = parser.parse_args()
    games = model.prepare(load_games())
    leagues = Leagues(games)
    teams = {k: v for k, v in series_by_team(games).items() if len(v) >= MIN_SERIES}
    result = {"check_year": CHECK_YEAR, "tops": TOPS, "drafts": test_drafts(teams, leagues),
              "lines": test_lines(teams, leagues), "dropped": test_dropped(teams, leagues),
              "shift": test_shift(games, teams, leagues)}
    out = ROOT / "web" / "public" / "data"
    if out.exists():
        (out / "backtest.json").write_text(json.dumps(result), encoding="utf-8")
    if not args.quiet:
        report(result)
    return 0


def report(r: dict) -> None:
    p = lambda x: f"{100 * x:.1f}%"
    for when in ("train", "check"):
        print(f"\n== {'2025, used to choose the constants' if when == 'train' else '2026, the check'}")
        names = (("v1", "version 1"), ("league", "league"), ("model", "now"), ("as_app", "with the app's league and lineup"))
        for kind in ("pick", "ban", "our pick", "our ban"):
            for game, row in r["drafts"]["next"][when][kind].items():
                print(f"{kind}, game {game:3} n={row['n']:5}  in the first 8: "
                      + ", ".join(f"{label} {p(row[k][3])}" for k, label in names if k in row)
                      + "   (first 3: " + " / ".join(p(row[k][1]) for k, _ in names if k in row) + ")")
        for name in ("calibration", "calibration_bans"):
            print(f"{name}, expected -> happened:", "  ".join(f"{p(b['expected'])}->{p(b['rate'])} (n {b['n']})"
                                                             for b in r["drafts"][name][when]))
        for game, row in r["drafts"]["cover"][when].items():
            print(f"ten names before game {game}: now {p(row['model']['rate'])}, league alone {p(row['league']['rate'])}, "
                  f"own most played still open {p(row['played']['rate'])}, own picks at that game number "
                  f"{p(row['own']['rate'])} ({row['own']['names']} names) of the five picks (n {row['own']['n']})")
        lo = r["drafts"]["left_open"][when]
        print(f"first five names, left open: picked {p(lo['rate'])}, expected {p(lo['expected'])} (n {lo['n']})")
        for part in ("kinds", "status"):
            for k, s in r["lines"][part][when].items():
                print(f"lines {k:7} n={s['n']:5} window {p(s['window'])} league {p(s['league'])} "
                      f"expected {p(s['expected'])} -> then {p(s['rate'])}")
        for k, by in r["dropped"].items():
            s = by[when]
            print(f"dropped {k:12} n={s['n']:4} " + ", ".join(f"{a} {p(s[a])}" for a in ("window", "league", "expected")
                                                             if a in s) + f" -> then {p(s['rate'])}")
        for n, m in r["shift"][when].items():
            print(f"game {n}: " + ", ".join(f"{k} {p(h / o) if k != 'meta_open' else round(h / o, 1)} ({o})"
                                            for k, (h, o) in m.items() if o))
    print("\na team's late-game gap to the league curve, first half of its series against the second:", r["shift"]["team_gap"])
    print("both years:", {k: (by["all"]["n"], p(by["all"]["rate"]), p(by["all"].get("expected", by["all"].get("league"))))
                            for k, by in r["dropped"].items()})


if __name__ == "__main__":
    sys.exit(main())
