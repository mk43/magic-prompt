import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseLegacyMarkdown } from '../src/host/legacy-markdown.ts'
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
const LEGACY = 'prompts.md'
/** prompts.json 与 shared.json 同一套读取口径。 */
const parse = (source) => parsePromptsJson(source, FILE)
/** 0.0.4 及以前的 Markdown 文件：只在迁移时读。 */
const parseLegacy = (source) => parseLegacyMarkdown(source, LEGACY)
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

test('旧文件解析：标题、标签行、正文；首个 ## 之前的内容忽略，{{变量}} 原样保留', () => {
  const parsed = parseLegacy(
    [
      '# 我的提示词',
      '这行说明文字会被忽略。',
      '',
      '## 会议纪要',
      '标签: 写作, 会议',
      '请把下面的内容整理成纪要：',
      '{{主题}}',
      '',
      '## 周报',
      'tags：周报，汇报',
      '整理本周进展，重点写 {{成果}}。',
      '',
    ].join('\n'),
  )
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.prompts, [
    {
      title: '会议纪要',
      text: '请把下面的内容整理成纪要：\n{{主题}}',
      tips: '',
      tags: ['写作', '会议'],
    },
    { title: '周报', text: '整理本周进展，重点写 {{成果}}。', tips: '', tags: ['周报', '汇报'] },
  ])
})

test('旧文件解析：没有标签行时 tags 为空数组，正文首尾空行被去掉', () => {
  const parsed = parseLegacy('## A\n\n第一段\n\n第二段\n\n\n## B\n')
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.prompts[0].tags, [])
  assert.equal(parsed.prompts[0].text, '第一段\n\n第二段')
  assert.equal(parsed.prompts[1].text, '')
})

test('旧文件解析：标题行两侧空白被去掉，标题里的空格保留', () => {
  const parsed = parseLegacy('##   标题 有 空格  \n正文\n')
  assert.equal(parsed.ok, true)
  assert.equal(parsed.prompts[0].title, '标题 有 空格')
})

test('旧文件解析：CRLF 与单独的 CR 都算换行', () => {
  const parsed = parseLegacy('## A\r\n标签: x\r\n正文\r\n## B\r\n另一条\r\n')
  assert.equal(parsed.ok, true)
  assert.equal(parsed.prompts.length, 2)
  assert.equal(parsed.prompts[0].text, '正文')
  assert.deepEqual(parsed.prompts[0].tags, ['x'])
  assert.equal(parsed.prompts[1].text, '另一条')
})

test('旧文件解析：没有任何小节或出现空标题都是格式错，空标题报出行号', () => {
  assert.deepEqual(parseLegacy('# 只有前言\n没有小节。\n'), {
    ok: false,
    problem: messages.fileNoHeading(LEGACY),
  })
  assert.deepEqual(parseLegacy('## A\n正文\n##   \n正文\n'), {
    ok: false,
    problem: messages.fileEmptyTitle(LEGACY, 3),
  })
  assert.deepEqual(parseLegacy('##\n'), { ok: false, problem: messages.fileEmptyTitle(LEGACY, 1) })
})

test('旧文件解析：### 开头的行与标题后的空行都不是标题', () => {
  const parsed = parseLegacy('## A\n\n### 小标题\n正文\n')
  assert.equal(parsed.ok, true)
  assert.equal(parsed.prompts.length, 1)
  assert.equal(parsed.prompts[0].text, '### 小标题\n正文')
})

test('旧文件解析：正文首个非空行之后才出现的标签行只是正文', () => {
  const parsed = parseLegacy('## A\n正文\n标签: x\n')
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.prompts[0].tags, [])
  assert.equal(parsed.prompts[0].text, '正文\n标签: x')
})

test('旧文件解析：标签去重、去空白、忽略空项', () => {
  const parsed = parseLegacy('## A\n标签: 写作 , 写作, , 会议 ,\n正文\n')
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.prompts[0].tags, ['写作', '会议'])
})

test('旧文件解析：提示段从第一行 tips: 起是提示，这一行之前的内容才是正文；没有 tips 行的旧条目不变', () => {
  const parsed = parseLegacy(
    [
      '## A',
      '标签: x',
      '正文第一行',
      '正文第二行',
      'tips: 来源 https://example.com/a',
      '用法：先改名字再发送',
      '',
      '## B',
      '旧条目正文',
      '',
    ].join('\n'),
  )
  assert.equal(parsed.ok, true)
  assert.deepEqual(
    parsed.prompts.map(({ title, text, tips, tags }) => ({ title, text, tips, tags })),
    [
      {
        title: 'A',
        text: '正文第一行\n正文第二行',
        tips: '来源 https://example.com/a\n用法：先改名字再发送',
        tags: ['x'],
      },
      { title: 'B', text: '旧条目正文', tips: '', tags: [] },
    ],
  )
})

test('旧文件解析：提示标记行大小写不敏感、全角冒号、行尾空白都算；冒号后与之后各行都是提示内容', () => {
  const parsed = parseLegacy(
    ['## A', '正文', 'TIPS：来源', 'tips: 第二行', '## B', '正文', 'Tips:   ', '## C', '正文'].join(
      '\n',
    ),
  )
  assert.equal(parsed.ok, true)
  assert.deepEqual(
    parsed.prompts.map(({ text, tips }) => ({ text, tips })),
    [
      { text: '正文', tips: '来源\ntips: 第二行' },
      { text: '正文', tips: '' },
      { text: '正文', tips: '' },
    ],
  )
})

test('旧文件解析：提示里再出现的 tips: 行只是内容；只有正文里的第一行是分界', () => {
  const parsed = parseLegacy(
    ['## A', '正文', 'tips:', '第一行', '  tips: 缩进的也是内容', ''].join('\n'),
  )
  assert.equal(parsed.ok, true)
  assert.equal(parsed.prompts[0].text, '正文')
  assert.equal(parsed.prompts[0].tips, '第一行\n  tips: 缩进的也是内容')
})

test('旧文件解析：冒号前有空白或整行缩进都不是提示标记行，按正文保留', () => {
  const parsed = parseLegacy(['## A', '正文', 'tips ：不是标记', '  tips: 也不是', ''].join('\n'))
  assert.equal(parsed.ok, true)
  assert.equal(parsed.prompts[0].text, '正文\ntips ：不是标记\n  tips: 也不是')
  assert.equal(parsed.prompts[0].tips, '')
})

test('旧文件解析：标签行判定在提示之前；只有提示没有正文的小节照样列出', () => {
  const parsed = parseLegacy(
    ['## A', '标签: x, y', 'tips: 只有提示', '## B', 'tips: 也是只有提示'].join('\n'),
  )
  assert.equal(parsed.ok, true)
  assert.deepEqual(
    parsed.prompts.map(({ title, text, tips, tags }) => ({ title, text, tips, tags })),
    [
      { title: 'A', text: '', tips: '只有提示', tags: ['x', 'y'] },
      { title: 'B', text: '', tips: '也是只有提示', tags: [] },
    ],
  )
})

test('旧文件解析：shared.md 与 prompts.md 同一套口径，文件不同只影响报错里的文件名', () => {
  const source = '## A\n正文\ntips: 来源\n用法\n\n## B\n旧条目正文\n'
  const mine = parseLegacyMarkdown(source, LEGACY)
  const shared = parseLegacyMarkdown(source, 'shared.md')
  assert.equal(mine.ok, true)
  assert.equal(shared.ok, true)
  assert.deepEqual(shared.prompts, mine.prompts)
  assert.deepEqual(parseLegacyMarkdown('没有小节', 'shared.md'), {
    ok: false,
    problem: messages.fileNoHeading('shared.md'),
  })
})

test('迁移输入：旧文件解析结果逐条过整条校验后写成 JSON，再读回来条目不变', () => {
  const legacy = parseLegacy(
    ['## A', '标签: x', '正文第一行', '正文第二行', 'tips: 来源', '用法', '', '## B', '正文'].join(
      '\n',
    ),
  )
  assert.equal(legacy.ok, true)
  const prompts = legacy.prompts.map((item) => {
    const checked = normalizePrompt(item)
    assert.equal(checked.ok, true)
    return checked.value
  })
  const parsed = parse(serializePrompts(prompts))
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.prompts, prompts)
})
