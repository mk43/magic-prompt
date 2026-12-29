import { Buffer } from 'node:buffer'
import { lstat, rename, unlink } from 'node:fs/promises'
import { currentPlatform, pathOf } from './environment.ts'
import { parseLegacyMarkdown } from './legacy-markdown.ts'
import { errorCode, messages } from './messages.ts'
import type { NormalizedPrompt } from './prompts-file.ts'
import {
  MAX_PROMPTS_BYTES,
  normalizePrompt,
  parsePromptsJson,
  serializePrompts,
} from './prompts-file.ts'
import { enqueueWrite, FileWriteError, readTextFile, writeTextFile } from './text-file.ts'

/** 读取一个提示词文件的结果。 */
export interface PromptFileRead {
  /** 实际读到内容的文件路径：正常是 JSON 文件，旧文件没能迁移时是旧文件。 */
  path: string
  prompts: NormalizedPrompt[]
  /** 读不到或格式错时的说明；正常为空串。 */
  problem: string
  /** 两个文件都不存在；写操作把它当作空文件，可以直接写第一条。 */
  missing: boolean
  /** 内容可用（可以是 0 条）；为 false 时写操作拒绝，不覆盖已有内容。 */
  readable: boolean
  /** 旧文件还在、这次没能迁移成 JSON；写操作据此拒绝并说明原因。没有旧文件时为 undefined。 */
  legacy?: { path: string; reason: string }
  /** 这次读取把旧文件迁移成了 JSON，旧文件改名为这个备份名；没有迁移时为空串。 */
  migrated: string
}

/** 条数一致，且每一条的标题、标签、正文、提示都一致。 */
export function samePrompts(
  left: readonly NormalizedPrompt[],
  right: readonly NormalizedPrompt[],
): boolean {
  return (
    left.length === right.length &&
    left.every((item, index) => {
      const other = right[index]
      return (
        item.title === other.title &&
        item.text === other.text &&
        item.tips === other.tips &&
        item.tags.length === other.tags.length &&
        item.tags.every((tag, at) => tag === other.tags[at])
      )
    })
  )
}

/** 备份名里的时间戳：本地时间的 YYYYMMDD-HHMMSS。 */
export function backupStamp(at: number): string {
  const date = new Date(at)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return (
    `${String(date.getFullYear())}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  )
}

/** 找不到空闲的备份名：目录查不到（code 是 errno），或连续 60 个名字都被占用（busy）。 */
export class BackupNameError extends Error {
  readonly code: string
  readonly busy: boolean

  constructor(code: string, busy = false) {
    super(code || 'busy')
    this.name = 'BackupNameError'
    this.code = code
    this.busy = busy
  }
}

/** 找一个还没被占用的备份名；同一秒里已经备份过就顺延一秒，不覆盖已有备份。 */
export async function freeBackupName(
  directory: string,
  baseName: string,
  at: number,
): Promise<string> {
  const platformPath = pathOf(currentPlatform())
  for (let step = 0; step < 60; step += 1) {
    const name = `${baseName}.bak-${backupStamp(at + step * 1000)}`
    try {
      await lstat(platformPath.join(directory, name))
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return name
      throw new BackupNameError(errorCode(error))
    }
  }
  throw new BackupNameError('', true)
}

/** 只读地读取 JSON 提示词文件；任何失败都只体现在 problem 里，不抛出、不写入。 */
export async function readPromptFile(
  fileName: string,
  path: string,
  signal: AbortSignal,
): Promise<PromptFileRead> {
  const base: PromptFileRead = {
    path,
    prompts: [],
    problem: '',
    missing: false,
    readable: false,
    migrated: '',
  }
  const file = await readTextFile(path, MAX_PROMPTS_BYTES, signal)
  switch (file.status) {
    case 'ok':
      break
    case 'missing':
      return { ...base, problem: messages.fileMissing(fileName), missing: true }
    case 'denied':
      return { ...base, problem: messages.fileDenied(fileName) }
    case 'not-file':
      return { ...base, problem: messages.fileNotFile(fileName) }
    case 'not-utf8':
      return { ...base, problem: messages.fileNotUtf8(fileName) }
    case 'too-large':
      return { ...base, problem: messages.fileTooLarge(fileName, MAX_PROMPTS_BYTES) }
    default:
      return { ...base, problem: messages.fileUnreadable(fileName, file.code) }
  }
  // 只含空白的文件是合法的空文件：0 条、没有问题，可以直接往里写第一条。
  if (file.text.trim() === '') return { ...base, readable: true }
  const parsed = parsePromptsJson(file.text, fileName)
  if (!parsed.ok) return { ...base, problem: parsed.problem }
  return { ...base, prompts: parsed.prompts, readable: true }
}

/**
 * 把旧版 Markdown 文件迁移成 JSON：解析旧文件、逐条校验、写出 JSON、回读逐条比对，
 * 都通过后才把旧文件改名为同目录的备份（旧文件不删）。
 * 任何一步失败都把目录恢复成只有旧文件，并返回旧文件的内容与失败原因。
 */
async function migrate(
  fileName: string,
  legacyName: string,
  path: string,
  legacyPath: string,
  legacyText: string,
  signal: AbortSignal,
): Promise<PromptFileRead> {
  const platformPath = pathOf(currentPlatform())
  const directory = platformPath.dirname(path)
  const parsed = parseLegacyMarkdown(legacyText, legacyName)
  if (!parsed.ok) {
    return {
      path: legacyPath,
      prompts: [],
      problem: parsed.problem,
      missing: false,
      readable: false,
      migrated: '',
    }
  }
  const fallback = (reason: string): PromptFileRead => ({
    path: legacyPath,
    prompts: parsed.prompts,
    problem: '',
    missing: false,
    readable: true,
    legacy: { path: legacyPath, reason },
    migrated: '',
  })
  /** 删掉刚写出的 JSON；删不掉时如实说明目录里同时留着新旧两个文件。 */
  const rollback = async (reason: string): Promise<PromptFileRead> => {
    try {
      await unlink(path)
    } catch (error) {
      if (errorCode(error) !== 'ENOENT')
        return fallback(messages.legacyRollbackFailed(fileName, errorCode(error)))
    }
    return fallback(reason)
  }

  const prompts: NormalizedPrompt[] = []
  for (const [index, item] of parsed.prompts.entries()) {
    const checked = normalizePrompt(item)
    if (!checked.ok)
      return fallback(messages.filePromptInvalid(legacyName, index + 1, checked.message))
    prompts.push(checked.value)
  }
  const text = serializePrompts(prompts)
  const bytes = Buffer.byteLength(text, 'utf8')
  if (bytes > MAX_PROMPTS_BYTES)
    return fallback(messages.fileTooLargeAfterWrite(fileName, bytes, MAX_PROMPTS_BYTES))
  try {
    await writeTextFile(directory, fileName, text)
  } catch (error) {
    return fallback(
      messages.fileWriteFailed(
        fileName,
        error instanceof FileWriteError ? error.code : errorCode(error),
      ),
    )
  }
  const written = await readPromptFile(fileName, path, signal)
  if (!written.readable || !samePrompts(written.prompts, prompts))
    return rollback(messages.legacyVerifyFailed(fileName))
  let backup: string
  try {
    backup = await freeBackupName(directory, legacyName, Date.now())
    await rename(legacyPath, platformPath.join(directory, backup))
  } catch (error) {
    return rollback(
      error instanceof BackupNameError && error.busy
        ? messages.legacyBackupBusy(legacyName)
        : messages.legacyRenameFailed(legacyName, errorCode(error)),
    )
  }
  return {
    path,
    prompts: written.prompts,
    problem: '',
    missing: false,
    readable: true,
    migrated: backup,
  }
}

/**
 * 读取一个提示词文件，必要时把旧版 Markdown 文件迁移成 JSON；调用方必须已经持有这个路径的写入队列。
 * JSON 在（哪怕格式错）就只用 JSON，旧文件留着不动；两个文件都不在时 missing。
 * JSON 不在而旧文件在时先迁移，迁移失败时返回旧文件的内容，legacy 写明原因。
 */
export async function loadPromptFile(
  fileName: string,
  legacyName: string,
  path: string,
  signal: AbortSignal,
): Promise<PromptFileRead> {
  const current = await readPromptFile(fileName, path, signal)
  if (!current.missing) return current
  const platformPath = pathOf(currentPlatform())
  const legacyPath = platformPath.join(platformPath.dirname(path), legacyName)
  const legacy = await readTextFile(legacyPath, MAX_PROMPTS_BYTES, signal)
  switch (legacy.status) {
    case 'missing':
      return current
    case 'ok':
      break
    case 'denied':
      return { ...current, path: legacyPath, problem: messages.fileDenied(legacyName) }
    case 'not-file':
      return { ...current, path: legacyPath, problem: messages.fileNotFile(legacyName) }
    case 'not-utf8':
      return { ...current, path: legacyPath, problem: messages.fileNotUtf8(legacyName) }
    case 'too-large':
      return {
        ...current,
        path: legacyPath,
        problem: messages.fileTooLarge(legacyName, MAX_PROMPTS_BYTES),
      }
    default:
      return {
        ...current,
        path: legacyPath,
        problem: messages.fileUnreadable(legacyName, legacy.code),
      }
  }
  return migrate(fileName, legacyName, path, legacyPath, legacy.text, signal)
}

/**
 * 读取一个提示词文件，旧版 Markdown 文件还在时顺手迁移成 JSON。
 * 没有旧文件时完全只读；有旧文件时进按路径串行化的队列，在队列里重读一次再迁移，避免和别的写入交错。
 */
export async function readPromptsFile(
  fileName: string,
  legacyName: string,
  path: string,
  signal: AbortSignal,
): Promise<PromptFileRead> {
  const current = await readPromptFile(fileName, path, signal)
  if (!current.missing) return current
  const platformPath = pathOf(currentPlatform())
  try {
    await lstat(platformPath.join(platformPath.dirname(path), legacyName))
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return current
  }
  return enqueueWrite(path, () => loadPromptFile(fileName, legacyName, path, signal))
}
