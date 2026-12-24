import { useEffect, useMemo, useState } from 'react'
import { examplePlan, EXAMPLE_GAMES } from './example'
import {
  conflicts,
  denialTable,
  emptyPlan,
  evidence,
  lockedBefore,
  pct,
  remainingPools,
  takenIn,
  type Lineup,
  type PlannedGame,
  type SeriesPlan,
} from './fearless'
import { LiveDraft } from './LiveDraft'
import { banExpected, rolesNow, teamPicks } from './model'
import { dropPlan, loadPlan, savePlan } from './planStore'
import { ROLES, type League, type RoleCounts, type TeamWindow } from './types'
import { Card, ChampIcon, ExpectedList } from './ui'

function ChampInput({
  value,
  onChange,
  champions,
  bad,
  placeholder,
}: {
  value: string
  onChange: (v: string) => void
  champions: Set<string>
  bad?: string
  placeholder: string
}) {
  const unknown = value !== '' && !champions.has(value)
  return (
    <span className={`champ-input${bad ? ' bad' : ''}${unknown ? ' unknown' : ''}`} title={bad ?? (unknown ? 'not a champion name' : '')}>
      {value && champions.has(value) ? <ChampIcon name={value} size={22} /> : <span className="slot-dot" />}
      <input list="champion-names" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </span>
  )
}

interface Props {
  planKey: string
  us: { name: string; w: TeamWindow }
  them: { name: string; w: TeamWindow }
  league: League
  champions: Record<string, RoleCounts>
}

export function Planner({ planKey, us, them, league, champions }: Props) {
  const roles = useMemo(() => rolesNow(league, champions), [league, champions])
  // Without a saved plan the planner opens on a made-up example. It becomes the coach's plan at the first change.
  // The parent remounts this component per planKey (key={planKey}), so the initial load is the only load.
  const [saved, setSaved] = useState<SeriesPlan | null>(() => loadPlan(planKey))
  const example = useMemo(() => examplePlan(us.w, them.w, league, roles), [us.w, them.w, league, roles])
  const plan = saved ?? example
  const madeUp = plan.example ?? []
  const [active, setActive] = useState(() => (saved ? 0 : EXAMPLE_GAMES))
  const champSet = useMemo(() => new Set(Object.keys(champions)), [champions])

  useEffect(() => {
    if (saved) savePlan(planKey, saved)
  }, [planKey, saved])

  const setPlan = (fn: (p: SeriesPlan) => SeriesPlan) => setSaved((p) => fn(p ?? example))
  const games = plan.games.slice(0, plan.format)
  const game = plan.games[active]
  const locked = lockedBefore(plan, active)
  const bad = conflicts(plan, active)
  const unavailable = takenIn(plan, active)

  const update = (fn: (g: PlannedGame) => PlannedGame) =>
    setPlan((p) => ({ ...p, games: p.games.map((g, i) => (i === active ? fn(g) : g)), example: p.example?.filter((i) => i !== active) }))
  const setPick = (team: 'us' | 'them', role: keyof Lineup, v: string) =>
    update((g) => ({ ...g, [team]: { ...g[team], [role]: v } }))
  const setBan = (team: 'usBans' | 'themBans', i: number, v: string) =>
    update((g) => ({ ...g, [team]: g[team].map((b, k) => (k === i ? v : b)) }))

  const n = active + 1
  const remaining = plan.format - n
  const openPlayers = them.w.players.filter((p) => !game.them[p.role])
  const likelyPicks = teamPicks(openPlayers, league, unavailable).slice(0, 10)
  const likelyBans = banExpected(them.w.bans, league).filter((e) => !unavailable.has(e.champ)).slice(0, 10)
  const denial = denialTable(them.w.players, us.w.players, league, unavailable).slice(0, 8)
  const theirLeft = remainingPools(them.w.players, new Set(locked.keys()))
  const ourLeft = remainingPools(us.w.players, new Set(locked.keys()))

  return (
    <div className="planner">
      <datalist id="champion-names">
        {Object.keys(champions).map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      <div className="planner-bar">
        <select
          aria-label="Series format"
          value={plan.format}
          onChange={(e) => {
            const format = Number(e.target.value) as 3 | 5
            setPlan((p) => ({ ...p, format }))
            setActive((a) => Math.min(a, format - 1))
          }}
        >
          <option value={3}>Bo3</option>
          <option value={5}>Bo5</option>
        </select>
        <div className="game-tabs" role="tablist">
          {games.map((g, i) => {
            const c = conflicts(plan, i).size
            return (
              <button key={i} role="tab" aria-selected={i === active} className={i === active ? 'on' : ''} onClick={() => setActive(i)}>
                Game {i + 1}
                {madeUp.includes(i) && <span className="tag example">example</span>}
                {g.played && <span className="tag">{g.won === null ? 'played' : g.won ? 'W' : 'L'}</span>}
                {c > 0 && <span className="tag bad">{c} conflict{c > 1 ? 's' : ''}</span>}
              </button>
            )
          })}
        </div>
        {saved && (
          <button
            className="ghost"
            onClick={() => {
              if (!confirm('Delete your plan for this matchup and go back to the example?')) return
              dropPlan(planKey)
              setSaved(null)
              setActive(EXAMPLE_GAMES)
            }}
          >
            Reset to example
          </button>
        )}
      </div>

      {madeUp.length > 0 && (
        <div className="example-note" role="note">
          <span className="example-tag">Example</span>
          <p>
            {madeUp.length > 1 ? 'Games 1 and 2 are' : `Game ${madeUp[0] + 1} is`} made up: the app took the first option at every step, so you can see a series in progress. Not a
            forecast and not advice.
          </p>
          <button
            onClick={() => {
              setSaved(emptyPlan())
              setActive(0)
            }}
          >
            Start with an empty plan
          </button>
        </div>
      )}

      <LiveDraft
        key={active}
        game={game}
        n={n}
        gamesLeftAfter={remaining}
        taken={unavailable}
        us={us}
        them={them}
        league={league}
        roles={roles}
        onChange={(g) => update(() => g)}
      />

      <Card
        title={locked.size ? `Gone before game ${n}: ${locked.size} champions` : `Nothing is locked before game ${n}`}
        hint={locked.size ? 'Picked by either team in an earlier game, so out for both for the rest of the series.' : 'Every pick of this game will be out for both teams in the games after it.'}
      >
        {locked.size > 0 && (
          <div className="locked">
            {Array.from({ length: active }, (_, i) => (
              <div key={i}>
                <h5>Game {i + 1}</h5>
                {[...locked.entries()]
                  .filter(([, from]) => from === i + 1)
                  .map(([c]) => (
                    <ChampIcon key={c} name={c} size={34} dim />
                  ))}
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="planner-main">
        <Card title={`Game ${n} plan`} hint="Type a champion. Picks lock for the rest of the series, bans do not.">
          <div className="game-meta">
            <label>
              Our side{' '}
              <select value={game.side ?? ''} onChange={(e) => update((g) => ({ ...g, side: (e.target.value || null) as PlannedGame['side'] }))}>
                <option value="">not set</option>
                <option value="blue">blue</option>
                <option value="red">red</option>
              </select>
            </label>
            <label>
              <input type="checkbox" checked={game.played} onChange={(e) => update((g) => ({ ...g, played: e.target.checked }))} /> played
            </label>
            {game.played && (
              <label>
                Result{' '}
                <select
                  value={game.won === null ? '' : game.won ? 'w' : 'l'}
                  onChange={(e) => update((g) => ({ ...g, won: e.target.value === '' ? null : e.target.value === 'w' }))}
                >
                  <option value="">-</option>
                  <option value="w">won</option>
                  <option value="l">lost</option>
                </select>
              </label>
            )}
          </div>
          <div className="lineups">
            {(['us', 'them'] as const).map((team) => (
              <div key={team}>
                <h4>{team === 'us' ? us.name : them.name}</h4>
                {ROLES.map((r) => (
                  <div className="role-row" key={r}>
                    <span className="role">{r}</span>
                    <ChampInput value={game[team][r]} onChange={(v) => setPick(team, r, v)} champions={champSet} bad={bad.get(game[team][r])?.reason} placeholder="pick" />
                  </div>
                ))}
                <h5>Bans</h5>
                <div className="bans">
                  {game[team === 'us' ? 'usBans' : 'themBans'].map((b, i) => (
                    <ChampInput
                      key={i}
                      value={b}
                      onChange={(v) => setBan(team === 'us' ? 'usBans' : 'themBans', i, v)}
                      champions={champSet}
                      bad={bad.get(`ban:${b}`)?.reason}
                      placeholder="ban"
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
          {bad.size > 0 && (
            <ul className="conflicts">
              {[...bad.values()].map((c) => (
                <li key={c.champ + c.reason}>
                  <b>{c.champ}</b>: {c.reason}
                </li>
              ))}
            </ul>
          )}
          <textarea placeholder="Notes for this game" value={game.note} onChange={(e) => update((g) => ({ ...g, note: e.target.value }))} />
        </Card>

        <Card
          title={`${them.name} in game ${n}`}
          hint={locked.size ? `What they most likely turn to with these ${locked.size} champions gone.` : 'What they most likely turn to.'}
        >
          <div className="two-col tight">
            <div>
              <h5>Picks</h5>
              {!openPlayers.length && <p className="empty">all five roles are filled</p>}
              <ExpectedList who={them.name} rows={likelyPicks.map((r) => ({ ...r.by[0], rate: r.rate, note: `${r.by[0].player}` }))} />
            </div>
            <div>
              <h5>Bans</h5>
              <ExpectedList who="banned" rows={likelyBans} />
            </div>
          </div>
        </Card>
      </div>

      <Card
        title="Denial value"
        hint={
          remaining
            ? `Any pick is gone for both teams for the ${remaining} game${remaining === 1 ? '' : 's'} after this one. Denial: how often they would play it when open. Cost: how often we would.`
            : 'Last game: a pick no longer takes anything from later games. The table shows who plays what is still open.'
        }
      >
        <table className="denial">
          <thead>
            <tr>
              <th>Champion</th>
              <th>Denial</th>
              <th>Who would play it</th>
              <th>Our cost</th>
              <th>Our players on it</th>
            </tr>
          </thead>
          <tbody>
            {denial.map((d) => (
              <tr key={d.champ}>
                <td>
                  <ChampIcon name={d.champ} size={28} /> {d.champ}
                </td>
                <td>
                  <span className="bar" style={{ width: `${Math.min(100, d.denial * 120)}px` }} /> <b>{pct(d.denial)}</b>
                </td>
                <td className="small">{evidence(d.theirs[0])}</td>
                <td>{pct(d.cost)}</td>
                <td className="small">{d.ours[0] ? evidence(d.ours[0]) : '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <div className="two-col">
        {[
          { key: 'them', title: `${them.name}: what is left`, rows: theirLeft },
          { key: 'us', title: `${us.name}: what is left`, rows: ourLeft },
        ].map((side) => (
          <Card key={side.key} title={side.title} hint="Champions each player used in the window and still has, with games played. Gone: share of their games on locked champions.">
            <div className="left-pools">
              {side.rows.map((r) => (
                <div key={r.player.id} className="left-row">
                  <span className="role">{r.player.role}</span>
                  <span className="pname">{r.player.name}</span>
                  <span className={`locked-share${r.lockedShare >= 0.5 ? ' hot' : ''}`} title="share of this player's games on locked champions">
                    {pct(r.lockedShare)} gone
                  </span>
                  <span className="left-champs">
                    {r.left.map((c) => (
                      <span key={c.champ} title={`${c.champ}: ${c.k} of ${c.open} open games`}>
                        <ChampIcon name={c.champ} size={28} />
                        <small>{c.k}</small>
                      </span>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </div>
  )
}
