import { useId, useState } from 'react'
import { findChampion, isComplete, nameProblem } from './champions'
import { ChampIcon } from './ui'

interface Props {
  value: string // an official champion name, or ''
  onChange: (v: string) => void
  names: string[]
  bad?: string
  placeholder: string
  label: string
}

/**
 * A champion field. The plan only ever gets an official name or nothing: while the coach types, the text stays here.
 * It counts once it can be nothing else, or when the coach leaves the field.
 */
export function ChampInput({ value, onChange, names, bad, placeholder, label }: Props) {
  const [typed, setTyped] = useState<{ text: string; over: string } | null>(null)
  const problemId = useId()
  // A change from outside, such as a logged pick, wins over text that was left in the field.
  const text = typed && typed.over === value ? typed.text : null
  const [left, setLeft] = useState(false)
  const problem = left && text ? nameProblem(text, names) : null

  const settle = (name: string) => {
    setTyped(null)
    if (name !== value) onChange(name)
  }
  const leave = () => {
    if (text === null) return
    const name = text.trim() ? findChampion(text, names) : ''
    if (name !== null) return settle(name)
    setTyped({ text, over: '' }) // unknown: it does not count, and the field says why
    setLeft(true)
    if (value) onChange('')
  }

  return (
    <span className="champ-field">
      <span className={`champ-input${bad ? ' bad' : ''}${problem ? ' unknown' : ''}`} title={bad}>
        {value && text === null ? <ChampIcon name={value} size={22} /> : <span className="slot-dot" />}
        <input
          list="champion-names"
          value={text ?? value}
          placeholder={placeholder}
          aria-label={label}
          aria-invalid={Boolean(bad ?? problem)}
          aria-describedby={problem ? problemId : undefined}
          onChange={(e) => {
            const now = e.target.value
            setLeft(false)
            if (isComplete(now, names)) settle(findChampion(now, names) ?? '')
            else setTyped({ text: now, over: value })
          }}
          onBlur={leave}
          onKeyDown={(e) => e.key === 'Enter' && leave()}
        />
      </span>
      {problem && (
        <small className="field-problem" id={problemId}>
          {problem}
        </small>
      )}
    </span>
  )
}
