import { applyLive, DRAFT_STEPS, emptyPlan, startLive, stepAt, suggest, takenIn, type SeriesPlan } from './fearless.ts'
import type { League, RoleCounts, TeamWindow } from './types.ts'

export const EXAMPLE_GAMES = 2

/**
 * A made-up start of a series, so the planner opens with something to look at: games 1 and 2 drafted by taking the
 * first option at every step. It is neither a prediction nor a recommendation, and the app says so next to it.
 */
export function examplePlan(us: TeamWindow, them: TeamWindow, league: League, roles: Record<string, RoleCounts>): SeriesPlan {
  const plan = emptyPlan()
  for (let i = 0; i < EXAMPLE_GAMES; i++) {
    const weFirst = i % 2 === 0
    plan.games[i] = { ...startLive(plan.games[i], weFirst), side: weFirst ? 'blue' : 'red' }
    for (let k = 0; k < DRAFT_STEPS; k++) {
      const [first] = suggest(stepAt(k, weFirst), plan.games[i], plan.format - i - 1, takenIn(plan, i), us, them, league)
      const next = first ? applyLive(plan.games[i], first.champ, roles) : 'no option left'
      if (typeof next === 'string') break // too little data for a full draft: keep what there is
      plan.games[i] = next
    }
  }
  plan.example = Array.from({ length: EXAMPLE_GAMES }, (_, i) => i)
  return plan
}
