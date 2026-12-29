import { lstat } from 'node:fs/promises'
import { currentPlatform, pathOf } from './environment.ts'
import { errorCode, messages } from './messages.ts'
import type { NormalizedPrompt } from './prompts-file.ts'
import { MAX_PROMPTS_BYTES, parsePromptsJson } from './prompts-file.ts'
import { readTextFile } from './text-file.ts'

/** 读取一个提示词文件的结果。 */
export interface PromptFileRead {
  /** 实际读到内容的文件路径。 */
  path: string
  prompts: NormalizedPrompt[]
  /** 读不到或格式错时的说明；正常为空串。 */
  problem: string
  /** 文件不存在；写操作把它当作空文件，可以直接写第一条。 */
  missing: boolean
  /** 内容可用（可以是 0 条）；为 false 时写操作拒绝，不覆盖已有内容。 */
  readable: boolean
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
