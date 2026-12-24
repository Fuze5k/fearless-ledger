// "Three things for this series": the few numbers a coach should leave the Scout page with. Each one is of a kind that
// held in etl/backtest.py: a habit that kept coming back in later series, the first names of the list of likely picks,
// and what is left of the champion pool late in a series. They are options, the coach decides.
import { teamPicks, type TeamPick } from './model.ts'
import type { Backtest, League, Line, PlayerPool, ShiftRow, TeamWindow } from './types.ts'

// What a later record needs before the card says "keeps coming back": one hit in six games is none, whatever the league.
const HABIT = { open: 5, hits: 3, lead: 0.05 }
const OPEN_PICKS = 3

const keepsComingBack = (l: Line) =>
  l.status === 'held' && l.track !== null && l.track[1] >= HABIT.open && l.track[0] >= HABIT.hits && l.track[0] / l.track[1] - l.league >= HABIT.lead

/**
 * The habit furthest from the league that kept coming back in later series, clearly more often than the league does it.
 * Without one, the furthest that has no such record yet: new lines also came true more often than the league, only less
 * so.
 */
export function habit(lines: Line[]): { line: Line; proven: boolean } | null {
  // "Teams ban X against them" is what other coaches do, so it is no habit of theirs.
  const theirs = lines.filter((l) => l.kind !== 'banned' && l.status !== 'failed')
  const proven = theirs.find(keepsComingBack)
  if (proven) return { line: proven, proven: true }
  return theirs.length ? { line: theirs[0], proven: false } : null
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

/** The lowest and the highest value of the seasons. */
export type Range = [number, number]

export interface Late {
  metaLeft: [Range, Range] // of the 25 most picked champions, still open before game 3 and before game 5
  comfort: [Range, Range, Range] // share of picks from a player's own five in games 1, 3 and 5
  seasons: { season: string; games: [number, number] }[] // third and fifth games these rest on
}

/**
 * What late games look like for all teams, over every season in the data: one season alone has too few fifth games.
 */
export function lateGames(seasons: Record<string, Record<string, ShiftRow>>): Late | null {
  const rows = Object.entries(seasons)
    .map(([season, all]) => ({ season, at: ['1', '3', '5'].map((n) => all[n]) }))
    .filter(({ at }) => at.every((r) => r?.comfort[1] && r.meta_open[1]))
    .sort((a, b) => a.season.localeCompare(b.season))
  if (!rows.length) return null
  const range = (value: (r: ShiftRow) => number, i: number): Range => {
    const values = rows.map(({ at }) => value(at[i]))
    return [Math.min(...values), Math.max(...values)]
  }
  const left = (r: ShiftRow) => r.meta_open[0] / r.meta_open[1]
  const own = (r: ShiftRow) => r.comfort[0] / r.comfort[1]
  return {
    metaLeft: [range(left, 1), range(left, 2)],
    comfort: [range(own, 0), range(own, 1), range(own, 2)],
    seasons: rows.map(({ season, at }) => ({ season, games: [at[1].meta_open[1] / 2, at[2].meta_open[1] / 2] })), // both teams of a game count
  }
}

/** "5 to 7", or "7" when both ends round to the same. */
export const rangeText = ([low, high]: Range, unit: '' | '%' = '') => {
  const [a, b] = [low, high].map((v) => Math.round(unit ? v * 100 : v))
  return a === b ? `${a}${unit}` : `${a}${unit} to ${b}${unit}`
}

/** How the kind of number did on later series, for the small print of the card. */
export const lineRate = (b: Backtest, status: Line['status']) => b.lines.status.check[status]
export const openRate = (b: Backtest) => b.drafts.left_open.check
