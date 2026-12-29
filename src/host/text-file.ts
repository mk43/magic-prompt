import { randomUUID } from 'node:crypto'
import { mkdir, open, rename, rm, writeFile, type FileHandle } from 'node:fs/promises'
import { TextDecoder } from 'node:util'
import { currentPlatform, pathOf } from './environment.ts'
import { errorCode } from './messages.ts'

/** 读取文本文件的六种结果；读不到一律用状态表达，不抛错。 */
export type TextRead =
  | { status: 'ok'; text: string }
  | { status: 'missing' }
  | { status: 'denied' }
  | { status: 'not-file' }
  | { status: 'not-utf8' }
  | { status: 'too-large'; bytes: number }
  | { status: 'unreadable'; code: string }

/** 写入失败；已有文件保持不变，code 是底层 errno。 */
export class FileWriteError extends Error {
  readonly code: string

  constructor(code: string) {
    super(code)
    this.name = 'FileWriteError'
    this.code = code
  }
}

const decoder = new TextDecoder('utf-8', { fatal: true })

/**
 * 只读地读取一个文本文件。先看大小再读内容；按 UTF-8 严格解码，
 * 这样后续写回时能逐字节保留没被改动的部分。
 */
export async function readTextFile(
  path: string,
  limitBytes: number,
  signal: AbortSignal,
): Promise<TextRead> {
  let handle: FileHandle
  try {
    handle = await open(path, 'r')
  } catch (error) {
    const code = errorCode(error)
    if (code === 'ENOENT') return { status: 'missing' }
    if (code === 'EACCES' || code === 'EPERM') return { status: 'denied' }
    return { status: 'unreadable', code }
  }

  try {
    const stats = await handle.stat()
    if (!stats.isFile()) return { status: 'not-file' }
    if (stats.size > limitBytes) return { status: 'too-large', bytes: stats.size }
    signal.throwIfAborted()
    const buffer = await handle.readFile()
    try {
      return { status: 'ok', text: decoder.decode(buffer) }
    } catch {
      return { status: 'not-utf8' }
    }
  } catch (error) {
    if (signal.aborted) throw error
    return { status: 'unreadable', code: errorCode(error) }
  } finally {
    await handle.close().catch(() => undefined)
  }
}

/** 原子写入：先写同目录的临时文件再改名；目录 0700、文件 0600，失败时不动已有文件。 */
export async function writeTextFile(
  directory: string,
  fileName: string,
  text: string,
): Promise<void> {
  const path = pathOf(currentPlatform())
  const temporary = path.join(directory, `.${fileName}.${randomUUID()}.tmp`)
  try {
    await mkdir(directory, { recursive: true, mode: 0o700 })
    await writeFile(temporary, text, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    await rename(temporary, path.join(directory, fileName))
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined)
    throw new FileWriteError(errorCode(error))
  }
}

const queues = new Map<string, Promise<unknown>>()

/**
 * 按文件路径把写入串行化：读—改—写整个过程都在任务里重新读文件。
 * 队列是模块级的，这样不同 Tool 资源（UI 私有的 prompts 与 Bot 可见的 agent）
 * 写同一个文件时也不会互相覆盖。
 */
export function enqueueWrite<T>(path: string, task: () => Promise<T>): Promise<T> {
  const previous = queues.get(path) ?? Promise.resolve()
  const result = previous.then(task, task)
  const settled = result.then(
    () => undefined,
    () => undefined,
  )
  queues.set(path, settled)
  void settled.then(() => {
    if (queues.get(path) === settled) queues.delete(path)
  })
  return result
}
