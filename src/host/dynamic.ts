import { currentPlatform, pathOf } from './environment.ts'
import { FileWriteError, writeJsonFile } from './json-file.ts'
import { messages } from './messages.ts'
import type { Check } from './prompts-file.ts'
import { checkTags, checkText, checkTips, checkTitle } from './prompts-file.ts'
import { readTextFile } from './text-file.ts'
import { isIsoTime, toIsoTime } from './time.ts'

/** 动态刷新文件名；只有 Bot 的 agent 动作能写。 */
export const DYNAMIC_FILE = 'dynamic.json'
export const MAX_DYNAMIC_PROMPTS = 2000
/** 2000 条 × 8 KiB 正文再加信封与来源字段，48 MiB 足够宽松。 */
export const MAX_DYNAMIC_BYTES = 48 * 1024 * 1024
export const MAX_SOURCE = 200
export const MAX_URL = 2048
export const MAX_MESSAGE = 500

/** 对外的一条动态提示词；没有的 tips、url 与 fetchedAt 用空串表示。 */
export interface DynamicPrompt {
  title: string
  text: string
  tips: string
  tags: string[]
  source: string
  url: string
  fetchedAt: string
}

export interface DynamicPromptInput {
  title: string
  text: string
  tips?: string
  tags?: string[]
  source: string
  url?: string
  fetchedAt?: string
}

/** 落盘的一条动态提示词；空的 tips、url 与 fetchedAt 不写进文件。 */
export interface StoredDynamicPrompt {
  title: string
  text: string
  tips?: string
  tags: string[]
  source: string
  url?: string
  fetchedAt?: string
}

export interface DynamicRead {
  path: string
  updatedAt: string
  prompts: DynamicPrompt[]
  problem: string
}

/** dynamic.json 写入失败；已有内容保持不变。 */
export class DynamicWriteError extends Error {
  readonly code: string

  constructor(code: string) {
    super(code)
    this.name = 'DynamicWriteError'
    this.code = code
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function checkSource(raw: string): Check<string> {
  const source = raw.trim()
  if (!source) return { ok: false, message: messages.dynamicSourceEmpty }
  if (source.length > MAX_SOURCE)
    return { ok: false, message: messages.dynamicSourceLong(MAX_SOURCE) }
  return { ok: true, value: source }
}

function checkUrl(raw: string | undefined): Check<string> {
  const url = (raw ?? '').trim()
  if (!url) return { ok: true, value: '' }
  if (url.length > MAX_URL) return { ok: false, message: messages.dynamicUrlLong(MAX_URL) }
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return { ok: false, message: messages.dynamicUrlInvalid }
  }
  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.username ||
    parsed.password
  )
    return { ok: false, message: messages.dynamicUrlInvalid }
  return { ok: true, value: url }
}

function checkFetchedAt(raw: string | undefined): Check<string> {
  const fetchedAt = (raw ?? '').trim()
  if (!fetchedAt) return { ok: true, value: '' }
  const normalized = toIsoTime(fetchedAt)
  if (normalized === undefined) return { ok: false, message: messages.dynamicFetchedAtInvalid }
  return { ok: true, value: normalized }
}

/** 校验并规范化一条动态提示词；不合规时 message 指出具体字段。 */
export function normalizeDynamicPrompt(input: DynamicPromptInput): Check<StoredDynamicPrompt> {
  const title = checkTitle(input.title)
  if (!title.ok) return title
  const text = checkText(input.text)
  if (!text.ok) return text
  const tips = checkTips(input.tips)
  if (!tips.ok) return tips
  const tags = checkTags(input.tags)
  if (!tags.ok) return tags
  const source = checkSource(input.source)
  if (!source.ok) return source
  const url = checkUrl(input.url)
  if (!url.ok) return url
  const fetchedAt = checkFetchedAt(input.fetchedAt)
  if (!fetchedAt.ok) return fetchedAt
  const prompt: StoredDynamicPrompt = {
    title: title.value,
    text: text.value,
    tags: tags.value,
    source: source.value,
  }
  if (tips.value) prompt.tips = tips.value
  if (url.value) prompt.url = url.value
  if (fetchedAt.value) prompt.fetchedAt = fetchedAt.value
  return { ok: true, value: prompt }
}

/** 校验整批动态提示词；任何一条不合规整批拒绝，dynamic.json 保持不变。 */
export function normalizeDynamicPrompts(
  inputs: DynamicPromptInput[],
): Check<StoredDynamicPrompt[]> {
  if (inputs.length > MAX_DYNAMIC_PROMPTS)
    return { ok: false, message: messages.dynamicTooMany(MAX_DYNAMIC_PROMPTS) }
  const prompts: StoredDynamicPrompt[] = []
  for (const [index, input] of inputs.entries()) {
    const checked = normalizeDynamicPrompt(input)
    if (!checked.ok)
      return { ok: false, message: messages.dynamicItemInvalid(index + 1, checked.message) }
    prompts.push(checked.value)
  }
  return { ok: true, value: prompts }
}

export type DynamicParse =
  { ok: true; updatedAt: string; prompts: DynamicPrompt[] } | { ok: false; problem: string }

/** 严格解析 dynamic.json 的信封：format 1、ISO 的 updatedAt、prompts 数组；任一条不合法整体算格式错。 */
export function parseDynamic(value: unknown): DynamicParse {
  const bad = (problem: string): DynamicParse => ({ ok: false, problem })
  if (!isRecord(value)) return bad(messages.dynamicShape)
  if (value.format !== 1) return bad(messages.dynamicFormat)
  if (typeof value.updatedAt !== 'string' || !isIsoTime(value.updatedAt))
    return bad(messages.dynamicShape)
  if (!Array.isArray(value.prompts)) return bad(messages.dynamicShape)
  if (value.prompts.length > MAX_DYNAMIC_PROMPTS)
    return bad(messages.dynamicTooMany(MAX_DYNAMIC_PROMPTS))
  const prompts: DynamicPrompt[] = []
  for (const [index, item] of value.prompts.entries()) {
    if (!isRecord(item)) return bad(messages.dynamicPromptInvalid(index + 1))
    if (
      typeof item.title !== 'string' ||
      typeof item.text !== 'string' ||
      typeof item.source !== 'string' ||
      (item.tips !== undefined && typeof item.tips !== 'string') ||
      (item.url !== undefined && typeof item.url !== 'string') ||
      (item.fetchedAt !== undefined && typeof item.fetchedAt !== 'string') ||
      (item.tags !== undefined &&
        (!Array.isArray(item.tags) || item.tags.some((tag) => typeof tag !== 'string')))
    )
      return bad(messages.dynamicPromptInvalid(index + 1))
    const checked = normalizeDynamicPrompt({
      title: item.title,
      text: item.text,
      tips: item.tips,
      tags: item.tags as string[] | undefined,
      source: item.source,
      url: item.url,
      fetchedAt: item.fetchedAt,
    })
    if (!checked.ok) return bad(messages.dynamicPromptInvalid(index + 1))
    const stored = checked.value
    prompts.push({
      title: stored.title,
      text: stored.text,
      tips: stored.tips ?? '',
      tags: stored.tags,
      source: stored.source,
      url: stored.url ?? '',
      fetchedAt: stored.fetchedAt ?? '',
    })
  }
  return { ok: true, updatedAt: toIsoTime(value.updatedAt) ?? value.updatedAt, prompts }
}

/** 只读地读取 dynamic.json；任何失败都只体现在 problem 里，不抛出、不写入。 */
export async function readDynamicFile(path: string, signal: AbortSignal): Promise<DynamicRead> {
  const base: DynamicRead = { path, updatedAt: '', prompts: [], problem: '' }
  const file = await readTextFile(path, MAX_DYNAMIC_BYTES, signal)
  switch (file.status) {
    case 'ok':
      break
    case 'missing':
      return { ...base, problem: messages.fileMissing(DYNAMIC_FILE) }
    case 'denied':
      return { ...base, problem: messages.fileDenied(DYNAMIC_FILE) }
    case 'not-file':
      return { ...base, problem: messages.fileNotFile(DYNAMIC_FILE) }
    case 'not-utf8':
      return { ...base, problem: messages.fileNotUtf8(DYNAMIC_FILE) }
    case 'too-large':
      return { ...base, problem: messages.fileTooLarge(DYNAMIC_FILE, MAX_DYNAMIC_BYTES) }
    default:
      return { ...base, problem: messages.fileUnreadable(DYNAMIC_FILE, file.code) }
  }
  let value: unknown
  try {
    value = JSON.parse(file.text) as unknown
  } catch {
    return { ...base, problem: messages.dynamicNotJson }
  }
  const parsed = parseDynamic(value)
  if (!parsed.ok) return { ...base, problem: parsed.problem }
  return { path, updatedAt: parsed.updatedAt, prompts: parsed.prompts, problem: '' }
}

/** 整体原子写入 dynamic.json；失败时已有内容保持不变。 */
export async function writeDynamicFile(
  path: string,
  prompts: StoredDynamicPrompt[],
  updatedAt: string,
): Promise<void> {
  try {
    const directory = pathOf(currentPlatform()).dirname(path)
    await writeJsonFile(directory, DYNAMIC_FILE, { format: 1, updatedAt, prompts })
  } catch (error) {
    throw new DynamicWriteError(error instanceof FileWriteError ? error.code : '')
  }
}
