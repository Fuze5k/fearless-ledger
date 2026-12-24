import type { ReactNode } from 'react'
import { pct } from './fearless'
import { lineText, lineWindow, splitLines, type Subject } from './lines'
import { banExpected, playerExpected } from './model'
import { single } from './rows'
import { count, fmtDate, leagueText, patchText, record } from './shared'
import { ShiftCharts, ShiftRows } from './shift'
import { ENOUGH, GAME_NUMBERS, share, shiftHeadline } from './shiftText'
import { ThreeThings } from './ThreeThings'
import { trackText } from './track'
import { Trust } from './Trust'
import type { Backtest, Counted, DataIndex, League, Line, PlayerPool, ShiftRow, TeamWindow } from './types'
import { Card, ChampCount, ChampIcon, ExpectedList } from './ui'

function Repeats({ items, of }: { items: Counted; of: number }) {
  const rows = items.slice(0, 4) // the data lists only champions seen at least twice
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
          <th>League</th>
          <th className="track-cell">
            <span className="legend">
              <i className="k-league" /> league <i className="k-expected" /> expect <i className="k-seen" /> window
            </span>
          </th>
          <th>Expect next</th>
          <th>When we called it before</th>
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
  return (
    <div className="pool">
      <h4>
        <span className="role">{p.role}</span> {p.name}
      </h4>
      <p className="gn-meta">
        {count(p.n, 'game')}, {count(p.used, 'champion')}
        {p.once > 0 && `, ${p.once} of them once`}
      </p>
      <ExpectedList rows={single(playerExpected(p, league).slice(0, 6))} />
      <h5>Picks from their own top five</h5>
      <div className="comfort-strip">
        {GAME_NUMBERS.map((n) => {
          const v = p.comfort[n]
          return (
            <span key={n} className={v ? '' : 'thin'} title={v ? '' : 'too few games'}>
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
  /** The next longer window, for a sentence about late games when this one has too few of them. */
  longer: { shift: Record<string, ShiftRow>; label: string } | null
  us: { name: string; players: PlayerPool[] } | null
}

export function ScoutView({ w, league, index, backtest, name, subject, longer, us }: Props) {
  const { shown, failed } = splitLines(w.lines)
  const season = w.to.slice(0, 4)
  const curve = index.shift[season]
  const own = shiftHeadline(w.shift, curve, name, season)
  const wider = !own && longer && shiftHeadline(longer.shift, curve, name, season)
  const all = (n: string) => pct(share(curve[n]?.comfort) ?? 0)
  const headline: ReactNode = own ?? (wider ? (
    <>
      Too few late games in this window, so this is the {longer?.label}. {wider}
    </>
  ) : (
    <>
      Too few late games of {name} for a number of their own. All teams in {season}: <b>{all('1')}</b> of picks come from a player's own top five in game 1, <b>{all('3')}</b> in game 3,{' '}
      <b>{all('5')}</b> in game 5.
    </>
  ))
  return (
    <div className="scout">
      <div className="summary">
        <h2>
          {subject === 'self' ? 'Self-scout: ' : ''}
          {name}
        </h2>
        <p>
          {w.series} series ({record(w.series_won, w.series_lost, w.series)}), {w.games} games, {fmtDate(w.from)} to {fmtDate(w.to)}, {patchText(w)}. Blue side {w.blue} of {w.games}{' '}
          games, first pick {w.first_pick} of {w.drafts}.
        </p>
        <p>
          "League" on this page is {leagueText(league)}, taken together. "Open" means not locked, not banned and not taken by the enemy.
          {subject === 'self' && " This is what an opponent's analyst sees when they scout you."}
        </p>
      </div>

      {subject === 'opponent' && (
        <ThreeThings w={w} us={us?.players ?? null} usName={us?.name ?? null} league={league} seasons={index.shift} backtest={backtest} />
      )}

      <Card className="lead" title={`How ${subject === 'self' ? 'our' : 'their'} draft shifts from game 1 to game 5`}>
        <p className="headline">{headline}</p>
        <ShiftCharts shift={w.shift} league={curve} />
        <p className="chart-key">
          <i className="k-team" /> {name} <i className="k-line" /> all teams, {season} season <i className="k-thin" /> fewer than {ENOUGH} picks (5 games)
        </p>
        <ShiftRows shift={w.shift} league={curve} />
        {backtest && (
          <p className="hint">
            The curve of all teams for comfort and meta picks came out nearly the same in 2025 and 2026. A team above or below it in late games mostly did not stay there
            (correlation {backtest.shift.team_gap.correlation.toFixed(2)} between the two halves of {backtest.shift.team_gap.teams} teams' series). For game 3 and later, trust
            that curve and what is still open more than a team's own late games.
          </p>
        )}
      </Card>

      <Card
        title={subject === 'self' ? 'Where we differ from the league' : 'Where they differ from the league'}
        hint="Habits like these held on later series, though weaker than in the window. The last column is the line's own record: how often it happened in the later series after this app would have listed it."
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
            <ExpectedList rows={single(banExpected(w.bans, league).slice(0, 4))} />
            <ExpectedList rows={single(banExpected(w.bans, league).slice(4, 8))} />
          </div>
        </Card>
        <Card title={subject === 'self' ? 'Likely bans against us' : 'Likely bans against them'} hint="The same for the bans of whoever plays them.">
          <div className="ban-cols">
            <ExpectedList rows={single(banExpected(w.banned, league).slice(0, 4))} />
            <ExpectedList rows={single(banExpected(w.banned, league).slice(4, 8))} />
          </div>
        </Card>
      </div>

      <Card title="What repeated, by game number" hint="Champions picked or banned at least twice at that game number. A record of the window, not a forecast: before a series starts, nobody's list says much about game 4.">
        <div className="gn-grid">
          {GAME_NUMBERS.map((n) => {
            const g = w.by_game_number[n]
            return (
              <div className="gn-col" key={n}>
                <h4>
                  Game {n} <span className="evidence">{g ? count(g.games, 'game') : 'too few games'}</span>
                </h4>
                {g && (
                  <>
                    <h5>Picks</h5>
                    <Repeats items={g.picks} of={g.games} />
                    <h5>Bans</h5>
                    {g.drafts ? <Repeats items={g.bans} of={g.drafts} /> : <p className="empty">too few full drafts</p>}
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
