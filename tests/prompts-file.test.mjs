import assert from 'node:assert/strict'
import { test } from 'node:test'
import { messages } from '../src/host/messages.ts'
import {
  MAX_TAG,
  MAX_TAGS,
  MAX_TEXT_BYTES,
  MAX_TITLE,
  checkTags,
  checkText,
  checkTips,
  checkTitle,
  normalizePrompt,
  parsePromptsJson,
  serializePrompts,
} from '../src/host/prompts-file.ts'

const FILE = 'prompts.json'
/** prompts.json 与 shared.json 同一套读取口径。 */
const parse = (source) => parsePromptsJson(source, FILE)
const envelope = (prompts, format = 1) => JSON.stringify({ format, prompts })

test('解析：按文件顺序读出标题、正文、提示、标签', () => {
  const parsed = parse(
    envelope([
      {
        title: '会议纪要',
        text: '请把下面的内容整理成纪要：\n{{主题}}',
        tips: '来源',
        tags: ['写作', '会议'],
      },
      { title: '周报', text: '整理本周进展，重点写 {{成果}}。', tips: '', tags: ['周报', '汇报'] },
    ]),
  )
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.prompts, [
    {
      title: '会议纪要',
      text: '请把下面的内容整理成纪要：\n{{主题}}',
      tips: '来源',
      tags: ['写作', '会议'],
    },
    { title: '周报', text: '整理本周进展，重点写 {{成果}}。', tips: '', tags: ['周报', '汇报'] },
  ])
})

test('解析：tips 与 tags 省略时读成空串与空数组，键的先后顺序无关', () => {
  const parsed = parse('{"prompts":[{"tags":["x"],"text":"正文","title":"A"}],"format":1}')
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.prompts, [{ title: 'A', text: '正文', tips: '', tags: ['x'] }])
  const bare = parse(envelope([{ title: 'A', text: '正文' }]))
  assert.equal(bare.ok, true)
  assert.deepEqual(bare.prompts, [{ title: 'A', text: '正文', tips: '', tags: [] }])
})

test('解析：每条都过一遍整条校验，首尾空白、换行符与重复标签被规范化', () => {
  const parsed = parse(
    envelope([
      { title: ' A ', text: ' 正文\r\n第二行 ', tips: ' 提示 ', tags: [' x ', 'x', ' y '] },
    ]),
  )
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.prompts, [
    { title: 'A', text: '正文\n第二行', tips: '提示', tags: ['x', 'y'] },
  ])
})

test('解析：不是合法 JSON 报文件名', () => {
  assert.deepEqual(parse('{'), { ok: false, problem: messages.fileNotJson(FILE) })
  assert.deepEqual(parse(''), { ok: false, problem: messages.fileNotJson(FILE) })
  assert.deepEqual(parse('## A\n正文\n'), { ok: false, problem: messages.fileNotJson(FILE) })
})

test('解析：顶层不是对象、缺 prompts 数组或类型不对都是形状错', () => {
  for (const source of ['[]', '"文本"', '1', '{"format":1}', '{"format":1,"prompts":{}}']) {
    assert.deepEqual(parse(source), { ok: false, problem: messages.fileShape(FILE) }, source)
  }
})

test('解析：format 不是 1 是格式错', () => {
  for (const source of [envelope([], 2), '{"prompts":[]}', '{"format":"1","prompts":[]}']) {
    assert.deepEqual(parse(source), { ok: false, problem: messages.fileFormat(FILE) }, source)
  }
})

test('解析：顶层多出来的字段算格式错，不悄悄丢掉', () => {
  assert.deepEqual(parse('{"format":1,"prompts":[],"extra":true}'), {
    ok: false,
    problem: messages.fileUnknownKey(FILE, 'extra'),
  })
})

test('解析：条目里多出来的字段算格式错，报第几条', () => {
  assert.deepEqual(
    parse(
      envelope([
        { title: 'A', text: '正文' },
        { title: 'B', text: '正文', extra: 1 },
      ]),
    ),
    { ok: false, problem: messages.filePromptUnknownKey(FILE, 2, 'extra') },
  )
})

test('解析：条目不是对象或字段类型不对，报第几条', () => {
  for (const item of [
    1,
    null,
    ['A', '正文'],
    { title: 1, text: '正文' },
    { title: 'A' },
    { title: 'A', text: 1 },
    { title: 'A', text: '正文', tips: 1 },
    { title: 'A', text: '正文', tags: 'x' },
    { title: 'A', text: '正文', tags: [1] },
  ]) {
    assert.deepEqual(parse(envelope([{ title: 'A', text: '正文' }, item])), {
      ok: false,
      problem: messages.filePromptInvalid(FILE, 2),
    })
  }
})

test('解析：条目不合规整体算格式错，报第几条与原因', () => {
  assert.deepEqual(
    parse(
      envelope([
        { title: 'A', text: '正文' },
        { title: 'B', text: '  ' },
      ]),
    ),
    {
      ok: false,
      problem: messages.filePromptInvalid(FILE, 2, messages.textEmpty),
    },
  )
  assert.deepEqual(parse(envelope([{ title: '', text: '正文' }])), {
    ok: false,
    problem: messages.filePromptInvalid(FILE, 1, messages.titleEmpty),
  })
  assert.deepEqual(parse(envelope([{ title: 'A', text: '正文', tags: ['a,b'] }])), {
    ok: false,
    problem: messages.filePromptInvalid(FILE, 1, messages.tagSeparator),
  })
})

test('解析：没有提示词的空文件合法', () => {
  assert.deepEqual(parse(envelope([])), { ok: true, prompts: [] })
})

test('序列化：固定按 title、tags、text、tips 的顺序写全四个字段，2 空格缩进，末尾换行', () => {
  assert.equal(
    serializePrompts([{ title: 'A', text: '第一行\n第二行', tips: '来源', tags: ['x', 'y'] }]),
    [
      '{',
      '  "format": 1,',
      '  "prompts": [',
      '    {',
      '      "title": "A",',
      '      "tags": [',
      '        "x",',
      '        "y"',
      '      ],',
      '      "text": "第一行\\n第二行",',
      '      "tips": "来源"',
      '    }',
      '  ]',
      '}',
      '',
    ].join('\n'),
  )
})

test('序列化：没有标签写 []，没有提示写 ""，空文件只有信封', () => {
  assert.equal(
    serializePrompts([{ title: 'A', text: '正文', tips: '', tags: [] }]),
    '{\n  "format": 1,\n  "prompts": [\n    {\n      "title": "A",\n      "tags": [],\n      "text": "正文",\n      "tips": ""\n    }\n  ]\n}\n',
  )
  assert.equal(serializePrompts([]), '{\n  "format": 1,\n  "prompts": []\n}\n')
})

test('往返：正文与提示里的 ##、tips:、标签:、反引号、反斜杠与占位符都不丢，再写一次逐字节相同', () => {
  const prompts = [
    { title: 'A', text: '正文\n\n第二段', tips: '来源 https://example.com\n用法', tags: ['x'] },
    {
      title: 'B',
      text: '标签: 看着像标签的正文\ntips: 看着像提示的正文\n## 看着像标题的正文',
      tips: '提示里可以有 tips: 行\n## 也有井号',
      tags: [],
    },
    {
      title: 'C',
      text: '反引号 `grep "^## \\[" log.md` 与 ${id} 与 {{变量}}',
      tips: '',
      tags: ['y', 'z'],
    },
    { title: '## 标题里也有井号', text: '# 不是小节', tips: '', tags: [] },
  ]
  for (const prompt of prompts) {
    const source = serializePrompts([prompt])
    const parsed = parse(source)
    assert.equal(parsed.ok, true)
    assert.deepEqual(parsed.prompts[0], prompt)
    assert.equal(serializePrompts(parsed.prompts), source)
  }
})

test('校验：标题不能为空、不能超过 200 个字符、不能含换行', () => {
  assert.deepEqual(checkTitle('  标题  '), { ok: true, value: '标题' })
  assert.deepEqual(checkTitle('   '), { ok: false, message: messages.titleEmpty })
  assert.deepEqual(checkTitle('x'.repeat(MAX_TITLE)), { ok: true, value: 'x'.repeat(MAX_TITLE) })
  assert.deepEqual(checkTitle('x'.repeat(MAX_TITLE + 1)), {
    ok: false,
    message: messages.titleLong(MAX_TITLE),
  })
  assert.deepEqual(checkTitle('a\nb'), { ok: false, message: messages.titleLineBreak })
  assert.deepEqual(checkTitle('a\r\nb'), { ok: false, message: messages.titleLineBreak })
})

test('校验：正文不能为空，按 UTF-8 计不超过 8 KiB', () => {
  assert.deepEqual(checkText('  正文  '), { ok: true, value: '正文' })
  assert.deepEqual(checkText(' \n \n'), { ok: false, message: messages.textEmpty })
  const limit = '汉'.repeat(MAX_TEXT_BYTES / 3)
  assert.deepEqual(checkText(limit), { ok: true, value: limit })
  assert.deepEqual(checkText(limit + '汉'), {
    ok: false,
    message: messages.textTooLong(MAX_TEXT_BYTES),
  })
  assert.deepEqual(checkText('a'.repeat(MAX_TEXT_BYTES)), {
    ok: true,
    value: 'a'.repeat(MAX_TEXT_BYTES),
  })
})

test('校验：正文里以 ## 或 tips: 开头的行不再被拒绝，JSON 字段里没有行级含义', () => {
  assert.deepEqual(checkText('第一行\n## 第二行'), { ok: true, value: '第一行\n## 第二行' })
  assert.deepEqual(checkText('## 开头就是'), { ok: true, value: '## 开头就是' })
  assert.deepEqual(checkText('正文\ntips: 来源'), { ok: true, value: '正文\ntips: 来源' })
  assert.deepEqual(checkText('tips: 开头就是'), { ok: true, value: 'tips: 开头就是' })
})

test('校验：正文统一换行符后再判断', () => {
  assert.deepEqual(checkText('a\r\nb\rc'), { ok: true, value: 'a\nb\nc' })
})

test('校验：标签去空白去重，不能为空、过长、含逗号或换行，最多 8 个', () => {
  assert.deepEqual(checkTags(undefined), { ok: true, value: [] })
  assert.deepEqual(checkTags([' 写作 ', '写作', '会议']), { ok: true, value: ['写作', '会议'] })
  assert.deepEqual(checkTags([' ']), { ok: false, message: messages.tagEmpty })
  assert.deepEqual(checkTags(['x'.repeat(MAX_TAG)]), {
    ok: true,
    value: ['x'.repeat(MAX_TAG)],
  })
  assert.deepEqual(checkTags(['x'.repeat(MAX_TAG + 1)]), {
    ok: false,
    message: messages.tagLong(MAX_TAG),
  })
  assert.deepEqual(checkTags(['a,b']), { ok: false, message: messages.tagSeparator })
  assert.deepEqual(checkTags(['a，b']), { ok: false, message: messages.tagSeparator })
  assert.deepEqual(checkTags(['a\nb']), { ok: false, message: messages.tagSeparator })
  assert.deepEqual(checkTags(Array.from({ length: MAX_TAGS }, (_, index) => `t${index}`)), {
    ok: true,
    value: Array.from({ length: MAX_TAGS }, (_, index) => `t${index}`),
  })
  assert.deepEqual(checkTags(Array.from({ length: MAX_TAGS + 1 }, (_, index) => `t${index}`)), {
    ok: false,
    message: messages.tagsTooMany(MAX_TAGS),
  })
})

test('校验：提示可以为空、可以有 ## 开头的行、按 UTF-8 计不超过 8 KiB', () => {
  assert.deepEqual(checkTips(undefined), { ok: true, value: '' })
  assert.deepEqual(checkTips('  \n '), { ok: true, value: '' })
  assert.deepEqual(checkTips('  提示  '), { ok: true, value: '提示' })
  assert.deepEqual(checkTips('a\r\nb\rc'), { ok: true, value: 'a\nb\nc' })
  assert.deepEqual(checkTips('提示里可以有 tips: 行'), { ok: true, value: '提示里可以有 tips: 行' })
  assert.deepEqual(checkTips('第一行\n## 第二行'), { ok: true, value: '第一行\n## 第二行' })
  const limit = '汉'.repeat(MAX_TEXT_BYTES / 3)
  assert.deepEqual(checkTips(limit), { ok: true, value: limit })
  assert.deepEqual(checkTips(limit + '汉'), {
    ok: false,
    message: messages.tipsTooLong(MAX_TEXT_BYTES),
  })
})

test('整条校验：按标题、正文、提示、标签的顺序报第一个问题', () => {
  assert.deepEqual(normalizePrompt({ title: ' A ', text: ' 正文 ', tags: [' x '] }), {
    ok: true,
    value: { title: 'A', text: '正文', tips: '', tags: ['x'] },
  })
  assert.deepEqual(
    normalizePrompt({ title: ' A ', text: ' 正文 ', tips: ' 提示 ', tags: [' x '] }),
    {
      ok: true,
      value: { title: 'A', text: '正文', tips: '提示', tags: ['x'] },
    },
  )
  assert.deepEqual(normalizePrompt({ title: '', text: '', tags: [''] }), {
    ok: false,
    message: messages.titleEmpty,
  })
  assert.deepEqual(normalizePrompt({ title: 'A', text: '', tags: [''] }), {
    ok: false,
    message: messages.textEmpty,
  })
  assert.deepEqual(
    normalizePrompt({ title: 'A', text: '正文', tips: 'x'.repeat(MAX_TEXT_BYTES + 1), tags: [''] }),
    {
      ok: false,
      message: messages.tipsTooLong(MAX_TEXT_BYTES),
    },
  )
  assert.deepEqual(normalizePrompt({ title: 'A', text: '正文', tags: [''] }), {
    ok: false,
    message: messages.tagEmpty,
  })
})
