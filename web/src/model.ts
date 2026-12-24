// Expected rates: the same formulas as etl/model.py, for drafts the ETL cannot know in advance.
// etl/backtest.py measures them on later series; tests on both sides share one example (etl/tests/parity.json).
import { ROLES, type League, type PlayerPool, type Role, type RoleCounts, type Tally, type TallyRow } from './types.ts'

const K_PICK = 15
const K_BAN = 25
const SOFT_PICK = 4
const SOFT_BAN = 2

/** How often a team takes the champion in this role when it is open to them. */
export function leaguePickRate(l: League, champ: string, role: Role): number {
  return (l.picks[champ]?.[role] ?? 0) / (l.team_games - (l.closed[champ] ?? 0) + SOFT_PICK)
}

/** How often one given team bans the champion when it is not locked. */
export function leagueBanRate(l: League, champ: string): number {
  return (0.5 * (l.bans[champ] ?? 0)) / (l.drafts - (l.locked[champ] ?? 0) + SOFT_BAN)
}

/** How often this draft position goes to the role; 1 = as often as an even split. */
export function slotWeight(l: League, seq: number, role: Role): number {
  return l.drafts ? ((l.slots[String(seq)]?.[role] ?? 0) + 0.02 * l.drafts) / (0.2 * l.drafts) : 1
}

export interface Expected {
  champ: string
  rate: number // expected share of games it is picked or banned in when open
  league: number
  hits: number // the team's or player's own record in the window ...
  open: number // ... out of the games it was open
}

function expect(champ: string, own: TallyRow | undefined, t: Tally, league: number, k: number): Expected {
  // A champion never seen in the window was open in all its games as far as the window can tell.
  const rate = ((own?.kw ?? 0) + k * league) / ((own?.ow ?? t.nw) + k)
  return { champ, rate, league, hits: own?.k ?? 0, open: own?.open ?? t.n }
}

const byRate = (a: Expected, b: Expected) => b.rate - a.rate || (a.champ < b.champ ? -1 : 1)

/** What a player most likely plays when it is open, best first. */
export function playerExpected(p: PlayerPool, l: League): Expected[] {
  const own = new Map(p.champs.map((c) => [c.champ, c]))
  const names = new Set([...own.keys(), ...Object.keys(l.picks).filter((c) => l.picks[c][p.role])])
  return [...names].map((c) => expect(c, own.get(c), p, leaguePickRate(l, c, p.role), K_PICK)).sort(byRate)
}

/** Bans by (or against) a team, most likely first. */
export function banExpected(t: Tally, l: League): Expected[] {
  const own = new Map(t.champs.map((c) => [c.champ, c]))
  const names = new Set([...own.keys(), ...Object.keys(l.bans)])
  return [...names].map((c) => expect(c, own.get(c), t, leagueBanRate(l, c), K_BAN)).sort(byRate)
}

export interface TeamPick {
  champ: string
  rate: number // over all listed players
  weight: number // the rate, adjusted to which roles usually go at this draft position
  by: (Expected & { player: string; role: Role })[] // players, most likely first
}

/** A team's champions over the given players. `seq` adjusts the order to one draft position. */
export function teamPicks(players: PlayerPool[], l: League, taken: Set<string>, seq?: number): TeamPick[] {
  const rows = new Map<string, TeamPick>()
  for (const p of players) {
    const w = seq === undefined ? 1 : slotWeight(l, seq, p.role)
    for (const e of playerExpected(p, l)) {
      if (taken.has(e.champ) || !e.rate) continue
      const r = rows.get(e.champ) ?? { champ: e.champ, rate: 0, weight: 0, by: [] }
      r.rate += e.rate
      r.weight += w * e.rate
      r.by.push({ ...e, player: p.name, role: p.role })
      rows.set(e.champ, r)
    }
  }
  for (const r of rows.values()) r.by.sort((a, b) => b.rate - a.rate)
  return [...rows.values()].sort((a, b) => b.weight - a.weight || (a.champ < b.champ ? -1 : 1))
}

/** Champion roles as the league plays them now, falling back to all data for champions it has not picked. */
export function rolesNow(l: League, all: Record<string, RoleCounts>): Record<string, RoleCounts> {
  return { ...all, ...l.picks }
}

export const roleOrder = (r: Role) => ROLES.indexOf(r)
