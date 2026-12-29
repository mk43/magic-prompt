import { messages } from './messages.ts'
import type { NormalizedPrompt } from './prompts-file.ts'

/**
 * 0.0.4 及以前的提示词文件（prompts.md / shared.md）的解析器。
 * 0.0.5 起文件是 JSON，这个解析器只用来把还留在磁盘上的旧文件迁移成 JSON，读写不再用它。
 */
export type LegacyParse = { ok: true; prompts: NormalizedPrompt[] } | { ok: false; problem: string }

const HEADING = /^##[ \t]+(\S.*?)[ \t]*$/
const EMPTY_HEADING = /^##[ \t]*$/
const TAG_LINE = /^(?:标签|tags)[ \t]*[:：][ \t]*(.*)$/i
/** 提示段的起始行：整行以 `tips:` 或 `tips：` 开头（大小写不敏感），冒号后与行尾空白都算内容。 */
const TIPS_LINE = /^tips[:：](.*)$/i
const TERMINATOR = /\r\n|\n|\r/g

/** 按行切开；CRLF、LF、CR 都算换行。 */
function splitLines(source: string): string[] {
  const lines: string[] = []
  let start = 0
  for (const match of source.matchAll(TERMINATOR)) {
    lines.push(source.slice(start, match.index))
    start = match.index + match[0].length
  }
  lines.push(source.slice(start))
  return lines
}

function splitTags(value: string): string[] {
  const tags: string[] = []
  for (const part of value.split(/[,，]/)) {
    const tag = part.trim()
    if (tag && !tags.includes(tag)) tags.push(tag)
  }
  return tags
}

function trimBlankLines(lines: string[]): string[] {
  let start = 0
  let end = lines.length
  while (start < end && lines[start].trim() === '') start += 1
  while (end > start && lines[end - 1].trim() === '') end -= 1
  return lines.slice(start, end)
}

/**
 * 解析旧版 Markdown 提示词文件：`## 标题` 开一条，标题后首个非空行若是 `标签: a, b` 则作为标签，
 * 其余为正文；首个 `## ` 之前的内容忽略；`{{变量}}` 原样保留。
 * 正文里第一行以 `tips:` 或 `tips：` 开头的行起（这一行冒号后的内容连同之后各行）
 * 到下一个标题行之前是提示，这一行之前的内容才是正文；提示去掉首尾空白后可以为空。
 * 没有任何小节或出现空标题视为格式错。只读，不改原文。
 */
export function parseLegacyMarkdown(source: string, fileName: string): LegacyParse {
  const prompts: NormalizedPrompt[] = []
  let title = ''
  let body: string[] = []
  let tips: string[] = []
  let inTips = false
  let tags: string[] = []
  let open = false
  let firstLineSeen = false

  const flush = (): void => {
    if (!open) return
    prompts.push({
      title,
      text: trimBlankLines(body).join('\n'),
      tips: trimBlankLines(tips).join('\n').trim(),
      tags,
    })
    open = false
  }

  for (const [index, line] of splitLines(source).entries()) {
    if (EMPTY_HEADING.test(line))
      return { ok: false, problem: messages.fileEmptyTitle(fileName, index + 1) }
    const heading = HEADING.exec(line)
    if (heading) {
      flush()
      title = heading[1].trim()
      body = []
      tips = []
      inTips = false
      tags = []
      open = true
      firstLineSeen = false
      continue
    }
    if (!open) continue
    if (!firstLineSeen && line.trim() !== '') {
      firstLineSeen = true
      const tagged = TAG_LINE.exec(line)
      if (tagged) {
        tags = splitTags(tagged[1])
        continue
      }
    }
    // 只有第一行 tips 标记行是分界：它之后的内容（包括再出现的 tips: 行）都属于提示。
    const marker = inTips ? null : TIPS_LINE.exec(line)
    if (marker) inTips = true
    if (inTips) tips.push(marker ? marker[1] : line)
    else body.push(line)
  }
  flush()

  if (prompts.length === 0) return { ok: false, problem: messages.fileNoHeading(fileName) }
  return { ok: true, prompts }
}
