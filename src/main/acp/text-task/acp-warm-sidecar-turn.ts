import { randomUUID } from 'node:crypto'
import { waitForPromiseWithSignal } from '../../../shared/concurrency/abort-signal-reason'
import { selectFastAntigravityModelId } from '../../../shared/native-chat/prompt-suggestions/prompt-suggestion-predictor-config'
import type { AcpLaunchSpec } from '../launch/acp-launch-contract'
import type { AcpStructuredConnection } from '../process/acp-structured-connection'
import type { AcpStructuredSessionAdapterDeps } from '../session/acp-structured-session-adapter-deps'
import { isAcpToolWork } from '../session/acp-tool-free-run'
import { acpTextTaskCompletion, cleanupAcpTextTaskProtocol } from './acp-text-task-policy'

const MAX_OUTPUT_CHARS = 16_000

/** Runs one isolated, tool-free prompt suggestion turn on a warm ACP connection. */
export async function executeWarmSidecarTurn(input: {
  connection: AcpStructuredConnection
  cwd: string
  authMethodId?: string
  spec: AcpLaunchSpec
  logger: AcpStructuredSessionAdapterDeps['logger']
  prompt: string
  model?: string
  requestTimeoutMs: number
  signal: AbortSignal
  shouldExecute?: () => boolean
  onTainted?: () => void
}): Promise<string | null> {
  if (input.connection.exited || input.signal.aborted || input.shouldExecute?.() === false) {
    return null
  }
  const { spec, connection } = input
  const promptText = spec.dialect.escapeContextCommands?.(input.prompt) ?? input.prompt
  const failed = new AbortController()
  const deadline = new AbortController()
  const deadlineTimer = setTimeout(
    () => deadline.abort(new Error('Prompt suggestion timed out')),
    input.requestTimeoutMs
  )
  const turnSignal = AbortSignal.any([input.signal, failed.signal, deadline.signal])
  const promptId = randomUUID()
  let sessionId = ''
  let output = ''
  let completed = false
  let startPromise: ReturnType<AcpStructuredConnection['start']> | null = null
  const terminal = Promise.withResolvers<{ stopReason: string }>()

  const unsubscribe = connection.subscribe((event) => {
    const params = event.kind === 'known' ? event.notification : event.raw
    const completion = acpTextTaskCompletion(
      spec.dialect,
      sessionId,
      promptId,
      'session/update',
      params
    )
    if (completion) {
      terminal.resolve(completion)
    }
    if (!sessionId || params.sessionId !== sessionId) {
      return
    }
    if (isAcpToolWork(params.update)) {
      failed.abort(new Error('Prompt suggestion sidecar attempted tool work'))
      return
    }
    if (
      event.kind === 'known' &&
      event.notification.update.sessionUpdate === 'agent_message_chunk' &&
      event.notification.update.content.type === 'text'
    ) {
      if (output.length + event.notification.update.content.text.length > MAX_OUTPUT_CHARS) {
        failed.abort(new Error('Prompt suggestion output exceeded limit'))
      } else {
        output += event.notification.update.content.text
      }
    }
  })

  try {
    startPromise = connection.start({
      cwd: input.cwd,
      mcpServers: [],
      authMethodId: input.authMethodId,
      authMethodUnavailableMessage: spec.authMethodUnavailableMessage
    })
    const started = await waitForPromiseWithSignal(startPromise, turnSignal)
    sessionId = started.sessionId
    const availableModels =
      started.response.models?.availableModels?.map((model) => model.modelId) ?? []
    const targetModel =
      spec.agent === 'antigravity'
        ? selectFastAntigravityModelId(availableModels, input.model)
        : input.model
    if (
      targetModel &&
      started.response.models?.currentModelId !== targetModel &&
      connection.setModel
    ) {
      await waitForPromiseWithSignal(connection.setModel(targetModel), turnSignal).catch(
        () => undefined
      )
      turnSignal.throwIfAborted()
    }
    if (input.shouldExecute?.() === false) {
      return null
    }
    const response = await waitForPromiseWithSignal(
      Promise.race([
        connection.prompt([{ type: 'text', text: promptText }], { promptId, requestId: promptId }),
        terminal.promise
      ]),
      turnSignal
    )
    turnSignal.throwIfAborted()
    if (['cancelled', 'error', 'rate_limit'].includes(response.stopReason)) {
      throw new Error(`Prompt suggestion stopped with ${response.stopReason}`)
    }
    completed = true
    return output
  } finally {
    clearTimeout(deadlineTimer)
    unsubscribe()
    if (!completed) {
      input.onTainted?.()
    }
    if (sessionId && !connection.exited) {
      if (!completed) {
        await cleanupAcpTextTaskProtocol(() => connection.cancel(), input.logger)
      }
      await cleanupAcpTextTaskProtocol(() => connection.closeSession(sessionId), input.logger)
    } else if (startPromise && !sessionId && !connection.exited) {
      void startPromise.then(
        (started) =>
          connection.exited
            ? undefined
            : cleanupAcpTextTaskProtocol(
                () => connection.closeSession(started.sessionId),
                input.logger
              ),
        () => undefined
      )
    }
  }
}
