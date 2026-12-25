# How I built Fearless Ledger with an AI agent and JetBrains tools

This is a solo entry, and Claude Code was the coding agent. I decided to enter, gave the goal and the rules for the
work, opened the accounts and said yes to every public step. The agent proposed the idea, wrote the code and these
documents and ran the checks. Where this file says that something was reviewed or checked, an agent did it, unless a
person is named. WebStorm was the project's IDE, for its settings and an inspection pass. This is the honest account of
who did what, including what did not work.

## The setup

- **Claude Code** (Claude Opus) as the agent: it read the data, wrote the ETL, the web app, the deploy workflow
  and these documents, ran the builds and checked the app in a browser.
- **WebStorm 2026.3** for the project: project model and excludes, the ESLint inspection profile and a full
  inspection pass. The `.idea/` folder is committed so the settings are part of the repo.
- **JetBrains Air** in WebStorm, set up with the Claude agent. It listed the Claude Code session that wrote "Copy as
  text" as an agent session of this project: see "The Air session" below for what that means and what it does not.
- **Privacy:** the data license asks that any AI tool's option to keep inputs out of training is on. "Help improve
  Claude" was switched off before the data was opened.

## The workflow, step by step

### 1. Rules and data first, no code

The agent read the rules, the submission specifics and the data license, then the 2025 gallery: all 26 drafting
entries of last year were single-game pick recommenders, and only 3 mentioned Fearless. That is why this tool plans
a whole series.

Before writing the app it ran a go/no-go check on the data, because the idea is useless without it: are drafts
complete, and is hard Fearless really in force? In a sample of 60 series across all 20 events, 145 of 145 games had
all 20 draft actions; in 570 series with more than one game no champion was picked twice. The check passed, so the
build began.

### 2. Pipeline and app

The agent wrote `etl/extract.py` and `etl/aggregate.py` in Python 3.14 (the standard library's new
`compression.zstd` reads the feeds without extra packages), then the Vite + React + TypeScript app on top of the
aggregates. Things it found in the data rather than assumed:

- the feed lists players in role order only in the first events of 2025. Over all games 56% of players stand in the slot
  of their role, in 2026 27%, so roles are inferred from players' histories;
- in 2026 red side has first pick in 41% of the LEC games and 67% of the LCS games, so nothing assumes blue picks first.

### 3. License-safe deploy

The data may not be committed or redistributed, but the Devpost team confirmed on the forum that aggregate stats in
a hosted demo are fine. So the GitHub Pages workflow clones the data in CI, runs the ETL and publishes only the
aggregates. The agent checked every commit to make sure that no match data and no per-team files are in git; the
documents quote summary results.

### 4. Review by a second agent

When the core was done, a separate reviewer agent with no context from the build read the code cold. It found six
real problems, among them games dropped when a substitute had no champion listed (about 28 series had wrong
records), live roles that did not update after a pick, and counts shown without their denominator. All six were
fixed in one commit (5419ac0) and re-checked against numbers the reviewer recomputed.

### 5. WebStorm inspections

WebStorm's inspections were run over the whole project with `inspect.sh`, the IDE's headless inspection runner,
using the committed profile. It reported 19 findings. The real ones were fixed in 33e6741: unused code and imports,
fractional pixel font sizes, and inconsistent spelling. The rest were false positives (the grammar checker flagging
"phase-1" and a code span, and the workflow inspection not resolving inputs of a third-party action), left as they
are.

The same pass was run again on version 2 on 25 December 2026, with WebStorm 2026.3.2: 33 findings. Two were real and are
fixed, an unused function in `model.ts` and three actions chained with commas in `LiveDraft.tsx`. The rest were left: nine
half-pixel sizes in the stylesheet, eleven notes on grammar and long sentences, two class names that are used but not found by the
inspection, the same six workflow inputs, and a few of taste.

### 6. Features driven by the brief

The brief's "next level" for Category 2 asks for data-backed "how to win" counters. The agent added win-loss records
with and against each champion, by side, by pick order and after game 1, and shows a line only when it sits far
enough from the team's own average to mean something (a z-score of at least 1, at least 4 games). The same records
now rank the live-draft options. A predicted win rate was considered and left out: with 11 to 65 series per team it
would look precise and not be.

These records are the part that did not survive: see the next step.

### 7. A backtest, and version 2

After the first submission a review by another agent asked the obvious question: does "take away the champion they win
with" hold on the next series? The agent wrote a replay of every later series with only what was known before it, and
the answer was no: over the later series of both years they won 53.1% against 52.6% expected. "Spends X in game 1"
failed too, once it was compared with how the whole league times the same champion.

So the agent rebuilt the advice from what did hold, on a separate branch: rates over open games only, pulled towards
the current league, each with its own later record. The live options were re-ranked on the same numbers. On 2026 series
the opponent's real next pick is now among the eight options 66% of the time, or 65% with the league and lineup as the
app has them; it was 45%, and the league's current habits alone reach 65%. The old rules stay in `etl/backtest.py` so
that anyone can see them fail. Two test suites on made-up games came with it, one in Python and one in TypeScript, with
one shared example that keeps the two copies of the formulas equal.

### 8. Three reviewers before publishing

Version 2 was then read cold by three reviewer agents that had not built it: one recounted the numbers from the records,
one used the app as a stranger, one judged it by the contest's criteria. A further agent checked every finding and
threw out one of 37. What they found is the best argument for doing this:

- three facts in these documents were wrong. They said "red picks first in about 40% of games" (it is 41% in the LEC
  and 67% in Cloud9's own LCS), "the feed's order is right 75% of the time" (56%) and "of about 570 multi-game series
  only 5 repeated a champion" (none of the 570 did);
- "every number tested" was not true: the lists for our own picks and bans had no test. They have one now, and it shows
  that our pick list is hardly better than the league's rates;
- the sheet needed a second page once five games were planned, 17 champions could not be typed, and a role set by hand
  was undone by the next logged pick. Each has a test now.

After the fixes one more agent recounted everything and still found points, among them dates that changed with the
reader's time zone, "a habit that keeps coming back" written over a record of 1 in 6, and short names like "J4" that
the live draft refused. These have tests now too.

Steps 7 and 8 were Claude Code working alone in the repository. No JetBrains tool was used for them, so none is claimed.

## The Air session

In WebStorm 2026.3 JetBrains Air was set up with the Claude agent (terminal mode, the native Claude provider), and the
other agents (Junie, Codex, Copilot) were off, so there was one agent for the project. Air does not need a JetBrains AI
plan for this: it works with the locally installed Claude Code and its own subscription.

The task was small on purpose, so the result is easy to check: a "Copy as text" button on the Series sheet that
puts the sheet into the clipboard as plain text for a team Discord, with the header, key tendencies, "How to beat
them" and our plan per game, each line with its evidence in brackets. The prompt asked to reuse `insights()` and
`howToWin()`, not to change what the sheet shows, to show the clipboard error instead of failing silently, and to
run lint and build without committing.

(Version 2 later replaced both functions and those two sections of the sheet. The button and its text export stayed.)

A Claude Code session started in the project folder did the work, and Air in WebStorm picked it up as an agent session
of this project. So Air did not start the agent and did not give it the task: it listed the session next to the project.
The session changed two files, `web/src/SeriesSheet.tsx` and `web/src/index.css`, about 90 added lines: a small
converter that turns the insight text (fragments and bold only) into plain text and refuses anything it cannot convert,
the plan lines, and a button that shows "Copied" for two seconds or "Copy failed: ..." with the reason. Lint and build
were clean.

Then a separate Claude Code session checked it: it read the diff, ran lint and build again, and drove the built app in a
headless browser. The copied text matched the sheet, the label went back after two seconds, and with the clipboard
blocked the page showed the error. It is committed as ce30abd.

The session shows in WebStorm's Agent Sessions panel (Air) for this project, next to the Agents page with only the
Claude agent turned on. Its title is half Ukrainian and means "Cloud9: Air task, Copy as text":

![WebStorm Agent Sessions panel with the Copy as text session, and the Agents page with Claude enabled](docs/air-agent-sessions.jpg)

## What did not work, and feedback for JetBrains

- **An agent cannot drive the IDE's UI.** The agent ran in the Claude desktop app and could click in WebStorm but
  not type in it (the computer-use tool restricts IDEs to clicks on purpose). Anything that needs a typed prompt in
  the IDE, such as starting an Air session, has to be done by a person.
- **Reopening a terminal-mode session stops at a prompt.** Opening the finished session from Agent Sessions resumes
  it in the IDE terminal (`claude --resume`), which first asks Claude Code's folder-trust question and waits for a
  key press. So there was no "Review Code" pass in Air on this change; another Claude Code session reviewed it, as said
  above.
- **Headless inspections need the IDE closed.** `inspect.sh` refuses to run while WebStorm is open ("Only one
  instance"). A way to run the project's inspections against the running IDE from the command line would make them
  easy to use in an agent's loop.
- **The IDE's MCP server needs a token from the UI.** Connecting an external agent to WebStorm's MCP server means
  copying a token out of the settings, which an agent should not handle. A per-project, local-only approval would help.

## Evidence in the repo

- `.idea/`: project model, excludes for generated data and the inspection profile.
- Commit history: one commit per milestone, each message saying what changed and why.
- `METHODOLOGY.md`: the approach, the statistics and the limits.
- `etl/backtest.py`, `etl/tests/`, `web/tests/`: the replay on later series and the tests from steps 7 and 8.
