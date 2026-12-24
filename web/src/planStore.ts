import { findChampion } from './champions.ts'
import { isEmptyGame, type Lineup, type PlannedGame, type SeriesPlan } from './fearless.ts'
import { ROLES } from './types.ts'

// Series plans live in the coach's browser only, one per (our team, opponent) pair.
export const STORE = 'fearless-ledger:plan:'

/**
 * A plan as it was stored, made safe to use. The first version saved names as they were typed and an empty plan at the
 * first look: official names only count here, and an empty plan nobody asked for is no plan.
 */
export function readPlan(raw: string, names: string[]): SeriesPlan | null {
  const plan = JSON.parse(raw) as SeriesPlan
  const name = (text: string) => (text && findChampion(text, names)) || ''
  const lineup = (l: Lineup) => Object.fromEntries(ROLES.map((r) => [r, name(l[r])])) as Lineup
  const games = plan.games.map((g): PlannedGame => ({ ...g, us: lineup(g.us), them: lineup(g.them), usBans: g.usBans.map(name), themBans: g.themBans.map(name) }))
  return games.every(isEmptyGame) && !plan.started ? null : { ...plan, games }
}

/** The saved plan, or null when the coach has not started one for this matchup. */
export function loadPlan(key: string, names: string[]): SeriesPlan | null {
  try {
    const raw = localStorage.getItem(STORE + key)
    if (raw) return readPlan(raw, names)
  } catch (e) {
    console.warn('saved plan unreadable, starting over:', e)
  }
  return null
}

export function savePlan(key: string, plan: SeriesPlan) {
  try {
    localStorage.setItem(STORE + key, JSON.stringify(plan))
  } catch (e) {
    console.warn('plan not saved (storage blocked):', e)
  }
}

export function dropPlan(key: string) {
  try {
    localStorage.removeItem(STORE + key)
  } catch (e) {
    console.warn('plan not removed (storage blocked):', e)
  }
}
