import { Buffer } from 'node:buffer'
import { messages } from './messages.ts'

/** 单个提示词文件（prompts.json / shared.json）的上限：1 MiB。 */
export const MAX_PROMPTS_BYTES = 1024 * 1024
export const MAX_TITLE = 200
export const MAX_TEXT_BYTES = 8 * 1024
export const MAX_TAGS = 8
export const MAX_TAG = 32

/** 提示词文件的信封格式版本；读取时只认 1。 */
export const PROMPTS_FORMAT = 1

/** 校验通过、已规范化的提示词：标题与正文首尾空白已去除，标签已去重，提示首尾空白已去除。 */
export interface NormalizedPrompt {
  title: string
  text: string
  /** 提示（来源、使用方法等）：没有提示时是空串，键入与复制只用 text。 */
  tips: string
  tags: string[]
}

export type Check<T> = { ok: true; value: T } | { ok: false; message: string }

export interface PromptInput {
  title: string
  text: string
  tips?: string
  tags?: string[]
}

/** 标题：首尾空白去除后不能为空、不能含换行、不超过 200 个字符。 */
export function checkTitle(raw: string): Check<string> {
  const title = raw.trim()
  if (!title) return { ok: false, message: messages.titleEmpty }
  if (title.length > MAX_TITLE) return { ok: false, message: messages.titleLong(MAX_TITLE) }
  if (title.includes('\n') || title.includes('\r'))
    return { ok: false, message: messages.titleLineBreak }
  return { ok: true, value: title }
}

/** 正文：统一换行并去掉首尾空白后不能为空，按 UTF-8 计不超过 8 KiB。 */
export function checkText(raw: string): Check<string> {
  const text = raw.replace(/\r\n?/g, '\n').trim()
  if (!text) return { ok: false, message: messages.textEmpty }
  if (Buffer.byteLength(text, 'utf8') > MAX_TEXT_BYTES)
    return { ok: false, message: messages.textTooLong(MAX_TEXT_BYTES) }
  return { ok: true, value: text }
}

/** 提示：统一换行并去掉首尾空白后可以为空（等于没有提示），按 UTF-8 计不超过 8 KiB。 */
export function checkTips(raw: string | undefined): Check<string> {
  const tips = (raw ?? '').replace(/\r\n?/g, '\n').trim()
  if (!tips) return { ok: true, value: '' }
  if (Buffer.byteLength(tips, 'utf8') > MAX_TEXT_BYTES)
    return { ok: false, message: messages.tipsTooLong(MAX_TEXT_BYTES) }
  return { ok: true, value: tips }
}

/** 标签：逐个去首尾空白、去重；不能为空、不能含逗号或换行、不超过 8 个且每个不超过 32 个字符。 */
export function checkTags(raw: string[] | undefined): Check<string[]> {
  const tags: string[] = []
  for (const item of raw ?? []) {
    const tag = item.trim()
    if (!tag) return { ok: false, message: messages.tagEmpty }
    if (tag.length > MAX_TAG) return { ok: false, message: messages.tagLong(MAX_TAG) }
    if (/[,，\n\r]/.test(tag)) return { ok: false, message: messages.tagSeparator }
    if (!tags.includes(tag)) tags.push(tag)
  }
  if (tags.length > MAX_TAGS) return { ok: false, message: messages.tagsTooMany(MAX_TAGS) }
  return { ok: true, value: tags }
}

/** 写入提示词文件的一条提示词的完整校验。 */
export function normalizePrompt(input: PromptInput): Check<NormalizedPrompt> {
  const title = checkTitle(input.title)
  if (!title.ok) return title
  const text = checkText(input.text)
  if (!text.ok) return text
  const tips = checkTips(input.tips)
  if (!tips.ok) return tips
  const tags = checkTags(input.tags)
  if (!tags.ok) return tags
  return {
    ok: true,
    value: { title: title.value, text: text.value, tips: tips.value, tags: tags.value },
  }
}

export type PromptsParse =
  { ok: true; prompts: NormalizedPrompt[] } | { ok: false; problem: string }

/** 信封只认这两个字段；每条提示词只认这四个字段。 */
const ENVELOPE_KEYS = ['format', 'prompts']
const PROMPT_KEYS = ['title', 'text', 'tips', 'tags']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 严格解析提示词文件的内容：`{ "format": 1, "prompts": [ { "title": …, "text": …, "tips"?: …, "tags"?: […] } ] }`。
 * title 与 text 必填，tips 与 tags 可以省略（读成空串与空数组）；
 * 多出来的字段算格式错，不悄悄丢掉；每条都过一遍 normalizePrompt，任一条不合规整体算格式错。
 * 只读，不改原文。prompts.json 与 shared.json 用同一套口径。
 */
export function parsePromptsJson(source: string, fileName: string): PromptsParse {
  const bad = (problem: string): PromptsParse => ({ ok: false, problem })
  let value: unknown
  try {
    value = JSON.parse(source) as unknown
  } catch {
    return bad(messages.fileNotJson(fileName))
  }
  if (!isRecord(value)) return bad(messages.fileShape(fileName))
  const extra = Object.keys(value).find((key) => !ENVELOPE_KEYS.includes(key))
  if (extra !== undefined) return bad(messages.fileUnknownKey(fileName, extra))
  if (value.format !== PROMPTS_FORMAT) return bad(messages.fileFormat(fileName))
  if (!Array.isArray(value.prompts)) return bad(messages.fileShape(fileName))
  const prompts: NormalizedPrompt[] = []
  for (const [index, item] of value.prompts.entries()) {
    const position = index + 1
    if (!isRecord(item)) return bad(messages.filePromptInvalid(fileName, position))
    const unknownKey = Object.keys(item).find((key) => !PROMPT_KEYS.includes(key))
    if (unknownKey !== undefined)
      return bad(messages.filePromptUnknownKey(fileName, position, unknownKey))
    if (
      typeof item.title !== 'string' ||
      typeof item.text !== 'string' ||
      (item.tips !== undefined && typeof item.tips !== 'string') ||
      (item.tags !== undefined &&
        (!Array.isArray(item.tags) || item.tags.some((tag) => typeof tag !== 'string')))
    )
      return bad(messages.filePromptInvalid(fileName, position))
    const checked = normalizePrompt({
      title: item.title,
      text: item.text,
      tips: item.tips,
      tags: item.tags as string[] | undefined,
    })
    if (!checked.ok) return bad(messages.filePromptInvalid(fileName, position, checked.message))
    prompts.push(checked.value)
  }
  return { ok: true, prompts }
}

/**
 * 把一组提示词写成文件内容：信封 format 1、2 空格缩进、末尾换行；
 * 每条固定按 title、tags、text、tips 的顺序写全四个字段（没有标签写 []，没有提示写 ""）。
 */
export function serializePrompts(prompts: readonly NormalizedPrompt[]): string {
  const document = {
    format: PROMPTS_FORMAT,
    prompts: prompts.map((prompt) => ({
      title: prompt.title,
      tags: [...prompt.tags],
      text: prompt.text,
      tips: prompt.tips,
    })),
  }
  return `${JSON.stringify(document, null, 2)}\n`
}
