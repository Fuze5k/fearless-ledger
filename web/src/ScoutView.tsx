import { pct } from './fearless'
import { lineText, lineWindow, splitLines, trackText, type Subject } from './lines'
import { banExpected, playerExpected } from './model'
import { fmtDate, record } from './shared'
import { ShiftCharts, ShiftRows } from './shift'
import { GAME_NUMBERS, shiftHeadline } from './shiftText'
import { Trust } from './Trust'
import type { Backtest, Counted, DataIndex, League, Line, PlayerPool, TeamWindow } from './types'
import { Card, ChampCount, ChampIcon, ExpectedList } from './ui'

const REPEATS = 2 // a champion seen once at a game number says nothing about the next series

function Repeats({ items, of }: { items: Counted; of: number }) {
  const rows = items.filter(([, k]) => k >= REPEATS).slice(0, 4)
  if (!rows.length) return <p className="empty">nothing twice</p>
  return (
    <ul className="count-list">
      {rows.map(([c, k]) => (
        <li key={c}>
          <ChampCount name={c} count={k} of={of} />
        </li>
      ))}
    </ul>
  )
}

/** League rate, what the window shows and what to expect next, on one 0-100% track. */
function LineTrack({ l }: { l: Line }) {
  const seen = l.hits / l.open
  return (
    <span className="line-track" role="img" aria-label={`league ${pct(l.league)}, expected ${pct(l.expected)}, in this window ${pct(seen)}`}>
      <span className="lt-span" style={{ left: pct(l.league), width: pct(Math.max(0, seen - l.league)) }} />
      <span className="lt-league" style={{ left: pct(l.league) }} />
      <span className="lt-seen" style={{ left: pct(seen) }} />
      <span className="lt-expected" style={{ left: pct(l.expected) }} />
    </span>
  )
}

function Lines({ rows, subject }: { rows: Line[]; subject: Subject }) {
  return (
    <table className="lines">
      <thead>
        <tr>
          <th>What sets {subject === 'self' ? 'us' : 'them'} apart</th>
          <th>In this window</th>
          <th>League now</th>
          <th>
            <span className="legend">
              <i className="k-league" /> league <i className="k-expected" /> expect <i className="k-seen" /> window
            </span>
          </th>
          <th>Expect next</th>
          <th>After earlier calls</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((l) => (
          <tr key={`${l.kind}${l.champ}${l.player}`}>
            <td className="line-text">
              <ChampIcon name={l.champ} size={30} /> <span>{lineText(l, subject)}</span>
            </td>
            <td>
              {pct(l.hits / l.open)} <span className="evidence">{lineWindow(l)}</span>
            </td>
            <td>{pct(l.league)}</td>
            <td className="track-cell">
              <LineTrack l={l} />
            </td>
            <td>
              <b className="expect">{pct(l.expected)}</b>
            </td>
            <td>
              <span className={`dot ${l.status}`} /> {trackText(l)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Player({ p, league }: { p: PlayerPool; league: League }) {
  const once = p.champs.filter((c) => c.k === 1).length
  const used = p.champs.filter((c) => c.k > 0).length
  return (
    <div className="pool">
      <h4>
        <span className="role">{p.role}</span> {p.name}
      </h4>
      <p className="gn-meta">
        {p.n} games, {used} champions, {once} of them once
      </p>
      <ExpectedList rows={playerExpected(p, league).slice(0, 6)} who={p.name} />
      <h5>Picks from their own top five</h5>
      <div className="comfort-strip">
        {GAME_NUMBERS.map((n) => {
          const v = p.comfort[n]
          return (
            <span key={n} className={v && v[1] >= 3 ? '' : 'thin'}>
              <small>G{n}</small> {v ? `${v[0]}/${v[1]}` : '-'}
            </span>
          )
        })}
      </div>
    </div>
  )
}

interface Props {
  w: TeamWindow
  league: League
  index: DataIndex
  backtest: Backtest | null
  name: string
  subject: Subject
}

export function ScoutView({ w, league, index, backtest, name, subject }: Props) {
  const { shown, failed } = splitLines(w.lines)
  const season = w.to.slice(0, 4)
  const curve = index.shift[season]
  const headline = shiftHeadline(w.shift, curve, name)
  const side = w.results_by
  const drafts = side.first_pick[0] + side.second_pick[0]
  return (
    <div className="scout">
      <div className="summary">
        <h2>
          {subject === 'self' ? 'Self-scout: ' : ''}
          {name}
        </h2>
        <p>
          {w.series} series ({record(w.series_won, w.series_lost, w.series)}), {w.games} games, {fmtDate(w.from)} to {fmtDate(w.to)}, patches{' '}
          {w.patches[0]}
          {w.patches.length > 1 ? ` to ${w.patches[w.patches.length - 1]}` : ''}. Blue side {side.blue[0]} of {w.games} games, first pick {side.first_pick[0]} of {drafts}.
        </p>
        <p>
          "League" means all {league.games} games from {fmtDate(league.from)} to {fmtDate(league.to)}. "Open" means not locked, not banned and not taken by the
          enemy.
          {subject === 'self' && " This is what an opponent's analyst sees when they scout you."}
        </p>
      </div>

      <Card className="lead" title={`How ${subject === 'self' ? 'our' : 'their'} draft shifts from game 1 to game 5`}>
        {headline ? <p className="headline">{headline}</p> : <p className="headline">Too few late games in this window for a sentence. The league curve is the best guide.</p>}
        <ShiftCharts shift={w.shift} league={curve} />
        <p className="chart-key">
          <i className="k-team" /> {name} <i className="k-line" /> league, {season} <i className="k-thin" /> fewer than 5 games
        </p>
        <ShiftRows shift={w.shift} league={curve} />
        {backtest && (
          <p className="hint">
            The league curve for comfort and meta picks came out nearly the same in 2025 and 2026. A team above or below it in late games mostly did not stay there
            (correlation {backtest.shift.team_gap.correlation.toFixed(2)} between the two halves of {backtest.shift.team_gap.teams} teams' series). For game 3 and later, trust
            the league curve and what is still open more than a team's own late games.
          </p>
        )}
      </Card>

      <Card
        title={subject === 'self' ? 'Where we differ from the league' : 'Where they differ from the league'}
        hint="Only lines whose kind held on later series. The last column is this line's own record: how often it happened in the series after we would have called it."
      >
        {shown.length ? (
          <Lines rows={shown} subject={subject} />
        ) : (
          <p className="empty">Nothing in this window goes clearly beyond the current meta. Prepare against the meta and the player pools below.</p>
        )}
        {failed.length > 0 && (
          <details className="failed">
            <summary>
              {failed.length} more line{failed.length > 1 ? 's' : ''} did not hold up in later series
            </summary>
            <Lines rows={failed} subject={subject} />
          </details>
        )}
      </Card>

      <Card
        title={subject === 'self' ? 'What each of us most likely plays' : 'What each player most likely plays'}
        hint="Percent = how often to expect the pick in a game where it is open. The mark on the bar is the league rate for the role."
      >
        <div className="pools">
          {w.players.map((p) => (
            <Player key={p.id} p={p} league={league} />
          ))}
        </div>
      </Card>

      <div className="two-col">
        <Card title={subject === 'self' ? 'Our likely bans' : 'Their likely bans'} hint="Percent = how often to expect the ban in a game where the champion is not locked.">
          <div className="ban-cols">
            <ExpectedList rows={banExpected(w.bans, league).slice(0, 4)} who="banned" />
            <ExpectedList rows={banExpected(w.bans, league).slice(4, 8)} who="banned" />
          </div>
        </Card>
        <Card title={subject === 'self' ? 'Likely bans against us' : 'Likely bans against them'} hint="The same for the bans of whoever plays them.">
          <div className="ban-cols">
            <ExpectedList rows={banExpected(w.banned, league).slice(0, 4)} who="banned" />
            <ExpectedList rows={banExpected(w.banned, league).slice(4, 8)} who="banned" />
          </div>
        </Card>
      </div>

      <Card title="What repeated, by game number" hint={`Champions picked or banned at least ${REPEATS} times at that game number. A record of the window, not a forecast: before a series starts, nobody's list says much about game 4.`}>
        <div className="gn-grid">
          {GAME_NUMBERS.map((n) => {
            const g = w.by_game_number[n]
            return (
              <div className="gn-col" key={n}>
                <h4>
                  Game {n} <span className="evidence">{g ? `${g.games} games` : 'no games'}</span>
                </h4>
                {g && (
                  <>
                    <h5>Picks</h5>
                    <Repeats items={g.picks} of={g.games} />
                    <h5>Bans</h5>
                    <Repeats items={g.bans} of={g.drafts} />
                  </>
                )}
              </div>
            )
          })}
        </div>
      </Card>

      {backtest && <Trust b={backtest} />}
    </div>
  )
}
