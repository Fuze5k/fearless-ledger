import { useState } from 'react'
import { findChampion, nameProblem } from './champions'
import { applyLive, DRAFT_STEPS, hasPlan, pct, startLive, stepAt, suggest, undoLive, type PlannedGame } from './fearless'
import type { League, RoleCounts, TeamWindow } from './types'
import { Card, ChampIcon } from './ui'

const PHASES = [
  { from: 0, count: 6, label: 'Bans' },
  { from: 6, count: 6, label: 'Picks' },
  { from: 12, count: 4, label: 'Bans' },
  { from: 16, count: 4, label: 'Picks' },
]

interface Props {
  game: PlannedGame
  n: number
  gamesLeftAfter: number
  taken: Set<string>
  refuse: (champ: string) => string | null // why the next action cannot be this champion
  us: { name: string; w: TeamWindow }
  them: { name: string; w: TeamWindow }
  league: League
  roles: Record<string, RoleCounts>
  names: string[]
  onChange: (g: PlannedGame) => void
}

export function LiveDraft({ game, n, gamesLeftAfter, taken, refuse, us, them, league, roles, names, onChange }: Props) {
  const [entry, setEntry] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const live = game.live

  const start = (weFirst: boolean) => {
    if (hasPlan(game) && !confirm(`Replace the planned picks and bans of game ${n} with the live draft?`)) return
    onChange(startLive(game, weFirst))
  }

  if (!live) {
    return (
      <section className="card live-start">
        <div>
          <h3>Live draft, game {n}</h3>
          <p className="hint">Log the real draft action by action. After each one you see what is likely next and why.</p>
        </div>
        <button className="primary" onClick={() => start(true)}>
          We have first pick
        </button>
        <button onClick={() => start(false)}>{them.name} has first pick</button>
      </section>
    )
  }

  const done = live.actions.length >= DRAFT_STEPS
  const step = done ? null : stepAt(live.actions.length, live.weFirst)
  const options = step ? suggest(step, game, gamesLeftAfter, taken, us.w, them.w, league) : []

  const log = (champ: string) => {
    const name = findChampion(champ, names)
    setNote(null)
    if (!name) return setError(champ.trim() ? nameProblem(champ.trim(), names) : 'type a champion name first')
    const problem = refuse(name)
    if (problem) return setError(problem)
    const next = applyLive(game, name, roles)
    if (typeof next === 'string') return setError(next)
    setError(null)
    setEntry('')
    if (!roles[name]) setNote(`${name}: no games in this data, so there are no numbers for it${step?.type === 'pick' && !taken.has(name) ? ' and its role is a guess. Set the role in the plan below, it will stay' : ''}.`)
    onChange(next)
  }

  const who = (ours: boolean) => (ours ? 'Our' : 'Their')
  const title = step ? `${who(step.us)} ${step.type}, action ${step.seq} of ${DRAFT_STEPS}` : 'Draft complete'
  const hint = !step
    ? 'Set the result below when the game ends, then move to the next game.'
    : step.type === 'ban' && !step.us
      ? `What ${them.name} is likely to ban. Percent = how often to expect the ban.`
      : step.type === 'ban'
        ? `What ${them.name} would play if it stays open. Percent = how often to expect the pick.`
        : step.us
          ? `What our open-role players play${gamesLeftAfter ? ', moved up when it also takes something from them for later games' : ''}. Percent = how often we pick it when it is open.`
          : `What ${them.name} is likely to pick here. Percent = how often to expect the pick when it is open. The order also counts which roles usually go now.`

  return (
    <Card
      title={`Live draft, game ${n}`}
      hint={`${live.weFirst ? 'We have' : `${them.name} has`} first pick. The options show what is likely, the coach decides. No win rates: they did not predict later games.`}
      className="live"
    >
      <div className="draft-strip">
        {PHASES.map(({ from, count, label }) => (
          <div key={from} className="phase" style={{ flex: `${count} 1 ${(count - 1) * 5}px` }}>
            <h5>{label}</h5>
            <ol style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
              {Array.from({ length: count }, (_, k) => {
                const i = from + k
                const s = stepAt(i, live.weFirst)
                const a = live.actions[i]
                return (
                  <li key={i} className={`${s.us ? 'us' : 'them'}${i === live.actions.length ? ' next' : ''}`} title={`${s.seq}. ${who(s.us)} ${s.type}${a ? `: ${a.champ}` : ''}`}>
                    {a && <ChampIcon name={a.champ} size={30} dim={s.type === 'ban'} />}
                  </li>
                )
              })}
            </ol>
          </div>
        ))}
      </div>
      <div className="strip-key">
        <span>
          <i className="k-us" /> {us.name}
        </span>
        <span>
          <i className="k-them" /> {them.name}
        </span>
      </div>
      <div className="live-next">
        <div className="live-head">
          <div>
            <h4>{title}</h4>
            <p className="hint">{hint}</p>
          </div>
          {step && (
            <form
              className="live-entry"
              onSubmit={(e) => {
                e.preventDefault()
                log(entry)
              }}
            >
              <input list="champion-names" value={entry} placeholder={`type another ${step.type}`} onChange={(e) => setEntry(e.target.value)} aria-label="Champion for the next draft action" />
              <button type="submit">Log</button>
            </form>
          )}
          <div className="live-tools">
            <button className="ghost" disabled={!live.actions.length} onClick={() => {
              setError(null)
              setNote(null)
              onChange(undoLive(game, roles))
            }}>
              Undo
            </button>
            <button className="ghost" onClick={() => onChange({ ...game, live: undefined })} title="Stop logging; the lineup and bans stay">
              Close
            </button>
          </div>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {note && <p className="hint">{note}</p>}
        {options.length > 0 && (
          <ul className="options">
            {options.map((o) => (
              <li key={o.champ}>
                <button className="option" onClick={() => log(o.champ)} title={`Log ${o.champ}`}>
                  <ChampIcon name={o.champ} size={40} />
                  <span className="opt-body">
                    <span className="opt-head">
                      <span className="opt-name">{o.champ}</span>
                      <b>{pct(o.rate)}</b>
                    </span>
                    {o.why.map((why) => (
                      <span className="opt-why" key={why}>
                        {why}
                      </span>
                    ))}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {step && !options.length && <p className="empty">no data-backed options left for this action</p>}
      </div>
    </Card>
  )
}
