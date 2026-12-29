import { createHash } from 'node:crypto'

/** 提示词分区；前缀说明这条提示词来自哪个文件。 */
export type PromptZone = 'mine' | 'shared' | 'dynamic'

/**
 * 提示词的稳定 id：分区前缀加「标题 + NUL + 正文」的 SHA-256 前 16 位十六进制。
 * 只由内容决定，不含位置或时间；内容改了就是新提示词，统计从 0 重计。
 */
export function promptId(zone: PromptZone, title: string, text: string): string {
  const digest = createHash('sha256').update(`${title}\u0000${text}`, 'utf8').digest('hex')
  return `${zone}-${digest.slice(0, 16)}`
}
