# Fearless Ledger

**Live demo: https://fuze5k.github.io/fearless-ledger/** (opens on the opponent Cloud9 Kia met most often lately)

Series prep for League of Legends coaches under Fearless Draft. Built for the Cloud9 x JetBrains
"Sky's The Limit" hackathon (Category 2: macro scouting and draft management).

Under Fearless, a champion picked in game 1 is gone for both teams for the rest of the series. So the real question
is how a whole Bo3 or Bo5 plays out, and "6 of 20 games on Azir" means little if Azir was locked or banned in twelve
of them. Fearless Ledger works with that:

- **How their draft shifts from game 1 to game 5.** The first thing on the screen: how fast an opponent runs out of
  comfort and meta picks, next to the whole league. Then what is left of the meta, where late bans go and how early
  supports are picked.
- **What sets them apart.** Bans, bans against them and player champions that go beyond the current league. Each line
  shows its open games, the league rate, what to expect next, and how the same call did in later series.
- **Every player's likely picks** when they are open, with the record behind each number.
- **Plan the series.** Lay out picks and bans for every game. Earlier picks lock, wasted bans and repeats are flagged,
  and for each game you see what the opponent turns to with these champions gone, and the **denial value** of a pick:
  what it takes from their later games, next to what it costs yours.
- **Run the draft live.** Log the real draft. After every action you see what is likely next and why.
- **Print the series sheet** on one A4 page, or copy it as text.
- **Self-scout.** The same view on your own team. Filter by recent series, season or patch.

## Does it hold?

Every number was tested on later series with only what was known before them. On 2026 series the real next pick was
among the eight live options 66% of the time (version 1 of this app: 45%), and expected rates came out close to what
happened. "Take this champion away, they win with it" predicted nothing, so version 1's win-loss advice is gone from the
app. The tool shows what is likely and how sure that is. The coach decides.

The formulas, the full results and the limits: [METHODOLOGY.md](METHODOLOGY.md). How it was built with an AI agent and
JetBrains tools: [AI_SHOWCASE.md](AI_SHOWCASE.md).

## Run it

The hosted demo is rebuilt on every push to `main` by `.github/workflows/pages.yml`, which clones the data, runs the
tests, the ETL and the backtest, and publishes the app with aggregate statistics only.

Locally (the match data is licensed to hackathon participants and is not in this repository):

```bash
git clone https://github.com/cloud9esports/stl-hackathon-2026-grid-starter ../stl-hackathon-2026-grid-starter
python3 etl/extract.py            # needs Python 3.14 (compression.zstd); writes build/games.jsonl
python3 etl/aggregate.py          # aggregates for the app -> web/public/data/
python3 etl/backtest.py           # prints the tests on later series, writes backtest.json for the app
cd web && npm install && npm run dev
```

Tests use made-up games only and need no data: `python3 -m unittest discover -s etl/tests -t etl` and, in `web/`,
`npm test` (Node 22.18 or later).

`STL_DATA_DIR` points the ETL at another copy of the data. `python3 etl/aggregate.py --with-series-log` also
builds a local-only view of every series' draft (web/data-local/, served by the dev server, never bundled).

## Data and licenses

- Match data: GRID esports data from the hackathon's starter repository, used under its license for this
  hackathon only. Nothing derived from it is committed here; the hosted demo shows aggregate statistics only.
- Champion icons: Riot Data Dragon.
- Fearless Ledger isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone
  officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are
  trademarks or registered trademarks of Riot Games, Inc.
- Code: MIT, see LICENSE.
