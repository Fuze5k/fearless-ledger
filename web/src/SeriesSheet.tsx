import { Fragment, isValidElement, useEffect, useRef, useState, type ReactNode } from 'react'
import { examplePlan } from './example'
import { denialTable, pct, type PlannedGame } from './fearless'
import { lineEvidence, lineText, splitLines } from './lines'
import { banExpected, playerExpected, rolesNow } from './model'
import { loadPlan } from './planStore'
import { fitPaper } from './paper'
import { count, fmtDate, leagueText, record } from './shared'
import { ENOUGH, shiftHeadline } from './shiftText'
import { ROLES, type DataIndex, type League, type Line, type OutOf, type ShiftRow, type TeamWindow } from './types'
import { ChampIcon } from './ui'

// One printable page for the coach's desk: the opponent at a glance plus our series plan.

function Champs({ items }: { items: { champ: string; note: string }[] }) {
  return (
    <span className="sheet-champs">
      {items.map((c) => (
        <span key={c.champ}>
          <ChampIcon name={c.champ} size={18} /> {c.champ} <small>{c.note}</small>
        </span>
      ))}
    </span>
  )
}

/** The visible text of a line (fragments, <b> and plain values only). */
function plainText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number' || typeof node === 'bigint') return String(node)
  if (Array.isArray(node)) return node.map(plainText).join('')
  if (isValidElement<{ children?: ReactNode }>(node) && (typeof node.type === 'string' || node.type === Fragment))
    return plainText(node.props.children)
  throw new Error('A line contains something that cannot be copied as text')
}

const result = (g: PlannedGame) => (g.played ? (g.won === null ? ' ✓' : g.won ? ' W' : ' L') : '')

function planLine(g: PlannedGame, n: number): string {
  const ours = ROLES.filter((r) => g.us[r]).map((r) => `${r} ${g.us[r]}`)
  const theirs = ROLES.filter((r) => g.them[r]).map((r) => g.them[r])
  const parts = [
    g.side ? `${g.side} side` : '',
    ours.join(', '),
    theirs.length ? `their comp: ${theirs.join(', ')}` : '',
    g.note ? `note: ${g.note}` : '',
  ].filter(Boolean)
  return `G${n}${result(g)}: ${parts.length ? parts.join(' · ') : 'nothing planned'}`
}

/** The sheet as plain text for a team chat: header, shift, lines with their evidence, our plan. */
function sheetText(o: {
  title: string
  header: string
  shift: ReactNode
  league: string
  lines: Line[]
  format: number
  planTitle: string
  planned: { g: PlannedGame; n: number }[]
  madeUp: number[]
}): string {
  return [
    o.title,
    o.header,
    '',
    'Game 1 to game 5',
    o.shift ? plainText(o.shift) : 'Too few late games in this window.',
    '',
    `Where they differ from the league (${o.league})`,
    ...(o.lines.length ? o.lines.map((l) => `- ${plainText(lineText(l, 'opponent'))} (${lineEvidence(l)})`) : ['- nothing clear in this window']),
    '',
    `${o.planTitle} (Bo${o.format})`,
    ...o.planned.map(({ g, n }) => planLine(g, n) + (o.madeUp.includes(n - 1) ? ' (example)' : '')),
  ].join('\n')
}

const SHIFT_ROWS: { key: 'comfort' | 'meta' | 'fresh'; title: string }[] = [
  { key: 'comfort', title: "From the player's own top five" },
  { key: 'meta', title: 'From the top 25 of the meta' },
  { key: 'fresh', title: 'New for the player' },
]
const share = (v: OutOf | undefined) => (v && v[1] ? pct(v[0] / v[1]) : '-')

type CopyState = { kind: 'idle' } | { kind: 'copied' } | { kind: 'failed'; message: string }

interface Props {
  us: { id: string; name: string; w: TeamWindow }
  them: { id: string; name: string; w: TeamWindow }
  league: League
  index: DataIndex
  names: string[]
  windowLabel: string
}

export function SeriesSheet({ us, them, league, index, names, windowLabel }: Props) {
  const w = them.w
  const saved = loadPlan(`${us.id}:${them.id}`, names)
  const plan = saved ?? examplePlan(us.w, w, league, rolesNow(league, index.champions))
  const madeUp = plan.example ?? []
  const planTitle = madeUp.length ? 'Plan (games marked "example" are made up by the app)' : 'Our plan'
  const planned = plan.games
    .slice(0, plan.format)
    .map((g, i) => ({ g, n: i + 1 }))
    .filter(({ g }) => ROLES.some((r) => g.us[r] || g.them[r]) || g.note)
  const deny = denialTable(w.players, us.w.players, league, new Set()).slice(0, 8)
  const lines = splitLines(w.lines).shown
  const season = w.to.slice(0, 4)
  const curve = index.shift[season]
  const shift = shiftHeadline(w.shift, curve, them.name, season)
  const title = `${us.name} vs ${them.name}`
  const header =
    `${them.name}: ${w.series} series (${record(w.series_won, w.series_lost, w.series)}), ` +
    `${w.games} games, ${fmtDate(w.from)} to ${fmtDate(w.to)} (${windowLabel})`

  // Whatever the plan and the fonts of this computer, the paper is one page: fit it right before it is printed.
  const page = useRef<HTMLElement>(null)
  useEffect(() => {
    const fit = () => page.current && fitPaper(page.current)
    window.addEventListener('beforeprint', fit)
    return () => window.removeEventListener('beforeprint', fit)
  }, [])

  const [copy, setCopy] = useState<CopyState>({ kind: 'idle' })
  useEffect(() => {
    if (copy.kind !== 'copied') return
    const t = window.setTimeout(() => setCopy({ kind: 'idle' }), 2000)
    return () => window.clearTimeout(t)
  }, [copy])

  const copyAsText = async () => {
    try {
      // Absent outside a secure context (plain http on a non-localhost host).
      if (!navigator.clipboard) throw new Error('the clipboard is not available on this page (it needs https)')
      const text = sheetText({ title, header, shift, league: leagueText(league), lines, format: plan.format, planTitle, planned, madeUp })
      await navigator.clipboard.writeText(text)
      setCopy({ kind: 'copied' })
    } catch (e) {
      setCopy({ kind: 'failed', message: e instanceof Error ? e.message : String(e) })
    }
  }

  return (
    <div className="sheet">
      <div className="sheet-actions">
        <p className="hint">One A4 page for the desk. It uses the plan from the Series planner for this matchup.</p>
        <div className="sheet-buttons">
          {copy.kind === 'failed' && <span className="error" role="alert">Copy failed: {copy.message}</span>}
          <button onClick={copyAsText}>{copy.kind === 'copied' ? 'Copied' : 'Copy as text'}</button>
          <button onClick={() => window.print()}>Print / save as PDF</button>
        </div>
      </div>
      <article className="sheet-page" ref={page}>
        <header className="sheet-head">
          <h2>{title}</h2>
          <p>{header}</p>
        </header>

        <div className="sheet-cols">
          <section>
            <h3>Game 1 to game 5</h3>
            {shift && <p>{shift}</p>}
            <table className="sheet-table">
              <thead>
                <tr>
                  <th>Their picks (all teams in {season} in brackets)</th>
                  {['1', '2', '3', '4', '5'].map((n) => (
                    <th key={n}>
                      G{n} <small>{w.by_game_number[n] ? count(w.by_game_number[n].games, 'game') : 'too few'}</small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {SHIFT_ROWS.map((r) => (
                  <tr key={r.key}>
                    <td>{r.title}</td>
                    {['1', '2', '3', '4', '5'].map((n) => {
                      const mine: ShiftRow | undefined = w.shift[n]
                      return (
                        <td key={n}>
                          {(mine?.[r.key][1] ?? 0) >= ENOUGH ? <b>{share(mine[r.key])}</b> : <small>{share(mine?.[r.key])}</small>} <small>({share(curve[n]?.[r.key])})</small>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <section>
            <h3>Where they differ from the league</h3>
            <ul className="sheet-list">
              {lines.slice(0, 7).map((l) => (
                <li key={`${l.kind}${l.champ}${l.player}`}>
                  {lineText(l, 'opponent')} <small>({lineEvidence(l)})</small>
                </li>
              ))}
              {!lines.length && <li>Nothing clear in this window: prepare against the meta.</li>}
            </ul>
          </section>
        </div>

        <section>
          <h3>What each player most likely plays when it is open</h3>
          <table className="sheet-table">
            <tbody>
              {w.players.map((p) => (
                <tr key={p.id}>
                  <td className="role">{p.role}</td>
                  <td>{p.name}</td>
                  <td>
                    <Champs items={playerExpected(p, league).slice(0, 7).map((e) => ({ champ: e.champ, note: `${pct(e.rate)}, ${e.hits}/${e.open}` }))} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <div className="sheet-cols">
          <section>
            <h3>Likely bans</h3>
            <table className="sheet-table">
              <tbody>
                <tr>
                  <td>Theirs</td>
                  <td>
                    <Champs items={banExpected(w.bans, league).slice(0, 8).map((e) => ({ champ: e.champ, note: pct(e.rate) }))} />
                  </td>
                </tr>
                <tr>
                  <td>Against them</td>
                  <td>
                    <Champs items={banExpected(w.banned, league).slice(0, 8).map((e) => ({ champ: e.champ, note: pct(e.rate) }))} />
                  </td>
                </tr>
              </tbody>
            </table>
          </section>
          <section>
            <h3>Denial value at series start (our cost)</h3>
            <Champs items={deny.map((d) => ({ champ: d.champ, note: `${pct(d.denial)} (${pct(d.cost)})` }))} />
          </section>
        </div>

        <section>
          <h3>{planTitle}</h3>
          {!planned.length ? (
            <p className="empty">No plan saved for this matchup yet: fill it in the Series planner.</p>
          ) : (
            <table className="sheet-table plan">
              <thead>
                <tr>
                  <th>Game</th>
                  <th>Side</th>
                  {ROLES.map((r) => (
                    <th key={r}>{r}</th>
                  ))}
                  <th>Their comp</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {planned.map(({ g, n }) => (
                  <tr key={n}>
                    <td>
                      G{n}
                      {result(g)}
                      {madeUp.includes(n - 1) && <small> example</small>}
                    </td>
                    <td>{g.side ?? '-'}</td>
                    {ROLES.map((r) => (
                      <td key={r}>{g.us[r] ? <><ChampIcon name={g.us[r]} size={18} /> {g.us[r]}</> : ''}</td>
                    ))}
                    <td>
                      {ROLES.filter((r) => g.them[r]).map((r) => (
                        <ChampIcon key={r} name={g.them[r]} size={18} />
                      ))}
                    </td>
                    <td>
                      <small>{g.note}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <footer className="sheet-foot">
          Fearless Ledger · GRID esports data (hackathon license), aggregates only · League: {leagueText(league)} · In the table by game number, a team value that is not bold rests on fewer than {ENOUGH} picks (5 games) · Expected rates were
          checked on later series, see METHODOLOGY.md · Not endorsed by Riot Games.
        </footer>
      </article>
    </div>
  )
}
