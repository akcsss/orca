import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Repo } from '../../shared/repository/repo-types'

const { statfs } = vi.hoisted(() => ({ statfs: vi.fn() }))
vi.mock('node:fs/promises', () => ({ statfs }))
vi.mock('electron', () => ({ webContents: { fromId: () => undefined } }))
vi.mock('../browser/guest-lifecycle/manager/browser-manager', () => ({ browserManager: {} }))

const GB = 1024 ** 3
const REPOS = 40
const WORKSPACES = 1900
const OLD = 500

function repo(i: number, extra: Partial<Repo> = {}): Repo {
  return {
    id: `r${i}`,
    path: `/home/u/src/app${i}`,
    displayName: `app${i}`,
    badgeColor: '#000',
    addedAt: 1,
    kind: 'git',
    ...extra
  }
}

function fleet(repos: Repo[]) {
  const ids = Array.from({ length: REPOS }, (_, i) => `r${i}`)
  const meta: Record<string, object> = {}
  for (let w = 0; w < WORKSPACES; w++) {
    const r = ids[w % REPOS]
    const base = w < OLD ? '/mnt/old/workspaces' : '/home/u/orca/workspaces'
    meta[`${r}::${base}/app${w % REPOS}/ws-${w}`] = {}
  }
  let metaCalls = 0
  return {
    store: {
      getSettings: () => ({ workspaceDir: '/home/u/orca/workspaces', nestWorkspaces: true }),
      getRepos: () => repos,
      getAllWorktreeMetaForHost: () => {
        metaCalls++
        return meta
      }
    },
    metaCalls: () => metaCalls
  }
}

type Mod = { readPerfNoticeSignals: (s: never) => Promise<unknown> }
const load = async (which: string): Promise<Mod> =>
  (which === 'main'
    ? await import('./perf-notice-signals-mainbase')
    : which === 'prfirst'
      ? await import('./perf-notice-signals-prfirst')
      : await import('./perf-notice-signals')) as Mod

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}

describe.runIf(process.platform !== 'win32')('low-disk bench', () => {
  beforeEach(() => {
    vi.resetModules()
    statfs.mockReset()
    statfs.mockResolvedValue({ bavail: 400, bsize: GB, blocks: 500 })
  })

  for (const which of ['main', 'pr']) {
    it(`${which}: local profile, 1900 workspaces`, async () => {
      const { readPerfNoticeSignals } = await load(which)
      const { store } = fleet(Array.from({ length: REPOS }, (_, i) => repo(i)))
      const coldTimes: number[] = []
      const statfsPerScan: number[] = []
      for (let tick = 0; tick < 20; tick++) {
        vi.resetModules()
        const m = await load(which)
        statfs.mockClear()
        const t0 = performance.now()
        const p = m.readPerfNoticeSignals(store as never)
        const sync = performance.now() - t0
        await p
        coldTimes.push(sync)
        statfsPerScan.push(statfs.mock.calls.length)
      }
      const warm: number[] = []
      await readPerfNoticeSignals(store as never)
      for (let i = 0; i < 50; i++) {
        const t0 = performance.now()
        await readPerfNoticeSignals(store as never)
        warm.push(performance.now() - t0)
      }
      console.log(
        `BENCH ${which} local statfs/scan=${statfsPerScan[0]} scanTickSyncMs=${median(coldTimes).toFixed(2)} cachedTickMs=${median(warm).toFixed(2)}`
      )
    })

    it(`${which}: remote-only profile, 1900 metadata rows`, async () => {
      const { readPerfNoticeSignals } = await load(which)
      const f = fleet(
        Array.from({ length: REPOS }, (_, i) =>
          repo(i, { executionHostId: 'ssh:box', connectionId: 'box' } as Partial<Repo>)
        )
      )
      const times: number[] = []
      for (let i = 0; i < 50; i++) {
        const t0 = performance.now()
        await readPerfNoticeSignals(f.store as never)
        times.push(performance.now() - t0)
      }
      console.log(
        `BENCH ${which} remote-only statfs=${statfs.mock.calls.length} metaLoads/50ticks=${f.metaCalls()} tickMs=${median(times).toFixed(3)}`
      )
    })

    it(`${which}: stale connectionId beside explicit local (cleanup disowns)`, async () => {
      const { readPerfNoticeSignals } = await load(which)
      const f = fleet([
        repo(0, { executionHostId: 'local', connectionId: 'old-ssh' } as Partial<Repo>)
      ])
      await readPerfNoticeSignals(f.store as never)
      console.log(`BENCH ${which} stale-conn statfs=${statfs.mock.calls.length}`)
    })

    it(`${which}: one hung volume, another disk full`, async () => {
      vi.useFakeTimers()
      statfs.mockImplementation((path: string) =>
        path.startsWith('/home/u/orca')
          ? new Promise(() => {})
          : Promise.resolve({ bavail: 1, bsize: GB, blocks: 500 })
      )
      const { readPerfNoticeSignals } = await load(which)
      const { store } = fleet(Array.from({ length: REPOS }, (_, i) => repo(i)))
      const first = readPerfNoticeSignals(store as never)
      await vi.advanceTimersByTimeAsync(16_000)
      const r1 = await first
      await vi.advanceTimersByTimeAsync(11 * 60_000)
      const second = readPerfNoticeSignals(store as never)
      await vi.advanceTimersByTimeAsync(16_000)
      const r2 = await second
      vi.useRealTimers()
      console.log(`BENCH ${which} hung first=${JSON.stringify(r1)} second=${JSON.stringify(r2)}`)
    })
  }
  for (const which of ['main', 'prfirst', 'pr']) {
    it(`${which}: dead old folder with 40 project roots, a third disk full`, async () => {
      vi.useFakeTimers()
      statfs.mockImplementation((path: string) =>
        path.startsWith('/mnt/old')
          ? new Promise(() => {})
          : path.startsWith('/data')
            ? Promise.resolve({ bavail: 1, bsize: GB, blocks: 500 })
            : Promise.resolve({ bavail: 400, bsize: GB, blocks: 500 })
      )
      const { readPerfNoticeSignals } = await load(which)
      const f = fleet(Array.from({ length: REPOS }, (_, i) => repo(i)))
      const base = f.store.getAllWorktreeMetaForHost()
      const store = {
        ...f.store,
        getAllWorktreeMetaForHost: () => ({ ...base, 'r0::/data/full/ws-x': {} })
      }
      const out: string[] = []
      for (let scan = 0; scan < 2; scan++) {
        statfs.mockClear()
        const p = readPerfNoticeSignals(store as never)
        await vi.advanceTimersByTimeAsync(16_000)
        out.push(`${JSON.stringify(await p)} statfs=${statfs.mock.calls.length}`)
        await vi.advanceTimersByTimeAsync(11 * 60_000)
      }
      vi.useRealTimers()
      console.log(`BENCH ${which} deadOld scan1=${out[0]} scan2=${out[1]}`)
    })
  }
  it('placeholder', () => expect(1).toBe(1))
})
