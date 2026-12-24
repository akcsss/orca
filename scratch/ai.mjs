/* oxlint-disable -- throwaway proof scripts on a branch that is never merged */
// ai.mjs : the same proof for the AppImage
import { start as st, prestage, genRoot, leaks, mainPid } from './drv.mjs'
import {
  policy,
  ON,
  KILL,
  fresh,
  ready,
  say,
  mark,
  stop,
  has,
  srv,
  h,
  C,
  log,
  clean,
  quit,
  pidrec,
  hostpid,
  exe,
  alive,
  sleep,
  waitFor,
  fs,
  W,
  jit,
  ok,
  logs
} from './jd.mjs'
const P = h + '/app/Orca.AppImage'
process.env.APPDIR_T = W + '/v/323/opt/Orca'
const IMG = {
  321: W + '/dl/orca-linux.AppImage',
  323: W + '/pkg/1.4.323/orca-linux.AppImage',
  324: W + '/pkg/1.4.324/orca-linux.AppImage'
}
const put = (v) => {
  fs.mkdirSync(h + '/app', { recursive: true })
  fs.copyFileSync(IMG[v], P + '.new')
  fs.chmodSync(P + '.new', 0o755)
  fs.renameSync(P + '.new', P)
  log('AppImage is now', v)
}
const start = async (o = {}) => {
  const a = await st(h, P, null, {
    extra: { ORCA_DAEMON_JIT_RUNTIME_URL: `http://127.0.0.1:${srv.port}/f.zst`, ...o }
  })
  a.ms = Date.now() - a.t0
  return a
}
const kind = () => {
  const r = pidrec(h)
  if (!r || !alive(r.pid)) return 'none'
  const e = exe(r.pid)
  return /orca-daemon-runtime/.test(e)
    ? 'JIT'
    : /node-runtime/.test(e)
      ? 'NODE-copy'
      : /mount_/.test(e)
        ? 'mount:' + e.split('/').pop()
        : e
}
const seed = (v) => {
  fs.mkdirSync(`${C}/runtime/bun-aot/1.4.${v}`, { recursive: true })
  fs.copyFileSync(`${W}/ddrt/rel-1.4.${v}/orca-daemon-runtime`, jit('1.4.' + v))
  fs.chmodSync(jit('1.4.' + v), 0o755)
  chk(v)
}
const chk = (v) => {
  const f = jit('1.4.' + v),
    i = fs.statSync(f)
  fs.writeFileSync(f + '.checked', [f, i.dev, i.ino, i.size, i.mtimeMs].join('\0'))
}
const info = (n) => {
  const p = pidrec(h).pid,
    hp = hostpid(h),
    e = fs
      .readFileSync(`/proc/${p}/environ`, 'utf8')
      .split('\0')
      .filter((x) => /RESOURCES|HOST_BIN|APPDIR|APPIMAGE/.test(x))
      .map((x) => x.replace(h, '~'))
  log(
    n,
    kind(),
    pidrec(h).appVersion,
    '| host exe',
    exe(hp).replace(h, '~'),
    '| mount leaks daemon',
    JSON.stringify(leaks(p)),
    'host',
    JSON.stringify(leaks(hp)),
    '|',
    e.join(' ')
  )
}
const leases = () => {
  const d = h + '/.cache/orca/appimage/leases'
  return fs.existsSync(d) ? fs.readdirSync(d) : []
}
log('## AppImage: update from 1.4.321, terminal open')
fresh()
policy(ON)
srv.ver = '1.4.323'
put(321)
let a = await start()
let t = await ready()
const m = await mark(t)
log('321 daemon', kind())
await stop(a)
put(323)
a = await start()
await sleep(4000)
t = await ready()
ok('shell survives', (await say(t, 'A1')) === m, kind() + ' ' + pidrec(h).appVersion)
ok('downloads', await waitFor(() => has('1.4.323'), 90000))
log('copy extracted', !!(await waitFor(() => fs.existsSync(genRoot(h, P)), 60000)))
log(logs(a).join('\n'))
await stop(a)
log('## next update to 1.4.324, file fetched in advance')
seed(324)
put(324)
prestage(h, P, P)
a = await start()
await sleep(5000)
t = await ready()
ok(
  'JIT daemon, same shell',
  kind() === 'JIT' && (await say(t, 'A2')) === m,
  kind() + ' ' + pidrec(h).appVersion
)
info('daemon')
log(logs(a).join('\n'))
const p = pidrec(h).pid
ok(
  'holds a lease on the copy',
  leases().some((l) => l.includes(`.${p}.`)),
  leases().join()
)
await stop(a)
ok('daemon outlives the window and its mount', alive(p) && kind() === 'JIT')
a = await start()
t = await ready()
ok('reopen: same daemon, same shell', pidrec(h).pid === p && (await say(t, 'A3')) === m)
log('## crash')
process.kill(p, 'SIGKILL')
await waitFor(() => pidrec(h)?.pid !== p && kind() !== 'none', 20000)
await sleep(2500)
t = await ready()
ok('JIT again, terminal answers', kind() === 'JIT' && !!(await say(t, 'A4')), kind())
const m2 = await mark(t)
log('## kill switch while live')
const p2 = pidrec(h).pid
await stop(a)
policy(KILL)
a = await start()
t = await ready()
ok('live daemon stays', pidrec(h).pid === p2 && (await say(t, 'A5')) === m2)
await stop(a)
process.kill(p2, 'SIGTERM')
await sleep(2500)
a = await start()
t = await ready()
ok('next is Node from the copy', kind() === 'NODE-copy' && !!(await say(t, 'A6')), kind())
ok('file cleaned', await waitFor(() => !has('1.4.324'), 80000))
await stop(a)
log('## broken file')
clean(h)
await sleep(500)
policy(ON)
seed(324)
fs.writeFileSync(jit('1.4.324'), '#!/bin/sh\nexit 3\n')
chk(324)
a = await start()
t = await ready()
ok('Node from the copy', kind() === 'NODE-copy' && !!(await say(t, 'A7')), kind())
log(logs(a).join('\n'))
await stop(a)
log('## downgrade to 1.4.321 from a JIT daemon')
clean(h)
await sleep(500)
fs.rmSync(C + '/runtime/bun-aot-failures', { recursive: true, force: true })
seed(324)
a = await start()
t = await ready()
ok('on JIT', kind() === 'JIT', kind())
const m3 = await mark(t)
await stop(a)
put(321)
a = await start()
await sleep(5000)
t = await ready()
ok('shell survives', (await say(t, 'A8')) === m3, kind() + ' ' + pidrec(h).appVersion)
log(logs(a).join('\n'))
await stop(a)
clean(h)
process.exit(0)
