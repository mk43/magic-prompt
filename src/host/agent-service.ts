import {
  DynamicWriteFailedError,
  InvalidInputError,
  PromptInvalidError,
  PromptsFileBrokenError,
  PromptsFileTooLargeError,
  PromptsWriteFailedError,
  StateBrokenError,
  StateWriteFailedError,
} from '../shared/agent.ts'
import type {
  AppendPromptInput,
  AppendPromptOutput,
  ReadDynamicInput,
  ReadDynamicOutput,
  ReadRefreshContextInput,
  ReadRefreshContextOutput,
  ToolInstance,
  WriteDynamicInput,
  WriteDynamicOutput,
} from '../shared/agent.ts'
import type { StoredDynamicPrompt } from './dynamic.ts'
import {
  DYNAMIC_FILE,
  DynamicWriteError,
  MAX_MESSAGE,
  normalizeDynamicPrompts,
  readDynamicFile,
  writeDynamicFile,
} from './dynamic.ts'
import type { ResolvedPaths } from './environment.ts'
import { pathOf } from './environment.ts'
import { promptId } from './ids.ts'
import { messages } from './messages.ts'
import { normalizePrompt } from './prompts-file.ts'
import { createPromptsStore, PROMPTS_FILE, PromptsStoreFailure } from './prompts-store.ts'
import { createSettingsStore } from './settings.ts'
import { createStateStore, StateStoreFailure } from './state-store.ts'

/** 运行环境的注入点：运行目录与时间；业务不读进程环境。 */
export interface AgentEnvironment extends ResolvedPaths {
  now: () => number
}

function toBusinessError(error: unknown): unknown {
  if (error instanceof PromptsStoreFailure) {
    const failure = error.failure
    switch (failure.kind) {
      case 'too-large':
        return new PromptsFileTooLargeError({
          bytes: failure.bytes,
          limit: failure.limit,
          message: failure.message,
        })
      case 'write-failed':
        return new PromptsWriteFailedError({ message: failure.message })
      default:
        return new PromptsFileBrokenError({ message: failure.message })
    }
  }
  if (error instanceof StateStoreFailure) {
    const failure = error.failure
    return failure.kind === 'broken'
      ? new StateBrokenError({ message: failure.message })
      : new StateWriteFailedError({ message: failure.message })
  }
  if (error instanceof DynamicWriteError)
    return new DynamicWriteFailedError({ message: messages.dynamicWriteFailed(error.code) })
  return error
}

/**
 * 面向 Agent 的四个 Action：读刷新上下文、读 dynamic.json、整体写 dynamic.json、向 prompts.json 追加一条。
 * 输入里没有路径参数，文件位置只来自设置；不改设置、不写 shared.json、不访问网络。
 */
export function createAgentService(environment: AgentEnvironment): ToolInstance {
  const path = pathOf(environment.platform)
  const settings = createSettingsStore(environment)
  const state = createStateStore(
    environment.settingsRoot,
    () => new Date(environment.now()),
    environment.platform,
  )

  /** 设置不可用时返回空串，调用方据此说明原因，不按默认设置去读写文件。 */
  async function homeData(signal: AbortSignal): Promise<{ path: string; problem: string }> {
    const snapshot = await settings.read(signal)
    if (snapshot.settingsPath === '' || snapshot.homeDataResolved === '')
      return { path: '', problem: snapshot.problem || messages.homeDataNotAbsolute }
    return { path: snapshot.homeDataResolved, problem: '' }
  }

  return {
    api: {
      async 'read-refresh-context'(
        _input: ReadRefreshContextInput,
        options,
      ): Promise<ReadRefreshContextOutput> {
        options.signal.throwIfAborted()
        const snapshot = await settings.read(options.signal)
        const current = await state.read(options.signal)
        return {
          autoRefresh: snapshot.autoRefresh,
          homeData: snapshot.homeData,
          homeDataResolved: snapshot.settingsPath === '' ? '' : snapshot.homeDataResolved,
          requestedAt: current.refresh.requestedAt,
          refreshedAt: current.refresh.refreshedAt,
          lastResult: current.refresh.lastResult,
          problem: snapshot.problem || current.problem,
          homeDataCheck: snapshot.homeDataCheck,
        }
      },

      async 'read-dynamic'(_input: ReadDynamicInput, options): Promise<ReadDynamicOutput> {
        options.signal.throwIfAborted()
        const home = await homeData(options.signal)
        if (home.path === '') return { path: '', updatedAt: '', prompts: [], problem: home.problem }
        const dynamic = await readDynamicFile(path.join(home.path, DYNAMIC_FILE), options.signal)
        return {
          path: dynamic.path,
          updatedAt: dynamic.updatedAt,
          prompts: dynamic.prompts.map((prompt) => ({
            id: promptId('dynamic', prompt.title, prompt.text),
            title: prompt.title,
            text: prompt.text,
            tips: prompt.tips,
            tags: [...prompt.tags],
            source: prompt.source,
            url: prompt.url,
            fetchedAt: prompt.fetchedAt,
          })),
          problem: dynamic.problem,
        }
      },

      async 'write-dynamic'(input: WriteDynamicInput, options): Promise<WriteDynamicOutput> {
        options.signal.throwIfAborted()
        const message = input.message ?? ''
        if (message.length > MAX_MESSAGE)
          throw new InvalidInputError({ message: messages.dynamicMessageLong(MAX_MESSAGE) })
        // 给出 prompts 表示写入了新数据，ok 只能是 true；省略 prompts 表示没有写数据，默认记为失败。
        const written = input.prompts !== undefined
        if (written && input.ok === false)
          throw new InvalidInputError({ message: messages.dynamicOkWithPrompts })
        const ok = input.ok ?? written
        let prompts: StoredDynamicPrompt[] = []
        if (input.prompts !== undefined) {
          const checked = normalizeDynamicPrompts(input.prompts)
          if (!checked.ok) throw new InvalidInputError({ message: checked.message })
          prompts = checked.value
        }
        const home = await homeData(options.signal)
        const file = home.path === '' ? '' : path.join(home.path, DYNAMIC_FILE)
        let total = 0
        let updatedAt = ''
        try {
          // 先确认 state.json 可用，再写 dynamic.json，最后记账；中途失败时 state.json 不动。
          const refresh = await state.applyRefresh(async () => {
            if (!written) return { written: false, ok, message }
            if (file === '') throw new DynamicWriteError('')
            updatedAt = new Date(environment.now()).toISOString()
            await writeDynamicFile(file, prompts, updatedAt)
            total = prompts.length
            return { written: true, ok, message }
          }, options.signal)
          return {
            path: file,
            written,
            total,
            updatedAt,
            refreshedAt: refresh.refreshedAt,
            lastResult: refresh.lastResult,
          }
        } catch (error) {
          if (error instanceof DynamicWriteError && home.problem)
            throw new DynamicWriteFailedError({ message: home.problem })
          throw toBusinessError(error)
        }
      },

      async 'append-prompt'(input: AppendPromptInput, options): Promise<AppendPromptOutput> {
        options.signal.throwIfAborted()
        const checked = normalizePrompt(input)
        if (!checked.ok) throw new PromptInvalidError({ message: checked.message })
        try {
          const home = await homeData(options.signal)
          if (home.path === '') throw new PromptsFileBrokenError({ message: home.problem })
          const store = createPromptsStore(path.join(home.path, PROMPTS_FILE))
          const result = await store.appendIfAbsent(checked.value, options.signal)
          return { id: result.id, path: store.path, appended: result.appended, total: result.total }
        } catch (error) {
          throw toBusinessError(error)
        }
      },
    },
  }
}
