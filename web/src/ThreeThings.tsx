import type { ReactNode } from 'react'
import { contributors, pct } from './fearless'
import { lineText, lineWindow } from './lines'
import { fmtDate } from './shared'
import { habit, lateGames, lineRate, openPicks, openRate, rangeText } from './things'
import { trackText } from './track'
import type { Backtest, League, PlayerPool, ShiftRow, TeamWindow } from './types'
import { Card, ChampIcon } from './ui'

function Thing({ n, title, children, option, sample }: { n: number; title: string; children: ReactNode; option: ReactNode; sample: ReactNode }) {
  return (
    <li>
      <h4>
        <span className="thing-n">{n}</span> {title}
      </h4>
      {children}
      <p className="thing-option">
        <b>Option:</b> {option}
      </p>
      <p className="evidence">{sample}</p>
    </li>
  )
}

/** The top of the Scout page: three options for the series, each with its sample. */
export function ThreeThings({ w, us, usName, league, seasons, backtest }: {
  w: TeamWindow
  us: PlayerPool[] | null
  usName: string | null
  league: League
  seasons: Record<string, Record<string, ShiftRow>>
  backtest: Backtest | null
}) {
  const found = habit(w.lines)
  const line = found?.line
  const picks = openPicks(w, us, league)
  const late = lateGames(seasons)
  const like = line && backtest && lineRate(backtest, line.status)
  const open = backtest && openRate(backtest)
  return (
    <Card
      className="things"
      title="Three things for this series"
      hint="Only kinds of numbers that held on later series, see the last card of this page. Options, not orders: the coach decides."
    >
      <ol>
        <Thing
          n={1}
          title={!found || found.proven ? 'A habit that keeps coming back' : 'A habit to watch'}
          option={
            !line
              ? 'prepare against the current meta and the likely picks next to this.'
              : line.kind === 'ban'
                ? `if ${line.champ} is in our plan, have a second pick for that role. If it is only a threat, they may spend the ban for us.`
                : `ban it, take it, or have the answer ready when it stays open.`
          }
          sample={
            line
              ? `${lineWindow(line)} in this window, league ${pct(line.league)}. Later series after this app would have listed it: ${trackText(line)}.${like ? ` Lines with such a record, ${backtest.check_year}: ${pct(like.rate)} in the next series, league ${pct(like.league ?? 0)}.` : ''}`
              : `${w.games} games, ${fmtDate(w.from)} to ${fmtDate(w.to)}.`
          }
        >
          {line ? (
            <p className="thing-main">
              <ChampIcon name={line.champ} size={34} />{' '}
              <span>
                {lineText(line, 'opponent')}: expect it in <b>{pct(line.expected)}</b> of the games where it is open.
              </span>
            </p>
          ) : (
            <p className="thing-main">
              <span>None in this window goes clearly beyond the league.</span>
            </p>
          )}
        </Thing>
        <Thing
          n={2}
          title="What they most likely pick when it is open"
          option="ban, take, or prepare the answer. Under Fearless a champion taken by either team is gone for the whole series."
          sample={open ? `The first five names of such lists, ${backtest.check_year}: picked in ${pct(open.rate)} of the games where they stayed open, ${pct(open.expected ?? 0)} expected (${open.n.toLocaleString('en-US')} cases).` : 'Expected rates, see the player cards below.'}
        >
          <ul className="thing-picks">
            {picks.map((r) => (
              <li key={r.champ} title={contributors(r.by).join('; ')}>
                <ChampIcon name={r.champ} size={34} />
                <span>
                  {r.champ} <b>{pct(r.rate)}</b>
                  <span className="evidence">
                    {contributors(r.by).join('; ')}
                    {r.ours !== null && usName ? `. ${usName}: ${pct(r.ours)} when open` : ''}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Thing>
        {late && (
          <Thing
            n={3}
            title="Game 3 and later"
            option="prepare a draft for game 3 and one for game 5 that need none of the champions both teams want most."
            sample={`All teams: ${late.seasons.map((s) => `${s.games[0]} third and ${s.games[1]} fifth games in ${s.season}`).join(', ')}.${late.seasons.length > 1 ? ' A range runs from one season to the other.' : ''}${backtest ? ` A team's own gap to this curve mostly did not last (correlation ${backtest.shift.team_gap.correlation.toFixed(2)}).` : ''}`}
          >
            <p className="thing-main">
              <span>
                <b>{rangeText(late.metaLeft[0])}</b> of the 25 most picked champions are still open before game 3, <b>{rangeText(late.metaLeft[1])}</b> before game 5. A player's own
                top five make up {rangeText(late.comfort[0], '%')} of the picks in game 1, <b>{rangeText(late.comfort[1], '%')}</b> in game 3 and <b>{rangeText(late.comfort[2], '%')}</b> in game 5.
              </span>
            </p>
          </Thing>
        )}
      </ol>
    </Card>
  )
}
