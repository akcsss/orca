/* oxlint-disable -- throwaway proof scripts on a branch that is never merged */
import { spawn, execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
export const W = os.homedir() + '/.cache/bunaot-appimage'
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const rd = (p) => {
  try {
    return fs.readFileSync(p, 'utf8')
  } catch {
    return ''
  }
}
export const alive = (pid) =>
  fs.existsSync(`/proc/${pid}`) && !/^State:\s+Z/m.test(rd(`/proc/${pid}/status`))
export const exe = (pid) => {
  try {
    return fs.readlinkSync(`/proc/${pid}/exe`)
  } catch (e) {
    return 'gone'
  }
}
export const appProcs = (h) => {
  // every process whose HOME is h
  const r = []
  for (const p of fs.readdirSync('/proc'))
    if (/^\d+$/.test(p)) {
      const e = rd(`/proc/${p}/environ`)
      if (e.split('\0').includes('HOME=' + h)) r.push(+p)
    }
  return r
}
export async function start(
  h,
  img,
  bun,
  { extra = {}, args = [], wait = true, timeout = 60000 } = {}
) {
  for (const d of ['.config', '.cache']) fs.mkdirSync(`${h}/${d}`, { recursive: true })
  fs.mkdirSync(`${h}/.config/orca`, { recursive: true })
  if (bun !== null)
    fs.writeFileSync(
      `${h}/.config/orca/bun-aot-staged-helpers-policy-stable.json`,
      JSON.stringify(
        typeof bun === 'object'
          ? bun
          : { revision: 1, helpers: { 'linux-appimage-daemon': { rolloutPercent: bun ? 100 : 0 } } }
      )
    )
  const log = `${h}/run-${Date.now()}.log`,
    fd = fs.openSync(log, 'w'),
    t0 = Date.now()
  const c = spawn(
    process.env.PINCPU ? '/usr/bin/taskset' : img,
    [
      ...(process.env.PINCPU ? ['-c', process.env.PINCPU, img] : []),
      ...args,
      '--ozone-platform=x11',
      '--disable-gpu',
      '--no-sandbox',
      '--remote-debugging-port=0'
    ],
    {
      detached: true,
      stdio: ['ignore', fd, fd],
      cwd: h,
      env: {
        HOME: h,
        PATH: '/usr/bin:/bin',
        LANG: 'en_US.UTF-8',
        SHELL: '/bin/bash',
        USER: os.userInfo().username,
        XDG_RUNTIME_DIR: `/run/user/${process.getuid()}`,
        ORCA_BACKGROUND_LAUNCH: '1',
        ORCA_TELEMETRY_DISABLED: '1',
        DO_NOT_TRACK: '1',
        DISPLAY: ':187',
        ...extra
      }
    }
  )
  c.unref()
  const a = { h, img, pid: c.pid, log, t0, exited: null }
  c.on('exit', (x, s) => (a.exited = [x, s]))
  if (wait) {
    const end = Date.now() + timeout
    while (Date.now() < end && !a.exited) {
      const l = lastReady(h, t0)
      if (l) {
        a.daemon = l
        break
      }
      await sleep(50)
    }
  }
  return a
}
export function pidrec(h) {
  const d = `${h}/.config/orca/daemon`
  try {
    const f = fs
      .readdirSync(d)
      .filter((x) => /^daemon-v\d+\.pid$/.test(x))
      .sort()
      .at(-1)
    return JSON.parse(fs.readFileSync(`${d}/${f}`))
  } catch {
    return null
  }
}
export function hostpid(h) {
  try {
    return JSON.parse(fs.readFileSync(`${h}/.config/orca/daemon/pty-host-v2.pid`)).pid
  } catch {
    return null
  }
}
export function lastReady(h) {
  const r = pidrec(h)
  return r && alive(r.pid) ? r : null
}
export const runtimeOf = (pid) => {
  const e = exe(pid)
  return /node-runtime/.test(e)
    ? 'NODE-copy'
    : /bun-aot/.test(e)
      ? /\.cache\/orca\/appimage/.test(e)
        ? 'BUN-copy'
        : 'BUN-mount:' + e
      : /\.mount_|extracted/.test(e)
        ? 'ELECTRON-mount'
        : e
}
export function cli(h, ...a) {
  const r = spawnSync(`${W}/cli.sh`, [h, ...a], { encoding: 'utf8', timeout: 20000 })
  return r.stdout + r.stderr
}
export const cj = (h, ...a) => {
  const o = cli(h, ...a, '--json')
  try {
    return JSON.parse(o)
  } catch {
    return { ok: false, raw: o.slice(0, 500) }
  }
}
export const mainPid = (a) => {
  // electron main = child of the AppImage runtime, or itself
  for (const p of appProcs(a.h)) {
    const c = rd(`/proc/${p}/cmdline`).split('\0')
    if (
      /orca-ide$/.test(exe(p)) &&
      !c.some((x) => x.startsWith('--type=')) &&
      !/node-runtime/.test(exe(p)) &&
      c.some((x) => x === '--disable-gpu')
    )
      return p
  }
  return null
}
export async function quit(a, sig = 'SIGTERM') {
  const m = mainPid(a)
  if (m) process.kill(m, sig)
  const e = Date.now() + 20000
  while (Date.now() < e && (mainPid(a) || (alive(a.pid) && !a.exited))) await sleep(50)
  if (sig === 'SIGKILL') await sleep(1500)
  return { main: m, gone: !mainPid(a) }
}
export function clean(h) {
  for (let i = 0; i < 3; i++)
    for (const p of appProcs(h))
      if (p !== process.pid)
        try {
          process.kill(p, 'SIGKILL')
        } catch {}
}
export async function waitFor(f, ms = 15000) {
  const e = Date.now() + ms
  for (;;) {
    const v = await f()
    if (v) return v
    if (Date.now() > e) return null
    await sleep(100)
  }
}
import crypto from 'node:crypto'
const dg = (v) => crypto.createHash('sha256').update(v).digest('hex').slice(0, 24)
export function genRoot(h, P, file = P) {
  const s = fs.lstatSync(file)
  return `${h}/.cache/orca/appimage/${dg('generation-lease-v1\0' + P)}/${dg(`${s.dev}\0${s.ino}\0${s.size}\0${s.mtimeMs}`)}`
}
export function prestage(h, P, file) {
  const g = genRoot(h, P, file)
  if (fs.existsSync(g)) return g
  fs.mkdirSync(`${h}/.cache/orca/appimage`, { recursive: true, mode: 0o700 })
  fs.chmodSync(`${h}/.cache/orca/appimage`, 0o700)
  fs.mkdirSync(path.dirname(g), { recursive: true })
  const t = path.dirname(g) + '/.stage'
  fs.rmSync(t, { recursive: true, force: true })
  fs.mkdirSync(t)
  execFileSync(file, ['--appimage-extract'], { cwd: t, stdio: 'ignore' })
  fs.renameSync(t + '/squashfs-root', g)
  fs.rmdirSync(t)
  return g
}
export function leaks(pid) {
  const out = []
  const bad = (s) => /\.mount_|appimage_extracted/.test(s)
  const p = `/proc/${pid}`
  if (bad(exe(pid))) out.push('exe')
  for (const e of rd(p + '/environ').split('\0')) if (bad(e)) out.push('env ' + e.slice(0, 120))
  for (const l of new Set(
    rd(p + '/maps')
      .split('\n')
      .map((l) => l.split(/\s+/)[5])
      .filter((x) => x && bad(x))
  ))
    out.push('map ' + l)
  try {
    for (const f of fs.readdirSync(p + '/fd')) {
      let t = ''
      try {
        t = fs.readlinkSync(`${p}/fd/${f}`)
      } catch {}
      if (bad(t)) out.push('fd ' + t)
    }
  } catch {}
  try {
    if (bad(fs.readlinkSync(p + '/cwd'))) out.push('cwd')
  } catch {}
  return out
}
export const load = () => +rd('/proc/loadavg').split(' ')[0]
export async function calm(max = 12, ms = 300000) {
  const e = Date.now() + ms
  while (load() > max && Date.now() < e) await sleep(5000)
  return load()
}
