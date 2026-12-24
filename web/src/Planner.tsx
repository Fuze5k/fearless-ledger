import { useEffect, useMemo, useState } from 'react'
import { ChampInput } from './ChampInput'
import { examplePlan, EXAMPLE_GAMES } from './example'
import {
  clearExample,
  conflicts,
  contributors,
  denialTable,
  lockedBefore,
  logProblem,
  ownGames,
  pct,
  placePick,
  remainingPools,
  takenIn,
  type PlannedGame,
  type SeriesPlan,
} from './fearless'
import { LiveDraft } from './LiveDraft'
import { banExpected, rolesNow, teamPicks } from './model'
import { dropPlan, loadPlan, savePlan } from './planStore'
import { single, summed } from './rows'
import { leagueText } from './shared'
import { ROLES, type League, type RoleCounts, type TeamWindow } from './types'
import { Card, ChampIcon, ExpectedList } from './ui'

interface Props {
  planKey: string
  us: { name: string; w: TeamWindow }
  them: { name: string; w: TeamWindow }
  league: League
  champions: Record<string, RoleCounts>
  names: string[]
}

const signed = (x: number) => (Math.round(x * 100) > 0 ? `+${pct(x)}` : pct(x).replace('-', '\u2212'))

export function Planner({ planKey, us, them, league, champions, names }: Props) {
  const roles = useMemo(() => rolesNow(league, champions), [league, champions])
  // Without a saved plan the planner opens on a made-up example. It becomes the coach's plan at the first change.
  // The parent remounts this component per planKey (key={planKey}), so the initial load is the only load.
  const [saved, setSaved] = useState<SeriesPlan | null>(() => loadPlan(planKey, names))
  const example = useMemo(() => examplePlan(us.w, them.w, league, roles), [us.w, them.w, league, roles])
  const plan = saved ?? example
  const madeUp = plan.example ?? []
  const own = ownGames(plan)
  const [active, setActive] = useState(() => (saved ? 0 : EXAMPLE_GAMES))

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
        {names.map((c) => (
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
            forecast and not advice.{own.length > 0 && ` Your own game${own.length > 1 ? 's' : ''} ${own.map((i) => i + 1).join(', ')} will stay.`}
          </p>
          <button
            onClick={() => {
              setPlan(clearExample)
              if (!own.includes(active)) setActive(own[0] ?? 0)
            }}
          >
            {own.length ? 'Clear the example' : 'Start with an empty plan'}
          </button>
        </div>
      )}

      <LiveDraft
        key={active}
        game={game}
        n={n}
        gamesLeftAfter={remaining}
        taken={unavailable}
        refuse={(champ) => logProblem(plan, active, champ)}
        us={us}
        them={them}
        league={league}
        roles={roles}
        names={names}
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
        <Card title={`Game ${n} plan`} hint="Type a champion, or type one of these into another role to move it. Picks lock for the rest of the series, bans do not.">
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
                    <ChampInput
                      key={active}
                      value={game[team][r]}
                      onChange={(v) => update((g) => placePick(g, team, r, v))}
                      names={names}
                      bad={bad.get(game[team][r])?.reason}
                      placeholder="pick"
                      label={`${team === 'us' ? us.name : them.name} ${r}`}
                    />
                  </div>
                ))}
                <h5>Bans</h5>
                <div className="bans">
                  {game[team === 'us' ? 'usBans' : 'themBans'].map((b, i) => (
                    <ChampInput
                      key={`${active}-${i}`}
                      value={b}
                      onChange={(v) => setBan(team === 'us' ? 'usBans' : 'themBans', i, v)}
                      names={names}
                      bad={bad.get(`ban:${b}`)?.reason}
                      placeholder="ban"
                      label={`${team === 'us' ? us.name : them.name} ban ${i + 1}`}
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
          hint={`${locked.size ? `What they most likely turn to with these ${locked.size} champions gone.` : 'What they most likely turn to.'} A rate is the sum over the players under it. League: ${leagueText(league)}.`}
        >
          <div className="two-col tight">
            <div>
              <h5>Picks</h5>
              {!openPlayers.length && <p className="empty">all five roles are filled</p>}
              <ExpectedList rows={summed(likelyPicks)} />
            </div>
            <div>
              <h5>Bans</h5>
              <ExpectedList rows={single(likelyBans)} />
            </div>
          </div>
        </Card>
      </div>

      <Card
        title="Denial value"
        hint={
          remaining
            ? `Any pick is gone for both teams for the ${remaining} game${remaining === 1 ? '' : 's'} after this one. Denial: how often they would play it when open. Cost: how often we would. Net: denial minus cost, a plain difference and not a tested advice.`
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
              <th>Net</th>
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
                <td className="small">
                  <Lines rows={contributors(d.theirs)} />
                </td>
                <td>{pct(d.cost)}</td>
                <td className="small">{d.ours.length ? <Lines rows={contributors(d.ours)} /> : '-'}</td>
                <td>{signed(d.net)}</td>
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

const Lines = ({ rows }: { rows: string[] }) => rows.map((r) => <div key={r}>{r}</div>)
