# Methodology

## The problem

Category 2 asks for a tool that takes the spreadsheet chaos out of draft prep and supports Fearless Draft. The two
questions the brief puts to it are "what pick/ban tendencies repeat most often for this opponent?" and "how does
their draft shift in game 3, 4 or 5 of a Fearless series?".

Under Fearless, a champion picked in any game is gone for both teams for the rest of the series. So a draft is not
one decision but five linked ones, and the useful unit of prep is the series, not the game. The same rule breaks the
usual statistics: "6 of 20 games on Azir" says little when Azir was locked or banned in twelve of them.

## Data

GRID match data from the hackathon starter repository: 745 LoL series and 1,741 games from LCK, LEC, LTA North,
LTA South and LCS, 2025-2026. After cleaning, 1,738 games are kept and 1,722 have a complete draft (10 bans and
10 picks in order). The app offers the 40 teams with at least 5 series.

Before building anything I checked two things that the whole idea depends on:

- Full drafts. In a sample of 60 series across all 20 events, every game (145 of 145) had all 20 draft actions
  with sequence numbers.
- Hard Fearless. In the 570 series with more than one game no champion was picked twice, so the data is played under
  hard Fearless throughout.

## What it computes

- **Open games.** Every rate counts only games where the champion was open to the team: not locked by an earlier
  game, and for picks also not banned and not taken by the enemy.
- **The league.** All games of the 30 days before the end of the window, or the last 60 games when there are fewer,
  with every league of the data taken together. The page names the dates (UTC days) and the mix, for example 48 LCS and
  12 LEC games. A team's habit is only a habit if it goes beyond this. The game 1 to 5 curves compare with something
  else, the whole season, and say "all teams".
- **Expected rate.** The team's own rate pulled towards the league rate: `(own picks + K x league rate) / (own open
  games + K)`, with K = 15 for a player's champion and 25 for bans. A series three back counts half; the weight goes
  down in steps of three series. A champion open in one game only has no record, the league rate stands. With 4 of 6
  open games against a league rate of 16% the app says 27%, not 67%.
- **Game 1 to game 5.** By game number: the share of picks from the player's own five most-played champions, from
  the 25 champions the league picked most, and new for the player. All three are measured with what was known
  *before* the series, so a pick never counts as comfort because of itself.
- **Lines that set a team apart.** A ban, a ban against the team or a player's champion is listed when it happened
  at least 3 times in at least 4 open games and its expected rate is 8 points or more above the league. Each line
  carries its own later record: the app walks through the team's earlier series, notes when it would have called the
  line, and counts what happened in the series after. Lines that did no better than the league there are folded away.
- **Three things for this series.** First, the line furthest from the league that kept coming back: at least 5 later
  open games, at least 3 hits in them and a rate at least 5 points above the league. When none has such a record, the
  strongest line is shown as "a habit to watch" with the record it has. Then the three most likely picks while
  everything is open, and the late games of all teams in both seasons. Each is of a kind that held below, and each
  option carries its sample.
- **Denial value.** How often the opponent would play a champion when it is open. Any pick takes that away from
  their later games. The same number for our players is what the pick costs us, and "net" is the difference. The two
  rates are tested, ranking by their difference is not, so the table is sorted by denial.
- **Live options.** Up to 8 for each draft action. Their pick: the expected rates of their open-role players,
  adjusted to which roles usually go at that draft position. Their ban: their expected ban rates. Our ban: what they
  would play. Our pick: what our players play, plus half of the denial value while games remain. A rate that adds up
  several players lists each of them with their share.

## Does it hold on later series?

`etl/backtest.py` replays each series with only what was known the day before. Constants were chosen on 2025
results; the numbers below are 2026 unless a line says otherwise. They barely move with the constants. 2026 results were
seen while building, so this is a check, not a blind trial. The ranking tests use teams with at least 15 earlier series:
3,965 picks and 3,965 bans in 2026, and for our own lists, where both teams need that history, 3,550 each.

**What failed.** The first version of this app had a "How to beat them" list: take away champions they win with, draft
champions they lose to. On all later series of 2025 and 2026, teams won 53.1% of games with their "take away" champions
against 52.6% expected without the claim (691 cases), and 50.8% against "draft this" champions where 52.2% was expected
(482 cases). In 2026 alone it was 54.4% against 52.8% (239 cases). That is noise, so the list is gone, and win-loss
records no longer touch the live ranking. Three more claims failed against the right baseline, the same champion in the
rest of the league:

| Claim of version 1, both years | In the window | Then | League, same champion |
|---|---|---|---|
| "Spends X in game 1" (749 cases) | 67% | 40.6% | 40.3% |
| "Saves X for game 3 or later" (626) | 68% | 41.4% | 42.1% |
| "Takes X with first pick" (513) | 20% | 14.4% | 16.4% |

"Spends X in game 1" looks right against a team's average champion, but it is the champion's timing, not the team's.

**What held.**

| 2026 series | Now | League alone | Version 1 |
|---|---|---|---|
| Their real next pick is among the 8 options | 65.8% | 65.0% | 44.6% |
| Their real next ban is among the 8 options | 55.5% | 54.5% | 33.8% |
| Our real pick is among the 8 options for us | 63.2% | 63.0% | - |
| Our real ban is among the 8 options for us | 58.3% | 56.4% | - |

Most of the gain comes from counting open games and from the current league. What a team adds on top is worth two points
at most, and next to nothing for our own picks.

| Lines that set a team apart, 2026 | In the window | League | The app said | Next series |
|---|---|---|---|---|
| What a team bans (667 cases) | 52% | 16% | 27% | 28% |
| What is banned against a team (680) | 50% | 14% | 25% | 30% |
| A player's own champions (538) | 47% | 13% | 22% | 22% |

So these habits are real and much weaker than the window makes them look, which is why every line shows what to expect
next. Bans against a team came more often than the app said. A line's own record matters too: lines that had held before
happened 30% of the time in the next series, new lines 26%, lines that had failed 16%, with the league at 12% to 15%. In
2025 the same three were 34%, 29% and 22%.

- **Expected rates come out close.** For picks the app said 14%, 24%, 34%, 44%, 54% and 71%, and it happened 14%, 23%,
  33%, 39%, 51% and 74% of the time. For bans it said 14%, 25%, 34% and 44%, and it happened 13%, 24%, 34% and 45%.
- **The first five names before a draft**, when they stayed open, were picked in 52% of the games, 50% expected (1,299
  cases).
- **Games 4 and 5.** Ten names listed before a draft cover 32% of the five picks. That is not the merit of this app's
  rates: the league's rates alone cover 32% too, and the team's ten most played champions that are still open 31%. What
  counts is to leave out the locked ones. A team's own past picks at that game number cover 9%, because before game 4
  there are only 4 or 5 such names on average.

## How it answers the two questions

- *What repeats for this opponent?* The lines above, each with its open games, the league rate, what to expect next
  and its later record.
- *How does their draft shift in games 3, 4 and 5?* The first chart of the Scout tab. Across all teams in 2026, picks
  from a player's own top five fall from 54% in game 1 to 38% in game 3 and 26% in game 5, and picks from the meta's
  top 25 from 67% to 39% and 24%. The 2025 curve is nearly the same (57%, 40%, 21% and 70%, 40%, 19%). Fifth games are
  few, 23 in 2025 and 7 in 2026, so the top of the page gives the late numbers as a range over both seasons. Late bans
  stop hitting comfort champions, and supports move into the first three picks. A team's own gap to this curve in late
  games mostly did not last (correlation 0.21 between the two halves of 22 teams' series), so the app says to prepare
  late games on that curve and on what is still open.

## Pipeline

1. `etl/extract.py` reads each game's feed (zstd JSON lines), takes the final full series state of each feed
   session and writes one record per game.
2. `etl/model.py` holds the formulas. `etl/aggregate.py` applies them and writes small JSON files per team for the last
   8 and 15 series, each season and each patch with at least 5 series. They hold counts, rates and pools only, and no
   entry may rest on a single game, because that would be the game's draft and not a statistic. A game number played
   fewer than three times is left out ("too few games"), its lists keep champions seen at least twice, a champion open
   once has no record, windows that differ by one or two games are not offered together, and at least two series share
   every recency weight. The script stops if an entry breaks this, and so do the tests.
3. `etl/backtest.py` runs the tests above and writes their results for the app's last card.
4. The web app (Vite, React, TypeScript) repeats the formulas for live drafts. One made-up example checked by the tests
   on both sides keeps the two copies equal.

The hosted demo is rebuilt by a GitHub Actions workflow that clones the data, runs the tests and scripts and publishes
the app. No match data and no per-team files are committed to the repository, as the data license requires; the
summary results in this document are all it holds.

Two details mattered more than expected:

- **Roles.** The feed lists players in the order top, jungle, mid, bot, support in the first events of 2025 and later
  stops: over all games 56% of players stand in the slot of their role, in 2026 27%, which is close to chance. Roles are
  inferred in three passes: a champion-role prior from that order, each player's main role over all their games, then
  for every game the one assignment of five roles that best fits the five players' histories. Check: 185 players show
  their role in the ordered events; in all later events the inferred role agrees every time (12,195 cases), the
  feed's order in 51%.
- **Draft order.** In 2025 blue always picked first. In 2026 ("first selection") red has first pick in 41% of the LEC
  games (99 of 239) and 67% of the LCS games (143 of 212), so the code never assumes blue picks first.

## Limits

- Samples are small. A default window has about 24 games and usually no game 5, or one. In the curves from game 1 to
  game 5 a team value from fewer than 25 picks, which is 5 games, is drawn hollow or not bold and never put into words.
- Two teams' last series can be months apart. "The league" ends with the opponent's window, so a scouting report on
  a team that stopped playing describes the league of that time.
- The backtest knows which five players played and in which roles, and the league up to the day before. The app has the
  lineup and the league of the opponent's last series. Measured that way the opponent's next pick is among the eight
  options in 65% and the next ban in 54% of the cases, no better than fresher league rates alone.
- "Our pick" is ranked by what our players play and what it denies. Nothing here says a pick wins games. I found no
  signal for that in this data.
- No live win-rate prediction, for the same reason.
- Following Riot's policy, the tool shows options and their evidence; the coach makes every decision.
