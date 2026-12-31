/* RULE.md: one session of one arm. */
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import * as d from './drive.mjs'
const { step, run, type, must, sleep, log } = d
const TRIAL = !!process.env.TRIAL, ARM = d.ARM, HERE = d.HERE
const F = { fatal: true }, STARTS = TRIAL ? 2 : 8, OUTS = TRIAL ? 2 : 12, KEYS = TRIAL ? 20 : 120
const quiet = (ms) => sleep(TRIAL ? ms / 10 : ms)
const usable = async () => {
  await d.start(); await d.openProject.quick()
  await d.until('a prompt', async () => /\$/.test(await d.screen()), 90000, 20)
  return Date.now() - d.app.at
}
const read = (label, n) => {
  d.sh('sync')
  const r = spawnSync('sudo', ['python3', '-I', `${HERE}/smaps.py`, '/opt/Orca/'], { encoding: 'utf8', maxBuffer: 1 << 28 })
  const all = JSON.parse(r.stdout), by = new Map(all.map((p) => [p.pid, p])), dm = d.wantArm(ARM === 'node' ? 'node' : 'bun').pid
  const service = (p) => { for (let q = p, i = 0; q && i < 20; q = by.get(q.ppid), i++) if (q.pid === dm || /orca-terminal-host/.test(q.exe)) return true; return false }
  const orca = all.filter((p) => p.exe.startsWith('/opt/Orca/')), sum = (l) => {
    const o = { n: l.length, pss: 0, own: 0, drop: 0, rss: 0 }
    for (const p of l) for (const k of ['own', 'program', 'files']) {
      o.pss += p[k].Pss + p[k].SwapPss; o.rss += p[k].Rss; o.own += p[k].Anonymous + p[k].Swap
      if (k !== 'own') o.drop += p[k].Pss - p[k].Pss_Dirty
    }
    for (const k of ['pss', 'own', 'drop', 'rss']) o[k] = Math.round(o[k] / 102.4) / 10
    return o
  }
  const s = orca.filter(service)
  n[label] = { service: sum(s), daemon: sum(s.filter((p) => p.pid === dm)), host: sum(s.filter((p) => /orca-terminal-host/.test(p.exe))), app: sum(orca.filter((p) => !service(p))), all: sum(orca), who: s.map((p) => `${p.exe.split('/').at(-1)}:${p.cmd.slice(-60)}`) }
  must(n[label].service.pss > 5 && (n[label].host.n > 0), 'service not found')
  fs.writeFileSync(`${d.OUT}/smaps-${label}.json`, JSON.stringify(orca))
}
const cpu = () => { const x = d.daemon(), ids = new Set([...x.list, ...x.hosts].map((p) => p.pid)); return x.all.filter((p) => ids.has(p.pid)).reduce((s, p) => s + p.ticks * 10, 0) }
async function key() {
  const wait = d.app.page.evaluate(() => new Promise((done) => {
    const rows = [...document.querySelectorAll('.xterm-rows')].find((r) => r.checkVisibility() && r.offsetParent)
    let t = 0
    const k = () => (t = performance.now()), end = (v) => { o.disconnect(); removeEventListener('keydown', k, true); done(v) }
    const o = new MutationObserver(() => t && end(performance.now() - t))
    addEventListener('keydown', k, true)
    o.observe(rows, { childList: true, subtree: true, characterData: true })
    setTimeout(() => end(-1), 5000)
  }))
  await sleep(30); await d.app.page.keyboard.press('x')
  const v = Math.round((await wait) * 10) / 10
  await sleep(90)
  return v
}
const keys = async (n) => {
  n.keys = []
  for (let i = 0; i < KEYS; i++) n.keys.push(await key())
  await d.app.page.keyboard.press('Control+u')
  must(n.keys.every((k) => k > 0), 'a key was never drawn')
}
// Everything the terminal holds must be one unbroken run of numbers up to the last line; `from` when it must also hold the first.
const lines = async (re, last, from, colour) => {
  const c = await d.cells(), v = c.lines.map(([t, st]) => [re.exec(t)?.[1], st]).filter((x) => x[0]).map(([t, st]) => [+t, st])
  const bad = []
  if (v.at(-1)?.[0] !== last) bad.push(`ends at ${v.at(-1)?.[0]}`)
  if (from && v[0]?.[0] !== from) bad.push(`starts at ${v[0]?.[0]}`)
  for (let i = 1; i < v.length; i++) if (v[i][0] !== v[i - 1][0] + 1) bad.push(`${v[i - 1][0]} then ${v[i][0]}`)
  if (colour) for (const [i, st] of v) if (!st.startsWith(`|0:16777216,${(i % 7) + 1},`)) { bad.push(`colour of ${i}: ${st.slice(0, 30)}`); break }
  return { held: v.length, ...(bad.length ? { bad: bad.slice(0, 6) } : {}) }
}
let seq = 0
async function heavy(n, cmd, check) {
  n.ms = []; n.bad = []; n.held = []
  const c = cpu()
  for (let i = 0; i < OUTS; i++) {
    const id = `h${Date.now().toString(36)}${seq++}`
    await run('clear'); await sleep(300)
    await type(`${cmd}; echo done-${id}-$((40+2))`, false)
    const t = Date.now()
    await d.app.page.keyboard.press('Enter')
    let ok = true
    try { await d.see(new RegExp(`done-${id}-42`), 40000) } catch { ok = false }
    const ms = Date.now() - t
    await sleep(700)
    const r = ok ? await check() : { bad: ['froze'] }
    n.held.push(r.held); if (ok) n.ms.push(ms)
    if (r.bad) { await sleep(4000); n.bad.push({ i, first: r.bad, later: await check().catch((e) => e.message) }); log('BAD', n.bad.at(-1)); await d.shot(`bad-${id}`); await d.newTerminal() }
  }
  n.cpuMs = cpu() - c
}
const more = async (want) => { while ((await d.tabs().count()) < want) await d.newTerminal(500) }
d.profile(); d.policy(ARM === 'node' ? 'node' : 'bun')
d.sh('rm -f /tmp/m[a-z0-9]*; sync; echo 3 | sudo tee /proc/sys/vm/drop_caches >/dev/null', false)
const right = () => d.wantArm(ARM === 'node' ? 'node' : 'bun')
await step('first start', async (n) => { await usable(); n.daemon = await d.until('the right daemon', right, 5000) }, F)
// A restart, so idle means a service that did nothing yet.
await step('memory idle, 5 terminals', async (n) => {
  await d.quit(); d.stopDaemon(); await usable(); await d.clear(); await d.openProject()
  await more(5); n.tabs = await d.tabs().count()
  await quiet(60000); read('idle60', n); await quiet(330000); read('idle390', n)
}, F)
await step('still the right daemon', async (n) => { n.daemon = right(); n.markers = d.markers(); must(!n.markers, n.markers) })
await d.quit(); d.stopDaemon()
process.exit(0)
