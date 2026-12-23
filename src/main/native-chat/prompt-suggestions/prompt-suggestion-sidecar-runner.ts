import { tmpdir } from 'node:os'
import { isTuiAgentEnabled } from '../../../shared/agent-launch/catalog/tui-agent-selection'
import type { TuiAgent } from '../../../shared/agent-launch/catalog/tui-agent'
import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { getCommitMessageAgentSpec } from '../../../shared/source-control/ai/generation/commit-message-agent-spec'
import { LOCAL_COMMIT_MESSAGE_HOST_KEY } from '../../../shared/source-control/ai/generation/commit-message-host-key'
import {
  getDiscoveredModels,
  readSourceControlAiModelChoiceForHost
} from '../../../shared/source-control/ai/settings/source-control-ai-model-selection'
import { normalizeSourceControlAiSettings } from '../../../shared/source-control/ai/settings/source-control-ai-settings'
import {
  HISTORY_CLEAN_SIDECAR_PREDICTORS,
  type PromptSuggestionPredictorConfig
} from '../../../shared/native-chat/prompt-suggestions/prompt-suggestion-predictor-config'
import {
  buildSidecarPromptSuggestionTaskPrompt,
  PROMPT_SUGGESTION_SYSTEM_INSTRUCTION,
  sanitizeSidecarPromptSuggestion
} from '../../../shared/native-chat/prompt-suggestions/prompt-suggestion-prompt'
import { runGenerationRequest } from '../../text-generation/agent-generation-request'
import {
  findSourceControlAgentBinary,
  spawnSourceControlAgent
} from '../../text-generation/execution/source-control-agent-launch'
import { cancelLocalGeneration } from '../../text-generation/execution/source-control-generation-lanes'
import { acpLaunchSpecFor } from '../../acp/launch/acp-launch-registry'
import type { StructuredAgentSessionAdapter } from '../agent-session-wire/providers/structured-agent-session-adapter'

const MISSING_BINARY_TTL_MS = 60_000
const AUTO_FAILURE_THRESHOLD = 2
const AUTO_FAILURE_COOLDOWN_MS = 2 * 60_000

const missingBinaryCache = new Map<string, number>()
const autoPredictorBreakers = new Map<string, { failures: number; openUntil: number }>()

export type SidecarPromptSuggestionRunInput = {
  record: Pick<AgentSessionRecord, 'sessionId' | 'provider' | 'accountHome' | 'location'>
  cwd: string
  stateDirectory?: string
  conversationStateXml: string
  lastUserPrompt: string
  predictor?: PromptSuggestionPredictorConfig
  settings: Partial<
    Pick<
      GlobalSettings,
      'disabledTuiAgents' | 'agentCmdOverrides' | 'sourceControlAi' | 'commitMessageAi'
    >
  >
  generateNativeText?: StructuredAgentSessionAdapter['generateText']
  signal?: AbortSignal
  shouldExecute?: () => boolean
}

type CandidatePredictor = {
  agentId: TuiAgent
  model?: string
}

function resolveCandidates(
  config: PromptSuggestionPredictorConfig | undefined,
  disabledTuiAgents: readonly TuiAgent[] | undefined
): CandidatePredictor[] {
  if (config?.mode === 'agent') {
    return [{ agentId: config.agentId, ...(config.model ? { model: config.model } : {}) }]
  }
  return HISTORY_CLEAN_SIDECAR_PREDICTORS.filter((agentId) =>
    isTuiAgentEnabled(agentId, disabledTuiAgents)
  ).map((agentId) => ({ agentId }))
}

function resolveCliModel(
  agentId: TuiAgent,
  explicitModel: string | undefined,
  settings: Pick<GlobalSettings, 'sourceControlAi' | 'commitMessageAi'>
): string | null {
  if (explicitModel) {
    return explicitModel
  }
  if (agentId === 'claude') {
    return 'haiku'
  }
  const spec = getCommitMessageAgentSpec(agentId)
  if (!spec) {
    return null
  }
  const source = normalizeSourceControlAiSettings(
    settings.sourceControlAi,
    settings.commitMessageAi
  )
  const discovered = getDiscoveredModels(
    source,
    settings.commitMessageAi,
    LOCAL_COMMIT_MESSAGE_HOST_KEY,
    agentId
  )
  const saved = readSourceControlAiModelChoiceForHost(
    {
      selectedModelByAgent: source.selectedModelByAgent,
      selectedModelByAgentByHost: source.selectedModelByAgentByHost
    },
    LOCAL_COMMIT_MESSAGE_HOST_KEY,
    agentId
  )
  if (saved) {
    return saved
  }
  const discoveredDefault = discovered.find((model) => model.isDefault)?.id ?? discovered[0]?.id
  return discoveredDefault ?? spec.defaultModelId
}

function resolveLowEffort(agentId: TuiAgent, modelId: string): string | undefined {
  if (agentId === 'claude' || agentId === 'codex') {
    return 'low'
  }
  const spec = getCommitMessageAgentSpec(agentId)
  const model = spec?.models.find((entry) => entry.id === modelId)
  if (!model?.thinkingLevels?.length) {
    return undefined
  }
  return model.thinkingLevels.find((level) => level.id === 'low')?.id ?? model.defaultThinkingLevel
}

export async function runSidecarPromptSuggestion(
  input: SidecarPromptSuggestionRunInput
): Promise<string | null> {
  const isAuto = input.predictor?.mode !== 'agent'
  const candidates = resolveCandidates(input.predictor, input.settings.disabledTuiAgents)
  const fullPrompt = buildSidecarPromptSuggestionTaskPrompt(input.conversationStateXml)
  const hostTag = input.record.location.wslDistro ?? 'local'

  for (const candidate of candidates) {
    if (input.signal?.aborted || input.shouldExecute?.() === false) {
      return null
    }
    const breakerKey = `${hostTag}:${candidate.agentId}`
    if (isAuto) {
      const breaker = autoPredictorBreakers.get(breakerKey)
      if (breaker && breaker.openUntil > Date.now()) {
        continue
      }
    }
    const raw = await runSingleCandidate(candidate, fullPrompt, input)
    if (raw === undefined) {
      if (isAuto && !input.signal?.aborted && input.shouldExecute?.() !== false) {
        const now = Date.now()
        const prev = autoPredictorBreakers.get(breakerKey)
        const failures =
          prev && prev.openUntil > 0 && prev.openUntil <= now ? 1 : (prev?.failures ?? 0) + 1
        autoPredictorBreakers.set(breakerKey, {
          failures,
          openUntil: failures >= AUTO_FAILURE_THRESHOLD ? now + AUTO_FAILURE_COOLDOWN_MS : 0
        })
      }
      continue
    }
    autoPredictorBreakers.delete(breakerKey)
    return sanitizeSidecarPromptSuggestion(raw, { lastUserPrompt: input.lastUserPrompt })
  }
  return null
}

/** Returns `undefined` when the candidate is unavailable so `auto` can fall through cleanly. */
async function runSingleCandidate(
  candidate: CandidatePredictor,
  fullPrompt: string,
  input: SidecarPromptSuggestionRunInput
): Promise<string | null | undefined> {
  const { agentId } = candidate
  if ((agentId === 'antigravity' || agentId === 'grok') && input.generateNativeText) {
    const predictorHome =
      input.record.provider === agentId
        ? input.record.accountHome
        : input.stateDirectory
          ? await acpLaunchSpecFor(agentId)
              ?.account.resolve({
                launchEnv: process.env,
                stateDirectory: input.stateDirectory
              })
              .catch(() => null)
          : null
    if (!predictorHome) {
      return undefined
    }
    const output = await input
      .generateNativeText({
        agent: agentId,
        accountHome: predictorHome,
        prompt: fullPrompt,
        purpose: 'prompt-suggestion',
        ...(candidate.model ? { model: candidate.model } : {}),
        signal: input.signal,
        shouldExecute: input.shouldExecute
      })
      .catch(() => null)
    if (input.signal?.aborted || input.shouldExecute?.() === false) {
      return null
    }
    return output === null ? undefined : output
  }

  const spec = getCommitMessageAgentSpec(agentId)
  if (!spec) {
    return undefined
  }
  const binaryOverride = input.settings.agentCmdOverrides?.[agentId]?.trim() || undefined
  const binary = binaryOverride ?? spec.binary
  const wslDistro = input.record.location.wslDistro || undefined
  if (!wslDistro) {
    const cacheKey = `${binary}\0${binaryOverride ?? ''}`
    const missingUntil = missingBinaryCache.get(cacheKey)
    if (missingUntil && missingUntil > Date.now()) {
      return undefined
    }
    const found = await findSourceControlAgentBinary({
      binary,
      cwd: input.cwd,
      useCwdForNative: false,
      signal: input.signal
    }).catch(() => null)
    if (!found) {
      if (!input.signal?.aborted) {
        missingBinaryCache.set(cacheKey, Date.now() + MISSING_BINARY_TTL_MS)
      }
      return undefined
    }
    missingBinaryCache.delete(cacheKey)
  }

  const model = resolveCliModel(agentId, candidate.model, input.settings)
  if (!model) {
    return undefined
  }
  const thinkingLevel = resolveLowEffort(agentId, model)
  const isClaude = agentId === 'claude'
  // Run outside the repo checkout on both native and WSL hosts so the sidecar CLI never loads project rules or MCP configs.
  const targetCwd = wslDistro ? '/tmp' : tmpdir()
  const laneId = `prompt-suggestion:${input.record.sessionId}`
  const cancelOnAbort = (): void => {
    cancelLocalGeneration('prompt-suggestion', targetCwd, laneId)
  }
  input.signal?.addEventListener('abort', cancelOnAbort, { once: true })
  try {
    const result = await runGenerationRequest({
      params: {
        agentId,
        model,
        ...(thinkingLevel ? { thinkingLevel } : {}),
        ...(binaryOverride ? { agentCommandOverride: binaryOverride } : {})
      },
      prompt: isClaude
        ? `${input.conversationStateXml}\n\nPredicted next user message:`
        : fullPrompt,
      ...(isClaude ? { systemPrompt: PROMPT_SUGGESTION_SYSTEM_INSTRUCTION } : {}),
      target: {
        kind: 'local',
        cwd: targetCwd,
        ...(wslDistro ? { wslDistro } : {}),
        laneId
      },
      operation: 'prompt-suggestion',
      spawnAgent: spawnSourceControlAgent,
      shouldExecute: () => !input.signal?.aborted && input.shouldExecute?.() !== false
    })
    if (!result.success) {
      if (result.canceled || input.signal?.aborted) {
        return null
      }
      return undefined
    }
    return result.rawOutput
  } finally {
    input.signal?.removeEventListener('abort', cancelOnAbort)
  }
}
