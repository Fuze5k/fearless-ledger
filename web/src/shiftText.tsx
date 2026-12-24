import type { ReactNode } from 'react'
import { pct } from './fearless'
import type { OutOf, ShiftRow } from './types'

// The answer to "how does their draft shift from game 1 to game 5" in words; the charts are in shift.tsx.

export const GAME_NUMBERS = ['1', '2', '3', '4', '5']
export const ENOUGH = 25 // picks (five games): fewer than this is drawn faint and never put into words

export const share = (v: OutOf | undefined) => (v && v[1] ? v[0] / v[1] : null)

/** One sentence per fact, with its sample, or null when the window is too thin. The comparison is every team's season. */
export function shiftHeadline(shift: Record<string, ShiftRow>, all: Record<string, ShiftRow>, name: string, season: string): ReactNode {
  const first = shift['1']?.comfort
  const last = ['5', '4', '3'].find((n) => (shift[n]?.comfort[1] ?? 0) >= ENOUGH)
  if (!first || first[1] < ENOUGH || !last) return null
  const late = shift[last].comfort
  return (
    <>
      In game 1, <b>{pct(first[0] / first[1])}</b> of {name}{name.endsWith('s') ? "'" : "'s"} picks come from the player's own top five. In game {last} it is{' '}
      <b>{pct(late[0] / late[1])}</b> ({late[0]} of {late[1]}). All teams in {season}: {pct(share(all['1'].comfort) ?? 0)}, then {pct(share(all[last].comfort) ?? 0)}.
    </>
  )
}
