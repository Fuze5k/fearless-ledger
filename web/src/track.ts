import type { Line } from './types.ts'

const VERDICT = { held: 'above the league', failed: 'not above the league', new: 'too few to judge' }

/** What happened in later series after this line had been called from the ones before. */
export function trackText(l: Line): string {
  if (!l.track) return 'too few games to judge'
  const [hits, open] = l.track
  return open ? `${hits} of ${open}, ${VERDICT[l.status]}` : 'first time it shows'
}
