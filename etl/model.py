"""The numbers behind the advice: what a team does compared with the league, and what to expect next.

Everything here counts a champion only when it was open to the team: not locked by an earlier game of the series
(Fearless), and for picks also not banned and not taken by the enemy in that game. "6 of 9 open games" says far more
under Fearless than "6 of 20 games".

An expected rate is the team's own rate pulled towards the current league rate:

    expected = (own picks + K * league rate) / (own open games + K)

Recent series weigh more: the weight halves every HALF_LIFE series, in steps shared by at least two series, so the
published sums cannot be taken apart into single series. The constants were chosen on 2025 series only; etl/backtest.py
reports how the result did on 2026 series. The web app repeats the same formulas in web/src/model.ts for live drafts;
tests on both sides check them against one shared example.
"""
from __future__ import annotations

from bisect import bisect_left
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from itertools import permutations

ROLES = ("TOP", "JNG", "MID", "BOT", "SUP")

LEAGUE_DAYS = 30        # "the league now": all games of the 30 days before ...
LEAGUE_MIN_GAMES = 60   # ... or the last 60 games when there are fewer
HALF_LIFE = 3           # series: a series three back counts half; the weight changes in steps of this many series
K_PICK = 15             # how many open games the league rate is worth for a player's champion
K_BAN = 25              # the same for bans
SOFT_PICK = 4           # keeps a league rate from jumping to 100% on a handful of open games
SOFT_BAN = 2
MIN_OPEN = 2            # a champion open in fewer games than this has no record of its own: the league rate stands
LINE_MIN_OPEN = 4       # a line needs this many open games ...
LINE_MIN_HITS = 3       # ... this many times it happened ...
LINE_MIN_LIFT = 0.08    # ... and an expected rate this far above the league rate
TRACK_MIN_OPEN = 3      # fewer later open games than this is no track record yet
DEFAULT_SERIES = 8      # the default window, and the one the backtest uses


def day_of(iso: str) -> date:
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).date()


def prepare(games: list[dict]) -> list[dict]:
    """Add to every game what was locked and what each team could not pick. Returns the games by date."""
    by_series: dict[str, list[dict]] = defaultdict(list)
    for g in games:
        g["day"] = day_of(g["date"])
        by_series[g["series_id"]].append(g)
    for gs in by_series.values():
        gs.sort(key=lambda g: g["game_number"])
        locked: set[str] = set()
        for g in gs:
            g["locked"] = frozenset(locked)
            bans = {a["champ"] for a in g["draft"] if a["type"] == "ban"}
            lineups = {t["id"]: {p["champ"] for p in t["players"]} for t in g["teams"]}
            g["closed"] = {i: frozenset(locked | bans | {c for j, cs in lineups.items() if j != i for c in cs})
                           for i in lineups}
            for cs in lineups.values():
                locked |= cs
    return sorted(games, key=lambda g: (g["date"], g["game_number"]))


def is_full(game: dict) -> bool:
    return len(game["draft"]) == 20


def league_name(event: str) -> str:
    """"LCS - Split 2 2026" -> "LCS". The LTA's joint events of North and South count as plain "LTA"."""
    name = event.split(" - ")[0]
    return "LTA" if name == "LTA Cross-Conference" else name


def series_weights(n: int) -> list[float]:
    """Weight of each of the last n series, newest first: the half-life curve, averaged over steps of HALF_LIFE series.
    A last step of one series joins the step before it."""
    last = max(0, (n - 2) // HALF_LIFE)
    steps = [min(age // HALF_LIFE, last) for age in range(n)]
    curve = [0.5 ** (age / HALF_LIFE) for age in range(n)]
    mean = {s: sum(c for c, x in zip(curve, steps) if x == s) / steps.count(s) for s in set(steps)}
    return [mean[s] for s in steps]


@dataclass
class League:
    """Counts over all teams in one stretch of games."""
    games: int = 0
    team_games: int = 0
    drafts: int = 0
    first: date | None = None
    last: date | None = None
    patches: Counter = field(default_factory=Counter)
    names: Counter = field(default_factory=Counter)  # "LCS" -> games
    picks: dict[str, Counter] = field(default_factory=lambda: defaultdict(Counter))  # champ -> role -> picks
    closed: Counter = field(default_factory=Counter)  # champ -> team-games in which that team could not pick it
    bans: Counter = field(default_factory=Counter)
    locked: Counter = field(default_factory=Counter)  # champ -> full drafts in which it was locked
    slots: dict[int, Counter] = field(default_factory=lambda: defaultdict(Counter))  # draft position -> role

    def add(self, g: dict) -> None:
        self.games += 1
        self.first = min(self.first or g["day"], g["day"])
        self.last = max(self.last or g["day"], g["day"])
        self.patches[g["patch"]] += 1
        self.names[league_name(g["event"])] += 1
        roles = {}
        for t in g["teams"]:
            self.team_games += 1
            self.closed.update(g["closed"][t["id"]])
            for p in t["players"]:
                self.picks[p["champ"]][p["role"]] += 1
                roles[p["champ"]] = p["role"]
        if is_full(g):
            self.drafts += 1
            self.locked.update(g["locked"])
            for a in g["draft"]:
                if a["type"] == "ban":
                    self.bans[a["champ"]] += 1
                elif a["champ"] in roles:
                    self.slots[a["seq"]][roles[a["champ"]]] += 1

    def pick_rate(self, champ: str, role: str) -> float:
        """How often a team takes the champion in this role when it is open to them."""
        return self.picks[champ][role] / (self.team_games - self.closed[champ] + SOFT_PICK) if champ in self.picks else 0.0

    def ban_rate(self, champ: str) -> float:
        """How often one given team bans the champion when it is not locked."""
        return 0.5 * self.bans[champ] / (self.drafts - self.locked[champ] + SOFT_BAN)

    def slot_weight(self, seq: int, role: str) -> float:
        """How often this draft position goes to the role, 1 = as often as an even split."""
        return (self.slots[seq][role] + 0.02 * self.drafts) / (0.2 * self.drafts) if self.drafts else 1.0

    def top(self, n: int) -> set[str]:
        total = {c: sum(r.values()) for c, r in self.picks.items()}
        return set(sorted(total, key=lambda c: (-total[c], c))[:n])

    def to_json(self) -> dict:
        return {
            "from": str(self.first), "to": str(self.last), "games": self.games, "team_games": self.team_games,
            "drafts": self.drafts, "patches": sorted((p for p in self.patches if p), key=patch_key),
            "names": dict(self.names.most_common()),
            "picks": {c: dict(r) for c, r in sorted(self.picks.items())},
            "closed": dict(sorted(self.closed.items())), "bans": dict(sorted(self.bans.items())),
            "locked": dict(sorted(self.locked.items())),
            "slots": {str(s): dict(r) for s, r in sorted(self.slots.items())},
        }


def patch_key(patch: str) -> tuple[int, ...]:
    return tuple(int(x) for x in patch.split("."))


class Leagues:
    """The league as it stood before a given day, never using that day or anything after it."""

    def __init__(self, games_by_date: list[dict]):
        self.games = games_by_date
        self.days = [g["day"] for g in games_by_date]
        self.cache: dict[date, League] = {}

    def before(self, day: date) -> League:
        if day not in self.cache:
            end = bisect_left(self.days, day)
            start = max(0, min(bisect_left(self.days, day - timedelta(days=LEAGUE_DAYS)), end - LEAGUE_MIN_GAMES))
            league = League()
            for g in self.games[start:end]:
                league.add(g)
            self.cache[day] = league
        return self.cache[day]


class Tally:
    """How often something happened out of the times it could, plain and weighted by recency."""

    def __init__(self) -> None:
        self.n = 0
        self.nw = 0.0
        self.hits: Counter = Counter()
        self.hits_w: dict[str, float] = defaultdict(float)
        self.closed: Counter = Counter()
        self.closed_w: dict[str, float] = defaultdict(float)

    def add(self, hits, closed, weight: float) -> None:
        self.n += 1
        self.nw += weight
        for c in hits:
            self.hits[c] += 1
            self.hits_w[c] += weight
        for c in closed:
            self.closed[c] += 1
            self.closed_w[c] += weight

    def open(self, champ: str) -> int:
        return self.n - self.closed[champ]

    def expected(self, champ: str, league_rate: float, k: float) -> float:
        if self.open(champ) < MIN_OPEN:
            return league_rate
        return (self.hits_w.get(champ, 0.0) + k * league_rate) / (self.nw - self.closed_w.get(champ, 0.0) + k)


class History:
    """One team's recent series: its bans, the bans against it and each player's champions."""

    def __init__(self, team_id: str, series: list):
        self.bans = Tally()
        self.banned = Tally()
        self.players: dict[str, Tally] = defaultdict(Tally)
        self.roles: dict[str, str] = {}
        self.names: dict[str, str] = {}
        for weight, s in zip(series_weights(len(series)), reversed(series)):
            for g in s.games:
                raw = g.raw
                for p in g.team["players"]:
                    self.players[p["id"]].add([p["champ"]], raw["closed"][team_id], weight)
                    self.roles.setdefault(p["id"], p["role"])
                    self.names.setdefault(p["id"], p["name"])
                if is_full(raw):
                    self.bans.add([a["champ"] for a in g.bans(team_id)], raw["locked"], weight)
                    self.banned.add([a["champ"] for a in g.bans(g.opp["id"])], raw["locked"], weight)


@dataclass(frozen=True)
class Line:
    """A tendency that sets this team apart from the league right now."""
    kind: str  # ban: they ban it; banned: opponents ban it against them; player: the player's own champion
    champ: str
    player: str | None
    hits: int
    open: int
    league: float
    expected: float

    @property
    def key(self) -> tuple[str, str, str | None]:
        return self.kind, self.champ, self.player


def lines(h: History, league: League) -> list[Line]:
    out = []

    def consider(kind: str, tally: Tally, player: str | None, rate, k: float) -> None:
        for champ, hits in tally.hits.items():
            opened = tally.open(champ)
            if opened < LINE_MIN_OPEN or hits < LINE_MIN_HITS:
                continue
            base = rate(champ)
            expected = tally.expected(champ, base, k)
            if expected - base >= LINE_MIN_LIFT:
                out.append(Line(kind, champ, player, hits, opened, base, expected))

    consider("ban", h.bans, None, league.ban_rate, K_BAN)
    consider("banned", h.banned, None, league.ban_rate, K_BAN)
    for pid, tally in h.players.items():
        consider("player", tally, pid, lambda c, r=h.roles[pid]: league.pick_rate(c, r), K_PICK)
    return sorted(out, key=lambda x: (-(x.expected - x.league), x.kind, x.champ))


def outcome(key: tuple[str, str, str | None], team_id: str, series) -> tuple[int, int]:
    """(times it happened, times it could) for a line in one later series."""
    kind, champ, player = key
    hits = opened = 0
    for g in series.games:
        if kind == "player":
            mine = [p["champ"] for p in g.team["players"] if p["id"] == player]
            if not mine or champ in g.raw["closed"][team_id]:
                continue
            opened += 1
            hits += champ in mine
        elif is_full(g.raw) and champ not in g.raw["locked"]:
            opened += 1
            hits += champ in {a["champ"] for a in g.bans(team_id if kind == "ban" else g.opp["id"])}
    return hits, opened


def walk_forward(team_id: str, series: list, leagues: Leagues):
    """For every series with DEFAULT_SERIES before it: the lines known the day before, and what then happened."""
    for i in range(DEFAULT_SERIES, len(series)):
        history = History(team_id, series[i - DEFAULT_SERIES:i])
        league = leagues.before(series[i].games[0].raw["day"])
        for line in lines(history, league):
            yield i, line, outcome(line.key, team_id, series[i])


def track_status(hits: int, opened: int, league_rate: float) -> str:
    if opened < TRACK_MIN_OPEN:
        return "new"
    return "held" if hits / opened > league_rate else "failed"


def player_scores(h: History, league: League, players: list[tuple[str, str]]) -> dict[str, dict[str, float]]:
    """role -> champion -> expected pick rate when open, for (role, player id) pairs."""
    out: dict[str, dict[str, float]] = {}
    for role, pid in players:
        tally = h.players.get(pid)
        own = tally.hits if tally else {}
        out[role] = {}
        for champ in {c for c, r in league.picks.items() if r[role]} | set(own):
            base = league.pick_rate(champ, role)
            out[role][champ] = tally.expected(champ, base, K_PICK) if tally else base
    return out


def next_pick(scores: dict[str, dict[str, float]], league: League, open_roles, seq: int, taken) -> dict[str, float]:
    """Relative weight of each champion as the next pick at draft position `seq`."""
    out: dict[str, float] = defaultdict(float)
    for role in open_roles:
        w = league.slot_weight(seq, role)
        for champ, rate in scores.get(role, {}).items():
            if champ not in taken:
                out[champ] += w * rate
    return out


def next_ban(h: History, league: League, taken) -> dict[str, float]:
    return {c: h.bans.expected(c, league.ban_rate(c), K_BAN)
            for c in set(league.bans) | set(h.bans.hits) if c not in taken}


def ranked(scores: dict[str, float], n: int) -> list[str]:
    return sorted(scores, key=lambda c: (-scores[c], c))[:n]


def assign_roles(champs: list[str], league: League) -> set[str]:
    """Roles most likely filled by these picks, from how the league plays the champions."""
    def share(c: str, r: str) -> float:
        total = sum(league.picks[c].values()) if c in league.picks else 0
        return league.picks[c][r] / total if total else 0.0
    return set(max(permutations(ROLES, len(champs)), key=lambda p: sum(share(c, r) for c, r in zip(champs, p))))


# ---- How a draft changes from game 1 to game 5 -------------------------------------------------------------------

COMFORT_TOP = 5         # a player's "comfort" champions: the five they played most ...
COMFORT_SERIES = 15     # ... over their previous 15 series, never the series being measured
COMFORT_MIN_GAMES = 10
META_TOP = 25
SHIFT_KEYS = {"comfort": 5, "fresh": 5, "meta": 5, "meta_open": 1, "ban_comfort": 2, "early_support": 1}  # values per game


def shift_rows(games_by_date: list[dict], leagues: Leagues) -> dict[tuple[str, str], dict]:
    """(game id, team id) -> metric -> (hits, out of), each measured with what was known before the series.
    "players" holds player id -> 1 when the pick was one of the player's own top five."""
    order: dict[str, list[dict]] = defaultdict(list)
    for g in games_by_date:
        order[g["series_id"]].append(g)
    past: dict[str, list[list[str]]] = defaultdict(list)  # player -> champions per earlier series
    out: dict[tuple[str, str], dict] = {}
    for gs in sorted(order.values(), key=lambda s: s[0]["date"]):
        league = leagues.before(gs[0]["day"])
        meta = league.top(META_TOP) if league.games >= LEAGUE_MIN_GAMES else None
        known: dict[str, tuple[set[str], set[str]] | None] = {}
        for g in gs:
            for t in g["teams"]:
                for p in t["players"]:
                    if p["id"] not in known:
                        seen = Counter(c for s in past[p["id"]][-COMFORT_SERIES:] for c in s)
                        top = set(sorted(seen, key=lambda c: (-seen[c], c))[:COMFORT_TOP])
                        known[p["id"]] = (top, set(seen)) if sum(seen.values()) >= COMFORT_MIN_GAMES else None
        for g in gs:
            for i, t in enumerate(g["teams"]):
                enemy = g["teams"][1 - i]
                mine = [(p["champ"], known[p["id"]]) for p in t["players"] if known[p["id"]]]
                row = {
                    "comfort": (sum(c in k[0] for c, k in mine), len(mine)),
                    "fresh": (sum(c not in k[1] for c, k in mine), len(mine)),
                    "players": {p["id"]: int(p["champ"] in known[p["id"]][0]) for p in t["players"] if known[p["id"]]},
                }
                if meta:
                    row["meta"] = (sum(p["champ"] in meta for p in t["players"]), len(t["players"]))
                    row["meta_open"] = (len(meta - g["locked"]), 1)
                if is_full(g):
                    fives = [known[p["id"]] for p in enemy["players"]]
                    late_bans = [a["champ"] for a in g["draft"][12:16] if a["team"] == t["id"]]
                    if all(fives):
                        row["ban_comfort"] = (sum(any(c in f[0] for f in fives) for c in late_bans), len(late_bans))
                    role = {p["champ"]: p["role"] for p in t["players"]}
                    first3 = [a["champ"] for a in g["draft"] if a["type"] == "pick" and a["team"] == t["id"]][:3]
                    row["early_support"] = (int(any(role.get(c) == "SUP" for c in first3)), 1)
                out[g["game_id"], t["id"]] = row
        played: dict[str, list[str]] = defaultdict(list)
        for g in gs:
            for t in g["teams"]:
                for p in t["players"]:
                    played[p["id"]].append(p["champ"])
        for pid, champs in played.items():
            past[pid].append(champs)
    return out


def shift_sum(rows: list[tuple[int, dict]], least: int = 1) -> dict[str, dict[str, list[float]]]:
    """(game number, metrics) rows -> game number -> metric -> [hits, out of]. With `least`, a value from fewer games
    than that, or small enough to come from one game, stays [0, 0]. A game number without any value is left out."""
    out: dict[str, dict[str, list[float]]] = {}
    for number in sorted({n for n, _ in rows}):
        at = {}
        for key, per_game in SHIFT_KEYS.items():
            values = [row[key] for n, row in rows if n == number and row.get(key, (0, 0))[1]]
            total = sum(n for _, n in values)
            enough = len(values) >= least and (least == 1 or total > per_game)
            at[key] = [sum(h for h, _ in values), total] if enough else [0, 0]
        if any(n for _, n in at.values()):
            out[str(number)] = at
    return out
