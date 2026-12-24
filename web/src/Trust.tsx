import { pct } from './fearless'
import type { Backtest, Rate } from './types'
import { Card } from './ui'

// What the backtest says about the numbers in this app, including what was taken out because it failed.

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

export function Trust({ b }: { b: Backtest }) {
  const next = b.drafts.next.check
  const cover = b.drafts.cover.check
  const calibration = b.drafts.calibration.check
  return (
    <Card
      className="trust"
      title="Does this hold on series it has not seen?"
      hint={`The ${b.check_year} series replayed with only what was known the day before, for teams with enough earlier series. The settings were chosen on ${b.check_year - 1} results.`}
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
              {(['pick', 'ban'] as const).map((k) => (
                <tr key={k}>
                  <td>
                    Next {k} <span className="evidence">{num(next[k].all.n)} {k}s</span>
                  </td>
                  <td>
                    <b>{pct(next[k].all.model[3])}</b>
                  </td>
                  <td>{pct(next[k].all.league[3])}</td>
                  <td>{pct(next[k].all.v1[3])}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint">Most of a draft is the current meta. What a team adds on top of it is worth about one point.</p>
          <table className="cover">
            <thead>
              <tr>
                <th>Ten names before the draft cover this much of their five picks</th>
                {['Game 1', 'Game 2', 'Game 3', 'Game 4-5'].map((g) => (
                  <th key={g}>{g}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ['model', 'Now, knowing what is gone'],
                  ['own', "The team's own picks at that game number"],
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
        </div>
        <div>
          <h4>Expected rates</h4>
          <table>
            <thead>
              <tr>
                <th>We said</th>
                <th>It happened</th>
                <th>Cases</th>
              </tr>
            </thead>
            <tbody>
              {calibration.slice(2).map((r) => (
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
        </div>
        <div>
          <h4>Lines that set a team apart</h4>
          <table>
            <thead>
              <tr>
                <th />
                <th>In the window</th>
                <th>League</th>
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
                <th>Claims of our first version, all later series</th>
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
