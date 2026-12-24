// Run: npm run build && npm run test:print. Prints the series sheet of the built app with all five games planned,
// against every opponent, and fails if any of them needs a second page. Uses an installed Chrome or Chromium
// (CHROME_PATH points at another one) and its debugging protocol, no extra packages.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { emptyPlan, type SeriesPlan } from '../src/fearless.ts'
import { CHAMPIONS } from '../src/champions.ts'
import { ROLES, type DataIndex } from '../src/types.ts'

const DIST = new URL('../dist/', import.meta.url).pathname
const CHROMES = [
  process.env.CHROME_PATH ?? '',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]
const chrome = CHROMES.find((p) => p && existsSync(p))
assert.ok(chrome, 'no Chrome or Chromium found: set CHROME_PATH')
assert.ok(existsSync(join(DIST, 'data/index.json')), 'no built app with data: run the etl scripts and npm run build first')
const index = JSON.parse(readFileSync(join(DIST, 'data/index.json'), 'utf8')) as DataIndex

/** All five games planned for both teams, with a note of the given length in each. */
function fullPlan(note: number): SeriesPlan {
  const plan = emptyPlan()
  // The longest names: the widest table a coach can make.
  const longest = [...CHAMPIONS].sort((a, b) => b.length - a.length)
  plan.games.forEach((g, i) => {
    g.side = i % 2 ? 'red' : 'blue'
    ROLES.forEach((r, k) => {
      g.us[r] = longest[i * 10 + k]
      g.them[r] = longest[i * 10 + 5 + k]
    })
    g.note = 'Swap the lanes if they show the engage support early and '.repeat(20).slice(0, note)
  })
  return plan
}

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' }
const server = createServer((req, res) => {
  const path = new URL(req.url ?? '/', 'http://localhost').pathname
  const file = join(DIST, path === '/' ? 'index.html' : path)
  if (!existsSync(file)) return res.writeHead(404).end()
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file))
})
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`

const profile = mkdtempSync(join(tmpdir(), 'sheet-'))
const args = ['--headless', '--mute-audio', '--no-first-run', '--no-sandbox', '--remote-debugging-port=0', `--user-data-dir=${profile}`]
const browser = spawn(chrome, args, { stdio: ['ignore', 'ignore', 'pipe'] })
try {
  const endpoint = await new Promise<string>((done, fail) => {
    let log = ''
    browser.stderr.on('data', (d) => {
      log += String(d)
      const found = /DevTools listening on (ws:\S+)/.exec(log)
      if (found) done(found[1])
    })
    browser.on('exit', () => fail(new Error(`Chrome did not start: ${log.slice(-500)}`)))
  })
  const socket = new WebSocket(endpoint)
  await new Promise((done) => socket.addEventListener('open', done))
  type Answer = { id?: number; result?: Record<string, unknown>; error?: { message: string } }
  const waiting = new Map<number, (m: Answer) => void>()
  socket.addEventListener('message', (e) => {
    const m = JSON.parse(String(e.data)) as Answer
    if (m.id) waiting.get(m.id)?.(m)
  })
  let id = 0
  const page: { sessionId?: string } = {}
  const send = (method: string, params = {}) =>
    new Promise<Record<string, unknown>>((done, fail) => {
      const late = setTimeout(() => fail(new Error(`${method}: no answer in 60 s`)), 60_000)
      waiting.set(++id, (m) => {
        clearTimeout(late)
        if (m.error) fail(new Error(`${method}: ${m.error.message}`))
        else done(m.result ?? {})
      })
      socket.send(JSON.stringify({ id, method, params, ...page }))
    })
  const run = async (expression: string) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails))
    return (r.result as { value: unknown }).value
  }
  const ready = async (expression: string) => {
    const until = Date.now() + 60_000 // a busy machine may need long for one page
    while (Date.now() < until) {
      if (await run(expression).catch(() => false)) return
      await new Promise((done) => setTimeout(done, 50))
    }
    throw new Error(`waited too long for: ${expression}`)
  }

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
  page.sessionId = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId as string
  await send('Page.enable')
  // Icons have a fixed size, so the layout is the same without them, and the check needs no network.
  await send('Network.enable')
  await send('Network.setBlockedURLs', { urls: ['*ddragon*'] })
  await send('Page.navigate', { url })
  // Until both teams are on screen the app still writes its own choice of teams and tab to the storage used below.
  await ready(`document.querySelector('.things .thing-picks .evidence')?.textContent.includes('when open') && localStorage.getItem('fearless-ledger:prefs')`)

  const us = index.teams.find((t) => t.name === 'Cloud9 Kia') ?? index.teams[0]
  const all = index.teams.filter((t) => t.id !== us.id)
  let smallest = 1
  let visits = 0
  const failed: string[] = []
  for (const note of [0, 75, 400]) {
    // Notes of 400 characters are more than a sheet is for: a few teams are enough to see that they still fit.
    for (const them of note === 400 ? all.slice(0, 5) : all) {
      const plan = JSON.stringify(fullPlan(note))
      const prefs = JSON.stringify({ us: us.id, them: them.id, win: 'recent', tab: 'sheet' })
      await run(`localStorage.clear(); localStorage.setItem('fearless-ledger:prefs', ${JSON.stringify(prefs)});
        localStorage.setItem(${JSON.stringify(`fearless-ledger:plan:${us.id}:${them.id}`)}, ${JSON.stringify(plan)})`)
      const visit = `?${++visits}` // a new address each time: no doubt which page is on screen
      await send('Page.navigate', { url: url + visit })
      await ready(`location.search === '${visit}' && document.querySelectorAll('.sheet-table.plan tbody tr').length === 5`)
      await ready(`document.fonts.status === 'loaded'`)
      const { data } = await send('Page.printToPDF', { preferCSSPageSize: true, printBackground: true })
      const pages = Buffer.from(data as string, 'base64').toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g)?.length ?? 0
      smallest = Math.min(smallest, Number(await run(`document.querySelector('.sheet-page').style.getPropertyValue('--fit')`)))
      if (pages !== 1) failed.push(`${us.name} vs ${them.name}, notes of ${note}: ${pages} pages`)
    }
  }
  assert.deepEqual(failed, [], `the sheet must be one page:\n${failed.join('\n')}`)
  console.log(`five games planned: one page against each of ${all.length} teams, smallest scale ${Math.round(smallest * 100)}%`)
  socket.close()
} finally {
  browser.kill()
  server.close()
  await new Promise((done) => (browser.exitCode === null && browser.signalCode === null ? browser.on('exit', done) : done(null)))
  // On Linux Chrome's helpers may still write there for a moment after it exits.
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
