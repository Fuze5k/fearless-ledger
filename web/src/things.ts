// "Three things for this series": the few numbers a coach should leave the Scout page with. Each one is of a kind that
// held in etl/backtest.py: a habit that kept coming back in later series, the first names of the list of likely picks,
// and what is left of the champion pool late in a series. They are options, the coach decides.
import { teamPicks, type TeamPick } from './model.ts'
import type { Backtest, League, Line, PlayerPool, ShiftRow, TeamWindow } from './types.ts'

const HABIT_MIN_LATER = 5 // later open games a habit needs before it goes on top of the page
const OPEN_PICKS = 3

/** The habit furthest from the league that came true more often than the league rate in later series. */
export function habit(lines: Line[]): Line | null {
  // "Teams ban X against them" is what other coaches do, so it is no habit of theirs.
  return lines.find((l) => l.kind !== 'banned' && l.status === 'held' && l.track !== null && l.track[1] >= HABIT_MIN_LATER) ?? null
}

export interface OpenPick extends TeamPick {
  ours: number | null // how often our own players would take it
}

/** Their most likely champions while everything is open, each with what our own players would do with it. */
export function openPicks(them: TeamWindow, us: PlayerPool[] | null, league: League): OpenPick[] {
  const ours = us && new Map(teamPicks(us, league, new Set()).map((r) => [r.champ, r.rate]))
  return teamPicks(them.players, league, new Set())
    .slice(0, OPEN_PICKS)
    .map((r) => ({ ...r, ours: ours ? (ours.get(r.champ) ?? 0) : null }))
}

export interface Late {
  metaLeft: [number, number] // of the 25 most picked champions, still open before game 3 and before game 5
  comfort: [number, number, number] // share of picks from a player's own five in games 1, 3 and 5
  picks: [number, number, number] // the picks these shares rest on
}

/** What late games look like for every team of the season: the curve that repeated from one year to the next. */
export function lateGames(all: Record<string, ShiftRow>): Late | null {
  const rows = ['1', '3', '5'].map((n) => all[n])
  if (rows.some((r) => !r?.comfort[1] || !r.meta_open[1])) return null
  const [one, three, five] = rows
  return {
    metaLeft: [three.meta_open[0] / three.meta_open[1], five.meta_open[0] / five.meta_open[1]],
    comfort: [one, three, five].map((r) => r.comfort[0] / r.comfort[1]) as Late['comfort'],
    picks: [one, three, five].map((r) => r.comfort[1]) as Late['picks'],
  }
}

/** How the kind of number did on later series, for the small print of the card. */
export const heldRate = (b: Backtest) => b.lines.status.check.held
export const openRate = (b: Backtest) => b.drafts.left_open.check
