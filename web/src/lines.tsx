import type { ReactNode } from 'react'
import { pct } from './fearless'
import { trackText } from './track'
import type { Line } from './types'

export type Subject = 'opponent' | 'self'

/** A tendency in plain words. It says what happens, never what to do about it. */
export function lineText(l: Line, subject: Subject): ReactNode {
  const champ = <b>{l.champ}</b>
  if (l.kind === 'player') return <>{l.player} ({l.role}) picks {champ}</>
  if (l.kind === 'ban') return subject === 'opponent' ? <>They ban {champ}</> : <>We ban {champ}</>
  return subject === 'opponent' ? <>Teams ban {champ} against them</> : <>Teams ban {champ} against us</>
}

export const lineWindow = (l: Line) => `${l.hits} of ${l.open} open games`

export const lineEvidence = (l: Line) =>
  `${lineWindow(l)}, league ${pct(l.league)}, expect ${pct(l.expected)}; after earlier calls: ${trackText(l)}`

/** Lines worth showing: those that failed on later series are kept apart. */
export const splitLines = (all: Line[]) => ({
  shown: all.filter((l) => l.status !== 'failed'),
  failed: all.filter((l) => l.status === 'failed'),
})
