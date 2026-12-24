// Run: npm test (Node's own test runner, no extra packages). All data here is made up.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { examplePlan, EXAMPLE_GAMES } from '../src/example.ts'
import {
  applyLive,
  assignRoles,
  conflicts,
  denialTable,
  DRAFT_STEPS,
  emptyPlan,
  lockedBefore,
  startLive,
  stepAt,
  suggest,
  takenIn,
  undoLive,
  type PlannedGame,
} from '../src/fearless.ts'
import { banExpected, playerExpected, teamPicks } from '../src/model.ts'
import { ROLES, type League, type PlayerPool, type Role, type Tally, type TeamWindow } from '../src/types.ts'

interface Parity {
  league: League
  players: PlayerPool[]
  bans: Tally
  taken: string[]
  open_roles: Role[]
  seq: number
  next_pick: [string, number][]
  next_ban: [string, number][]
}
const parity = JSON.parse(readFileSync(new URL('../../etl/tests/parity.json', import.meta.url), 'utf8')) as Parity
const { league } = parity
const roles = league.picks
const team = { players: parity.players, bans: parity.bans, banned: parity.bans } as unknown as TeamWindow
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-3, `${a} is not ${b}`)

test('the app ranks the next pick exactly as the backtest does', () => {
  const open = parity.players.filter((p) => parity.open_roles.includes(p.role))
  const got = teamPicks(open, league, new Set(parity.taken), parity.seq).slice(0, 8)
  assert.deepEqual(got.map((r) => r.champ), parity.next_pick.map(([c]) => c))
  got.forEach((r, i) => near(r.weight, parity.next_pick[i][1]))
})

test('the app ranks the next ban exactly as the backtest does', () => {
  const got = banExpected(parity.bans, league).filter((e) => !parity.taken.includes(e.champ)).slice(0, 8)
  assert.deepEqual(got.map((e) => e.champ), parity.next_ban.map(([c]) => c))
  got.forEach((e, i) => near(e.rate, parity.next_ban[i][1]))
})

test('expected rates lie between the league rate and the recent record', () => {
  for (const p of parity.players) {
    for (const e of playerExpected(p, league)) {
      const row = p.champs.find((c) => c.champ === e.champ)
      if (!row?.ow) continue
      const own = row.kw / row.ow
      assert.ok(e.rate >= Math.min(own, e.league) - 1e-9 && e.rate <= Math.max(own, e.league) + 1e-9, e.champ)
    }
  }
})

test('a pick locks for later games, a ban does not', () => {
  const plan = emptyPlan()
  plan.games[0].us.TOP = 'Gnar'
  plan.games[0].themBans[0] = 'Vi'
  assert.deepEqual([...lockedBefore(plan, 1)], [['Gnar', 1]])
  assert.equal(lockedBefore(plan, 0).size, 0)
  plan.games[1].them.TOP = 'Gnar'
  plan.games[1].usBans[0] = 'Gnar'
  const bad = conflicts(plan, 1)
  assert.equal(bad.get('Gnar')?.reason, 'already picked in game 1')
  assert.equal(bad.get('ban:Gnar')?.reason, 'ban wasted: locked since game 1')
})

test('options are never taken, carry their evidence and hold no win records', () => {
  const plan = emptyPlan()
  plan.games[0].us.TOP = 'Gnar'
  plan.games[1] = startLive(plan.games[1], true)
  for (let i = 0; i < DRAFT_STEPS; i++) {
    const step = stepAt(i, true)
    const taken = takenIn(plan, 1)
    const options = suggest(step, plan.games[1], 3, taken, team, team, league)
    assert.ok(options.length > 0, `step ${i + 1}`)
    for (const o of options) {
      assert.ok(!taken.has(o.champ))
      assert.ok(o.why.length > 0)
      assert.match(o.why.join(' '), /open/)
      assert.doesNotMatch(o.why.join(' '), /\d+-\d+|\bwon\b|\bwin\b|beat|draft |ban this/i)
      assert.ok(o.rate >= 0 && o.rate <= 1.5)
    }
    const next = applyLive(plan.games[1], options[0].champ, roles)
    if (typeof next === 'string') assert.fail(next)
    plan.games[1] = next
  }
  assert.ok(ROLES.every((r) => plan.games[1].us[r] && plan.games[1].them[r]))
})

test('our picks move up when the opponent would play them later, and only while games remain', () => {
  const g = startLive(emptyPlan().games[0], true)
  const step = stepAt(6, true)
  const last = suggest(step, g, 0, new Set(), team, team, league)
  const early = suggest(step, g, 4, new Set(), team, team, league)
  assert.ok(last.every((o) => o.score === o.rate))
  assert.ok(early.some((o) => o.score > o.rate))
  assert.ok(last.every((o) => o.why.every((w) => !w.includes('later'))))
})

test('denial value leaves out what is locked and sorts by what the opponent would play', () => {
  const rows = denialTable(parity.players, parity.players, league, new Set(['Azir']))
  assert.ok(rows.every((r) => r.champ !== 'Azir'))
  assert.deepEqual(rows.map((r) => r.denial), rows.map((r) => r.denial).sort((a, b) => b - a))
  near(rows[0].denial, rows[0].cost) // the same team on both sides
})

test('undo gives back the draft as it was, roles included', () => {
  const states: PlannedGame[] = [startLive(emptyPlan().games[0], false)]
  for (const c of ['Braum', 'Galio', 'Gwen', 'Lillia', 'Corki', 'Poppy', 'Rakan', 'Vi', 'Azir']) {
    const next = applyLive(states[states.length - 1], c, roles)
    if (typeof next === 'string') assert.fail(next)
    states.push(next)
  }
  for (let i = states.length - 1; i > 0; i--) assert.deepEqual(undoLive(states[i], roles), states[i - 1])
})

test('roles follow how the league plays the champions', () => {
  const l = assignRoles(['Rakan', 'Vi', 'Azir'], roles)
  assert.deepEqual([l?.SUP, l?.JNG, l?.MID], ['Rakan', 'Vi', 'Azir'])
})

test('the example plan is a legal Fearless series and says which games are made up', () => {
  const plan = examplePlan(team, team, league, roles)
  assert.deepEqual(plan.example, [0, 1])
  assert.equal(lockedBefore(plan, EXAMPLE_GAMES).size, 20)
  for (let i = 0; i < EXAMPLE_GAMES; i++) assert.equal(conflicts(plan, i).size, 0)
  assert.equal(lockedBefore(plan, 5).size, 20) // games 3 to 5 are left to the coach
})
