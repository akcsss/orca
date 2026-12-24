import { readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { isBunCompiledExecutable } from '../../../../shared/runtime/bun-compiled-executable'
import {
  ORCAD_RUNTIME_FALLBACK_FILENAME,
  orcadRuntimePairOf,
  parseOrcadRuntimeFallbackState
} from '../../../../shared/remote-runtime/orcad-distribution/orcad-runtime-fallback'
import { resolveBundledOrcadRuntime } from '../../../orcad/runtime-launch/orcad-bundled-runtime'

const SLOT_PREFIX = 'orcad-'

export type NodePartnerDaemonHost = { directory: string; execPath: string }

/** Terminal output is 2-3x slower on Bun AOT, and sharing the Node server's daemon lets a runtime switch keep it. */
export function resolveNodePartnerDaemonHost(): NodePartnerDaemonHost | null {
  return process.platform === 'linux' && isBunCompiledExecutable()
    ? readNodePartner(dirname(process.execPath))
    : null
}

function readNodePartner(slot: string): NodePartnerDaemonHost | null {
  const root = dirname(slot)
  try {
    const state = parseOrcadRuntimeFallbackState(
      readFileSync(join(root, ORCAD_RUNTIME_FALLBACK_FILENAME), 'utf8')
    )
    const pair = state && orcadRuntimePairOf(state, basename(slot).slice(SLOT_PREFIX.length))
    if (!pair) {
      return null
    }
    const directory = join(root, `${SLOT_PREFIX}${pair.node}`)
    const execPath = resolveBundledOrcadRuntime(directory)
    return execPath ? { directory, execPath } : null
  } catch {
    // A Bun server without a usable Node partner runs its own daemon, as it always has.
    return null
  }
}
