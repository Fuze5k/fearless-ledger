// What a coach types and saves: names, roles set by hand, the example and old plans. All data here is made up.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { CHAMPIONS, championNames, findChampion, isComplete, nameProblem, norm, SHORT_NAMES } from '../src/champions.ts'
import { examplePlan } from '../src/example.ts'
import {
  applyLive,
  clearExample,
  conflicts,
  contributors,
  denialTable,
  emptyPlan,
  lockedBefore,
  logProblem,
  ownGames,
  placePick,
  startLive,
  suggest,
  stepAt,
  takenIn,
  undoLive,
  type PlannedGame,
} from '../src/fearless.ts'
import { teamPicks } from '../src/model.ts'
import { readPlan } from '../src/planStore.ts'
import { fmtDate } from '../src/shared.ts'
import { habit, lateGames, openPicks, rangeText } from '../src/things.ts'
import { trackText } from '../src/track.ts'
import { ROLES, type League, type Line, type PlayerPool, type ShiftRow, type Tally, type TeamWindow } from '../src/types.ts'

const parity = JSON.parse(readFileSync(new URL('../../etl/tests/parity.json', import.meta.url), 'utf8')) as { league: League; players: PlayerPool[]; bans: Tally }
const { league } = parity
const roles = league.picks
const team = { players: parity.players, bans: parity.bans, banned: parity.bans } as unknown as TeamWindow
const names = championNames(CHAMPIONS)

const log = (g: PlannedGame, ...champs: string[]) =>
  champs.reduce((at, c) => {
    const next = applyLive(at, c, roles)
    if (typeof next === 'string') assert.fail(next)
    return next
  }, g)
const BANS = ['Braum', 'Galio', 'Gwen', 'Lillia', 'Corki', 'Poppy']

test('every champion can be typed, however it is written', () => {
  assert.equal(new Set(names).size, 173)
  for (const c of ['Samira', 'Katarina', 'Nunu & Willump', "Bel'Veth", 'Kayn']) assert.equal(findChampion(c, names), c)
  assert.equal(findChampion('kaisa', names), "Kai'Sa")
  assert.equal(findChampion(' AHRI ', names), 'Ahri')
  assert.equal(findChampion('nunu', names), 'Nunu & Willump') // the only one that starts like this
  assert.equal(findChampion('vi', names), 'Vi') // and not Viego, Viktor or Vladimir
  assert.equal(findChampion('xx', names), null)
  assert.equal(findChampion('', names), null)
  assert.equal(findChampion("'", names), null)
  assert.equal(findChampion('ka', names), null)
  assert.match(nameProblem('ka', names), /fits \d+ champions/)
  assert.match(nameProblem('xx', names), /not a champion name/)
})

test('the short names of real drafts are understood', () => {
  const said = { j4: 'Jarvan IV', 'jarvan 4': 'Jarvan IV', mf: 'Miss Fortune', TF: 'Twisted Fate', LB: 'LeBlanc', tk: 'Tahm Kench', ww: 'Warwick', monkeyking: 'Wukong', 'Monkey King': 'Wukong' }
  for (const [text, champ] of Object.entries({ ...said, gp: 'Gangplank', mundo: 'Dr. Mundo', yi: 'Master Yi', asol: 'Aurelion Sol', ez: 'Ezreal', kog: "Kog'Maw", cass: 'Cassiopeia' })) assert.equal(findChampion(text, names), champ)
  for (const [short, champ] of SHORT_NAMES) {
    assert.ok(CHAMPIONS.includes(champ), champ)
    assert.equal(findChampion(short, names), champ)
    assert.ok(isComplete(short, names))
    assert.ok(!CHAMPIONS.some((c) => norm(c).startsWith(short)), `${short} is also how a name begins`)
  }
})

test('a name that may still go on is not taken while typing', () => {
  assert.equal(isComplete('Vi', names), false)
  assert.equal(isComplete('viktor', names), true)
  assert.equal(isComplete('Vikto', names), false)
})

test('champions of a newer game version are added, known ones are not doubled', () => {
  const more = championNames(['Wukong'], CHAMPIONS, ['wukong', 'Brandnew'])
  assert.equal(more.length, 174)
  assert.equal(findChampion('brandnew', more), 'Brandnew')
})

test('a champion without games in the data can be logged and locks like any other', () => {
  const plan = emptyPlan()
  plan.games[0] = log(startLive(plan.games[0], true), ...BANS, 'Samira')
  assert.ok(ROLES.some((r) => plan.games[0].us[r] === 'Samira'))
  assert.equal(lockedBefore(plan, 1).get('Samira'), 1)
})

test('a role set by hand survives the next live picks', () => {
  let g = log(startLive(emptyPlan().games[0], true), ...BANS, 'Rumble')
  assert.equal(g.us.TOP, 'Rumble')
  g = placePick(g, 'us', 'JNG', 'Rumble')
  assert.deepEqual([g.us.TOP, g.us.JNG], ['', 'Rumble'])
  g = log(g, 'Jax', 'Vi', 'Azir', 'Ornn') // Jax and Vi are theirs
  assert.deepEqual([g.us.TOP, g.us.JNG, g.us.MID], ['Ornn', 'Rumble', 'Azir'])
  // Undo of a later pick keeps it too, undo of the pick itself forgets it.
  assert.equal(undoLive(undoLive(g, roles), roles).us.JNG, 'Rumble')
  let back = g
  while (back.live?.actions.length !== 6) back = undoLive(back, roles)
  assert.ok(ROLES.every((r) => !back.us[r]))
})

test('a champion typed by hand is not replaced by a logged pick', () => {
  let g = placePick(startLive(emptyPlan().games[0], true), 'us', 'SUP', 'Yuumi')
  g = log(g, ...BANS, 'Rakan') // a support: another free role has to do
  assert.equal(g.us.SUP, 'Yuumi')
  assert.ok(ROLES.some((r) => r !== 'SUP' && g.us[r] === 'Rakan'))
  g = log(g, 'Jax', 'Vi', 'Azir', 'Ornn', 'Rell', 'Bard', 'Sion', 'Sivir', 'Ashe', 'Leona', 'Jinx')
  const full = applyLive(g, 'Gnar', roles) // five picks and a sixth name in the plan
  assert.match(String(full), /no role is left for Gnar/)
  assert.equal(typeof applyLive(placePick(g, 'us', 'SUP', ''), 'Gnar', roles), 'object')
})

test('a pick typed into the plan is accepted when it is logged, and keeps its role', () => {
  const plan = emptyPlan()
  plan.games[0].them.TOP = 'Ornn'
  plan.games[1] = log(startLive(plan.games[1], true), ...BANS)
  plan.games[1] = placePick(plan.games[1], 'us', 'MID', 'Rell') // a support, played mid today
  plan.games[1] = placePick(plan.games[1], 'us', 'TOP', 'Ornn') // locked since game 1
  plan.games[1] = placePick(plan.games[1], 'them', 'JNG', 'Vi')
  assert.equal(logProblem(plan, 1, 'Rell'), null)
  assert.equal(logProblem(plan, 1, 'Sion'), null)
  assert.match(String(logProblem(plan, 1, 'Ornn')), /picked in game 1/)
  assert.match(String(logProblem(plan, 1, 'Braum')), /already in this draft/)
  assert.match(String(logProblem(plan, 1, 'Vi')), /clear it there first/) // it stands in their lineup, and this is our pick
  plan.games[1] = log(plan.games[1], 'Rell')
  assert.equal(plan.games[1].live?.actions.length, 7)
  assert.equal(plan.games[1].us.MID, 'Rell')
  assert.match(String(logProblem(plan, 1, 'Rell')), /already in this draft/)
  assert.equal(logProblem(plan, 1, 'Vi'), null) // now it is their pick
  plan.games[1] = log(plan.games[1], 'Vi', 'Jax', 'Azir')
  assert.deepEqual([plan.games[1].us.MID, plan.games[1].them.JNG], ['Rell', 'Vi'])
})

test('a ban typed into the plan is accepted too, and stays in its slot', () => {
  const plan = emptyPlan()
  plan.games[0] = startLive(plan.games[0], true)
  plan.games[0].usBans[2] = 'Vi'
  assert.equal(logProblem(plan, 0, 'Vi'), null)
  plan.games[0] = log(plan.games[0], 'Vi')
  assert.deepEqual(plan.games[0].usBans, ['', '', 'Vi', '', ''])
  assert.match(String(logProblem(plan, 0, 'Vi')), /already in this draft/)
  assert.deepEqual(undoLive(plan.games[0], roles).usBans, ['', '', '', '', ''])
})

test('typing over a logged pick corrects the log, two roles can swap', () => {
  let g = log(startLive(emptyPlan().games[0], true), ...BANS, 'Rumble', 'Jax', 'Vi', 'Azir')
  g = placePick(g, 'us', 'TOP', 'Gnar')
  assert.equal(g.live?.actions[6].champ, 'Gnar')
  g = placePick(g, 'us', 'MID', 'Gnar')
  assert.deepEqual([g.us.MID, g.us.TOP], ['Gnar', 'Azir'])
  const plan = emptyPlan()
  plan.games[0] = placePick(g, 'us', 'MID', '') // cleared in the plan, still logged
  assert.ok(takenIn(plan, 0).has('Gnar'))
})

test('clearing the example keeps the games the coach entered', () => {
  const plan = examplePlan(team, team, league, roles)
  plan.games[2] = log(startLive(plan.games[2], true), 'Braum', 'Galio')
  assert.deepEqual(ownGames(plan), [2])
  const cleared = clearExample(plan)
  assert.equal(cleared.games[2].live?.actions.length, 2)
  assert.equal(lockedBefore(cleared, 2).size, 0)
  assert.deepEqual(cleared.example, [])
  assert.deepEqual(ownGames(cleared), [2])
})

test('an empty plan from the first version is no plan, one the coach asked for is kept', () => {
  assert.equal(readPlan(JSON.stringify(emptyPlan()), names), null)
  assert.ok(readPlan(JSON.stringify(clearExample(emptyPlan())), names))
  const noted = emptyPlan()
  noted.games[1].note = 'scrim'
  assert.ok(readPlan(JSON.stringify(noted), names))
})

test('names saved as they were typed become official ones, and unknown ones lock nothing', () => {
  const old = emptyPlan()
  old.games[0].us = { TOP: 'gnar', JNG: 'xx', MID: 'Azir', BOT: '', SUP: '' }
  const plan = readPlan(JSON.stringify(old), names)
  assert.ok(plan)
  assert.deepEqual([...lockedBefore(plan, 1).keys()], ['Gnar', 'Azir'])
  plan.games[1].them.TOP = 'Gnar'
  assert.equal(conflicts(plan, 1).get('Gnar')?.reason, 'already picked in game 1')
})

test('a summed rate lists everybody it is made of', () => {
  for (const r of teamPicks(parity.players, league, new Set()).slice(0, 30)) {
    const shown = contributors(r.by).map((text) => Number(/(\d+)%:/.exec(text)?.[1]))
    const sum = shown.reduce((x, n) => x + n, 0)
    assert.ok(Math.abs(sum - r.rate * 100) <= 0.5 * shown.length + r.by.length - shown.length + 1e-9, `${r.champ}: ${sum} against ${r.rate}`)
  }
  const option = suggest(stepAt(7, true), startLive(emptyPlan().games[0], true), 4, new Set(), team, team, league)[0]
  assert.match(option.why[0], /\d+%: \d+ of \d+ open, league/)
})

test('net is denial minus our cost', () => {
  for (const d of denialTable(parity.players, parity.players.slice(0, 2), league, new Set())) assert.ok(Math.abs(d.net - (d.denial - d.cost)) < 1e-9)
})

const line = (over: Partial<Line>): Line => ({ kind: 'ban', champ: 'Braum', player: null, role: null, hits: 5, open: 8, league: 0.1, expected: 0.3, track: [4, 10], status: 'held', ...over })

test('the first of the three things is a habit of theirs that held in later series, or says that it is new', () => {
  const fresh = line({ champ: 'Rell', status: 'new', track: [0, 0] })
  assert.equal(habit([line({ status: 'failed' }), line({ kind: 'banned' })]), null)
  assert.deepEqual(habit([line({ kind: 'banned' }), fresh, line({ champ: 'Vi' }), line({ champ: 'Jax' })]), { line: line({ champ: 'Vi' }), proven: true })
  assert.deepEqual(habit([line({ status: 'failed' }), fresh, line({ track: [2, 3] })]), { line: fresh, proven: false })
})

test('a habit keeps coming back only after three later hits and with a clear lead over the league', () => {
  const says = (track: [number, number], league = 0.02) => habit([line({ track, league })])?.proven
  assert.equal(says([1, 6]), false)
  assert.equal(says([2, 5]), false)
  assert.equal(says([3, 4]), false) // too few later games
  assert.equal(says([3, 11], 0.25), false) // 27% against 25%
  assert.equal(says([3, 11], 0.2), true)
  assert.equal(says([6, 14], 0.13), true)
  // A line with such a record goes before one that is further from the league without it.
  assert.equal(habit([line({ champ: 'Rell', track: [1, 6] }), line({ champ: 'Vi', track: [6, 14] })])?.line.champ, 'Vi')
})

test('the other two: likely picks with our own side of the trade, and late games of all teams', () => {
  const picks = openPicks(team, parity.players, league)
  assert.equal(picks.length, 3)
  for (const p of picks) assert.ok(Math.abs((p.ours ?? -1) - p.rate) < 1e-9) // the same team on both sides
  assert.equal(openPicks(team, null, league)[0].ours, null)
  const row = (hits: number, open: number, teamGames = 10) => ({ comfort: [hits, 100], meta_open: [open, teamGames] }) as unknown as ShiftRow
  const first = { 1: row(60, 250), 3: row(40, 120), 5: row(20, 230, 46) }
  const second = { 1: row(50, 250), 3: row(40, 130), 5: row(25, 94, 14) }
  const late = lateGames({ 2026: second, 2025: first, 2024: { 1: row(50, 250), 3: row(40, 130) } }) // no game 5 in 2024: left out
  assert.deepEqual(late?.seasons, [{ season: '2025', games: [5, 23] }, { season: '2026', games: [5, 7] }])
  assert.deepEqual(late?.metaLeft.map((r) => rangeText(r)), ['12 to 13', '5 to 7'])
  assert.deepEqual(late?.comfort.map((r) => rangeText(r, '%')), ['50% to 60%', '40%', '20% to 25%'])
  assert.equal(lateGames({ 2026: { 1: row(50, 250), 3: row(40, 130) } }), null)
})

test('a date is the same day for every reader', () => {
  const home = process.env.TZ
  for (const zone of ['America/Los_Angeles', 'UTC', 'Europe/Kyiv', 'Asia/Seoul']) {
    process.env.TZ = zone
    assert.equal(new Date(0).toString().includes('GMT+0000'), zone === 'UTC', zone) // the zone is really in use
    assert.equal(fmtDate('2026-05-31'), '31 May 2026')
    assert.equal(fmtDate('2026-05-10T22:54:34.520Z'), '10 May 2026')
  }
  if (home === undefined) delete process.env.TZ
  else process.env.TZ = home
  assert.equal(fmtDate(null), '-')
})

test('a line says in words how it did before', () => {
  assert.equal(trackText(line({})), '4 of 10, above the league')
  assert.equal(trackText(line({ status: 'failed', track: [0, 9] })), '0 of 9, not above the league')
  assert.equal(trackText(line({ status: 'new', track: [2, 2] })), '2 of 2, too few to judge')
  assert.equal(trackText(line({ status: 'new', track: null })), 'too few games to judge')
  assert.equal(trackText(line({ status: 'new', track: [0, 0] })), 'first time it shows')
})
