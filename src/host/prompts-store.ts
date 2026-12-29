import { Buffer } from 'node:buffer'
import { currentPlatform, pathOf } from './environment.ts'
import { promptId } from './ids.ts'
import { messages } from './messages.ts'
import { loadPromptFile, readPromptsFile } from './prompt-file-io.ts'
import type { PromptFileRead } from './prompt-file-io.ts'
import type { NormalizedPrompt } from './prompts-file.ts'
import { MAX_PROMPTS_BYTES, serializePrompts } from './prompts-file.ts'
import { enqueueWrite, FileWriteError, writeTextFile } from './text-file.ts'

/** 我的提示词文件名；HOME DATA 目录里按约定固定。 */
export const PROMPTS_FILE = 'prompts.json'
/** 0.0.4 及以前的文件名；只在迁移成 prompts.json 时读它。 */
export const LEGACY_PROMPTS_FILE = 'prompts.md'

export type { PromptFileRead as PromptsFileRead } from './prompt-file-io.ts'

export type PromptsFailure =
  | { kind: 'broken'; message: string }
  | { kind: 'not-found'; id: string; message: string }
  | { kind: 'too-large'; bytes: number; limit: number; message: string }
  | { kind: 'write-failed'; message: string }

/** 写入失败的具体原因；由各 Action 层翻译成自己资源里声明的业务错误。 */
export class PromptsStoreFailure extends Error {
  readonly failure: PromptsFailure

  constructor(failure: PromptsFailure) {
    super(failure.kind)
    this.name = 'PromptsStoreFailure'
    this.failure = failure
  }
}

export interface PromptsStore {
  readonly path: string
  read(signal: AbortSignal): Promise<PromptFileRead>
  create(prompt: NormalizedPrompt, signal: AbortSignal): Promise<{ id: string; total: number }>
  update(
    id: string,
    prompt: NormalizedPrompt,
    signal: AbortSignal,
  ): Promise<{ id: string; total: number }>
  remove(id: string, signal: AbortSignal): Promise<{ id: string; total: number }>
  appendIfAbsent(
    prompt: NormalizedPrompt,
    signal: AbortSignal,
  ): Promise<{ id: string; appended: boolean; total: number }>
}

/**
 * prompts.json 的读写：每次改动都在按路径串行化的队列里重新读文件，只动被改的那一条，
 * 其余条目不变；整份文件按固定格式重新序列化后原子写入，失败不动原文件。
 */
export function createPromptsStore(path: string): PromptsStore {
  const directory = pathOf(currentPlatform()).dirname(path)

  async function load(signal: AbortSignal): Promise<NormalizedPrompt[]> {
    const current = await loadPromptFile(PROMPTS_FILE, LEGACY_PROMPTS_FILE, path, signal)
    if (current.missing) return []
    if (current.legacy)
      throw new PromptsStoreFailure({
        kind: 'broken',
        message: messages.legacyNotMigrated(
          LEGACY_PROMPTS_FILE,
          PROMPTS_FILE,
          current.legacy.reason,
        ),
      })
    if (!current.readable)
      throw new PromptsStoreFailure({ kind: 'broken', message: current.problem })
    return current.prompts
  }

  async function commit(prompts: readonly NormalizedPrompt[]): Promise<void> {
    const source = serializePrompts(prompts)
    const bytes = Buffer.byteLength(source, 'utf8')
    if (bytes > MAX_PROMPTS_BYTES) {
      throw new PromptsStoreFailure({
        kind: 'too-large',
        bytes,
        limit: MAX_PROMPTS_BYTES,
        message: messages.fileTooLargeAfterWrite(PROMPTS_FILE, bytes, MAX_PROMPTS_BYTES),
      })
    }
    try {
      await writeTextFile(directory, PROMPTS_FILE, source)
    } catch (error) {
      throw new PromptsStoreFailure({
        kind: 'write-failed',
        message: messages.fileWriteFailed(
          PROMPTS_FILE,
          error instanceof FileWriteError ? error.code : '',
        ),
      })
    }
  }

  function indexOf(prompts: readonly NormalizedPrompt[], id: string): number {
    const index = prompts.findIndex((item) => promptId('mine', item.title, item.text) === id)
    if (index < 0)
      throw new PromptsStoreFailure({
        kind: 'not-found',
        id,
        message: messages.promptNotFound(id),
      })
    return index
  }

  return {
    path,
    read: (signal: AbortSignal): Promise<PromptFileRead> =>
      readPromptsFile(PROMPTS_FILE, LEGACY_PROMPTS_FILE, path, signal),

    create(prompt: NormalizedPrompt, signal: AbortSignal): Promise<{ id: string; total: number }> {
      return enqueueWrite(path, async () => {
        const current = await load(signal)
        await commit([...current, prompt])
        return {
          id: promptId('mine', prompt.title, prompt.text),
          total: current.length + 1,
        }
      })
    },

    update(
      id: string,
      prompt: NormalizedPrompt,
      signal: AbortSignal,
    ): Promise<{ id: string; total: number }> {
      return enqueueWrite(path, async () => {
        const current = await load(signal)
        const index = indexOf(current, id)
        await commit(current.map((item, at) => (at === index ? prompt : item)))
        return { id: promptId('mine', prompt.title, prompt.text), total: current.length }
      })
    },

    remove(id: string, signal: AbortSignal): Promise<{ id: string; total: number }> {
      return enqueueWrite(path, async () => {
        const current = await load(signal)
        const index = indexOf(current, id)
        await commit(current.filter((_, at) => at !== index))
        return { id, total: current.length - 1 }
      })
    },

    appendIfAbsent(
      prompt: NormalizedPrompt,
      signal: AbortSignal,
    ): Promise<{ id: string; appended: boolean; total: number }> {
      return enqueueWrite(path, async () => {
        const current = await load(signal)
        const id = promptId('mine', prompt.title, prompt.text)
        const exists = current.some(
          (item) => item.title === prompt.title && item.text === prompt.text,
        )
        if (exists) return { id, appended: false, total: current.length }
        await commit([...current, prompt])
        return { id, appended: true, total: current.length + 1 }
      })
    },
  }
}
