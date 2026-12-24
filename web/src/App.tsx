import { useContext, useEffect, useMemo, useState } from 'react'
import { CHAMPIONS, championNames } from './champions'
import { useBacktest, useIndex, useTeam, type Loadable } from './data'
import { useIcons } from './ddragon'
import { Planner } from './Planner'
import { ScoutView } from './ScoutView'
import { SeriesLog } from './SeriesLog'
import { SeriesSheet } from './SeriesSheet'
import type { Backtest, DataIndex, TeamProfile, TeamWindow, WindowChoice } from './types'
import { IconContext } from './shared'

const DEFAULT_US = 'Cloud9 Kia'
const DEFAULT_WINDOW = 'recent'
type Tab = 'scout' | 'plan' | 'sheet' | 'self' | 'log'
const PREFS = 'fearless-ledger:prefs'

interface Prefs {
  us: string | null
  them: string | null
  win: string
  tab: Tab
}

function readPrefs(): Partial<Prefs> {
  try {
    return JSON.parse(localStorage.getItem(PREFS) ?? '{}') as Partial<Prefs>
  } catch {
    return {} // no stored prefs or storage blocked: start from the defaults
  }
}

/** A team's window for the chosen filter. Teams differ in patches and seasons, so fall back to the recent one. */
function windowOf(t: TeamProfile, key: string): { w: TeamWindow; choice: WindowChoice } {
  const choice = t.choices.find((c) => c.key === key) ?? t.choices[0]
  return { w: t.windows[choice.key], choice }
}

function Shell({ index, backtest }: { index: DataIndex; backtest: Backtest | null }) {
  const stored = useMemo(readPrefs, [])
  const known = (id: string | null | undefined) => (id && index.teams.some((t) => t.id === id) ? id : null)
  const c9 = index.teams.find((t) => t.name === DEFAULT_US)?.id ?? index.teams[0].id
  const [us, setUs] = useState<string>(known(stored.us) ?? c9)
  const [them, setThem] = useState<string | null>(known(stored.them))
  const [win, setWin] = useState<string>(stored.win ?? DEFAULT_WINDOW)
  const [tab, setTab] = useState<Tab>(stored.tab ?? 'scout')

  const usTeam = useTeam(us)
  const themTeam = useTeam(them)

  // Default opponent: the team we met most often in the recent window.
  useEffect(() => {
    if (them || usTeam?.state !== 'ready') return
    const id = usTeam.value.windows[DEFAULT_WINDOW].opponents.find((o) => index.teams.some((t) => t.id === o))
    if (id) setThem(id)
  }, [them, usTeam, index.teams])

  useEffect(() => {
    try {
      localStorage.setItem(PREFS, JSON.stringify({ us, them, win, tab }))
    } catch {
      // storage blocked: the selection just does not persist
    }
  }, [us, them, win, tab])

  const leagues = useMemo(() => {
    const m = new Map<string, DataIndex['teams']>()
    for (const t of [...index.teams].sort((a, b) => a.name.localeCompare(b.name))) {
      m.set(t.league, [...(m.get(t.league) ?? []), t])
    }
    return [...m.entries()].sort()
  }, [index.teams])

  const teamSelect = (value: string | null, onChange: (id: string) => void, label: string) => (
    <label>
      {label}{' '}
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
        {!value && <option value="">choose</option>}
        {leagues.map(([league, teams]) => (
          <optgroup key={league} label={league}>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  )

  // Another tab is another page: it starts at the top, wherever the last one was scrolled to.
  const open = (k: Tab) => {
    setTab(k)
    window.scrollTo(0, 0)
  }
  const tabs: [Tab, string][] = [
    ['scout', 'Scout opponent'],
    ['plan', 'Series planner'],
    ['sheet', 'Series sheet'],
    ['self', 'Self-scout'],
  ]
  if (index.local) tabs.push(['log', 'Series drafts'])

  // The filter lists what the team on screen has: its recent series, seasons and patches with enough series.
  const onScreen = tab === 'self' || tab === 'log' ? usTeam : themTeam
  const choices = onScreen?.state === 'ready' ? onScreen.value.choices : []
  const chosen = choices.find((c) => c.key === win) ?? choices[0]
  const groups = [...new Set(choices.map((c) => c.group))]

  return (
    <>
      <header className="top">
        <div className="top-row">
          <div className="brand">
            <h1>Fearless Ledger</h1>
            <p>Series prep for LoL coaches under Fearless Draft</p>
          </div>
          <nav>
            {tabs.map(([k, label]) => (
              <button key={k} className={tab === k ? 'on' : ''} onClick={() => open(k)}>
                {label}
              </button>
            ))}
          </nav>
          <div className="controls">
            {teamSelect(us, setUs, 'We are')}
            {teamSelect(them, setThem, 'Opponent')}
            <label>
              Games{' '}
              <select className="games" value={chosen?.key ?? ''} onChange={(e) => setWin(e.target.value)}>
                {groups.map((g) => (
                  <optgroup key={g} label={g}>
                    {choices
                      .filter((c) => c.group === g)
                      .map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.label}
                          {c.group === 'Recent' ? '' : ` (${c.series} series)`}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </label>
          </div>
        </div>
      </header>
      <main className={`tab-${tab}`}>
        <Body tab={tab} win={win} index={index} backtest={backtest} us={usTeam} them={themTeam} />
      </main>
      <footer>
        <p>
          Match data: GRID esports data provided for the Cloud9 x JetBrains "Sky's The Limit" hackathon, {index.series} series and {index.games.toLocaleString('en-US')} games from LCK, LEC, LTA
          and LCS;{' '}
          {index.local ? 'local build with per-series drafts, not for publishing.' : 'this demo shows aggregates only.'}{' '}
          Champion icons: Riot Data Dragon.
        </p>
        <p>
          Fearless Ledger isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone
          officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties
          are trademarks or registered trademarks of Riot Games, Inc.
        </p>
      </footer>
    </>
  )
}

function Body({
  tab,
  win,
  index,
  backtest,
  us,
  them,
}: {
  tab: Tab
  win: string
  index: DataIndex
  backtest: Backtest | null
  us: Loadable<TeamProfile> | null
  them: Loadable<TeamProfile> | null
}) {
  // Every champion can be typed, also one nobody has played in this data.
  const icons = useContext(IconContext)
  const names = useMemo(() => championNames(Object.keys(index.champions), CHAMPIONS, icons?.names ?? []), [index.champions, icons])
  const wait = (t: Loadable<TeamProfile> | null, what: string) =>
    !t ? (
      <p className="empty">Choose {what}.</p>
    ) : t.state === 'loading' ? (
      <p className="empty">Loading {what}...</p>
    ) : t.state === 'error' ? (
      <p className="error">Could not load {what}: {t.error}</p>
    ) : null

  const scout = (t: TeamProfile, subject: 'opponent' | 'self') => {
    const { w, choice } = windowOf(t, win)
    const long = choice.key === DEFAULT_WINDOW && t.windows.long ? { shift: t.windows.long.shift, label: t.choices.find((c) => c.key === 'long')?.label ?? '' } : null
    const ours = us?.state === 'ready' && us.value.id !== t.id ? { name: us.value.name, players: windowOf(us.value, choice.key).w.players } : null
    return <ScoutView w={w} league={t.leagues[w.league]} index={index} backtest={backtest} name={t.name} subject={subject} longer={long} us={ours} />
  }
  if (tab === 'self' || tab === 'log') {
    if (us?.state !== 'ready') return wait(us, 'your team')
    if (tab === 'self') return scout(us.value, 'self')
    const oppId = them?.state === 'ready' ? them.value.id : null
    return <SeriesLog log={us.value.series_log ?? []} opponentId={oppId} teamName={us.value.name} />
  }
  if (them?.state !== 'ready') return wait(them, 'an opponent')
  if (tab === 'scout') return scout(them.value, 'opponent')
  if (us?.state !== 'ready') return wait(us, 'your team')
  const theirs = windowOf(them.value, win)
  const ours = windowOf(us.value, theirs.choice.key) // the same stretch of games for both sides where we have it
  const league = them.value.leagues[theirs.w.league] // one league for both sides: the one the opponent plays in now
  if (tab === 'sheet')
    return (
      <SeriesSheet
        us={{ id: us.value.id, name: us.value.name, w: ours.w }}
        them={{ id: them.value.id, name: them.value.name, w: theirs.w }}
        league={league}
        index={index}
        names={names}
        windowLabel={theirs.choice.label}
      />
    )
  return (
    <Planner
      key={`${us.value.id}:${them.value.id}`}
      planKey={`${us.value.id}:${them.value.id}`}
      us={{ name: us.value.name, w: ours.w }}
      them={{ name: them.value.name, w: theirs.w }}
      league={league}
      champions={index.champions}
      names={names}
    />
  )
}

export default function App() {
  const index = useIndex()
  const backtest = useBacktest()
  const icons = useIcons()
  if (index.state === 'loading') return <p className="empty">Loading data...</p>
  if (index.state === 'error') return <p className="error">Could not load the match data: {index.error}</p>
  return (
    <IconContext.Provider value={icons}>
      <Shell index={index.value} backtest={backtest} />
    </IconContext.Provider>
  )
}
