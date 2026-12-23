import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { waitForPromiseWithSignal } from '../../../shared/concurrency/abort-signal-reason'
import type { AgentSessionAccountHome } from '../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { acpConnectionProtocolOptions } from '../launch/acp-client-info'
import type { AcpStructuredConnection } from '../process/acp-structured-connection'
import type { AcpStructuredSessionAdapterDeps } from '../session/acp-structured-session-adapter-deps'
import { acpTextTaskLaunch } from './acp-text-task-launch'
import {
  acpTextTaskArgs,
  acpTextTaskEnv,
  denyAcpTextTaskPermission,
  rejectAcpTextTaskWork,
  TASK_ENV_TO_DELETE
} from './acp-text-task-policy'

const SIDECAR_CLIENT_INFO = { name: 'orca-prompt-suggestion', version: '1' }

export type WarmSidecarWorker = {
  key: string
  connection: AcpStructuredConnection
  cwd: string
  authMethodId?: string
  release: () => void
  idleTimer: ReturnType<typeof setTimeout> | null
  lastUsedAt: number
  chain: Promise<void>
  inFlight: number
  tainted: boolean
  disposed: boolean
  cleanupPromise: Promise<void> | null
}

export async function closeRetainedWarmSidecars(
  retainedFailed: Set<AcpStructuredConnection>
): Promise<boolean> {
  const results = await Promise.all(
    [...retainedFailed].map(async (conn) => {
      if (conn.exited) {
        retainedFailed.delete(conn)
        return true
      }
      const closed = await conn.close().catch(() => false)
      if (closed || conn.exited) {
        retainedFailed.delete(conn)
        return true
      }
      return false
    })
  )
  return results.every(Boolean)
}

export async function disposeWarmSidecarWorker(
  worker: WarmSidecarWorker,
  workers: Map<string, WarmSidecarWorker>,
  retainedFailed: Set<AcpStructuredConnection>,
  clearIdleTimer: (worker: WarmSidecarWorker) => void
): Promise<boolean> {
  const cleanupFiles = (): Promise<void> => {
    worker.cleanupPromise ??= rm(worker.cwd, { recursive: true, force: true })
      .catch(() => undefined)
      .finally(() => {
        worker.release()
      })
    return worker.cleanupPromise
  }
  if (worker.disposed) {
    if (worker.connection.exited) {
      retainedFailed.delete(worker.connection)
      await cleanupFiles()
      return true
    }
    return !retainedFailed.has(worker.connection)
  }
  worker.disposed = true
  clearIdleTimer(worker)
  if (workers.get(worker.key) === worker) {
    workers.delete(worker.key)
  }
  const closed = worker.connection.exited
    ? true
    : await worker.connection.close().catch(() => false)
  if (closed || worker.connection.exited) {
    retainedFailed.delete(worker.connection)
    await cleanupFiles()
    return true
  }
  retainedFailed.add(worker.connection)
  return false
}

export async function openWarmSidecarWorker(input: {
  key: string
  accountHome: AgentSessionAccountHome
  deps: Pick<
    AcpStructuredSessionAdapterDeps,
    'spec' | 'textTaskLaunch' | 'connect' | 'dataDirectory' | 'logger'
  > & {
    preparePrivateTempConnect?: (
      closedBeforeSpawn: () => void
    ) => Promise<AcpStructuredSessionAdapterDeps['connect']>
  }
  requestTimeoutMs: number
  now: () => number
  signal: AbortSignal
  shouldExecute?: () => boolean
  onExit: (worker: WarmSidecarWorker) => void
  onUnprovenClose: (connection: AcpStructuredConnection) => void
}): Promise<WarmSidecarWorker | null> {
  const { deps, signal, shouldExecute } = input
  const { spec, textTaskLaunch: invocation } = deps
  if (!invocation) {
    return null
  }
  const gate = spec.launchGate?.enter(signal)
  const openSignal = gate ? AbortSignal.any([gate.signal, signal]) : signal
  let released = false
  let targetRelease = (): void => {}
  const release = (): void => {
    if (!released) {
      released = true
      targetRelease()
    }
  }
  let cwd = ''
  let connection: AcpStructuredConnection | undefined
  let deadlineTimer: ReturnType<typeof setTimeout> | null = null
  const cleanupCwdAndRelease = async (): Promise<void> => {
    if (cwd) {
      await rm(cwd, { recursive: true, force: true }).catch(() => undefined)
      cwd = ''
    }
    release()
  }
  try {
    const target = await acpTextTaskLaunch(spec, input.accountHome, deps)
    if (!target) {
      return null
    }
    targetRelease = target.release
    const launch = await waitForPromiseWithSignal(
      target.prepare(invocation, () => openSignal.throwIfAborted()),
      openSignal
    )
    if (!launch || shouldExecute?.() === false) {
      release()
      return null
    }
    cwd = await mkdtemp(join(tmpdir(), 'orca-suggest-'))
    const extraArgs =
      spec.agent === 'antigravity'
        ? ['--include-default-customizations=false', '--disable-telemetry']
        : []
    const failed = new AbortController()
    const deadline = new AbortController()
    deadlineTimer = setTimeout(
      () => deadline.abort(new Error('Warm sidecar init timed out')),
      input.requestTimeoutMs
    )
    const initSignal = AbortSignal.any([openSignal, failed.signal, deadline.signal])
    const checkCurrent = (): void => {
      initSignal.throwIfAborted()
      if (shouldExecute?.() === false) {
        throw new Error('stale sidecar start')
      }
    }
    const spawn = (connect: typeof deps.connect): AcpStructuredConnection => {
      const conn = connect(
        {
          ...launch,
          env: acpTextTaskEnv(spec.agent, launch.env),
          cwd,
          args: [...acpTextTaskArgs(launch.spec), ...extraArgs],
          envToDelete: [...launch.envToDelete, ...TASK_ENV_TO_DELETE]
        },
        {
          ...acpConnectionProtocolOptions(launch.spec, SIDECAR_CLIENT_INFO),
          signIn: spec.signIn,
          onPermission: (request) =>
            spec.agent === 'antigravity'
              ? denyAcpTextTaskPermission(request)
              : rejectAcpTextTaskWork(failed),
          onRequest: () => rejectAcpTextTaskWork(failed)
        }
      )
      connection = conn
      spec.launchGate?.retain(conn)
      return conn
    }
    const opened = await waitForPromiseWithSignal(
      spec.privateTempDirectory && deps.preparePrivateTempConnect
        ? deps.preparePrivateTempConnect(checkCurrent).then(spawn)
        : Promise.resolve().then(() => {
            checkCurrent()
            return spawn(deps.connect)
          }),
      initSignal
    )
    const initialized = await waitForPromiseWithSignal(opened.initialize(), initSignal)
    const authMethodId = spec.authMethod?.({
      advertised: initialized.authMethods?.map((method) => method.id) ?? [],
      env: launch.env,
      antigravityChatAuth: launch.antigravityChatAuth
    })
    const worker: WarmSidecarWorker = {
      key: input.key,
      connection: opened,
      cwd,
      authMethodId,
      release,
      idleTimer: null,
      lastUsedAt: input.now(),
      chain: Promise.resolve(),
      inFlight: 0,
      tainted: false,
      disposed: false,
      cleanupPromise: null
    }
    opened.onExit(() => input.onExit(worker))
    return worker
  } catch (error) {
    if (connection) {
      const closed = await connection.close().catch(() => false)
      if (!closed && !connection.exited) {
        input.onUnprovenClose(connection)
        connection.onExit(() => {
          void cleanupCwdAndRelease()
        })
        throw error
      }
    }
    await cleanupCwdAndRelease()
    throw error
  } finally {
    if (deadlineTimer !== null) {
      clearTimeout(deadlineTimer)
    }
    gate?.leave()
  }
}
