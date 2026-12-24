import type { SeriesPlan } from './fearless'

// Series plans live in the coach's browser only, one per (our team, opponent) pair.
export const STORE = 'fearless-ledger:plan:'

/** The saved plan, or null when the coach has not started one for this matchup. */
export function loadPlan(key: string): SeriesPlan | null {
  try {
    const raw = localStorage.getItem(STORE + key)
    if (raw) return JSON.parse(raw) as SeriesPlan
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
