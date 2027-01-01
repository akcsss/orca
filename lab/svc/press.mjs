/* RULE-press.md: one session of one arm: the whole app at rest, with its helpers running, and when memory runs short. */
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import * as d from './drive.mjs'
const { step, type, must, sleep, log } = d
const TRIAL = !!process.env.TRIAL, ARM = d.ARM, F = { fatal: true }, CYCLES = TRIAL ? 3 : 12
const CAPS = (process.env.CAPS || '').split(' ').filter(Boolean).map(Number)
const root = (cmd) => { const r = spawnSync('sudo', ['sh', '-c', cmd], { encoding: 'utf8', timeout: 120000 }); return { ok: r.status === 0, out: r.stdout.trim(), err: r.stderr.trim() } }
const U = `/sys/fs/cgroup/user.slice/user-${process.getuid()}.slice/user@${process.getuid()}.service`
const cg = (pid) => '/sys/fs/cgroup' + fs.readFileSync(`/proc/${pid}/cgroup`, 'utf8').trim().split('::')[1]
const right = () => d.wantArm(ARM)
const MB = (k) => Math.round(k / 102.4) / 10
const stat = (g) => { const o = Object.fromEntries(root(`cat ${g}/memory.stat`).out.split('\n').map((l) => l.split(' '))); return { now: MB(+root(`cat ${g}/memory.current`).out / 1024), swap: MB(+root(`cat ${g}/memory.swap.current`).out / 1024), anon: MB(o.anon / 1024), file: MB(o.file / 1024), refaults: +o.workingset_refault_file + +o.workingset_refault_anon, majflt: +o.pgmajfault } }
// Shared pages once: PSS splits each page over its users, so the sum over all Orca programs holds it once.
const read = () => {
  const all = JSON.parse(spawnSync('sudo', ['python3', '-I', `${d.HERE}/smaps.py`, '/opt/Orca/'], { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout), by = new Map(all.map((p) => [p.pid, p])), dm = right().pid
  const mine = (p) => { for (let q = p, i = 0; q && i < 20; q = by.get(q.ppid), i++) if (q.pid === dm || /orca-terminal-host/.test(q.exe)) return true; return false }
  const orca = all.filter((p) => p.exe.startsWith('/opt/Orca/'))
  const sum = (l) => { const o = { n: l.length, ram: 0, swap: 0, own: 0, electron: 0, runtime: 0 }; for (const p of l) { for (const k of ['own', 'program', 'files']) { o.ram += p[k].Pss; o.swap += p[k].SwapPss; o.own += p[k].Anonymous } o[/orca-runtime/.test(p.exe) ? 'runtime' : 'electron'] += p.program.Pss - p.program.Pss_Dirty } for (const k of ['ram', 'swap', 'own', 'electron', 'runtime']) o[k] = MB(o[k]); return o }
  return { daemon: sum(orca.filter((p) => p.pid === dm)), service: sum(orca.filter(mine)), helpers: sum(orca.filter((p) => !mine(p) && /orca-runtime/.test(p.exe))), all: sum(orca), group: stat(U), runs: orca.filter((p) => /orca-runtime/.test(p.exe) || /daemon-entry/.test(p.cmd)).map((p) => `${p.exe.split('/').at(-1)} ${/internal-child (\S+)/.exec(p.cmd)?.[1] ?? /(daemon-entry|worker-host\S*)/.exec(p.cmd)?.[0] ?? ''} ${MB(p.own.Pss + p.program.Pss + p.files.Pss)}`) }
}
const key = async () => {
  const wait = d.app.page.evaluate(() => new Promise((done) => {
    const rows = [...document.querySelectorAll('.xterm-rows')].find((r) => r.checkVisibility() && r.offsetParent)
    let t = 0
    const k = () => (t = performance.now()), end = (v) => { o.disconnect(); removeEventListener('keydown', k, true); done(v) }
    const o = new MutationObserver(() => t && end(performance.now() - t))
    addEventListener('keydown', k, true); o.observe(rows, { childList: true, subtree: true, characterData: true }); setTimeout(() => end(-1), 20000)
  }))
  await sleep(30); await d.app.page.keyboard.press('x')
  const v = Math.round((await wait) * 10) / 10
  await sleep(90); return v
}
// What a user does after Orca sat idle: a key, more keys, a new terminal.
const use = async (n) => {
  n.first.push(await key()); for (let i = 0; i < 8; i++) n.next.push(await key())
  await d.app.page.keyboard.press('Control+u')
  const c = await d.tabs().count(), t = Date.now()
  await d.app.page.keyboard.press('Control+t')
  await d.until('tab', async () => (await d.tabs().count()) > c, 30000, 10)
  await d.until('prompt', async () => /\$/.test(await d.screen()), 30000, 10)
  n.terminal.push(Date.now() - t); await sleep(400); await type('exit'); await d.until('tab gone', async () => (await d.tabs().count()) === c, 20000, 50); await d.pick(0); await sleep(300)
}
const fresh = () => ({ first: [], next: [], terminal: [] })
const cycles = async (n, before) => { Object.assign(n, fresh()); for (let i = 0; i < CYCLES; i++) { await before(n, i); await use(n) } must([...n.first, ...n.next].every((v) => v > 0), 'a key was never drawn'); right() }
const five = async () => {
  await d.start(); await d.openProject.quick(); await d.until('a prompt', async () => /\$/.test(await d.screen()), 90000, 20)
  await d.clear(); await d.openProject(); while ((await d.tabs().count()) < 5) await d.newTerminal(500)
  await d.pick(0); await d.until('daemon', right, 8000)
}
d.profile(); d.policy(ARM)
if (fs.existsSync('/tmp/corpus')) d.sh(`cp -r /tmp/corpus/.claude /tmp/corpus/.codex ${process.env.LABHOME}/`)
d.sh('rm -f /tmp/m[a-z0-9]*; sync; echo 3 | sudo tee /proc/sys/vm/drop_caches >/dev/null', false)
root(`echo max > ${U}/memory.max`)
await step('start, 5 terminals', async (n) => {
  await d.start(); await d.openProject.quick(); await d.until('a prompt', async () => /\$/.test(await d.screen()), 90000, 20); await d.until('daemon', right, 8000)
  await d.quit(); d.stopDaemon(); await five(); n.daemon = await d.until('daemon', right, 8000)
  n.groups = { app: cg(d.app.child.pid), daemon: cg(n.daemon.pid) }
  must(n.groups.app.startsWith(U) && n.groups.daemon.startsWith(U), `outside the group ${JSON.stringify(n.groups)}`)
}, F)
await step('rest', async (n) => { await sleep(TRIAL ? 60000 : 390000); Object.assign(n, read()) }, F)
await step('use, enough memory', (n) => cycles(n, () => sleep(TRIAL ? 1000 : 5000)))
for (const cap of CAPS) await step(`cap ${cap}`, async (n) => {
  root(`echo ${cap}M > ${U}/memory.max`)
  try { await sleep(TRIAL ? 15000 : 60000); n.start = read(); await cycles(n, () => sleep(TRIAL ? 2000 : 10000)); n.end = read(); n.oom = root(`cat ${U}/memory.events`).out.replaceAll('\n', ' ') } finally { root(`echo max > ${U}/memory.max`) }
})
// Everything the kernel can take from the terminal service alone, then use it: the price by itself.
await step('service squeezed', (n) => cycles(n, async (n) => {
  const ids = [right().pid, ...d.daemon().hosts.map((x) => x.pid)]
  n.asked = root(`python3 -I ${d.HERE}/pageout.py ${ids.join(' ')}`).out; await sleep(1500)
  ;(n.left ??= []).push(read().service)
}))
await step('everything squeezed', (n) => cycles(n, async (n) => { n.reclaim = root(`echo 4G > ${U}/memory.reclaim`).err.slice(-60); await sleep(1500); const r = read(); (n.left ??= []).push({ service: r.service, all: r.all, group: r.group }) }))
await step('still the right daemon', async (n) => { n.daemon = right(); n.markers = d.markers(); must(!n.markers, n.markers) })
// A new session, so nothing is still in swap from above.
await step('second session', async (n) => { await d.quit(); d.stopDaemon(); await five(); n.daemon = right(); await sleep(TRIAL ? 30000 : 120000); Object.assign(n, read()) }, F)
// The app's own calls, as its Usage and History pages make them; the helpers stop again when unused.
await step('helpers running', async (n) => {
  const go = () => d.api(`Promise.allSettled([window.api.claudeUsage.setEnabled({ enabled: true }).then(() => window.api.claudeUsage.refresh({ force: true })), window.api.codexUsage.setEnabled({ enabled: true }).then(() => window.api.codexUsage.refresh({ force: true })), window.api.aiVault.listSessions({ limit: 200, force: true })]).then((r) => r.map((x) => x.status + ' ' + (x.reason?.message ?? JSON.stringify(x.value ?? null).slice(0, 160))))`)
  n.calls = await go(); await sleep(20000); await go(); await sleep(40000); Object.assign(n, read())
  must(n.runs.filter((r) => /^orca-runtime (?!daemon)/.test(r)).length >= 2, `helpers: ${n.runs}`)
})
await step('helpers, 7 minutes later', async (n) => { await sleep(TRIAL ? 20000 : 400000); Object.assign(n, read()) })
await step('still the right daemon, second session', async (n) => { n.daemon = right(); n.markers = d.markers(); must(!n.markers, n.markers) })
await d.quit(); d.stopDaemon(); process.exit(0)
