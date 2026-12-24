/* oxlint-disable -- throwaway proof scripts on a branch that is never merged */
import { DaemonClient } from '../src/main/daemon/transport/client/daemon-client'
import { spawn, execFile } from 'node:child_process'
import fs from 'node:fs'
import { randomUUID as ru } from 'node:crypto'
const [, , N, out, ROOT] = process.argv as string[]
const APP = process.env.APP!,
  R = APP + '/resources',
  G = ROOT + '/gen',
  EN = R + '/app.asar.unpacked/out/main/daemon-entry.js'
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
  q = (a: number[], p: number) =>
    [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))]
const mem = async (p: number) => {
  const f = fs.readFileSync(`/proc/${p}/smaps_rollup`, 'utf8'),
    g = (k: string) => +(f.match(new RegExp('^' + k + ':\\s+(\\d+)', 'm'))?.[1] ?? 0) / 1024
  const st = fs.readFileSync(`/proc/${p}/stat`, 'utf8').split(') ')[1].split(' ')
  return { priv: g('Private_Dirty') + g('Swap'), pss: g('Pss'), cpu: (+st[11] + +st[12]) * 10 }
}
const load = async () => +fs.readFileSync('/proc/loadavg', 'utf8').split(' ')[0]
const KINDS = ['plain', 'colour', 'redraw', 'unicode'],
  ARMS = (process.env.ARMS || 'node,jit').split(',')
for (let i = 0; i < +N; i++)
  for (const arm of i % 2 ? [...ARMS].reverse() : ARMS) {
    const d = `${ROOT}/h/b${i}${arm}`
    fs.rmSync(d, { recursive: true, force: true })
    fs.mkdirSync(d + '/daemon', { recursive: true, mode: 0o700 })
    const S = d + '/daemon/d.sock',
      T = d + '/daemon/d.token'
    const args = [
      '--socket',
      S,
      '--token',
      T,
      '--pid-record',
      d + '/daemon/d.pid',
      '--launch-nonce',
      ru(),
      '--entry-path',
      EN,
      '--app-version',
      '1.4.323',
      '--spawner-exec-path',
      APP + '/orca-ide'
    ]
    const env: any = {
      HOME: d,
      PATH: '/usr/bin:/bin',
      LANG: 'C.UTF-8',
      SHELL: '/bin/bash',
      ORCA_USER_DATA_PATH: d,
      MALLOC_ARENA_MAX: '2',
      ELECTRON_RUN_AS_NODE: '1',
      ORCA_TELEMETRY_DISABLED: '1',
      DO_NOT_TRACK: '1'
    }
    if (arm !== 'node')
      Object.assign(env, {
        BUN_OPTIONS: '--smol',
        BUN_JSC_forceRAMSize: String(256 * 1024 * 1024),
        ORCA_APP_RESOURCES_PATH: R,
        ORCA_TERMINAL_HOST_BIN: R + '/bin/orca-terminal-host'
      })
    const rec: any = { i, arm, load: await load(), cells: {} },
      t0 = performance.now()
    const c = spawn(
      arm === 'node' ? APP + '/orca-ide' : process.env.JIT!,
      arm === 'node'
        ? ['--max-semi-space-size=4', EN, ...args]
        : ['--orca-internal-child', 'daemon-entry', ...args],
      { cwd: d, env, detached: true, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] }
    )
    let err = ''
    c.stderr!.on('data', (b) => (err += b))
    let host = 0,
      cl: any
    try {
      await new Promise<void>((r, j) => {
        c.on('message', (m: any) => m.type === 'ready' && r())
        c.on('exit', (x) => j(new Error('exit ' + x + err)))
        setTimeout(() => j(new Error('not ready ' + err)), 60000)
      })
      rec.ready = performance.now() - t0
      cl = new DaemonClient({ socketPath: S, tokenPath: T } as any)
      await cl.ensureConnected()
      const on: Record<string, (x: string) => void> = {}
      cl.onEvent((e: any) => {
        if (e.event === 'data')
          on[e.sessionId ?? e.payload?.sessionId]?.(String(e.payload?.data ?? ''))
      })
      const w = (id: string, data: string) => cl.notify('write', { sessionId: id, data })
      const until = (id: string, m: string, ms = 90000) => {
        let tail = ''
        return Promise.race([
          new Promise<boolean>(
            (r) =>
              (on[id] = (x) => {
                const y = tail + x
                tail = y.slice(-64)
                if (y.includes(m)) r(true)
              })
          ),
          sleep(ms).then(() => false)
        ])
      }
      const open = async (cmd: string) => {
        const id = ru()
        const t = performance.now()
        const first = new Promise<void>((r) => (on[id] = () => r()))
        await cl.request('createOrAttach', { sessionId: id, cols: 120, rows: 30, cwd: d })
        await Promise.race([first, sleep(15000)])
        const ms = performance.now() - t
        await sleep(800)
        on[id] = () => {}
        w(id, cmd + '\r')
        await sleep(300)
        return [id, ms] as [string, number]
      }
      await sleep(2000)
      rec.mem0 = await mem(c.pid!)
      const [A, ms] = await open("PS1='$ '; stty -echo")
      rec.firstTerm = ms
      const [B] = await open('cat')
      try {
        host = JSON.parse(fs.readFileSync(d + '/daemon/pty-host-v2.pid', 'utf8')).pid
      } catch {}
      await sleep(500)
      rec.memT = await mem(c.pid!)
      const run = async (name: string, mark: string) => {
        const p = until(A, 'Z' + mark + 'Q'),
          t = performance.now()
        w(
          A,
          `cat ${name
            .split(' ')
            .map((n) => G + '/' + n)
            .join(' ')}; printf '\\033[0m\\nZ%s' '${mark}Q'\r`
        )
        return (await p) ? performance.now() - t : null
      }
      for (const k of KINDS) await run(k + '-1m', 'warm' + k)
      const cells = KINDS.flatMap((k) => ['8m', '23m'].map((s) => k + '-' + s))
      if (i % 2) cells.reverse()
      for (const n of cells) {
        const m0 = await mem(c.pid!)
        const t = await run(n, 'c' + n.replace('-', ''))
        const m1 = await mem(c.pid!)
        rec.cells[n] = [t, m1.cpu - m0.cpu, m1.priv]
      }
      const echo = async (n: number, stop?: () => boolean) => {
        const lat: number[] = []
        for (let j = 0; j < n && !stop?.(); j++) {
          const t = performance.now()
          const p = new Promise<number>((r) => (on[B] = () => r(performance.now() - t)))
          w(B, 'x')
          lat.push(await Promise.race([p, sleep(5000).then(() => 5000)]))
          await sleep(15)
        }
        return lat
      }
      const idle = await echo(100)
      rec.typeIdle = [q(idle, 0.5), q(idle, 0.95)]
      let done = false
      const fl = run('plain-23m colour-23m plain-23m colour-23m', 'flood').then(() => (done = true))
      await sleep(300)
      const busy = await echo(600, () => done)
      await fl
      rec.typeFlood = [q(busy, 0.5), q(busy, 0.95), Math.max(...busy), busy.length]
      rec.ctrlc = []
      for (let k = 0; k < 10; k++) {
        let last = 0
        on[A] = () => (last = performance.now())
        w(A, `cat ${G}/plain-23m ${G}/colour-23m ${G}/plain-23m ${G}/colour-23m\r`)
        await sleep(500 + 13 * k)
        const t = performance.now()
        w(A, '\x03')
        await sleep(400)
        while (performance.now() - last < 400) await sleep(20)
        rec.ctrlc.push(Math.max(0, last - t))
      }
      rec.mem1 = await mem(c.pid!)
      await sleep(20000)
      rec.mem20 = await mem(c.pid!)
      const ids: string[] = []
      for (let k = 0; k < 23; k++) ids.push((await open("PS1='$ '; stty -echo"))[0])
      for (const id of ids) {
        const p = until(id, 'ZfillQ')
        w(id, `cat ${G}/colour-1m; printf 'Z%s' fillQ\r`)
        if (!(await p)) throw new Error('fill')
      }
      await sleep(25000)
      rec.memFull = await mem(c.pid!)
    } catch (e: any) {
      rec.error = String(e?.stack ?? e).slice(0, 600) + ' | ' + err.slice(0, 600)
    }
    fs.appendFileSync(out, JSON.stringify(rec) + '\n')
    c.removeAllListeners('exit')
    try {
      cl?.disconnect()
    } catch {}
    for (const p of [c.pid, host])
      if (p)
        try {
          process.kill(p, 'SIGKILL')
        } catch {}
    await sleep(1500)
    try {
      fs.rmSync(d, { recursive: true, force: true })
    } catch {}
  }
console.log('BENCH-DONE')
process.exit(0)
