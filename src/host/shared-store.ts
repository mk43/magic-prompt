import { Buffer } from 'node:buffer'
import { rename, unlink } from 'node:fs/promises'
import { currentPlatform, pathOf } from './environment.ts'
import { errorCode, messages } from './messages.ts'
import {
  BackupNameError,
  freeBackupName,
  loadPromptFile,
  readPromptFile,
  samePrompts,
} from './prompt-file-io.ts'
import type { NormalizedPrompt } from './prompts-file.ts'
import { MAX_PROMPTS_BYTES, serializePrompts } from './prompts-file.ts'
import { DEFAULT_SHARED_PROMPTS } from './shared-default.ts'
import { enqueueWrite, FileWriteError, writeTextFile } from './text-file.ts'

/** 共享提示词文件名；HOME DATA 目录里按约定固定。 */
export const SHARED_FILE = 'shared.json'
/** 0.0.4 及以前的文件名；只在迁移成 shared.json 时读它。 */
export const LEGACY_SHARED_FILE = 'shared.md'

/** 载入默认内容的三种结果：文件不存在已直接写入；文件存在等面板确认；确认后已备份并覆盖。 */
export type LoadDefaultStatus = 'written' | 'confirm' | 'overwritten'

export interface LoadDefaultResult {
  status: LoadDefaultStatus
  path: string
  /** 调用前 shared.json 里的条数；文件原本不存在时为 0。 */
  existing: number
  /** 默认内容的条数，也就是写入后 shared.json 里的条数。 */
  total: number
  /** 覆盖时生成的备份文件名；其它情况为空串。 */
  backup: string
}

export type SharedFailure =
  | { kind: 'broken'; message: string }
  | { kind: 'write-failed'; message: string }
  | { kind: 'verify-failed'; message: string }

/** 载入默认内容失败的具体原因；由 Action 层翻译成自己资源里声明的业务错误。 */
export class SharedStoreFailure extends Error {
  readonly failure: SharedFailure

  constructor(failure: SharedFailure) {
    super(failure.kind)
    this.name = 'SharedStoreFailure'
    this.failure = failure
  }
}

/** 测试注入点：替换原子写入，用来模拟写入后内容与默认内容不一致。 */
export interface SharedStoreHooks {
  write?: (directory: string, fileName: string, text: string) => Promise<void>
}

export interface SharedStore {
  readonly path: string
  loadDefault(confirm: boolean, signal: AbortSignal): Promise<LoadDefaultResult>
}

/**
 * shared.json 的唯一写入点：把插件自带的默认内容写进 HOME DATA 目录。
 * 只有面板的 load-default-shared 能触发；agent 侧没有写这个文件的路径。
 * 整个「读—校验—备份—写—回读校验—回滚」都在按路径串行化的队列里重读文件；
 * 现有文件读不到或格式错时一个字节都不改，覆盖时先把原文件改名成同目录的备份，
 * 写完回读逐条比对，任何一处不一致或写入失败都把备份改回原名；
 * 文件原本不存在时写完同样回读比对，不一致或读取被取消就删掉刚写入的文件，目录回到没有 shared.json。
 */
export function createSharedStore(
  path: string,
  now: () => number,
  hooks: SharedStoreHooks = {},
): SharedStore {
  const platformPath = pathOf(currentPlatform())
  const directory = platformPath.dirname(path)
  const write = hooks.write ?? writeTextFile

  /** 插件自带的默认内容序列化一次就够：它随插件发布，不随用户文件变化。 */
  let cached:
    { text: string; prompts: readonly NormalizedPrompt[] } | { message: string } | undefined

  function defaults():
    { text: string; prompts: readonly NormalizedPrompt[] } | { message: string } {
    if (cached) return cached
    const text = serializePrompts(DEFAULT_SHARED_PROMPTS)
    const bytes = Buffer.byteLength(text, 'utf8')
    cached =
      bytes > MAX_PROMPTS_BYTES
        ? { message: messages.fileTooLargeAfterWrite(SHARED_FILE, bytes, MAX_PROMPTS_BYTES) }
        : { text, prompts: DEFAULT_SHARED_PROMPTS }
    return cached
  }

  function writeFailure(error: unknown): SharedStoreFailure {
    return new SharedStoreFailure({
      kind: 'write-failed',
      message: messages.fileWriteFailed(
        SHARED_FILE,
        error instanceof FileWriteError ? error.code : errorCode(error),
      ),
    })
  }

  /** 找一个还没被占用的备份名；同一秒里已经备份过就顺延一秒，不覆盖已有备份。 */
  async function freeBackup(): Promise<string> {
    try {
      return await freeBackupName(directory, SHARED_FILE, now())
    } catch (error) {
      if (error instanceof BackupNameError && error.busy)
        throw new SharedStoreFailure({ kind: 'write-failed', message: messages.sharedBackupBusy })
      throw writeFailure(error)
    }
  }

  async function writeDefault(text: string): Promise<void> {
    try {
      await write(directory, SHARED_FILE, text)
    } catch (error) {
      throw writeFailure(error)
    }
  }

  /** 写后回读校验：读不到、解析不了，或逐条比对有任何一处不一致都算失败；message 说明失败后目录会变成什么样。 */
  async function verify(
    expected: readonly NormalizedPrompt[],
    message: string,
    signal: AbortSignal,
  ): Promise<void> {
    const written = await readPromptFile(SHARED_FILE, path, signal)
    if (!written.readable || !samePrompts(written.prompts, expected)) {
      throw new SharedStoreFailure({ kind: 'verify-failed', message })
    }
  }

  /**
   * 文件原本不存在时的回滚：删掉刚写入的 shared.json，目录回到没有这个文件的状态，再把 cause 抛出。
   * 删不掉时不能谎称已删除：改报一条写明没删掉的校验失败。
   */
  async function discard(cause: unknown): Promise<never> {
    try {
      await unlink(path)
    } catch (error) {
      const code = errorCode(error)
      if (code !== 'ENOENT') {
        throw new SharedStoreFailure({
          kind: 'verify-failed',
          message: messages.sharedVerifyFailedKept(code),
        })
      }
    }
    throw cause
  }

  /** 把备份改回 shared.json，再把 cause 包装成业务错误抛出；cause 是读取被取消等非写入错误时原样抛出。 */
  async function restore(backup: string, cause: unknown): Promise<never> {
    try {
      await rename(platformPath.join(directory, backup), path)
    } catch (error) {
      throw new SharedStoreFailure({
        kind: 'write-failed',
        message: messages.sharedRestoreFailed(backup, errorCode(error)),
      })
    }
    throw cause
  }

  return {
    path,

    loadDefault(confirm: boolean, signal: AbortSignal): Promise<LoadDefaultResult> {
      const fallback = defaults()
      if ('message' in fallback) {
        throw new SharedStoreFailure({ kind: 'write-failed', message: fallback.message })
      }
      const total = fallback.prompts.length
      return enqueueWrite(path, async () => {
        const current = await loadPromptFile(SHARED_FILE, LEGACY_SHARED_FILE, path, signal)
        if (current.legacy)
          throw new SharedStoreFailure({
            kind: 'broken',
            message: messages.legacyNotMigrated(
              LEGACY_SHARED_FILE,
              SHARED_FILE,
              current.legacy.reason,
            ),
          })
        if (current.missing) {
          // 写入失败由原子写入自己保证不留痕迹，这里不回滚；只有写完之后的校验失败才删掉刚写入的文件。
          await writeDefault(fallback.text)
          try {
            await verify(fallback.prompts, messages.sharedVerifyFailedRemoved, signal)
          } catch (error) {
            return discard(error)
          }
          return { status: 'written', path, existing: 0, total, backup: '' }
        }
        // 现有文件读不到或格式错：一个字节都不改。
        if (!current.readable) {
          throw new SharedStoreFailure({
            kind: 'broken',
            message: messages.sharedBroken(current.problem),
          })
        }
        const existing = current.prompts.length
        if (!confirm) return { status: 'confirm', path, existing, total, backup: '' }
        const backup = await freeBackup()
        try {
          await rename(path, platformPath.join(directory, backup))
        } catch (error) {
          throw writeFailure(error)
        }
        try {
          await writeDefault(fallback.text)
          await verify(fallback.prompts, messages.sharedVerifyFailed, signal)
          return { status: 'overwritten', path, existing, total, backup }
        } catch (error) {
          // 写入失败或回读不一致：先恢复原文件，再报失败。
          return restore(backup, error)
        }
      })
    },
  }
}
