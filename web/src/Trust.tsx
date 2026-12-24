import { pct } from './fearless'
import type { Backtest, ListKind, Rate } from './types'
import { Card } from './ui'

// What the backtest says about the numbers in this app, including what was taken out because it failed.

const LISTS: { kind: ListKind; text: string }[] = [
  { kind: 'pick', text: 'Their pick' },
  { kind: 'ban', text: 'Their ban' },
  { kind: 'our pick', text: 'Our pick' },
  { kind: 'our ban', text: 'Our ban' },
]

const LINES: { kind: 'ban' | 'banned' | 'player'; text: string }[] = [
  { kind: 'ban', text: 'What a team bans' },
  { kind: 'banned', text: 'What is banned against a team' },
  { kind: 'player', text: "A player's own champions" },
]

const DROPPED: { key: string; text: string; unit: string }[] = [
  { key: 'take away', text: '"Take X away, they win with it"', unit: 'won' },
  { key: 'draft this', text: '"Draft X, they lose to it"', unit: 'won' },
  { key: 'early', text: '"Spends X in game 1"', unit: 'did' },
  { key: 'late', text: '"Saves X for game 3+"', unit: 'did' },
  { key: 'first pick', text: '"Takes X with first pick"', unit: 'did' },
]

const base = (r: Rate) => r.expected ?? r.league ?? 0
const num = (n: number) => n.toLocaleString('en-US')
const FEW = 30 // cases: a rate from fewer is noise

function Said({ rows, what }: { rows: Rate[]; what: string }) {
  return (
    <table>
      <thead>
        <tr>
          <th>{what}: we said</th>
          <th>It happened</th>
          <th>Cases</th>
        </tr>
      </thead>
      <tbody>
        {rows
          .slice(2)
          .filter((r) => r.n >= FEW)
          .map((r) => (
            <tr key={r.expected}>
              <td>{pct(r.expected ?? 0)}</td>
              <td>
                <b>{pct(r.rate)}</b>
              </td>
              <td className="evidence">{num(r.n)}</td>
            </tr>
          ))}
      </tbody>
    </table>
  )
}

export function Trust({ b }: { b: Backtest }) {
  const next = b.drafts.next.check
  const cover = b.drafts.cover.check
  const app = (k: 'pick' | 'ban') => pct(next[k].all.as_app?.[3] ?? 0)
  return (
    <Card
      className="trust"
      title="Does this hold on series it has not seen?"
      hint={`The ${b.check_year} series replayed with only what was known the day before, for teams with enough earlier series. The settings were chosen on ${b.check_year - 1} results. It is a check, not a blind trial: ${b.check_year} results were seen while building.`}
    >
      <div className="trust-grid">
        <div>
          <h4>Live draft options</h4>
          <table>
            <thead>
              <tr>
                <th>The real action was among the 8 options</th>
                <th>Now</th>
                <th>League only</th>
                <th>Our first version</th>
              </tr>
            </thead>
            <tbody>
              {LISTS.map(({ kind, text }) => {
                const r = next[kind].all
                return (
                  <tr key={kind}>
                    <td>
                      {text} <span className="evidence">{num(r.n)} cases</span>
                    </td>
                    <td>
                      <b>{pct(r.model[3])}</b>
                    </td>
                    <td>{pct(r.league[3])}</td>
                    <td>{r.v1 ? pct(r.v1[3]) : '-'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p className="hint">
            Most of a draft is the current meta. What a team adds on top is worth two points at most. This page knows the league and the lineup only up to the opponent's last series;
            measured that way their picks come to {app('pick')} and their bans to {app('ban')}.
          </p>
          <table className="cover">
            <thead>
              <tr>
                <th>Names listed before the draft cover this much of their five picks</th>
                {['Game 1', 'Game 2', 'Game 3', 'Game 4-5'].map((g) => (
                  <th key={g}>{g}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ['model', 'Ten names, now'],
                  ['league', 'Ten names, league only'],
                  ['played', 'Their ten most played, still open'],
                  ['own', 'Their own picks at that game number'],
                ] as const
              ).map(([k, text]) => (
                <tr key={k}>
                  <td>{text}</td>
                  {['1', '2', '3', '4'].map((g) => (
                    <td key={g}>{k === 'model' ? <b>{pct(cover[g][k].rate)}</b> : pct(cover[g][k].rate)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint">
            Late in a series any list that leaves out the locked champions does about as well. A team's own picks at game 4 or 5 are only {cover['4'].own.names} names on average.
          </p>
        </div>
        <div>
          <h4>Expected rates</h4>
          <div className="two-col tight">
            <Said rows={b.drafts.calibration.check} what="Picks" />
            <Said rows={b.drafts.calibration_bans.check} what="Bans" />
          </div>
        </div>
        <div>
          <h4>Lines that set a team apart</h4>
          <table>
            <thead>
              <tr>
                <th />
                <th>In the window</th>
                <th>League</th>
                <th>We said</th>
                <th>Next series</th>
              </tr>
            </thead>
            <tbody>
              {LINES.map(({ kind, text }) => {
                const r = b.lines.kinds.check[kind]
                return (
                  <tr key={kind}>
                    <td>
                      {text} <span className="evidence">{num(r.n)} cases</span>
                    </td>
                    <td>{pct(r.window ?? 0)}</td>
                    <td>{pct(r.league ?? 0)}</td>
                    <td>{pct(r.expected ?? 0)}</td>
                    <td>
                      <b>{pct(r.rate)}</b>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p className="hint">Real, but far weaker than the window makes them look. That is why each line shows what to expect next.</p>
        </div>
        <div>
          <h4>Taken out: it did not hold</h4>
          <table>
            <thead>
              <tr>
                <th>Claims of our first version, all later series of both years</th>
                <th>Then</th>
                <th>Without the claim</th>
              </tr>
            </thead>
            <tbody>
              {DROPPED.map(({ key, text, unit }) => {
                const r = b.dropped[key]?.all
                return r ? (
                  <tr key={key}>
                    <td>
                      {text} <span className="evidence">{num(r.n)} cases</span>
                    </td>
                    <td>
                      <b>{pct(r.rate)}</b> {unit}
                    </td>
                    <td>{pct(base(r))}</td>
                  </tr>
                ) : null
              })}
            </tbody>
          </table>
        </div>
      </div>
    </Card>
  )
}
