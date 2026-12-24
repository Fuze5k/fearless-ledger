// Fearless series logic: what is locked, what each player has left, what a pick denies.
// Pure functions over the aggregate JSON and the coach's plan; no IO.
import { banExpected, teamPicks, type TeamPick } from './model.ts'
import { ROLES, type League, type PlayerPool, type Role, type RoleCounts, type TeamWindow } from './types.ts'

export type Side = 'blue' | 'red'
export type Lineup = Record<Role, string>
export type Team = 'us' | 'them'

export interface PlannedGame {
  side: Side | null
  us: Lineup
  them: Lineup
  usBans: string[]
  themBans: string[]
  played: boolean
  won: boolean | null
  note: string
  live?: LiveDraft // absent in plans saved before live mode existed
}

/** A draft logged action by action during a real game. `target` is the lineup role or ban slot it filled. */
export interface LiveDraft {
  weFirst: boolean
  actions: { champ: string; target: Role | number }[]
  fixed?: Partial<Record<Team, Partial<Lineup>>> // roles the coach set by hand: later picks do not move them
}

export interface SeriesPlan {
  format: 3 | 5
  games: PlannedGame[]
  example?: number[] // games (0-based) still as the app made them up, see example.ts
  started?: boolean // the coach asked for an empty plan, so an empty one is kept
}

export const emptyLineup = (): Lineup => ({ TOP: '', JNG: '', MID: '', BOT: '', SUP: '' })

export const emptyGame = (): PlannedGame => ({
  side: null,
  us: emptyLineup(),
  them: emptyLineup(),
  usBans: ['', '', '', '', ''],
  themBans: ['', '', '', '', ''],
  played: false,
  won: null,
  note: '',
})

export const emptyPlan = (): SeriesPlan => ({ format: 5, games: Array.from({ length: 5 }, emptyGame) })

/** Nothing entered: no picks, bans, notes, side, result or live draft. */
export const isEmptyGame = (g: PlannedGame) => !hasPlan(g) && !g.note && !g.side && !g.played && !g.live

/** Games the coach filled in, as opposed to the ones the app made up. */
export const ownGames = (p: SeriesPlan): number[] => p.games.map((_, i) => i).filter((i) => !p.example?.includes(i) && !isEmptyGame(p.games[i]))

/** Clear the made-up games only. Whatever the coach entered in other games stays. */
export const clearExample = (p: SeriesPlan): SeriesPlan => ({
  ...p,
  games: p.games.map((g, i) => (p.example?.includes(i) ? emptyGame() : g)),
  example: [],
  started: true,
})

const picksOf = (g: PlannedGame): string[] => [...ROLES.map((r) => g.us[r]), ...ROLES.map((r) => g.them[r])].filter(Boolean)

/** Champions picked by either team in games before `index` (0-based). Bans never lock under Fearless. */
export function lockedBefore(plan: SeriesPlan, index: number): Map<string, number> {
  const locked = new Map<string, number>()
  plan.games.slice(0, index).forEach((g, i) => {
    for (const c of picksOf(g)) if (!locked.has(c)) locked.set(c, i + 1)
  })
  return locked
}

export interface Conflict {
  champ: string
  reason: string
}

/** Picks in game `index` that Fearless forbids (picked earlier) or that appear twice in the same game. */
export function conflicts(plan: SeriesPlan, index: number): Map<string, Conflict> {
  const locked = lockedBefore(plan, index)
  const out = new Map<string, Conflict>()
  const seen = new Set<string>()
  for (const c of picksOf(plan.games[index])) {
    const from = locked.get(c)
    if (from) out.set(c, { champ: c, reason: `already picked in game ${from}` })
    else if (seen.has(c)) out.set(c, { champ: c, reason: 'picked twice in this game' })
    seen.add(c)
  }
  const bans = [...plan.games[index].usBans, ...plan.games[index].themBans].filter(Boolean)
  const banned = new Set<string>()
  for (const c of bans) {
    if (locked.has(c)) out.set(`ban:${c}`, { champ: c, reason: `ban wasted: locked since game ${locked.get(c)}` })
    else if (banned.has(c)) out.set(`ban:${c}`, { champ: c, reason: 'banned twice in this game' })
    else if (seen.has(c)) out.set(`ban:${c}`, { champ: c, reason: 'banned and picked in the same game' })
    banned.add(c)
  }
  return out
}

export interface Remaining {
  player: PlayerPool
  left: { champ: string; k: number; open: number }[]
  lockedShare: number // share of the player's games in the window on champions that are now locked
}

/** What each player still has after the locked set, most-played first. */
export function remainingPools(players: PlayerPool[], locked: Set<string>, top = 6): Remaining[] {
  return players.map((p) => ({
    player: p,
    left: p.champs.filter((c) => c.k > 0 && !locked.has(c.champ)).slice(0, top),
    lockedShare: p.n ? p.champs.reduce((s, c) => s + (locked.has(c.champ) ? c.k : 0), 0) / p.n : 0,
  }))
}

export interface DenialRow {
  champ: string
  denial: number // how often we expect them to pick it in a game where it is open
  cost: number // the same for our own players
  net: number // denial minus cost
  theirs: TeamPick['by']
  ours: TeamPick['by']
}

/**
 * Denial value of every champion still open: once either team picks it, it is gone for the rest of the series. So a
 * pick takes this much from what the opponent would play later, and costs this much of what we would.
 */
export function denialTable(them: PlayerPool[], us: PlayerPool[], league: League, locked: Set<string>): DenialRow[] {
  const ours = new Map(teamPicks(us, league, locked).map((r) => [r.champ, r]))
  return teamPicks(them, league, locked)
    .map((r) => {
      const cost = ours.get(r.champ)?.rate ?? 0
      return { champ: r.champ, denial: r.rate, cost, net: r.rate - cost, theirs: r.by, ours: ours.get(r.champ)?.by ?? [] }
    })
    .sort((a, b) => b.denial - a.denial || a.cost - b.cost)
}

export const pct = (x: number) => `${Math.round(x * 100)}%`

// ---- Live draft -------------------------------------------------------------------------------------------

/** Tournament draft order: F = the team with first selection, S = the other one. */
const ORDER: { type: 'ban' | 'pick'; first: boolean }[] = [
  ...[true, false, true, false, true, false].map((first) => ({ type: 'ban' as const, first })),
  ...[true, false, false, true, true, false].map((first) => ({ type: 'pick' as const, first })),
  ...[false, true, false, true].map((first) => ({ type: 'ban' as const, first })),
  ...[false, true, true, false].map((first) => ({ type: 'pick' as const, first })),
]
export const DRAFT_STEPS = ORDER.length

export interface Step {
  seq: number
  type: 'ban' | 'pick'
  us: boolean
}

export const stepAt = (i: number, weFirst: boolean): Step => ({ seq: i + 1, type: ORDER[i].type, us: ORDER[i].first === weFirst })

/** Champions no longer available in this game: locked by Fearless or already picked or banned in it. */
export function takenIn(plan: SeriesPlan, index: number): Set<string> {
  const g = plan.games[index]
  return new Set(
    [...lockedBefore(plan, index).keys(), ...picksOf(g), ...g.usBans, ...g.themBans, ...(g.live?.actions ?? []).map((a) => a.champ)].filter(Boolean),
  )
}

/**
 * Why the next live action cannot be this champion, or null. One that stands in the team's own fields of the plan,
 * typed in before it was logged, is what the coach expected: logging it confirms it.
 */
export function logProblem(plan: SeriesPlan, index: number, champ: string): string | null {
  const g = plan.games[index]
  if (!g.live || g.live.actions.length >= DRAFT_STEPS) return 'no draft action is open'
  const from = lockedBefore(plan, index).get(champ)
  if (from) return `${champ} is not available: picked in game ${from}`
  if (g.live.actions.some((a) => a.champ === champ)) return `${champ} is already in this draft`
  const { type, us } = stepAt(g.live.actions.length, g.live.weFirst)
  const fields = { ourPicks: Object.values(g.us), theirPicks: Object.values(g.them), ourBans: g.usBans, theirBans: g.themBans }
  const own = type === 'pick' ? (us ? 'ourPicks' : 'theirPicks') : us ? 'ourBans' : 'theirBans'
  const elsewhere = Object.entries(fields).some(([field, champs]) => field !== own && champs.includes(champ))
  return elsewhere ? `${champ} stands somewhere else in the plan below: clear it there first` : null
}

/**
 * Best role for each of a team's picks so far: the one-to-one assignment that fits how often each champion is
 * played in each role. Re-solved after every pick, so a flex pick moves when a later pick needs its role. Roles in
 * `fixed` were set by hand and stay. Null when the hand-set champions leave no role for the rest.
 */
export function assignRoles(champs: string[], roles: Record<string, RoleCounts>, fixed: Partial<Lineup> = {}): Lineup | null {
  const lineup: Lineup = { ...emptyLineup(), ...fixed }
  const open = ROLES.filter((r) => !lineup[r])
  const free = champs.filter((c) => !Object.values(fixed).includes(c))
  if (free.length > open.length) return null
  const share = (c: string, r: Role) => {
    const counts = roles[c] ?? {}
    const total = Object.values(counts).reduce((x, y) => x + (y ?? 0), 0)
    return total ? (counts[r] ?? 0) / total : 0
  }
  let best: Role[] = []
  let bestScore = -1
  const walk = (i: number, used: Role[], score: number) => {
    if (i === free.length) {
      if (score > bestScore) [best, bestScore] = [used, score]
      return
    }
    for (const r of open) if (!used.includes(r)) walk(i + 1, [...used, r], score + share(free[i], r))
  }
  walk(0, [], 0)
  free.forEach((c, i) => (lineup[best[i]] = c))
  return lineup
}

/** The champions one side has picked so far in the live draft, in draft order. */
const livePicks = (live: LiveDraft, us: boolean) =>
  live.actions.filter((_, i) => stepAt(i, live.weFirst).type === 'pick' && stepAt(i, live.weFirst).us === us).map((a) => a.champ)

/**
 * Put a champion into a role by hand ('' clears it). A champion that already stands in another role of the team moves:
 * the two roles swap. During a live draft the role stays as set when later picks are logged, and typing over a logged
 * pick corrects the log.
 */
export function placePick(g: PlannedGame, team: Team, role: Role, champ: string): PlannedGame {
  const lineup = { ...g[team] }
  const before = lineup[role]
  const from = champ ? ROLES.find((r) => r !== role && lineup[r] === champ) : undefined
  if (from) lineup[from] = before
  lineup[role] = champ
  if (!g.live) return { ...g, [team]: lineup }
  const fixed = { ...g.live.fixed?.[team] }
  if (from) delete fixed[from]
  if (champ) fixed[role] = champ
  else delete fixed[role]
  const corrects = champ && !from && livePicks(g.live, team === 'us').includes(before)
  const actions = corrects ? g.live.actions.map((a) => (a.champ === before ? { ...a, champ } : a)) : g.live.actions
  return { ...g, [team]: lineup, live: { ...g.live, actions, fixed: { ...g.live.fixed, [team]: fixed } } }
}

/** Start logging a game's real draft. It replaces the planned picks and bans of that game. */
export const startLive = (g: PlannedGame, weFirst: boolean): PlannedGame => ({
  ...g,
  us: emptyLineup(),
  them: emptyLineup(),
  usBans: ['', '', '', '', ''],
  themBans: ['', '', '', '', ''],
  live: { weFirst, actions: [] },
})

export const hasPlan = (g: PlannedGame) => picksOf(g).length > 0 || [...g.usBans, ...g.themBans].some(Boolean)

/**
 * Log the next draft action: a pick re-solves that side's roles except those set by hand, a ban fills the next slot. A
 * champion typed into the plan before keeps its role or slot.
 */
export function applyLive(g: PlannedGame, champ: string, roles: Record<string, RoleCounts>): PlannedGame | string {
  const live = g.live
  if (!live) return 'live draft not started'
  if (live.actions.length >= DRAFT_STEPS) return 'draft is complete'
  const step = stepAt(live.actions.length, live.weFirst)
  if (step.type === 'pick') {
    const team = step.us ? 'us' : 'them'
    const lineup = assignRoles([...livePicks(live, step.us), champ], roles, live.fixed?.[team])
    if (!lineup) return `no role is left for ${champ}: clear a champion that was typed into the plan by hand`
    const role = ROLES.find((r) => lineup[r] === champ) as Role
    return { ...g, [team]: lineup, live: { ...live, actions: [...live.actions, { champ, target: role }] } }
  }
  const key = step.us ? 'usBans' : 'themBans'
  const slot = g[key].includes(champ) ? g[key].indexOf(champ) : g[key].findIndex((b) => !b)
  if (slot < 0) return 'all ban slots are already filled'
  return {
    ...g,
    [key]: g[key].map((b, i) => (i === slot ? champ : b)),
    live: { ...live, actions: [...live.actions, { champ, target: slot }] },
  }
}

/** Remove the last logged action: a ban clears its slot, a pick re-solves that side's roles without it. */
export function undoLive(g: PlannedGame, roles: Record<string, RoleCounts>): PlannedGame {
  const live = g.live
  if (!live?.actions.length) return g
  const last = live.actions[live.actions.length - 1]
  const step = stepAt(live.actions.length - 1, live.weFirst)
  const rest = { ...live, actions: live.actions.slice(0, -1) }
  if (typeof last.target === 'number') {
    const key = step.us ? 'usBans' : 'themBans'
    return { ...g, [key]: g[key].map((b, i) => (i === last.target && b === last.champ ? '' : b)), live: rest }
  }
  const team = step.us ? 'us' : 'them'
  const fixed = Object.fromEntries(Object.entries(live.fixed?.[team] ?? {}).filter(([, c]) => c !== last.champ)) as Partial<Lineup>
  if (live.fixed) rest.fixed = { ...live.fixed, [team]: fixed }
  return { ...g, [team]: assignRoles(livePicks(rest, step.us), roles, fixed) ?? g[team], live: rest }
}

export interface Option {
  champ: string
  score: number // only for the order
  rate: number // the expected rate shown next to the name
  why: string[] // the evidence, one short sentence each
}

const DENIAL_WEIGHT = 0.5 // our picks: what we play counts in full, what it takes from them counts half

const SMALLEST_SHARE = 0.01 // a player who adds less than this to a summed rate is not listed

/** "5 of 11 open": the record in the window. One open game is no record, so the data does not have it. */
export const openRecord = (b: { hits: number; open: number }) => (b.open ? `${b.hits} of ${b.open} open` : 'open once or never')

/** "Quid 24%: 5 of 11 open, league 22%": what one player adds to the rate, and what that rests on. */
export const evidence = (b: TeamPick['by'][number]) => `${b.player} ${pct(b.rate)}: ${openRecord(b)}, league\u00a0${pct(b.league)}`

/** Everybody a summed rate is made of, so that the shares add up to the number above them. */
export const contributors = (by: TeamPick['by']): string[] => by.filter((b, i) => !i || b.rate >= SMALLEST_SHARE).map(evidence)

/**
 * Options for the next draft action, each with the evidence behind it. They highlight; the coach decides.
 * Expected rates only, no win rates: win-loss records did not predict later games (see METHODOLOGY.md).
 * - their pick: what their open-role players take when it is open, ordered for this draft position;
 * - our ban: the same without the draft position, because a ban covers all their remaining picks;
 * - their ban: what they ban when it is not locked;
 * - our pick: the same rates for our open-role players, plus half of what it takes from the opponent later.
 */
export function suggest(
  step: Step,
  g: PlannedGame,
  gamesLeftAfter: number,
  taken: Set<string>,
  us: TeamWindow,
  them: TeamWindow,
  league: League,
  top = 8,
): Option[] {
  if (step.type === 'ban' && !step.us) {
    return banExpected(them.bans, league)
      .filter((e) => !taken.has(e.champ))
      .slice(0, top)
      .map((e) => ({ champ: e.champ, score: e.rate, rate: e.rate, why: [`banned ${e.hits} of ${e.open} times it was open, league\u00a0${pct(e.league)}`] }))
  }
  const theirs = teamPicks(them.players.filter((p) => !g.them[p.role]), league, taken, step.us ? undefined : step.seq)
  if (!step.us || step.type === 'ban') {
    return theirs.slice(0, top).map((r) => ({ champ: r.champ, score: r.weight, rate: r.rate, why: contributors(r.by) }))
  }
  const later = new Map(gamesLeftAfter > 0 ? teamPicks(them.players, league, taken).map((r) => [r.champ, r.rate]) : [])
  return teamPicks(us.players.filter((p) => !g.us[p.role]), league, taken)
    .map((r) => {
      const denies = later.get(r.champ) ?? 0
      const why = contributors(r.by)
      if (denies >= 0.05) why.push(`they would take it ${pct(denies)} later on`)
      return { champ: r.champ, score: r.rate + DENIAL_WEIGHT * denies, rate: r.rate, why }
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, top)
}
