import type { PathPlatform } from './environment.ts'
import { hasNul, pathOf } from './environment.ts'
import { messages } from './messages.ts'
import { FileWriteError, readTextFile, writeTextFile } from './text-file.ts'

export { FileWriteError }

/** 存储目录不可用的原因；可用时为空串。相对路径或含 NUL 的目录一律不读写。 */
export function unusableDirectory(directory: string, platform: PathPlatform): string {
  return pathOf(platform).isAbsolute(directory) && !hasNul(directory)
    ? ''
    : messages.storeRootInvalid
}

/** 读取 JSON 文件的结果：读到、文件不存在、内容不是 JSON、超过上限、读不出来。 */
export type JsonRead =
  | { status: 'ok'; value: unknown }
  | { status: 'missing' }
  | { status: 'invalid' }
  | { status: 'too-large'; bytes: number }
  | { status: 'unreadable'; code: string }

/** 超过上限的文件按读不出来处理，code 写明原因。 */
const UNREADABLE: Record<string, string> = { denied: 'EACCES', 'not-file': 'EISDIR' }

export async function readJsonFile(
  path: string,
  limitBytes: number,
  signal: AbortSignal,
): Promise<JsonRead> {
  const file = await readTextFile(path, limitBytes, signal)
  if (file.status === 'ok') {
    try {
      return { status: 'ok', value: JSON.parse(file.text) as unknown }
    } catch {
      return { status: 'invalid' }
    }
  }
  if (file.status === 'missing') return { status: 'missing' }
  if (file.status === 'too-large') return { status: 'too-large', bytes: file.bytes }
  if (file.status === 'unreadable') return { status: 'unreadable', code: file.code }
  return { status: 'unreadable', code: UNREADABLE[file.status] ?? 'EILSEQ' }
}

export async function writeJsonFile(
  directory: string,
  fileName: string,
  value: unknown,
): Promise<void> {
  await writeTextFile(directory, fileName, JSON.stringify(value, null, 2) + '\n')
}
