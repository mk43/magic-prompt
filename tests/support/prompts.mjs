import { serializePrompts } from '../../src/host/prompts-file.ts'

/** 写进文件的规整 JSON：键序、缩进与插件自己写出的完全一致。 */
export const file = (prompts) => serializePrompts(prompts)

/** 一条提示词的四个字段。 */
export const entry = (title, text, tips = '', tags = []) => ({ title, text, tips, tags })

/** 一个刚好 target 字节的合法文件：先用 8000 字节的正文填满，最后一条补齐到目标字节数。 */
export function bigSource(target) {
  const unit = entry('大', 'x'.repeat(8000))
  const sizeOf = (list) => Buffer.byteLength(file(list), 'utf8')
  const prompts = []
  for (;;) {
    const next = sizeOf([...prompts, unit])
    if (next > target) break
    prompts.push(unit)
  }
  let rest = target - sizeOf([...prompts, entry('大', '')])
  while (rest < 1) {
    prompts.pop()
    rest = target - sizeOf([...prompts, entry('大', '')])
  }
  prompts.push(entry('大', 'x'.repeat(rest)))
  return file(prompts)
}
