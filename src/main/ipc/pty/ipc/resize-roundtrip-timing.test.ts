import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { IpcMainEvent } from 'electron'
import {
  TERMINAL_RESIZE_ROUNDTRIP_BREADCRUMBS,
  type PtyResizeAckPayload
} from '../../../../shared/terminal/pty/diagnostics/pty-resize-roundtrip-diagnostics'
import { NOTIFY_PREFIX } from '../../../daemon/protocol/daemon-rpc-contract'
import { DaemonRequestRouter } from '../../../daemon/server/daemon-request-router'
import type { IPtyProvider } from '../../../providers/pty/provider-contract'
import { mainDeliveryBreadcrumbs } from '../delivery/debug'
import { ptySizes } from '../delivery/visibility-state'
import { getLocalPtyProvider, setLocalPtyProvider } from '../provider/registry'
import { setPtyHostBindings } from '../pty-host-bindings'
import type { PtyIpcSession } from '../session'
import { installPtyResizeVisibilityIpc } from './resize-visibility'

type ResizeHandler = (
  event: IpcMainEvent,
  args: { id: string; cols: number; rows: number; traceId?: number }
) => void

function createTestIpcHarness(): {
  emitResize: (
    args: { id: string; cols: number; rows: number; traceId?: number },
    opts?: { destroyed?: boolean }
  ) => PtyResizeAckPayload[]
} {
  const listeners = new Map<string, Array<(event: IpcMainEvent, ...args: unknown[]) => void>>()
  setPtyHostBindings({
    ipc: {
      handle: () => {},
      on: (channel, listener) => {
        const list = listeners.get(channel) ?? []
        list.push(listener as (event: IpcMainEvent, ...args: unknown[]) => void)
        listeners.set(channel, list)
      },
      removeHandler: () => {},
      removeAllListeners: (channel) => {
        listeners.delete(channel)
      }
    }
  })

  return {
    emitResize: (args, opts) => {
      const acks: PtyResizeAckPayload[] = []
      const event = {
        sender: {
          isDestroyed: () => opts?.destroyed === true,
          send: (channel: string, payload: PtyResizeAckPayload) => {
            if (channel === 'pty:resizeAck') {
              acks.push(payload)
            }
          }
        }
      } as unknown as IpcMainEvent
      for (const listener of listeners.get('pty:resize') ?? []) {
        ;(listener as ResizeHandler)(event, args)
      }
      return acks
    }
  }
}

function createMinimalSession(overrides?: { suppressed?: boolean }): PtyIpcSession {
  return {
    runtime: {
      isResizeSuppressed: () => overrides?.suppressed === true,
      getDriver: () => ({ kind: 'desktop' }),
      isRemoteDesktopResizeDriven: () => false,
      recordRemoteDesktopHostReclaimTarget: vi.fn(),
      onExternalPtyResize: vi.fn()
    },
    mainWindow: null
  } as unknown as PtyIpcSession
}

describe('main and daemon terminal resize round-trip timing', () => {
  const originalProvider = getLocalPtyProvider()

  beforeEach(() => {
    mainDeliveryBreadcrumbs.reset()
    ptySizes.clear()
  })

  afterEach(() => {
    setLocalPtyProvider(originalProvider)
    setPtyHostBindings({})
    mainDeliveryBreadcrumbs.reset()
    ptySizes.clear()
  })

  it('keeps steady-state resize fire-and-forget with zero breadcrumbs and no ack', () => {
    const resize = vi.fn()
    const resizeWithAck = vi.fn()
    setLocalPtyProvider({ resize, resizeWithAck } as unknown as IPtyProvider)
    const { emitResize } = createTestIpcHarness()
    installPtyResizeVisibilityIpc(createMinimalSession())

    const acks = emitResize({ id: '/repo@@pty-1', cols: 100, rows: 30 })

    expect(resize).toHaveBeenCalledWith('/repo@@pty-1', 100, 30)
    expect(resizeWithAck).not.toHaveBeenCalled()
    expect(acks).toEqual([])
    expect(mainDeliveryBreadcrumbs.snapshot()).toEqual([])
  })

  it('records received, applied, and ack-sent in order for daemon resizeWithAck', async () => {
    const resize = vi.fn()
    const resizeWithAck = vi.fn(async () => ({
      via: 'daemon' as const,
      daemonReceivedAtMs: 1_700_000_000_000,
      daemonApplyMs: 1.8
    }))
    setLocalPtyProvider({ resize, resizeWithAck } as unknown as IPtyProvider)
    const { emitResize } = createTestIpcHarness()
    installPtyResizeVisibilityIpc(createMinimalSession())

    const acks = emitResize({ id: '/Users/dev/repo@@pty-2', cols: 120, rows: 40, traceId: 7 })
    await vi.waitFor(() => {
      expect(acks).toHaveLength(1)
    })

    expect(resize).not.toHaveBeenCalled()
    expect(resizeWithAck).toHaveBeenCalledWith('/Users/dev/repo@@pty-2', 120, 40)

    const crumbs = mainDeliveryBreadcrumbs.snapshot()
    expect(crumbs.map((entry) => entry.kind)).toEqual([
      TERMINAL_RESIZE_ROUNDTRIP_BREADCRUMBS.received,
      TERMINAL_RESIZE_ROUNDTRIP_BREADCRUMBS.applied,
      TERMINAL_RESIZE_ROUNDTRIP_BREADCRUMBS.ackSent
    ])
    expect(crumbs[0].detail).toEqual({
      id: '…@@pty-2',
      traceId: 7,
      cols: 120,
      rows: 40
    })
    expect(crumbs[1].detail).toMatchObject({
      id: '…@@pty-2',
      traceId: 7,
      applied: true,
      via: 'daemon',
      daemonApplyMs: 1.8
    })
    expect(crumbs[2].detail).toMatchObject({
      id: '…@@pty-2',
      traceId: 7,
      applied: true,
      via: 'daemon'
    })
    expect(acks[0]).toMatchObject({
      id: '/Users/dev/repo@@pty-2',
      traceId: 7,
      applied: true,
      via: 'daemon',
      daemonReceivedAtMs: 1_700_000_000_000,
      daemonApplyMs: 1.8
    })
  })

  it('records ordered markers for synchronous local providers and handles daemon failures and destroyed senders', async () => {
    const localResize = vi.fn()
    setLocalPtyProvider({ resize: localResize } as unknown as IPtyProvider)
    const { emitResize } = createTestIpcHarness()
    installPtyResizeVisibilityIpc(createMinimalSession())

    const localAcks = emitResize({ id: '/repo@@pty-local', cols: 80, rows: 24, traceId: 9 })
    expect(localResize).toHaveBeenCalledWith('/repo@@pty-local', 80, 24)
    expect(localAcks).toHaveLength(1)
    expect(localAcks[0]).toMatchObject({ applied: true, via: 'local', traceId: 9 })
    expect(mainDeliveryBreadcrumbs.snapshot().map((entry) => entry.kind)).toEqual([
      TERMINAL_RESIZE_ROUNDTRIP_BREADCRUMBS.received,
      TERMINAL_RESIZE_ROUNDTRIP_BREADCRUMBS.applied,
      TERMINAL_RESIZE_ROUNDTRIP_BREADCRUMBS.ackSent
    ])

    // Failed daemon resize still settles and sends a failure ack.
    mainDeliveryBreadcrumbs.reset()
    setLocalPtyProvider({
      resize: vi.fn(),
      resizeWithAck: vi.fn(async () => {
        throw new Error('daemon disconnected')
      })
    } as unknown as IPtyProvider)
    const failAcks = emitResize({ id: '/repo@@pty-dead', cols: 80, rows: 24, traceId: 10 })
    await vi.waitFor(() => {
      expect(failAcks).toHaveLength(1)
    })
    expect(failAcks[0]).toMatchObject({
      traceId: 10,
      applied: false,
      via: 'daemon',
      reason: 'provider-error'
    })
    expect(mainDeliveryBreadcrumbs.snapshot().map((entry) => entry.kind)).toEqual([
      TERMINAL_RESIZE_ROUNDTRIP_BREADCRUMBS.received,
      TERMINAL_RESIZE_ROUNDTRIP_BREADCRUMBS.applied,
      TERMINAL_RESIZE_ROUNDTRIP_BREADCRUMBS.ackSent
    ])

    // Destroyed sender does not throw and records no ack-sent.
    mainDeliveryBreadcrumbs.reset()
    setLocalPtyProvider({ resize: vi.fn() } as unknown as IPtyProvider)
    const destroyedAcks = emitResize(
      { id: '/repo@@pty-closed', cols: 80, rows: 24, traceId: 11 },
      { destroyed: true }
    )
    expect(destroyedAcks).toEqual([])
    expect(mainDeliveryBreadcrumbs.snapshot().map((entry) => entry.kind)).toEqual([
      TERMINAL_RESIZE_ROUNDTRIP_BREADCRUMBS.received,
      TERMINAL_RESIZE_ROUNDTRIP_BREADCRUMBS.applied
    ])

    // Suppressed resize sends a suppressed ack immediately without invoking the provider.
    mainDeliveryBreadcrumbs.reset()
    const suppressedResize = vi.fn()
    setLocalPtyProvider({ resize: suppressedResize } as unknown as IPtyProvider)
    installPtyResizeVisibilityIpc(createMinimalSession({ suppressed: true }))
    const suppressedAcks = emitResize({ id: '/repo@@pty-sup', cols: 80, rows: 24, traceId: 12 })
    expect(suppressedResize).not.toHaveBeenCalled()
    expect(suppressedAcks).toHaveLength(1)
    expect(suppressedAcks[0]).toMatchObject({ traceId: 12, applied: false, reason: 'suppressed' })
  })

  it('measures daemon apply duration only on request-mode resize RPCs, not fire-and-forget notifies', async () => {
    const hostResize = vi.fn()
    const router = new DaemonRequestRouter({
      host: { resize: hostResize }
    } as unknown as ConstructorParameters<typeof DaemonRequestRouter>[0])

    const notifyResult = await router.route('client-1', {
      id: `${NOTIFY_PREFIX}1`,
      type: 'resize',
      payload: { sessionId: 'pty-1', cols: 90, rows: 25 }
    })
    expect(notifyResult).toEqual({})

    const timedResult = await router.route('client-1', {
      id: 'req-2',
      type: 'resize',
      payload: { sessionId: 'pty-1', cols: 91, rows: 26 }
    })
    expect(hostResize).toHaveBeenCalledTimes(2)
    expect(timedResult).toMatchObject({
      daemonReceivedAtMs: expect.any(Number),
      daemonApplyMs: expect.any(Number)
    })
  })
})
