import { currentPlatform, pathOf } from './environment.ts'
import { FileWriteError, writeJsonFile } from './json-file.ts'
import { messages } from './messages.ts'
import type { Check } from './prompts-file.ts'
import { checkText } from './prompts-file.ts'
import { readTextFile } from './text-file.ts'

/** 快捷输入文件名；只有面板能写，agent 资源没有写这个文件的动作。 */
export const QUICK_FILE = 'quick.json'
export const MAX_QUICK = 12
/** 12 条 × 8 KiB 正文再加信封，128 KiB 足够宽松。 */
export const MAX_QUICK_BYTES = 128 * 1024

/** 快捷输入的一条：只有要发送的原文。 */
export interface QuickItem {
  text: string
}

export interface QuickRead {
  path: string
  quick: QuickItem[]
  /** 文件不存在：面板改用内置默认条目，第一次编辑才落盘。 */
  missing: boolean
  problem: string
}

/** quick.json 写入失败；已有内容保持不变。 */
export class QuickWriteError extends Error {
  readonly code: string

  constructor(code: string) {
    super(code)
    this.name = 'QuickWriteError'
    this.code = code
  }
}

export type QuickParse = { ok: true; quick: QuickItem[] } | { ok: false; problem: string }

const ENVELOPE_KEYS = ['format', 'quick']
const ITEM_KEYS = ['text']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 校验整表：每条正文去首尾空白后不能为空、按 UTF-8 不超过 8 KiB，
 * 条与条之间不能重复，总数不超过上限；任何一条不合规整表拒绝。
 */
export function normalizeQuick(inputs: readonly QuickItem[]): Check<QuickItem[]> {
  if (inputs.length > MAX_QUICK) return { ok: false, message: messages.quickTooMany(MAX_QUICK) }
  const quick: QuickItem[] = []
  for (const [index, input] of inputs.entries()) {
    const position = index + 1
    const text = checkText(input.text)
    if (!text.ok) return { ok: false, message: messages.quickItemInvalid(position, text.message) }
    if (quick.some((item) => item.text === text.value))
      return { ok: false, message: messages.quickDuplicate(position) }
    quick.push({ text: text.value })
  }
  return { ok: true, value: quick }
}

/**
 * 严格解析 quick.json 的内容：`{ "format": 1, "quick": [ { "text": … } ] }`。
 * 信封与条目多出来的字段算格式错，不悄悄丢掉；整表按 normalizeQuick 校验。
 * 只读，不改原文。
 */
export function parseQuick(source: string): QuickParse {
  const bad = (problem: string): QuickParse => ({ ok: false, problem })
  let value: unknown
  try {
    value = JSON.parse(source) as unknown
  } catch {
    return bad(messages.quickNotJson)
  }
  if (!isRecord(value)) return bad(messages.quickShape)
  const extra = Object.keys(value).find((key) => !ENVELOPE_KEYS.includes(key))
  if (extra !== undefined) return bad(messages.quickUnknownKey(extra))
  if (value.format !== 1) return bad(messages.quickFormat)
  if (!Array.isArray(value.quick)) return bad(messages.quickShape)
  const items: QuickItem[] = []
  for (const [index, item] of value.quick.entries()) {
    const position = index + 1
    if (!isRecord(item)) return bad(messages.quickItemInvalid(position))
    const unknownKey = Object.keys(item).find((key) => !ITEM_KEYS.includes(key))
    if (unknownKey !== undefined) return bad(messages.quickItemUnknownKey(position, unknownKey))
    if (typeof item.text !== 'string') return bad(messages.quickItemInvalid(position))
    items.push({ text: item.text })
  }
  const checked = normalizeQuick(items)
  if (!checked.ok) return bad(checked.message)
  return { ok: true, quick: checked.value }
}

/** 只读地读取 quick.json；文件不存在不算失败，任何失败都只体现在 problem 里，不抛出、不写入。 */
export async function readQuickFile(path: string, signal: AbortSignal): Promise<QuickRead> {
  const base: QuickRead = { path, quick: [], missing: false, problem: '' }
  const file = await readTextFile(path, MAX_QUICK_BYTES, signal)
  switch (file.status) {
    case 'ok':
      break
    case 'missing':
      return { ...base, missing: true }
    case 'denied':
      return { ...base, problem: messages.fileDenied(QUICK_FILE) }
    case 'not-file':
      return { ...base, problem: messages.fileNotFile(QUICK_FILE) }
    case 'not-utf8':
      return { ...base, problem: messages.fileNotUtf8(QUICK_FILE) }
    case 'too-large':
      return { ...base, problem: messages.fileTooLarge(QUICK_FILE, MAX_QUICK_BYTES) }
    default:
      return { ...base, problem: messages.fileUnreadable(QUICK_FILE, file.code) }
  }
  const parsed = parseQuick(file.text)
  if (!parsed.ok) return { ...base, problem: parsed.problem }
  return { path, quick: parsed.quick, missing: false, problem: '' }
}

/** 整体原子写入 quick.json；失败时已有内容保持不变。 */
export async function writeQuickFile(path: string, quick: readonly QuickItem[]): Promise<void> {
  try {
    const directory = pathOf(currentPlatform()).dirname(path)
    await writeJsonFile(directory, QUICK_FILE, { format: 1, quick })
  } catch (error) {
    throw new QuickWriteError(error instanceof FileWriteError ? error.code : '')
  }
}
