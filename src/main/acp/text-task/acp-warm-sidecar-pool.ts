import { waitForPromiseWithSignal } from '../../../shared/concurrency/abort-signal-reason'
import type { AgentSessionAccountHome } from '../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { AcpStructuredConnection } from '../process/acp-structured-connection'
import type { AcpStructuredSessionAdapterDeps } from '../session/acp-structured-session-adapter-deps'
import { executeWarmSidecarTurn } from './acp-warm-sidecar-turn'
import {
  closeRetainedWarmSidecars,
  disposeWarmSidecarWorker,
  openWarmSidecarWorker,
  type WarmSidecarWorker
} from './acp-warm-sidecar-worker'

const DEFAULT_IDLE_TIMEOUT_MS = 5 * 60_000
const DEFAULT_MAX_WORKERS = 2
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000
const DEFAULT_BREAKER_THRESHOLD = 3
const DEFAULT_BREAKER_COOLDOWN_MS = 2 * 60_000

type BreakerState = { failures: number; openUntil: number }

export type AcpWarmSidecarPoolOptions = {
  idleTimeoutMs?: number
  maxWorkers?: number
  requestTimeoutMs?: number
  breakerThreshold?: number
  breakerCooldownMs?: number
  now?: () => number
}

/** Keeps up to `maxWorkers` warm, isolated, tool-free ACP processes for fast prompt suggestions. */
export class AcpWarmSidecarPool {
  private readonly workers = new Map<string, WarmSidecarWorker>()
  private readonly opening = new Map<string, Promise<WarmSidecarWorker | null>>()
  private readonly breakers = new Map<string, BreakerState>()
  private readonly retainedFailed = new Set<AcpStructuredConnection>()
  private readonly inFlightRuns = new Set<Promise<string | null>>()
  private readonly pendingDisposals = new Set<Promise<boolean>>()
  private readonly shutdown = new AbortController()
  private readonly idleTimeoutMs: number
  private readonly maxWorkers: number
  private readonly requestTimeoutMs: number
  private readonly breakerThreshold: number
  private readonly breakerCooldownMs: number
  private readonly now: () => number

  constructor(
    private readonly deps: Pick<
      AcpStructuredSessionAdapterDeps,
      'spec' | 'textTaskLaunch' | 'connect' | 'dataDirectory' | 'logger'
    > & {
      preparePrivateTempConnect?: (
        closedBeforeSpawn: () => void
      ) => Promise<AcpStructuredSessionAdapterDeps['connect']>
    },
    options: AcpWarmSidecarPoolOptions = {}
  ) {
    this.idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS
    this.maxWorkers = options.maxWorkers ?? DEFAULT_MAX_WORKERS
    this.requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
    this.breakerThreshold = options.breakerThreshold ?? DEFAULT_BREAKER_THRESHOLD
    this.breakerCooldownMs = options.breakerCooldownMs ?? DEFAULT_BREAKER_COOLDOWN_MS
    this.now = options.now ?? Date.now
  }

  run(input: {
    accountHome: AgentSessionAccountHome
    prompt: string
    model?: string
    signal?: AbortSignal
    shouldExecute?: () => boolean
  }): Promise<string | null> {
    const task = this.runTracked(input)
    this.inFlightRuns.add(task)
    return task.finally(() => {
      this.inFlightRuns.delete(task)
    })
  }

  async closeAll(): Promise<boolean> {
    this.shutdown.abort()
    await Promise.allSettled([...this.opening.values(), ...this.inFlightRuns])
    const list = [...this.workers.values()]
    this.workers.clear()
    const workerResults = await Promise.all(list.map((worker) => this.disposeWorker(worker)))
    const disposalResults = await Promise.all(this.pendingDisposals)
    const retainedClosed = await closeRetainedWarmSidecars(this.retainedFailed)
    return workerResults.every(Boolean) && disposalResults.every(Boolean) && retainedClosed
  }

  private async runTracked(input: {
    accountHome: AgentSessionAccountHome
    prompt: string
    model?: string
    signal?: AbortSignal
    shouldExecute?: () => boolean
  }): Promise<string | null> {
    if (
      this.shutdown.signal.aborted ||
      input.signal?.aborted ||
      input.shouldExecute?.() === false
    ) {
      return null
    }
    const key = JSON.stringify(input.accountHome)
    const breaker = this.breakers.get(key)
    if (breaker && breaker.openUntil > this.now()) {
      return null
    }
    const signal = input.signal
      ? AbortSignal.any([this.shutdown.signal, input.signal])
      : this.shutdown.signal

    let worker: WarmSidecarWorker | null = null
    try {
      worker = await this.acquireWorker(key, input.accountHome, signal, input.shouldExecute)
      if (!worker || this.shutdown.signal.aborted) {
        return null
      }
      const active = worker
      active.inFlight += 1
      try {
        const result = await this.enqueueOnWorker(active, async () => {
          if (active.disposed || this.shutdown.signal.aborted) {
            return null
          }
          this.clearIdleTimer(active)
          try {
            return await executeWarmSidecarTurn({
              connection: active.connection,
              cwd: active.cwd,
              authMethodId: active.authMethodId,
              spec: this.deps.spec,
              logger: this.deps.logger,
              prompt: input.prompt,
              model: input.model,
              requestTimeoutMs: this.requestTimeoutMs,
              signal,
              shouldExecute: input.shouldExecute,
              onTainted: () => {
                active.tainted = true
              }
            })
          } finally {
            if (!active.disposed && !active.tainted && !active.connection.exited) {
              this.touchIdleTimer(active)
            }
          }
        })
        if (active.tainted) {
          await this.disposeWorker(active)
        }
        if (result !== null && !active.tainted && !active.disposed) {
          this.breakers.delete(key)
        }
        return result
      } finally {
        active.inFlight = Math.max(0, active.inFlight - 1)
      }
    } catch (error) {
      if (worker?.tainted) {
        await this.disposeWorker(worker)
      }
      if (signal.aborted || input.shouldExecute?.() === false) {
        return null
      }
      this.recordFailure(key)
      if (worker) {
        await this.disposeWorker(worker)
      }
      this.deps.logger?.warn('Warm ACP prompt suggestion failed', {
        scope: 'acp-warm-sidecar',
        agent: this.deps.spec.agent,
        error
      })
      return null
    }
  }

  private recordFailure(key: string): void {
    const failures = (this.breakers.get(key)?.failures ?? 0) + 1
    this.breakers.set(key, {
      failures,
      openUntil: failures >= this.breakerThreshold ? this.now() + this.breakerCooldownMs : 0
    })
  }

  private async acquireWorker(
    key: string,
    accountHome: AgentSessionAccountHome,
    signal: AbortSignal,
    shouldExecute?: () => boolean
  ): Promise<WarmSidecarWorker | null> {
    const existing = this.workers.get(key)
    if (existing && !existing.disposed && !existing.tainted && !existing.connection.exited) {
      this.touchIdleTimer(existing)
      return existing
    }
    if (existing) {
      await this.disposeWorker(existing)
    }
    const inFlightOpen = this.opening.get(key)
    if (inFlightOpen) {
      const joined = await waitForPromiseWithSignal(inFlightOpen, signal)
      if (joined && !joined.disposed && !joined.tainted && !joined.connection.exited) {
        return joined
      }
      return null
    }
    if (!this.evictIdleIfFull()) {
      return null
    }
    const openPromise = openWarmSidecarWorker({
      key,
      accountHome,
      deps: this.deps,
      requestTimeoutMs: this.requestTimeoutMs,
      now: this.now,
      signal: this.shutdown.signal,
      onExit: (exited) => {
        void this.disposeWorker(exited)
      },
      onUnprovenClose: (conn) => {
        this.retainedFailed.add(conn)
      }
    })
      .then(async (worker) => {
        if (!worker) {
          return null
        }
        if (this.shutdown.signal.aborted) {
          await this.disposeWorker(worker)
          return null
        }
        this.workers.set(key, worker)
        this.touchIdleTimer(worker)
        return worker
      })
      .finally(() => {
        if (this.opening.get(key) === openPromise) {
          this.opening.delete(key)
        }
      })
    this.opening.set(key, openPromise)
    const worker = await waitForPromiseWithSignal(openPromise, signal)
    if (!worker || signal.aborted || shouldExecute?.() === false) {
      return null
    }
    return worker
  }

  private enqueueOnWorker<T>(worker: WarmSidecarWorker, task: () => Promise<T>): Promise<T> {
    const next = worker.chain.then(task, task)
    worker.chain = next.then(
      () => undefined,
      () => undefined
    )
    return next
  }

  private evictIdleIfFull(): boolean {
    while (this.workers.size + this.opening.size >= this.maxWorkers) {
      let oldestIdle: WarmSidecarWorker | undefined
      for (const worker of this.workers.values()) {
        if (worker.inFlight > 0) {
          continue
        }
        if (!oldestIdle || worker.lastUsedAt < oldestIdle.lastUsedAt) {
          oldestIdle = worker
        }
      }
      if (!oldestIdle) {
        return false
      }
      this.workers.delete(oldestIdle.key)
      void this.disposeWorker(oldestIdle)
    }
    return true
  }

  private clearIdleTimer(worker: WarmSidecarWorker): void {
    if (worker.idleTimer) {
      clearTimeout(worker.idleTimer)
      worker.idleTimer = null
    }
  }

  private touchIdleTimer(worker: WarmSidecarWorker): void {
    this.clearIdleTimer(worker)
    worker.lastUsedAt = this.now()
    const timer = setTimeout(() => {
      if (worker.inFlight === 0) {
        void this.disposeWorker(worker)
      }
    }, this.idleTimeoutMs)
    timer.unref?.()
    worker.idleTimer = timer
  }

  private disposeWorker(worker: WarmSidecarWorker): Promise<boolean> {
    const task = disposeWarmSidecarWorker(worker, this.workers, this.retainedFailed, (w) =>
      this.clearIdleTimer(w)
    )
    this.pendingDisposals.add(task)
    return task.finally(() => {
      this.pendingDisposals.delete(task)
    })
  }
}
