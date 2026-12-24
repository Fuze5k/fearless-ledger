import { useState } from 'react'
import { pct } from './fearless'
import { ENOUGH, GAME_NUMBERS, share } from './shiftText'
import type { OutOf, ShiftRow } from './types'

// The answer to "how does their draft shift from game 1 to game 5": a team's curve over the one of all teams.

type Metric = 'comfort' | 'meta' | 'fresh'

const METRICS: { key: Metric; title: string; sub: string }[] = [
  { key: 'comfort', title: 'Comfort picks', sub: "from the player's own five most-played champions" },
  { key: 'meta', title: 'Meta picks', sub: 'from the 25 champions picked most before the series' },
  { key: 'fresh', title: 'New for the player', sub: 'not played in their last 15 series' },
]

const W = 420
const H = 210
const PAD = { left: 38, right: 96, top: 14, bottom: 44 }
const x = (i: number) => PAD.left + 26 + (i * (W - PAD.left - 26 - PAD.right)) / 4
const y = (v: number) => PAD.top + (1 - v) * (H - PAD.top - PAD.bottom)

function Chart({ metric, shift, league, name }: { metric: Metric; shift: Record<string, ShiftRow>; league: Record<string, ShiftRow>; name: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const team = GAME_NUMBERS.map((n) => shift[n]?.[metric]).map((v) => ({ v: share(v), n: v?.[1] ?? 0, hits: v?.[0] ?? 0 }))
  const all = GAME_NUMBERS.map((n) => share(league[n]?.[metric]) ?? 0)
  const solid = team.map((p, i) => ({ ...p, i })).filter((p) => p.v !== null && p.n >= ENOUGH) as { v: number; n: number; i: number; hits: number }[]
  const path = (pts: { i: number; v: number }[]) => pts.map((p, k) => `${k ? 'L' : 'M'}${x(p.i)},${y(p.v)}`).join('')
  const end = solid[solid.length - 1]
  // End labels: keep the two names apart when the lines finish close together.
  const leagueY = y(all[4])
  const teamY = end ? y(end.v) : 0
  const teamLabelY = end && end.i === 4 && Math.abs(teamY - leagueY) < 16 ? (teamY <= leagueY ? leagueY - 16 : leagueY + 16) : teamY
  const h = hover === null ? null : { t: team[hover], l: all[hover] }
  return (
    <svg className="shift-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${name} by game number, this team against all teams`} onMouseLeave={() => setHover(null)}>
      {[0, 0.25, 0.5, 0.75, 1].map((v) => (
        <g key={v}>
          <line className="grid" x1={PAD.left} x2={x(4)} y1={y(v)} y2={y(v)} />
          {v % 0.5 === 0 && (
            <text className="tick" x={PAD.left - 8} y={y(v) + 4} textAnchor="end">
              {pct(v)}
            </text>
          )}
        </g>
      ))}
      <path className="league-line" d={path(all.map((v, i) => ({ i, v })))} />
      <text className="end-label" x={x(4) + 10} y={leagueY + 4}>
        all teams {pct(all[4])}
      </text>
      <path className="team-line" d={path(solid)} />
      {team.map((p, i) =>
        p.v === null ? null : (
          <circle key={i} className={`team-dot${p.n < ENOUGH ? ' thin' : ''}`} cx={x(i)} cy={y(p.v)} r={4.5} />
        ),
      )}
      {solid.map((p) =>
        p.i === 0 || p === end ? (
          <text key={p.i} className="value" x={p.i === 4 ? x(4) + 10 : x(p.i)} y={p.i === 4 ? teamLabelY + 4 : p.v < all[p.i] && p.v > 0.15 ? y(p.v) + 21 : y(p.v) - 11} textAnchor={p.i === 4 ? 'start' : 'middle'}>
            {pct(p.v)}
          </text>
        ) : null,
      )}
      {GAME_NUMBERS.map((n, i) => (
        <g key={n}>
          <text className="tick game" x={x(i)} y={H - 24} textAnchor="middle">
            Game {n}
          </text>
          <text className="tick" x={x(i)} y={H - 9} textAnchor="middle">
            {team[i].n ? `${team[i].hits}/${team[i].n}` : '-'}
          </text>
          <rect x={x(i) - 38} y={0} width={76} height={H} fill="transparent" onMouseEnter={() => setHover(i)} />
        </g>
      ))}
      {h && hover !== null && (
        <g className="tip" transform={`translate(${Math.min(x(hover) + 10, W - 168)},${PAD.top})`} pointerEvents="none">
          <rect width={160} height={44} rx={6} />
          <text x={10} y={18}>
            Team {h.t.v === null ? 'no games' : `${pct(h.t.v)}, ${h.t.hits} of ${h.t.n}`}
          </text>
          <text x={10} y={35}>
            All teams {pct(h.l)}
          </text>
        </g>
      )}
    </svg>
  )
}

export function ShiftCharts({ shift, league }: { shift: Record<string, ShiftRow>; league: Record<string, ShiftRow> }) {
  return (
    <div className="shift-charts">
      {METRICS.map((m) => (
        <figure key={m.key}>
          <figcaption>
            <b>{m.title}</b> <span>{m.sub}</span>
          </figcaption>
          <Chart metric={m.key} shift={shift} league={league} name={m.title} />
        </figure>
      ))}
    </div>
  )
}

/** The rest of what changes, as rows: too few cases per team for a chart. */
export function ShiftRows({ shift, league }: { shift: Record<string, ShiftRow>; league: Record<string, ShiftRow> }) {
  const rows: { title: string; key: 'meta_open' | 'ban_comfort' | 'early_support'; perGame: number; show: (v: OutOf) => string }[] = [
    { title: 'Top-25 meta champions not locked yet', key: 'meta_open', perGame: 1, show: (v) => (v[0] / v[1]).toFixed(v[0] === v[1] * 25 ? 0 : 1) },
    { title: "Late bans aimed at an enemy player's top five", key: 'ban_comfort', perGame: 2, show: (v) => pct(v[0] / v[1]) },
    { title: 'Support among the first three picks', key: 'early_support', perGame: 1, show: (v) => pct(v[0] / v[1]) },
  ]
  return (
    <table className="shift-rows">
      <thead>
        <tr>
          <th />
          {GAME_NUMBERS.map((n) => (
            <th key={n}>Game {n}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            <th scope="row">{r.title}</th>
            {GAME_NUMBERS.map((n) => {
              const mine = shift[n]?.[r.key]
              const all = league[n]?.[r.key]
              return (
                <td key={n}>
                  <b className={mine && mine[1] >= 5 * r.perGame ? '' : 'thin'}>{mine && mine[1] ? r.show(mine) : '-'}</b>{' '}
                  <span className="evidence">all teams {all && all[1] ? r.show(all) : '-'}</span>
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
