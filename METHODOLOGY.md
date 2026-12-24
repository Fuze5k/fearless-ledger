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
- Hard Fearless. Of about 570 multi-game series, only 5 showed a champion picked twice in one series, so the data
  is played under hard Fearless throughout.

## What it computes

- **Open games.** Every rate counts only games where the champion was open to the team: not locked by an earlier
  game, and for picks also not banned and not taken by the enemy.
- **The league now.** All games of the 30 days before the end of the window, or the last 60 games when there are
  fewer. A team's habit is only a habit if it goes beyond this.
- **Expected rate.** The team's own rate pulled towards the league rate: `(own picks + K x league rate) / (own open
  games + K)`, with K = 15 for a player's champion and 25 for bans. A series three back counts half. With 4 of 6
  open games against a league rate of 16% the app says 27%, not 67%.
- **Game 1 to game 5.** By game number: the share of picks from the player's own five most-played champions, from
  the 25 champions the league picked most, and new for the player. All three are measured with what was known
  *before* the series, so a pick never counts as comfort because of itself.
- **Lines that set a team apart.** A ban, a ban against the team or a player's champion is listed when it happened
  at least 3 times in at least 4 open games and its expected rate is 8 points or more above the league. Each line
  carries its own later record: the app walks through the team's earlier series, notes when it would have called the
  line, and counts what happened in the series after. Lines that did no better than the league there are folded away.
- **Denial value.** How often the opponent would play a champion when it is open. Any pick takes that away from
  their later games. The same number for our players is what the pick costs us.
- **Live options.** Up to 8 for each draft action. Their pick: the expected rates of their open-role players,
  adjusted to which roles usually go at that draft position. Their ban: their expected ban rates. Our ban: what they
  would play. Our pick: what our players play, plus half of the denial value while games remain.

## Does it hold on later series?

`etl/backtest.py` replays each series with only what was known the day before. Constants were chosen on 2025
results; the numbers below are 2026. They barely move with the constants. I did see 2026 results while building, so
this is a check, not a blind trial. The ranking tests use teams with at least 15 earlier series, 3,965 picks and
3,965 bans in 2026.

**What failed.** The first version of this app had a "How to beat them" list: take away champions they win with,
draft champions they lose to. On all later series, teams won 53.1% of games with their "take away" champions against
52.6% expected without the claim (691 games), and 50.8% against "draft this" champions where 52.2% was expected (482
games). That is noise, so the list is gone, and win-loss records no longer touch the live ranking. Three more claims
failed against the right baseline, the same champion in the rest of the league:

| Claim of version 1 | In the window | Then | League, same champion |
|---|---|---|---|
| "Spends X in game 1" (749 cases) | 67% | 40.6% | 40.3% |
| "Saves X for game 3 or later" (626) | 68% | 41.4% | 42.1% |
| "Takes X with first pick" (513) | 20% | 14.4% | 16.4% |

"Spends X in game 1" looks right against a team's average champion, but it is the champion's timing, not the team's.

**What held.**

| 2026 series | Now | League alone | Version 1 |
|---|---|---|---|
| The real next pick is among the 8 options | 66.1% | 65.0% | 44.6% |
| The real next ban is among the 8 options | 55.4% | 54.5% | 33.8% |

Most of the gain comes from counting open games and from the current league. What a team adds on top is worth about
one point.

| Lines that set a team apart, 2026 | In the window | League | Next series |
|---|---|---|---|
| What a team bans (714 cases) | 51% | 17% | 31% |
| What is banned against a team (699) | 50% | 14% | 30% |
| A player's own champions (531) | 46% | 13% | 23% |

So these habits are real and much weaker than the window makes them look, which is why every line shows what to expect
next. A line's own record matters too: lines that had held before happened 31% of the time in the next series, lines
that had failed 18%, the league 15%.

- **Expected rates mean what they say.** Where the app said 14%, 24%, 34%, 44%, 54% and 71%, it happened 14%, 23%, 33%,
  39%, 51% and 74% of the time.
- **Games 4 and 5.** Ten names listed before a draft cover 31% of the five picks when they start from what is already
  locked. A team's own past picks at that game number cover 9%.

## How it answers the two questions

- *What repeats for this opponent?* The lines above, each with its open games, the league rate, what to expect next
  and its later record.
- *How does their draft shift in games 3, 4 and 5?* The Scout tab opens on it. Across the league in 2026, picks from a
  player's own top five fall from 54% in game 1 to 38% in game 3 and 26% in game 5, and picks from the meta's top 25
  from 67% to 39% and 24%. The 2025 curve is nearly the same (57%, 40%, 21% and 70%, 40%, 19%). Late bans stop hitting
  comfort champions, and supports move into the first three picks. A team's own gap to this curve in late games mostly
  did not last (correlation 0.21 between the two halves of 22 teams' series), so the app says to prepare late games
  on the league curve and on what is still open.

## Pipeline

1. `etl/extract.py` reads each game's feed (zstd JSON lines), takes the final full series state of each feed
   session and writes one record per game.
2. `etl/model.py` holds the formulas. `etl/aggregate.py` applies them and writes small JSON files per team for the last
   8 and 15 series, each season and each patch with at least 5 series. They hold counts, rates and pools only.
3. `etl/backtest.py` runs the tests above and writes their results for the app's last card.
4. The web app (Vite, React, TypeScript) repeats the formulas for live drafts. One made-up example checked by the tests
   on both sides keeps the two copies equal.

The hosted demo is rebuilt by a GitHub Actions workflow that clones the data, runs the tests and scripts and publishes
the app. Nothing derived from the data is committed to the repository, as the data license requires.

Two details mattered more than expected:

- **Roles.** The feed's player order matches top, jungle, mid, bot, support only about 75% of the time. Roles are
  inferred in three passes: a champion-role prior from that order, each player's main role over all their games,
  then for every game the one assignment of five roles that best fits the five players' histories.
- **Draft order.** In the 2026 LEC and LCS data the first-pick team is red in about 40% of games ("first
  selection"), so the code never assumes blue picks first.

## Limits

- Samples are small. A default window has about 25 games, and game 5 often one. Points with fewer than 5 games are drawn
  hollow and never put into words.
- Two teams' last series can be months apart. "The league now" ends with the opponent's window, so a scouting report on
  a team that stopped playing describes the league of that time.
- The backtest knows which five players played and in which roles. The app uses the latest lineup.
- "Our pick" is ranked by what our players play and what it denies. Nothing here says a pick wins games. I found no
  signal for that in this data.
- No live win-rate prediction, for the same reason.
- Following Riot's policy, the tool shows options and their evidence; the coach makes every decision.
