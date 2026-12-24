import { contributors, openRecord, pct } from './fearless'
import type { Expected, TeamPick } from './model'

/** One champion in a list of expected rates, with a line of evidence for everything the rate is made of. */
export interface Row {
  champ: string
  rate: number
  league: number
  why: string[]
}

/** A player's or a team's champions as rows: one record, one line of evidence. */
export const single = (rows: Expected[]): Row[] => rows.map((e) => ({ champ: e.champ, rate: e.rate, league: e.league, why: [`${openRecord(e)}, league\u00a0${pct(e.league)}`] }))

/** Champions summed over several players: one line for everybody the number is made of. */
export const summed = (rows: TeamPick[]): Row[] =>
  rows.map((r) => ({ champ: r.champ, rate: r.rate, league: r.by.reduce((x, b) => x + b.league, 0), why: contributors(r.by) }))
