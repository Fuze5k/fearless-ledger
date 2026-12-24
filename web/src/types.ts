// Shapes of the aggregate JSON written by etl/aggregate.py and etl/backtest.py.

export type Role = 'TOP' | 'JNG' | 'MID' | 'BOT' | 'SUP'
export const ROLES: Role[] = ['TOP', 'JNG', 'MID', 'BOT', 'SUP']

export type Counted = [string, number][]
export type RoleCounts = Partial<Record<Role, number>>

/** [times it happened, times it could] */
export type OutOf = [number, number]

export interface TeamIndexEntry {
  id: string
  name: string
  series: number
  league: string
  last: string
}

/** How a draft changes with the game number. Each value is measured with what was known before its series. */
export interface ShiftRow {
  comfort: OutOf // picks from the player's five most-played champions of their previous 15 series
  fresh: OutOf // picks the player had not played in those 15 series
  meta: OutOf // picks from the 25 most-picked champions of the 30 days before
  meta_open: OutOf // of those 25, how many were still unlocked: [sum, team-games]
  ban_comfort: OutOf // second-phase bans aimed at an enemy player's five
  early_support: OutOf // games with the support among the team's first three picks
}

export interface DataIndex {
  teams: TeamIndexEntry[]
  champions: Record<string, RoleCounts> // games per role over all data
  games: number
  series: number
  from: string
  to: string
  shift: Record<string, Record<string, ShiftRow>> // season -> game number
  local: boolean
}

/** Counts over all teams around one date: what the app calls "League". */
export interface League {
  from: string
  to: string
  games: number
  team_games: number
  drafts: number
  patches: string[]
  names: Record<string, number> // "LCS" -> games
  picks: Record<string, RoleCounts>
  closed: Record<string, number> // team-games in which that team could not pick the champion
  bans: Record<string, number>
  locked: Record<string, number> // drafts in which the champion was locked
  slots: Record<string, RoleCounts> // draft position -> role
}

/** One champion out of the times it was open; kw and ow are the same counts weighted by recency. */
export interface TallyRow {
  champ: string
  k: number
  open: number
  kw: number
  ow: number
}

export interface Tally {
  n: number // games counted
  nw: number // the same, weighted by recency
  champs: TallyRow[]
}

export interface PlayerPool extends Tally {
  id: string
  name: string
  role: Role
  used: number // different champions in the window
  once: number // of them used in one game only
  comfort: Record<string, OutOf> // by game number: picks from their own five. Too few games: left out
}

export type LineKind = 'ban' | 'banned' | 'player'

/** A tendency that sets the team apart from the league, with its record on series after earlier calls. */
export interface Line {
  kind: LineKind
  champ: string
  player: string | null
  role: Role | null
  hits: number
  open: number
  league: number
  expected: number
  track: OutOf | null // null: only one later game, which is no record
  status: 'held' | 'new' | 'failed'
}

/** Only for game numbers played at least three times, and only champions seen there at least twice. */
export interface GameNumberStats {
  games: number // denominator for picks
  drafts: number // games with all 20 draft actions: denominator for bans
  picks: Counted
  bans: Counted
}

export interface TeamWindow {
  series: number
  games: number
  series_won: number
  series_lost: number // the rest are tied or partial records
  games_won: number
  from: string
  to: string
  patches: string[]
  events: string[]
  opponents: string[] // team ids, the one met most often first
  league: string // key into TeamProfile.leagues
  by_game_number: Record<string, GameNumberStats>
  shift: Record<string, ShiftRow>
  blue: number // games on blue side
  drafts: number // games with all 20 draft actions ...
  first_pick: number // ... and in how many of them the team had first pick
  lines: Line[]
  bans: Tally
  banned: Tally
  players: PlayerPool[]
}

export interface WindowChoice {
  key: string
  group: string
  label: string
  series: number
}

export interface TeamProfile {
  id: string
  name: string
  choices: WindowChoice[]
  windows: Record<string, TeamWindow>
  leagues: Record<string, League>
  series_log?: SeriesLogEntry[]
}

export interface SeriesLogGame {
  n: number
  side: 'blue' | 'red'
  won: boolean
  patch: string | null
  draft: { seq: number; type: 'ban' | 'pick'; us: boolean; champ: string }[]
  lineup: { name: string; role: Role; champ: string }[]
  opp_lineup: { name: string; role: Role; champ: string }[]
}

export interface SeriesLogEntry {
  series_id: string
  date: string
  event: string
  stage: string
  opponent: { id: string; name: string }
  won: boolean | null
  games: SeriesLogGame[]
}

// ---- etl/backtest.py ----------------------------------------------------------------------------------------

export type Period = 'train' | 'check'

export interface Rate {
  n: number
  rate: number
  expected?: number
  window?: number
  league?: number
}

export interface NextRow {
  n: number
  v1?: number[] // share of real actions among the first 1, 3, 5, 8 options
  league: number[]
  model: number[]
  as_app?: number[] // with the league and lineup the app has: those of the opponent's last series
}

export type ListKind = 'pick' | 'ban' | 'our pick' | 'our ban'

export interface Backtest {
  check_year: number
  tops: number[]
  drafts: {
    next: Record<Period, Record<ListKind, Record<string, NextRow>>>
    calibration: Record<Period, Rate[]>
    calibration_bans: Record<Period, Rate[]>
    cover: Record<Period, Record<string, Record<'model' | 'league' | 'played', Rate> & { own: Rate & { names: number } }>>
    left_open: Record<Period, Rate>
  }
  lines: {
    kinds: Record<Period, Record<LineKind, Rate>>
    status: Record<Period, Record<Line['status'], Rate>>
  }
  dropped: Record<string, Record<Period | 'all', Rate>>
  shift: Record<Period, Record<string, ShiftRow>> & { team_gap: { teams: number; correlation: number } }
}
