"""Run: python3 -m unittest discover -s etl/tests -t etl"""
from __future__ import annotations

import copy
import json
import unittest
from datetime import date, timedelta
from pathlib import Path

from tests import made_up  # sets the import path
import aggregate
import backtest
import model

PARITY = Path(__file__).with_name("parity.json")
A = {"TOP": "Gnar", "JNG": "Vi", "MID": "Azir", "BOT": "Jinx", "SUP": "Rell"}
B = {"TOP": "Jax", "JNG": "Sejuani", "MID": "Ahri", "BOT": "Xayah", "SUP": "Rakan"}
A2 = {"TOP": "Ornn", "JNG": "Viego", "MID": "Syndra", "BOT": "Ashe", "SUP": "Leona"}
B2 = {"TOP": "Sion", "JNG": "Maokai", "MID": "Viktor", "BOT": "Jhin", "SUP": "Bard"}
BANS = {"A": ["Braum", "Galio", "Gwen", "Lillia", "Corki"], "B": ["Alistar", "Ryze", "Poppy", "Zyra", "Lucian"]}


def two_games() -> list[dict]:
    day = date(2030, 1, 1)
    return model.prepare([made_up.game("s", 1, day, {"A": A, "B": B}, BANS, "A", "A"),
                          made_up.game("s", 2, day, {"A": A2, "B": B2}, BANS, "B", "B")])


class Open(unittest.TestCase):
    def test_a_pick_locks_for_both_teams_and_a_ban_does_not(self):
        first, second = two_games()
        self.assertEqual(first["locked"], frozenset())
        self.assertEqual(second["locked"], frozenset(A.values()) | frozenset(B.values()))
        self.assertNotIn("Braum", second["locked"])

    def test_closed_is_locked_banned_or_taken_by_the_enemy(self):
        first, _ = two_games()
        self.assertIn("Braum", first["closed"]["A"])
        self.assertIn("Jax", first["closed"]["A"])
        self.assertNotIn("Gnar", first["closed"]["A"])
        self.assertIn("Gnar", first["closed"]["B"])

    def test_rates_count_only_open_games(self):
        league = model.League()
        for g in two_games():
            league.add(g)
        # Gnar: picked once; open to A in game 1, taken from B in game 1, locked for both in game 2.
        self.assertAlmostEqual(league.pick_rate("Gnar", "TOP"), 1 / (4 - 3 + model.SOFT_PICK))
        self.assertEqual(league.pick_rate("Gnar", "MID"), 0)
        self.assertEqual(league.pick_rate("Nobody", "MID"), 0)
        # Braum: banned by A in both games, never locked. Half of the two teams' chances.
        self.assertAlmostEqual(league.ban_rate("Braum"), 0.5 * 2 / (2 + model.SOFT_BAN))


class LeagueWindow(unittest.TestCase):
    def test_never_uses_the_day_itself_or_later(self):
        games = model.prepare(made_up.season())
        leagues = model.Leagues(games)
        day = date(2030, 1, 20)
        league = leagues.before(day)
        self.assertLess(league.last, day)
        changed = copy.deepcopy(games)
        for g in changed:
            if g["day"] >= day:
                for t in g["teams"]:
                    for p in t["players"]:
                        p["champ"] = "Teemo"
        self.assertEqual(model.Leagues(changed).before(day).to_json(), league.to_json())

    def test_reaches_back_when_the_last_30_days_are_thin(self):
        games = model.prepare(made_up.season())
        late = games[-1]["day"] + timedelta(days=200)
        self.assertEqual(model.Leagues(games).before(late).games, model.LEAGUE_MIN_GAMES)


class Expected(unittest.TestCase):
    def test_moves_from_the_league_towards_the_team_with_more_games(self):
        few, many = model.Tally(), model.Tally()
        for _ in range(3):
            few.add(["Jax"], [], 1.0)
        for _ in range(60):
            many.add(["Jax"], [], 1.0)
        league = 0.2
        self.assertEqual(model.Tally().expected("Jax", league, model.K_PICK), league)
        self.assertLess(league, few.expected("Jax", league, model.K_PICK))
        self.assertLess(few.expected("Jax", league, model.K_PICK), 0.35)
        self.assertGreater(many.expected("Jax", league, model.K_PICK), 0.8)

    def test_closed_games_do_not_count_against_a_champion(self):
        t = model.Tally()
        t.add(["Jax"], [], 1.0)
        t.add(["Jax"], [], 1.0)
        before = t.expected("Jax", 0.2, 15)
        t.add(["Gnar"], ["Jax"], 1.0)
        self.assertEqual(t.expected("Jax", 0.2, 15), before)
        self.assertEqual(t.open("Jax"), 2)

    def test_one_open_game_is_no_record(self):
        t = model.Tally()
        t.add(["Jax"], [], 1.0)
        t.add(["Gnar"], ["Jax"], 1.0)
        self.assertEqual(t.expected("Jax", 0.2, 15), 0.2)


class Weights(unittest.TestCase):
    def test_half_every_three_series_and_never_one_series_alone(self):
        for n in range(2, 45):
            w = model.series_weights(n)
            self.assertEqual(w, sorted(w, reverse=True))
            self.assertGreaterEqual(min(w.count(x) for x in w), 2, n)  # a weight of its own would name the series
            if n >= 8:
                self.assertAlmostEqual(w[3] / w[0], 0.5)
        self.assertAlmostEqual(sum(model.series_weights(8)), sum(0.5 ** (a / 3) for a in range(8)))


class Lines(unittest.TestCase):
    def setUp(self):
        self.games = model.prepare(made_up.season())
        self.leagues = model.Leagues(self.games)
        self.teams = aggregate.series_by_team(self.games)

    def test_finds_the_planted_habit_and_keeps_its_record(self):
        found = [(line, result) for _, line, result in model.walk_forward("A", self.teams["A"], self.leagues)
                 if line.kind == "ban" and line.champ == "Braum"]
        self.assertTrue(found)
        for line, (hits, opened) in found:
            self.assertEqual(line.hits, line.open)  # A bans it every time it is open
            self.assertEqual(hits, opened)
            self.assertGreaterEqual(line.expected - line.league, model.LINE_MIN_LIFT)
            self.assertLess(line.expected, line.hits / line.open)  # and the forecast stays below the window

    def test_a_line_never_sees_the_series_it_is_judged_on(self):
        series = self.teams["A"]
        last = len(series) - 1
        before = [x for x in model.walk_forward("A", series, self.leagues) if x[0] == last]
        for g in series[-1].games:
            for p in g.team["players"]:
                p["champ"] = "Teemo"
        after = [x for x in model.walk_forward("A", series, self.leagues) if x[0] == last]
        self.assertEqual([x[1] for x in before], [x[1] for x in after])

    def test_status(self):
        self.assertEqual(model.track_status(0, 0, 0.2), "new")
        self.assertEqual(model.track_status(2, 2, 0.2), "new")
        self.assertEqual(model.track_status(1, 3, 0.2), "held")
        self.assertEqual(model.track_status(0, 4, 0.2), "failed")


class Shift(unittest.TestCase):
    def test_comfort_uses_only_earlier_series(self):
        day = date(2030, 1, 1)
        games = []
        for s in range(12):  # A plays the same five every time, then something new in the last series
            mine = A if s < 11 else A2
            games.append(made_up.game(f"s{s}", 1, day + timedelta(days=s), {"A": mine, "B": B}, BANS, "A", "A"))
        games = model.prepare(games)
        rows = model.shift_rows(games, model.Leagues(games))
        self.assertEqual(rows["s0-1", "A"]["comfort"], (0, 0))  # nobody has a history yet
        self.assertEqual(rows["s10-1", "A"]["comfort"], (5, 5))
        self.assertEqual(rows["s11-1", "A"]["comfort"], (0, 5))
        self.assertEqual(rows["s11-1", "A"]["fresh"], (5, 5))
        self.assertEqual(rows["s11-1", "B"]["comfort"], (5, 5))

    def test_sums_by_game_number(self):
        rows = [(1, {"comfort": (2, 5)}), (1, {"comfort": (4, 5)}), (2, {"comfort": (0, 5)})]
        total = model.shift_sum(rows)
        self.assertEqual(total["1"]["comfort"], [6, 10])
        self.assertEqual(total["2"]["comfort"], [0, 5])
        self.assertEqual(list(model.shift_sum(rows, 2)), ["1"])  # game 2 was played once: nothing to publish


class Ranking(unittest.TestCase):
    def test_taken_champions_are_never_offered(self):
        games = model.prepare(made_up.season())
        teams = aggregate.series_by_team(games)
        league = model.Leagues(games).before(date(2030, 3, 1))
        h = model.History("A", teams["A"][-8:])
        scores = model.player_scores(h, league, [(r, f"A-{r}") for r in model.ROLES])
        taken = {"Gnar", "Vi", "Azir"}
        picks = model.next_pick(scores, league, model.ROLES, 7, taken)
        self.assertFalse(taken & set(picks))
        self.assertFalse(taken & set(model.next_ban(h, league, taken)))
        self.assertEqual(model.ranked(picks, 3), sorted(picks, key=lambda c: (-picks[c], c))[:3])

    def test_roles_follow_the_league(self):
        league = model.League()
        for g in two_games():
            league.add(g)
        self.assertEqual(model.assign_roles(["Rakan", "Vi"], league), {"SUP", "JNG"})


class Backtest(unittest.TestCase):
    def test_version_1_levers_match_what_the_first_version_showed(self):
        """Three wins and a loss against a 50% average is z = 1: shown. Two and two is not."""
        self.assertAlmostEqual(backtest.v1_z(4, 3, 0.5), 1.0)
        self.assertEqual(backtest.v1_z(0, 0, 0.5), 0.0)

    def test_share(self):
        s = backtest.Share()
        s.add(1, 2, league=0.5)
        s.add(0, 2, league=0.1)
        self.assertEqual(s.to_json(), {"n": 4, "rate": 0.25, "league": 0.3})

    def test_runs_on_made_up_games(self):
        games = model.prepare(made_up.season(120))
        teams = aggregate.series_by_team(games)
        leagues = model.Leagues(games)
        result = backtest.test_drafts(teams, leagues)
        out = result["next"]["train"]
        self.assertGreater(out["ban"]["all"]["n"], 100)
        self.assertGreater(out["our ban"]["all"]["n"], 100)
        self.assertEqual(set(result["cover"]["train"]["1"]), {"model", "league", "played", "own"})
        for kind, names in (("pick", ("v1", "league", "model", "as_app")), ("ban", ("v1", "league", "model", "as_app")),
                            ("our pick", ("league", "model")), ("our ban", ("league", "model"))):
            for name in names:
                hits = out[kind]["all"][name]
                self.assertEqual(hits, sorted(hits))  # the first 8 options contain the first 3
                self.assertLessEqual(hits[-1], 1)


class Aggregate(unittest.TestCase):
    def setUp(self):
        self.games = model.prepare(made_up.season())
        self.series = aggregate.series_by_team(self.games)["A"]

    def test_small_windows_are_left_out(self):
        keys = {k for k, *_ in aggregate.window_choices(self.series)}
        self.assertIn("recent", keys)
        self.assertIn("p1.1", keys)
        for s in self.series[:-2]:
            for g in s.games:
                g.raw["patch"] = "1.0"
        keys = {k for k, *_ in aggregate.window_choices(self.series)}
        self.assertNotIn("p1.1", keys)  # two series on the new patch: too close to the drafts themselves

    def test_patch_window_keeps_only_that_patch(self):
        self.series[0].games[0].raw["patch"] = "0.9"
        kept = aggregate.only_patch(self.series, "1.1")
        self.assertEqual({g.raw["patch"] for s in kept for g in s.games}, {"1.1"})

    def test_no_win_records_per_champion_in_the_output(self):
        leagues = model.Leagues(self.games)
        shifts = model.shift_rows(self.games, leagues)
        league = leagues.before(date(2030, 3, 1))
        window = aggregate.team_window("A", self.series[-8:], league, "x", shifts, {})
        self.assertNotIn("results_with", window)
        self.assertEqual({"champ", "k", "open", "kw", "ow"}, set(window["players"][0]["champs"][0]))

    def test_a_team_keeps_its_conference_after_a_joint_event(self):
        for s, event in zip(self.series[-2:], ("LTA South - Split 3", "LTA Cross-Conference - Championship")):
            s.event = event
        self.assertEqual(aggregate.league_of(self.series), "LTA South")


class NothingRestsOnOneGame(unittest.TestCase):
    """The licence point: an entry of the hosted JSON that rests on one game is that game's draft, not a statistic."""

    def profile(self, series, **window) -> dict:
        games = model.prepare(made_up.season())
        leagues = model.Leagues(games)
        shifts = model.shift_rows(games, leagues)
        made = aggregate.team_window("A", series, leagues.before(date(2030, 3, 1)), "x", shifts, {})
        return json.loads(json.dumps({"name": "A", "windows": {"recent": {**made, **window}}}))

    def setUp(self):
        self.series = aggregate.series_by_team(model.prepare(made_up.season()))["A"][-8:]

    def test_a_game_number_played_once_is_left_out(self):
        thirds = [s for s in self.series if len(s.games) == 3]
        for s in thirds[1:]:
            s.games.pop()  # one game 3 is left in the window
        window = self.profile(self.series)["windows"]["recent"]
        self.assertEqual(set(window["by_game_number"]), {"1", "2"})
        self.assertEqual(set(window["shift"]), {"1", "2"})
        for p in window["players"]:
            self.assertNotIn("3", p["comfort"])
        self.assertEqual(aggregate.thin_entries(self.profile(self.series)), [])

    def test_only_champions_seen_twice_are_listed_by_game_number(self):
        for g in self.profile(self.series)["windows"]["recent"]["by_game_number"].values():
            self.assertTrue(all(k >= 2 for _, k in g["picks"] + g["bans"]))

    def test_a_role_seen_once_is_not_published_but_the_champion_is(self):
        day = date(2030, 1, 1)
        games = [made_up.game(f"s{i}", 1, day, {"A": a, "B": B}, BANS, "A", "A") for i, a in enumerate((A, A, A2))]
        roles = aggregate.champion_roles(games)
        self.assertEqual(roles["Gnar"], {"TOP": 2})
        self.assertEqual(roles["Ornn"], {})  # played once
        self.assertEqual(roles["Braum"], {})  # only banned

    def test_the_check_finds_a_planted_entry(self):
        ok = self.profile(self.series)
        w = ok["windows"]["recent"]
        self.assertEqual(aggregate.thin_entries(ok), [])
        one = {"games": 1, "drafts": 1, "picks": [["Jax", 1]], "bans": []}
        row = {"champ": "Jax", "k": 1, "open": 1, "kw": 1, "ow": 1}
        for planted in ({"by_game_number": {**w["by_game_number"], "5": one}},
                        {"shift": {**w["shift"], "5": {"comfort": [1, 5]}}},
                        {"players": [{**w["players"][0], "comfort": {"5": [1, 1]}}]},
                        {"players": [{**w["players"][0], "champs": [row]}]},
                        {"bans": {**w["bans"], "champs": [row]}},
                        {"lines": [{"champ": "Jax", "track": [1, 1]}]}, {"series": 2}):
            self.assertTrue(aggregate.thin_entries({"name": "A", "windows": {"recent": {**w, **planted}}}), planted)

    def test_windows_that_differ_by_one_game_are_not_both_offered(self):
        """Subtracting one from the other would give that game back."""
        season = aggregate.series_by_team(model.prepare(made_up.season()))["A"]
        self.assertFalse(aggregate.apart(season[-8:], [*season[-8:-1], aggregate.Series(**{
            **vars(season[-1]), "games": season[-1].games[:-1]})]))
        self.assertTrue(aggregate.apart(season[-8:], season[-8:]))
        self.assertTrue(aggregate.apart(season[-8:], season[-15:]))

    def test_built_files(self):
        """The files that would be published, when they have been built on this machine."""
        files = sorted((aggregate.ROOT / "web" / "public" / "data" / "teams").glob("*.json"))
        if not files:
            self.skipTest("no built data")
        for f in files:
            self.assertEqual(aggregate.thin_entries(json.loads(f.read_text(encoding="utf-8"))), [], f.name)


def parity() -> dict:
    """One worked example that the web app's copy of the formulas must reproduce (web/tests/model.test.ts)."""
    games = model.prepare(made_up.season())
    leagues = model.Leagues(games)
    shifts = model.shift_rows(games, leagues)
    series = aggregate.series_by_team(games)["A"][-model.DEFAULT_SERIES:]
    league = leagues.before(date(2030, 3, 1))
    window = aggregate.team_window("A", series, league, "x", shifts, {})
    h = model.History("A", series)
    players = [(p["role"], p["id"]) for p in window["players"]]
    scores = model.player_scores(h, league, players)
    taken = ["Azir", "Vi", "Jinx"]
    pick = model.next_pick(scores, league, ("TOP", "MID", "SUP"), 9, set(taken))
    ban = model.next_ban(h, league, set(taken))
    return {"league": league.to_json(), "players": window["players"], "bans": window["bans"], "taken": taken,
            "open_roles": ["TOP", "MID", "SUP"], "seq": 9,
            "next_pick": [[c, round(pick[c], 5)] for c in model.ranked(pick, 8)],
            "next_ban": [[c, round(ban[c], 5)] for c in model.ranked(ban, 8)]}


class Parity(unittest.TestCase):
    def test_shared_example_is_current(self):
        saved = json.loads(PARITY.read_text(encoding="utf-8"))
        self.assertEqual(saved, json.loads(json.dumps(parity())),
                         "formulas changed: run python3 -m tests.test_model in etl/ and update web/src/model.ts")


if __name__ == "__main__":
    PARITY.write_text(json.dumps(parity()), encoding="utf-8")
    print(f"wrote {PARITY.name}")
