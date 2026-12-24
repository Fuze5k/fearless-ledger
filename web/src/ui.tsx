import { useContext, type ReactNode } from 'react'
import { iconUrl } from './ddragon'
import { pct } from './fearless'
import type { Expected } from './model'
import { IconContext } from './shared'

export function ChampIcon({ name, size = 28, dim = false }: { name: string; size?: number; dim?: boolean }) {
  const icons = useContext(IconContext)
  const url = iconUrl(icons, name)
  const style = { width: size, height: size }
  return url ? (
    <img className={`champ-icon${dim ? ' dim' : ''}`} src={url} alt={name} title={name} style={style} loading="lazy" />
  ) : (
    <span className={`champ-icon initials${dim ? ' dim' : ''}`} title={name} style={style}>
      {name.slice(0, 2)}
    </span>
  )
}

/** A champion with its evidence: "Ezreal 7/15" - every number shows its sample. */
export function ChampCount({ name, count, of, note }: { name: string; count: number; of?: number; note?: string }) {
  return (
    <span className="champ-count" title={note}>
      <ChampIcon name={name} size={24} />
      <span className="champ-name">{name}</span>
      <span className="evidence">{of !== undefined ? `${count}/${of}` : count}</span>
    </span>
  )
}

/** Champions by expected rate: the bar is what to expect, the text is what it rests on. */
export function ExpectedList({ rows, who }: { rows: (Expected & { note?: string })[]; who: string }) {
  if (!rows.length) return <p className="empty">no data</p>
  return (
    <ul className="expected-list">
      {rows.map((e) => (
        <li key={e.champ} title={`${e.champ}: ${who} ${e.hits} of ${e.open} times it was open; league ${pct(e.league)}`}>
          <ChampIcon name={e.champ} size={28} />
          <span className="ex-main">
            <span className="ex-top">
              <span className="champ-name">{e.champ}</span>
              <b>{pct(e.rate)}</b>
            </span>
            <span className="ex-track">
              <span className="ex-bar" style={{ width: pct(Math.min(1, e.rate)) }} />
              <span className="ex-league" style={{ left: pct(Math.min(1, e.league)) }} />
            </span>
            <span className="evidence">
              {e.note ? `${e.note} ` : ''}
              {e.hits}/{e.open} open, league {pct(e.league)}
            </span>
          </span>
        </li>
      ))}
    </ul>
  )
}

export function Card({ title, hint, children, className = '' }: { title: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      <header>
        <h3>{title}</h3>
        {hint && <p className="hint">{hint}</p>}
      </header>
      {children}
    </section>
  )
}
