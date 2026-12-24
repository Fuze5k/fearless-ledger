"""Made-up games for the tests: no GRID data. Champions are real names only so that roles read naturally."""
from __future__ import annotations

import random
import sys
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

POOLS = {
    "TOP": ["Gnar", "Jax", "Ornn", "Rumble", "Sion", "Gwen", "Aatrox", "Camille", "Kennen", "Poppy"],
    "JNG": ["Vi", "Sejuani", "Viego", "Maokai", "Wukong", "Nidalee", "Ivern", "Lillia", "Trundle", "Zyra"],
    "MID": ["Azir", "Ahri", "Orianna", "Syndra", "Taliyah", "Viktor", "Akali", "Galio", "Annie", "Ryze"],
    "BOT": ["Jinx", "Kai'Sa", "Xayah", "Varus", "Ezreal", "Ashe", "Jhin", "Corki", "Sivir", "Lucian"],
    "SUP": ["Rell", "Rakan", "Nautilus", "Alistar", "Braum", "Leona", "Renata Glasc", "Neeko", "Bard", "Milio"],
}
ROLES = list(POOLS)
# Draft position -> (first-pick team acts, action)
ORDER = ([(x, "ban") for x in (1, 0, 1, 0, 1, 0)] + [(x, "pick") for x in (1, 0, 0, 1, 1, 0)]
         + [(x, "ban") for x in (0, 1, 0, 1)] + [(x, "pick") for x in (0, 1, 1, 0)])


def lineup(team: str, champs: dict[str, str]) -> list[dict]:
    return [{"id": f"{team}-{r}", "name": f"{team} {r}", "champ": champs[r], "role": r} for r in ROLES]


def game(series: str, number: int, day: date, teams: dict[str, dict[str, str]], bans: dict[str, list[str]],
         first: str, winner: str, patch: str = "1.1") -> dict:
    """One finished game with a full draft: each side picks in role order."""
    a, b = teams
    left = {t: list(teams[t].values()) for t in teams}
    ban_left = {t: list(bans[t]) for t in teams}
    other = b if first == a else a
    draft = []
    for i, (is_first, kind) in enumerate(ORDER):
        t = first if is_first else other
        champ = (left if kind == "pick" else ban_left)[t].pop(0)
        draft.append({"seq": i + 1, "type": kind, "team": t, "champ": champ})
    return {"series_id": series, "game_id": f"{series}-{number}", "game_number": number, "event": "Test - Split",
            "stage": "Main", "format": "best-of-5", "date": f"{day}T1{number}:00:00Z", "patch": patch, "finished": True,
            "teams": [{"id": t, "name": t, "side": "blue" if t == a else "red", "won": t == winner,
                       "players": lineup(t, teams[t])} for t in teams], "draft": draft}


def season(series_count: int = 40, seed: int = 7) -> list[dict]:
    """Four teams playing Fearless series with random picks; team "A" bans Braum whenever it is open."""
    rng = random.Random(seed)
    names = ["A", "B", "C", "D"]
    out = []
    for s in range(series_count):
        day = date(2030, 1, 1) + timedelta(days=s)
        one, two = rng.sample(names, 2)
        locked: set[str] = set()
        for number in range(1, rng.choice([2, 3, 3]) + 1):
            pool = {r: [c for c in POOLS[r] if c not in locked] for r in ROLES}
            bans: dict[str, list[str]] = {one: [], two: []}
            banned: set[str] = set()
            for t in (one, two):
                if t == "A" and "Braum" not in locked:
                    bans[t].append("Braum")
                    banned.add("Braum")
            free = [c for r in ROLES for c in pool[r][:5] if c not in banned]
            rng.shuffle(free)
            for t in (one, two):
                while len(bans[t]) < 5:
                    c = free.pop()
                    if c not in banned and sum(x not in banned for x in pool[role_of(c)]) > 2:
                        bans[t].append(c)
                        banned.add(c)
            teams: dict[str, dict[str, str]] = {one: {}, two: {}}
            for r in ROLES:
                pick = [c for c in pool[r] if c not in banned]
                k = min(len(pick), 4)
                teams[one][r], teams[two][r] = rng.sample(pick[:k], 2)
            out.append(game(f"s{s}", number, day, teams, bans, rng.choice([one, two]), rng.choice([one, two])))
            locked |= set(teams[one].values()) | set(teams[two].values())
    return out


def role_of(champ: str) -> str:
    return next(r for r, cs in POOLS.items() if champ in cs)
