import { createContext } from 'react'
import type { IconSet } from './ddragon'
import type { League, TeamWindow } from './types'

export const IconContext = createContext<IconSet | null>(null)

/** Days are UTC days, as in the data: everybody reads the same date, wherever they are. */
export const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '-'

/** "1 game", "3 games". */
export const count = (n: number, noun: string) => `${n} ${noun}${n === 1 || noun.endsWith('s') ? '' : 's'}`

/** What "League" means wherever the app says it: one stretch of games, all its leagues together. */
export const leagueText = (l: League) =>
  `the ${l.games} games from ${fmtDate(l.from)} to ${fmtDate(l.to)} (${Object.entries(l.names)
    .map(([name, n]) => `${name} ${n}`)
    .join(', ')})`

export const patchText = (w: TeamWindow) =>
  w.patches.length > 1 ? `patches ${w.patches[0]} to ${w.patches[w.patches.length - 1]}` : `patch ${w.patches[0] ?? 'unknown'}`

/** "9-5", or "9-5, 1 unresolved" when some records are tied or partial in the data. */
export const record = (won: number, lost: number, total: number) =>
  `${won}-${lost}${total > won + lost ? `, ${total - won - lost} unresolved` : ''}`
