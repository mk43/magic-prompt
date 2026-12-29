import assert from 'node:assert/strict'
import { chmod, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  InvalidSettingsError,
  PromptInvalidError,
  PromptNotFoundError,
  PromptsFileBrokenError,
  PromptsFileTooLargeError,
  PromptsWriteFailedError,
  SettingsWriteFailedError,
} from '../src/shared/prompts.ts'
import { promptId } from '../src/host/ids.ts'
import { messages } from '../src/host/messages.ts'
import { MAX_PROMPTS_BYTES, MAX_TEXT_BYTES } from '../src/host/prompts-file.ts'
import { createPromptsService } from '../src/host/service.ts'
import { bigSource, entry, file } from './support/prompts.mjs'
import { snapshotTree, withTempDir } from './support/temp.mjs'

const PROMPTS = 'prompts.json'
const LEGACY_PROMPTS = 'prompts.md'
const SHARED = 'shared.json'
const LEGACY_SHARED = 'shared.md'
const DYNAMIC = 'dynamic.json'
const SETTINGS = 'settings.json'
const STATE = 'state.json'

const stateFile = (entries = [], refresh = {}) =>
  JSON.stringify({
    format: 1,
    updatedAt: '2026-01-01T00:00:00.000Z',
    stats: { entries },
    refresh: { requestedAt: null, refreshedAt: null, lastResult: null, ...refresh },
  })

/**
 * 一个隔离的假仓：宿主设置目录里放 settings.json 与 state.json，
 * HOME DATA 目录里放三个提示词文件。时钟每次调用前进一秒，便于断言时间。
 */
async function fixture(root, { createData = true } = {}) {
  const settingsRoot = join(root, 'config')
  const data = join(root, 'data')
  await mkdir(settingsRoot, { recursive: true })
  if (createData) await mkdir(data, { recursive: true })
  await writeFile(
    join(settingsRoot, SETTINGS),
    JSON.stringify({ format: 1, homeData: data, autoRefresh: true }),
  )
  let clock = Date.parse('2026-01-01T00:00:00.000Z')
  const instance = createPromptsService({
    platform: 'posix',
    home: root,
    settingsRoot,
    now: () => (clock += 1000),
  })
  const call = (action, input = {}) =>
    instance.api[action](input, { signal: new AbortController().signal })
  return { settingsRoot, data, promptsPath: join(data, PROMPTS), call }
}

const mineId = (title, text) => promptId('mine', title, text)

test('列我的：标题、标签、正文、提示、id 与使用次数都来自 prompts.json 和 state.json', async () => {
  await withTempDir('prompts', async (root) => {
    const { data, call } = await fixture(root)
    await writeFile(
      join(data, PROMPTS),
      file([
        entry('会议纪要', '整理 {{主题}} 的纪要。', '来源 https://example.com/a\n用法：先改主题', [
          '写作',
          '会议',
        ]),
        entry('周报', '整理本周进展。'),
      ]),
    )
    const id = mineId('会议纪要', '整理 {{主题}} 的纪要。')
    await writeFile(
      join(root, 'config', STATE),
      stateFile([{ id, copies: 2, inserts: 1, lastUsedAt: '2026-01-01T00:00:00.000Z' }]),
    )

    const listed = await call('list-mine')
    assert.deepEqual(listed, {
      homeDataResolved: data,
      path: join(data, PROMPTS),
      prompts: [
        {
          id,
          title: '会议纪要',
          text: '整理 {{主题}} 的纪要。',
          tips: '来源 https://example.com/a\n用法：先改主题',
          tags: ['写作', '会议'],
          // prompts.json 的文件格式里没有来源三字段：恒为空串
          source: '',
          url: '',
          fetchedAt: '',
          copies: 2,
          inserts: 1,
        },
        {
          id: mineId('周报', '整理本周进展。'),
          title: '周报',
          text: '整理本周进展。',
          tips: '',
          tags: [],
          source: '',
          url: '',
          fetchedAt: '',
          copies: 0,
          inserts: 0,
        },
      ],
      problem: '',
      statsProblem: '',
    })
  })
})

test('列我的：文件不存在、只有空白、格式错、超过上限都只写进 problem，不抛错', async () => {
  await withTempDir('prompts', async (root) => {
    const { promptsPath, call } = await fixture(root)

    const missing = await call('list-mine')
    assert.deepEqual(missing.prompts, [])
    assert.equal(missing.problem, messages.fileMissing(PROMPTS))
    assert.equal(missing.path, promptsPath)

    await writeFile(promptsPath, '  \n\n\t\n')
    const blank = await call('list-mine')
    assert.deepEqual(blank.prompts, [])
    assert.equal(blank.problem, '')

    await writeFile(promptsPath, '# 只有前言\n')
    assert.equal((await call('list-mine')).problem, messages.fileNotJson(PROMPTS))
    await writeFile(promptsPath, '{"format":2,"prompts":[]}')
    assert.equal((await call('list-mine')).problem, messages.fileFormat(PROMPTS))
    await writeFile(promptsPath, '{"format":1,"prompts":[{"title":"A"}]}')
    assert.equal((await call('list-mine')).problem, messages.filePromptInvalid(PROMPTS, 1))
    await writeFile(promptsPath, Buffer.from([0xff, 0xfe, 0x00]))
    assert.equal((await call('list-mine')).problem, messages.fileNotUtf8(PROMPTS))

    const atLimit = bigSource(MAX_PROMPTS_BYTES)
    assert.equal(Buffer.byteLength(atLimit, 'utf8'), MAX_PROMPTS_BYTES)
    await writeFile(promptsPath, atLimit)
    assert.equal((await call('list-mine')).problem, '')
    assert.ok((await call('list-mine')).prompts.length > 100)
    await writeFile(promptsPath, atLimit + 'x')
    const tooLarge = await call('list-mine')
    assert.equal(tooLarge.problem, messages.fileTooLarge(PROMPTS, MAX_PROMPTS_BYTES))
    assert.deepEqual(tooLarge.prompts, [])
  })
})

test('列我的：state.json 损坏只影响次数，提示词照常列出', async () => {
  await withTempDir('prompts', async (root) => {
    const { data, call } = await fixture(root)
    await writeFile(join(data, PROMPTS), file([entry('A', '正文')]))
    await writeFile(join(root, 'config', STATE), '{"format":1}')
    const listed = await call('list-mine')
    assert.equal(listed.prompts.length, 1)
    assert.deepEqual([listed.prompts[0].copies, listed.prompts[0].inserts], [0, 0])
    assert.equal(listed.problem, '')
    assert.equal(listed.statsProblem, messages.stateShape)
  })
})

test('列我的：设置目录不可用时不按默认设置去读文件，路径为空并说明原因', async () => {
  await withTempDir('prompts', async (root) => {
    const data = join(root, 'data')
    await mkdir(data, { recursive: true })
    await writeFile(join(data, PROMPTS), file([entry('不该被读到', '正文')]))
    const instance = createPromptsService({
      platform: 'posix',
      home: root,
      settingsRoot: 'relative/config',
      now: () => 0,
    })
    const listed = await instance.api['list-mine']({}, { signal: new AbortController().signal })
    assert.deepEqual(listed, {
      homeDataResolved: '',
      path: '',
      prompts: [],
      problem: messages.storeRootInvalid,
      statsProblem: messages.storeRootInvalid,
    })
  })
})

test('读设置与保存设置：两个字段落盘，校验不过与写入失败都抛声明过的错误', async () => {
  await withTempDir('prompts', async (root) => {
    const { settingsRoot, call } = await fixture(root)
    const settingsPath = join(settingsRoot, SETTINGS)

    await writeFile(settingsPath, 'not json')
    const fallback = await call('read-settings')
    assert.equal(fallback.problem, messages.settingsNotJson)
    assert.equal(fallback.homeData, '~/.magic-prompt')
    assert.equal(fallback.autoRefresh, false)
    assert.equal(fallback.platform, 'posix')
    assert.deepEqual(fallback.homeDataCheck, {
      status: 'missing',
      message: messages.homeDataCheckMissing,
    })

    const saved = await call('save-settings', { homeData: ' ~/data ', autoRefresh: false })
    assert.deepEqual(saved, {
      settingsRoot,
      settingsPath,
      homeData: '~/data',
      autoRefresh: false,
      homeDataResolved: join(root, 'data'),
      problem: '',
      platform: 'posix',
      homeDataCheck: { status: 'ok', message: messages.homeDataCheckOk },
    })
    assert.deepEqual(JSON.parse(await readFile(settingsPath, 'utf8')), {
      format: 1,
      homeData: '~/data',
      autoRefresh: false,
    })

    const before = await snapshotTree(root)
    await assert.rejects(
      () => call('save-settings', { homeData: '   ', autoRefresh: true }),
      (error) =>
        error instanceof InvalidSettingsError &&
        error.codeName === 'INVALID_SETTINGS' &&
        error.details.message === messages.homeDataEmpty,
    )
    await assert.rejects(
      () => call('save-settings', { homeData: 'relative', autoRefresh: true }),
      (error) => error instanceof InvalidSettingsError,
    )
    assert.deepEqual(await snapshotTree(root), before)

    await chmod(settingsRoot, 0o500)
    await assert.rejects(
      () => call('save-settings', { homeData: '~/other', autoRefresh: true }),
      (error) =>
        error instanceof SettingsWriteFailedError && error.codeName === 'SETTINGS_WRITE_FAILED',
    )
    await chmod(settingsRoot, 0o700)
    assert.deepEqual(await snapshotTree(root), before)
  })
})

test('新建：追加在末尾，其余条目的内容与顺序不变，写出的是规整的 JSON', async () => {
  await withTempDir('prompts', async (root) => {
    const { data, promptsPath, call } = await fixture(root)
    const existing = [entry('A', '正文\n\n第二段', '', ['x']), entry('B', 'B 的正文')]
    await writeFile(promptsPath, file(existing))

    const created = await call('create-prompt', {
      title: ' C ',
      text: ' 新正文\n第二行 ',
      tags: [' y ', 'y'],
    })
    assert.deepEqual(created, {
      id: mineId('C', '新正文\n第二行'),
      path: promptsPath,
      total: 3,
    })
    const appended = entry('C', '新正文\n第二行', '', ['y'])
    assert.equal(await readFile(promptsPath, 'utf8'), file([...existing, appended]))

    const listed = await call('list-mine')
    assert.deepEqual(
      listed.prompts.map(({ title, text, tags }) => ({ title, text, tags })),
      [
        { title: 'A', text: '正文\n\n第二段', tags: ['x'] },
        { title: 'B', text: 'B 的正文', tags: [] },
        { title: 'C', text: '新正文\n第二行', tags: ['y'] },
      ],
    )
    assert.equal((await stat(join(data, PROMPTS))).mode & 0o777, 0o600)
  })
})

test('新建：正文与提示里以 ## 或 tips: 开头的行现在可以写入并原样读回', async () => {
  await withTempDir('prompts', async (root) => {
    const { promptsPath, call } = await fixture(root)
    const text = '第一行\n## 看着像小节的正文\ntips: 看着像提示段的正文\n标签: 看着像标签行的正文'
    const tips = '来源\n## 提示里的井号\ntips: 提示里的提示行'
    const created = await call('create-prompt', { title: 'A', text, tips })
    assert.deepEqual(created, { id: mineId('A', text), path: promptsPath, total: 1 })
    assert.equal(await readFile(promptsPath, 'utf8'), file([entry('A', text, tips)]))
    const listed = await call('list-mine')
    assert.equal(listed.problem, '')
    assert.deepEqual(
      listed.prompts.map(({ title, text: body, tips: hint }) => ({ title, body, hint })),
      [{ title: 'A', body: text, hint: tips }],
    )
  })
})

test('提示段：新建与编辑把提示写进 tips 字段；只改提示时 id 与使用次数都不变；读回来不丢', async () => {
  await withTempDir('prompts', async (root) => {
    const { promptsPath, call } = await fixture(root)
    await writeFile(promptsPath, file([entry('A', '正文')]))
    const id = mineId('A', '正文')
    await writeFile(
      join(root, 'config', STATE),
      stateFile([{ id, copies: 5, inserts: 4, lastUsedAt: '2026-01-01T00:00:00.000Z' }]),
    )

    const created = await call('create-prompt', {
      title: 'B',
      text: 'B 正文',
      tips: ' 来源 https://example.com/b\n用法 ',
      tags: ['y'],
    })
    const b = entry('B', 'B 正文', '来源 https://example.com/b\n用法', ['y'])
    assert.deepEqual(created, { id: mineId('B', 'B 正文'), path: promptsPath, total: 2 })
    assert.equal(await readFile(promptsPath, 'utf8'), file([entry('A', '正文'), b]))

    // 只改提示：id 由标题与正文决定，所以仍是同一条，统计不重置。
    const updated = await call('update-prompt', { id, title: 'A', text: '正文', tips: 'A 的提示' })
    const a = entry('A', '正文', 'A 的提示')
    assert.deepEqual(updated, { id, path: promptsPath, total: 2 })
    assert.equal(await readFile(promptsPath, 'utf8'), file([a, b]))

    const listed = await call('list-mine')
    assert.equal(listed.problem, '')
    assert.deepEqual(
      listed.prompts.map(({ id: promptKey, title, text, tips, tags, copies, inserts }) => ({
        id: promptKey,
        title,
        text,
        tips,
        tags,
        copies,
        inserts,
      })),
      [
        { id, title: 'A', text: '正文', tips: 'A 的提示', tags: [], copies: 5, inserts: 4 },
        {
          id: mineId('B', 'B 正文'),
          title: 'B',
          text: 'B 正文',
          tips: '来源 https://example.com/b\n用法',
          tags: ['y'],
          copies: 0,
          inserts: 0,
        },
      ],
    )
  })
})

test('提示段：把提示清空就写成空串，读回来没有提示', async () => {
  await withTempDir('prompts', async (root) => {
    const { promptsPath, call } = await fixture(root)
    await writeFile(promptsPath, file([entry('A', '正文', '来源')]))
    const id = mineId('A', '正文')
    assert.equal((await call('list-mine')).prompts[0].tips, '来源')

    await call('update-prompt', { id, title: 'A', text: '正文', tips: '  ' })
    assert.equal(await readFile(promptsPath, 'utf8'), file([entry('A', '正文')]))
    assert.equal((await call('list-mine')).prompts[0].tips, '')
  })
})

test('新建：文件不存在或 HOME DATA 目录不存在时创建目录（0700）与文件（0600）', async () => {
  await withTempDir('prompts', async (root) => {
    const { data, call } = await fixture(root, { createData: false })
    const created = await call('create-prompt', { title: '第一条', text: '正文' })
    assert.equal(created.total, 1)
    assert.equal(await readFile(join(data, PROMPTS), 'utf8'), file([entry('第一条', '正文')]))
    assert.equal((await stat(data)).mode & 0o777, 0o700)
    assert.equal((await stat(join(data, PROMPTS))).mode & 0o777, 0o600)

    const second = await call('create-prompt', { title: '第二条', text: '正文' })
    assert.equal(second.total, 2)
    assert.equal(
      await readFile(join(data, PROMPTS), 'utf8'),
      file([entry('第一条', '正文'), entry('第二条', '正文')]),
    )
  })
})

test('新建：校验不过、文件格式错、写入后超过上限、写入失败都抛错且一个字节都不改', async () => {
  await withTempDir('prompts', async (root) => {
    const { data, promptsPath, call } = await fixture(root)
    await writeFile(promptsPath, file([entry('A', '正文')]))
    const before = await snapshotTree(data)

    const invalid = [
      [{ title: '  ', text: '正文' }, messages.titleEmpty],
      [{ title: 'A', text: ' \n ' }, messages.textEmpty],
      [{ title: 'A'.repeat(201), text: '正文' }, messages.titleLong(200)],
      [
        { title: 'A', text: '正文', tips: '汉'.repeat(MAX_TEXT_BYTES / 3 + 1) },
        messages.tipsTooLong(MAX_TEXT_BYTES),
      ],
      [{ title: 'A', text: '正文', tags: [''] }, messages.tagEmpty],
    ]
    for (const [input, message] of invalid) {
      await assert.rejects(
        () => call('create-prompt', input),
        (error) =>
          error instanceof PromptInvalidError &&
          error.codeName === 'PROMPT_INVALID' &&
          error.details.message === message,
      )
    }
    assert.deepEqual(await snapshotTree(data), before)

    await writeFile(
      promptsPath,
      '{"format":1,"prompts":[{"title":"A","text":"正文"},{"title":"B"}]}',
    )
    const brokenBefore = await snapshotTree(data)
    await assert.rejects(
      () => call('create-prompt', { title: 'B', text: '正文' }),
      (error) =>
        error instanceof PromptsFileBrokenError &&
        error.codeName === 'PROMPTS_FILE_BROKEN' &&
        error.details.message === messages.filePromptInvalid(PROMPTS, 2),
    )
    assert.deepEqual(await snapshotTree(data), brokenBefore)

    const nearLimit = bigSource(MAX_PROMPTS_BYTES - 20)
    await writeFile(promptsPath, nearLimit)
    const largeBefore = await snapshotTree(data)
    await assert.rejects(
      () => call('create-prompt', { title: 'B', text: '正文' }),
      (error) =>
        error instanceof PromptsFileTooLargeError &&
        error.codeName === 'PROMPTS_FILE_TOO_LARGE' &&
        error.details.limit === MAX_PROMPTS_BYTES &&
        error.details.bytes > MAX_PROMPTS_BYTES,
    )
    assert.deepEqual(await snapshotTree(data), largeBefore)

    await writeFile(promptsPath, file([entry('A', '正文')]))
    const unwritableBefore = await snapshotTree(data)
    await chmod(data, 0o500)
    await assert.rejects(
      () => call('create-prompt', { title: 'B', text: '正文' }),
      (error) =>
        error instanceof PromptsWriteFailedError &&
        error.codeName === 'PROMPTS_WRITE_FAILED' &&
        error.details.message === messages.fileWriteFailed(PROMPTS, 'EACCES'),
    )
    await chmod(data, 0o700)
    assert.deepEqual(await snapshotTree(data), unwritableBefore)
  })
})

test('新建：同一实例里并发写入串行化，一条都不丢', async () => {
  await withTempDir('prompts', async (root) => {
    const { data, call } = await fixture(root)
    await writeFile(join(data, PROMPTS), file([entry('原有', '正文')]))
    const created = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        call('create-prompt', { title: `并发 ${index}`, text: `正文 ${index}` }),
      ),
    )
    assert.equal(new Set(created.map((item) => item.id)).size, 6)
    assert.deepEqual(
      created.map((item) => item.total).sort((a, b) => a - b),
      [2, 3, 4, 5, 6, 7],
    )
    const listed = await call('list-mine')
    assert.equal(listed.problem, '')
    assert.deepEqual(
      listed.prompts.map((prompt) => prompt.title).sort(),
      ['原有', '并发 0', '并发 1', '并发 2', '并发 3', '并发 4', '并发 5'].sort(),
    )
  })
})

test('编辑：原地替换该条，id 随内容变化、统计从 0 重计，其余条目不变', async () => {
  await withTempDir('prompts', async (root) => {
    const { promptsPath, call } = await fixture(root)
    const b = entry('B', 'B 的正文', 'B 的提示', ['z'])
    await writeFile(promptsPath, file([entry('A', '旧正文', '', ['x']), b]))
    const oldId = mineId('A', '旧正文')
    await writeFile(
      join(root, 'config', STATE),
      stateFile([{ id: oldId, copies: 5, inserts: 4, lastUsedAt: '2026-01-01T00:00:00.000Z' }]),
    )

    const updated = await call('update-prompt', {
      id: oldId,
      title: 'A2',
      text: '新正文',
      tags: [],
    })
    const newId = mineId('A2', '新正文')
    assert.deepEqual(updated, { id: newId, path: promptsPath, total: 2 })
    assert.notEqual(newId, oldId)
    assert.equal(await readFile(promptsPath, 'utf8'), file([entry('A2', '新正文'), b]))

    const listed = await call('list-mine')
    assert.deepEqual(
      listed.prompts.map(({ id, copies, inserts }) => ({ id, copies, inserts })),
      [
        { id: newId, copies: 0, inserts: 0 },
        { id: mineId('B', 'B 的正文'), copies: 0, inserts: 0 },
      ],
    )
  })
})

test('编辑与删除：id 不存在时抛 PROMPT_NOT_FOUND 并带上 id，文件不变', async () => {
  await withTempDir('prompts', async (root) => {
    const { data, promptsPath, call } = await fixture(root)
    await writeFile(promptsPath, file([entry('A', '正文')]))
    const before = await snapshotTree(data)
    const ghost = mineId('不存在', '正文')
    for (const action of ['update-prompt', 'delete-prompt']) {
      await assert.rejects(
        () => call(action, { id: ghost, title: 'X', text: '正文' }),
        (error) =>
          error instanceof PromptNotFoundError &&
          error.codeName === 'PROMPT_NOT_FOUND' &&
          error.details.id === ghost &&
          error.details.message === messages.promptNotFound(ghost),
      )
    }
    assert.deepEqual(await snapshotTree(data), before)
  })
})

test('删除：只移除该条，其余条目不变', async () => {
  await withTempDir('prompts', async (root) => {
    const { promptsPath, call } = await fixture(root)
    const a = entry('A', 'A 正文', '', ['x'])
    const c = entry('C', 'C 正文', 'C 的提示')
    await writeFile(promptsPath, file([a, entry('B', 'B 正文'), c]))
    const removed = await call('delete-prompt', { id: mineId('B', 'B 正文') })
    assert.deepEqual(removed, { id: mineId('B', 'B 正文'), path: promptsPath, total: 2 })
    assert.equal(await readFile(promptsPath, 'utf8'), file([a, c]))
  })
})

test('写 prompts.json 永远不会动 shared.json 与 dynamic.json', async () => {
  await withTempDir('prompts', async (root) => {
    const { data, call } = await fixture(root)
    await writeFile(join(data, PROMPTS), file([entry('A', '正文')]))
    await writeFile(join(data, SHARED), file([entry('公共', '公共正文')]))
    await writeFile(
      join(data, DYNAMIC),
      '{"format":1,"updatedAt":"2026-01-01T00:00:00.000Z","prompts":[]}\n',
    )
    const others = async () => [
      await readFile(join(data, SHARED), 'utf8'),
      await readFile(join(data, DYNAMIC), 'utf8'),
    ]
    const before = await others()
    await call('create-prompt', { title: 'B', text: '正文' })
    await call('update-prompt', { id: mineId('A', '正文'), title: 'A', text: '改过' })
    await call('delete-prompt', { id: mineId('B', '正文') })
    assert.deepEqual(await others(), before)
  })
})

test('列我的：只有旧版 prompts.md 时先迁移成 prompts.json，旧文件改名为备份，条目不变', async () => {
  await withTempDir('prompts', async (root) => {
    const { data, call } = await fixture(root)
    const legacy = [
      '# 前言',
      '',
      '## A',
      '标签: x',
      '正文',
      'tips: 来源',
      '用法',
      '',
      '## B',
      '正文二',
      '',
    ].join('\n')
    await writeFile(join(data, LEGACY_PROMPTS), legacy)

    const listed = await call('list-mine')
    assert.equal(listed.path, join(data, PROMPTS))
    assert.equal(listed.problem, '')
    assert.deepEqual(
      listed.prompts.map(({ title, text, tips, tags }) => ({ title, text, tips, tags })),
      [
        { title: 'A', text: '正文', tips: '来源\n用法', tags: ['x'] },
        { title: 'B', text: '正文二', tips: '', tags: [] },
      ],
    )
    assert.equal(
      await readFile(join(data, PROMPTS), 'utf8'),
      file([entry('A', '正文', '来源\n用法', ['x']), entry('B', '正文二')]),
    )
    const names = (await readdir(data)).sort()
    assert.equal(names.length, 2)
    assert.equal(names[0], PROMPTS)
    assert.match(names[1], /^prompts\.md\.bak-\d{8}-\d{6}$/)
    assert.equal(await readFile(join(data, names[1]), 'utf8'), legacy, '旧文件原样留作备份')

    // 再读一次：JSON 已在，不再迁移，目录不再变化。
    const again = await call('list-mine')
    assert.equal(again.path, join(data, PROMPTS))
    assert.deepEqual(again.prompts, listed.prompts)
    assert.deepEqual((await readdir(data)).sort(), names)
  })
})

test('列我的：迁移失败时仍返回旧文件的内容，path 是旧文件，写操作拒绝并说明原因', async () => {
  await withTempDir('prompts', async (root) => {
    const { data, call } = await fixture(root)
    await writeFile(join(data, LEGACY_PROMPTS), '## A\n正文\n')
    // 目录只读：写不出 prompts.json，迁移失败，目录里只留着旧文件。
    await chmod(data, 0o500)

    const listed = await call('list-mine')
    assert.equal(listed.path, join(data, LEGACY_PROMPTS))
    assert.equal(listed.problem, '')
    assert.deepEqual(
      listed.prompts.map(({ title, text }) => ({ title, text })),
      [{ title: 'A', text: '正文' }],
    )
    assert.deepEqual(await readdir(data), [LEGACY_PROMPTS])

    await assert.rejects(
      () => call('create-prompt', { title: 'B', text: '正文' }),
      (error) =>
        error instanceof PromptsFileBrokenError &&
        error.codeName === 'PROMPTS_FILE_BROKEN' &&
        error.details.message ===
          messages.legacyNotMigrated(
            LEGACY_PROMPTS,
            PROMPTS,
            messages.fileWriteFailed(PROMPTS, 'EACCES'),
          ),
    )
    await chmod(data, 0o700)
    assert.deepEqual(await readdir(data), [LEGACY_PROMPTS])

    // 目录恢复可写后，下一次读取完成迁移。
    const again = await call('list-mine')
    assert.equal(again.path, join(data, PROMPTS))
    assert.equal(again.problem, '')
    assert.equal((await readdir(data)).length, 2)
  })
})

test('列我的：prompts.json 在时忽略旧文件，旧文件一个字节都不动', async () => {
  await withTempDir('prompts', async (root) => {
    const { data, call } = await fixture(root)
    const legacy = '## 旧\n旧正文\n'
    await writeFile(join(data, PROMPTS), file([entry('新', '新正文')]))
    await writeFile(join(data, LEGACY_PROMPTS), legacy)

    const listed = await call('list-mine')
    assert.equal(listed.path, join(data, PROMPTS))
    assert.deepEqual(
      listed.prompts.map(({ title, text }) => ({ title, text })),
      [{ title: '新', text: '新正文' }],
    )
    assert.deepEqual((await readdir(data)).sort(), [LEGACY_PROMPTS, PROMPTS].sort())
    assert.equal(await readFile(join(data, LEGACY_PROMPTS), 'utf8'), legacy)

    // JSON 格式错时也只用 JSON：报 JSON 的问题，旧文件照样不动。
    await writeFile(join(data, PROMPTS), 'not json')
    const broken = await call('list-mine')
    assert.equal(broken.path, join(data, PROMPTS))
    assert.equal(broken.problem, messages.fileNotJson(PROMPTS))
    assert.deepEqual(broken.prompts, [])
    assert.equal(await readFile(join(data, LEGACY_PROMPTS), 'utf8'), legacy)
  })
})

test('列我的：旧文件格式错时报旧文件名，不写任何文件，写操作按旧文件的问题拒绝', async () => {
  await withTempDir('prompts', async (root) => {
    const { data, call } = await fixture(root)
    await writeFile(join(data, LEGACY_PROMPTS), '没有小节\n')

    const listed = await call('list-mine')
    assert.equal(listed.path, join(data, LEGACY_PROMPTS))
    assert.equal(listed.problem, messages.fileNoHeading(LEGACY_PROMPTS))
    assert.deepEqual(listed.prompts, [])
    assert.deepEqual(await readdir(data), [LEGACY_PROMPTS])

    await assert.rejects(
      () => call('create-prompt', { title: 'B', text: '正文' }),
      (error) =>
        error instanceof PromptsFileBrokenError &&
        error.details.message === messages.fileNoHeading(LEGACY_PROMPTS),
    )
    assert.deepEqual(await readdir(data), [LEGACY_PROMPTS])
  })
})

test('列公共：shared.json 与 dynamic.json 各自读取、各自失败，互不影响', async () => {
  await withTempDir('prompts', async (root) => {
    const { data, call } = await fixture(root)
    const sharedPath = join(data, SHARED)
    const dynamicPath = join(data, DYNAMIC)
    const dynamicFile = {
      format: 1,
      updatedAt: '2026-01-02T03:04:05.000Z',
      prompts: [
        {
          title: '知乎高赞',
          text: '正文',
          tags: ['写作'],
          source: '知乎',
          url: 'https://www.zhihu.com/question/1',
          fetchedAt: '2026-01-02T00:00:00.000Z',
        },
        { title: '本地会话', text: '另一条', source: '本地会话' },
      ],
    }
    const shared = [
      entry('公共', '公共正文', '来源 https://example.com/s\n用法：直接复制', ['写作']),
      entry('公共二', '第二条正文'),
    ]
    await writeFile(sharedPath, file(shared))
    await writeFile(dynamicPath, JSON.stringify(dynamicFile))
    // id 只按标题和正文算：提示不进正文，id 不变
    const sharedId = promptId('shared', '公共', '公共正文')
    const sharedPlainId = promptId('shared', '公共二', '第二条正文')
    const dynamicId = promptId('dynamic', '知乎高赞', '正文')
    await writeFile(
      join(root, 'config', STATE),
      stateFile(
        [
          { id: sharedId, copies: 1, inserts: 0, lastUsedAt: '2026-01-01T00:00:00.000Z' },
          { id: dynamicId, copies: 0, inserts: 3, lastUsedAt: '2026-01-01T00:00:00.000Z' },
        ],
        {
          requestedAt: '2026-01-03T00:00:00.000Z',
          refreshedAt: '2026-01-02T03:04:05.000Z',
          lastResult: { ok: true, at: '2026-01-02T03:04:05.000Z', message: '写入 2 条' },
        },
      ),
    )

    const listed = await call('list-public')
    assert.equal(listed.homeDataResolved, data)
    assert.deepEqual(listed.shared, {
      path: sharedPath,
      prompts: [
        {
          id: sharedId,
          title: '公共',
          text: '公共正文',
          tips: '来源 https://example.com/s\n用法：直接复制',
          tags: ['写作'],
          // shared.json 的文件格式里同样没有来源三字段：恒为空串
          source: '',
          url: '',
          fetchedAt: '',
          copies: 1,
          inserts: 0,
        },
        {
          id: sharedPlainId,
          title: '公共二',
          text: '第二条正文',
          tips: '',
          tags: [],
          source: '',
          url: '',
          fetchedAt: '',
          copies: 0,
          inserts: 0,
        },
      ],
      problem: '',
    })
    assert.deepEqual(listed.dynamic, {
      path: dynamicPath,
      updatedAt: '2026-01-02T03:04:05.000Z',
      prompts: [
        {
          id: dynamicId,
          title: '知乎高赞',
          text: '正文',
          // dynamic.json 里没存提示：读取侧由来源 / 链接 / 抓取时间派生
          tips: '来源：知乎 https://www.zhihu.com/question/1\n抓取时间：2026-01-02T00:00:00.000Z',
          tags: ['写作'],
          source: '知乎',
          url: 'https://www.zhihu.com/question/1',
          fetchedAt: '2026-01-02T00:00:00.000Z',
          copies: 0,
          inserts: 3,
        },
        {
          id: promptId('dynamic', '本地会话', '另一条'),
          title: '本地会话',
          text: '另一条',
          // 没有链接与抓取时间：空的字段不写
          tips: '来源：本地会话',
          tags: [],
          source: '本地会话',
          url: '',
          fetchedAt: '',
          copies: 0,
          inserts: 0,
        },
      ],
      problem: '',
    })
    assert.deepEqual(listed.refresh, {
      requestedAt: '2026-01-03T00:00:00.000Z',
      refreshedAt: '2026-01-02T03:04:05.000Z',
      lastResult: {
        present: true,
        ok: true,
        at: '2026-01-02T03:04:05.000Z',
        message: '写入 2 条',
      },
    })
    assert.equal(listed.statsProblem, '')

    // shared.json 格式错：动态那一路照常列出。
    await writeFile(sharedPath, '{"format":1,"prompts":[{"title":"A"}]}')
    const sharedBroken = await call('list-public')
    assert.equal(sharedBroken.shared.problem, messages.filePromptInvalid(SHARED, 1))
    assert.deepEqual(sharedBroken.shared.prompts, [])
    assert.equal(sharedBroken.dynamic.problem, '')
    assert.equal(sharedBroken.dynamic.prompts.length, 2)

    // dynamic.json 里有一条不合法：整个文件算格式错，shared 那一路照常列出。
    await writeFile(sharedPath, file([shared[0]]))
    await writeFile(
      dynamicPath,
      JSON.stringify({
        ...dynamicFile,
        prompts: [dynamicFile.prompts[0], { title: '', text: '另一条', source: '本地会话' }],
      }),
    )
    const dynamicBroken = await call('list-public')
    assert.equal(dynamicBroken.dynamic.problem, messages.dynamicPromptInvalid(2))
    assert.deepEqual(dynamicBroken.dynamic.prompts, [])
    assert.equal(dynamicBroken.dynamic.updatedAt, '')
    assert.equal(dynamicBroken.shared.problem, '')
    assert.equal(dynamicBroken.shared.prompts.length, 1)

    // shared.json 正常、dynamic.json 不是 JSON：各自报各自的原因。
    await writeFile(dynamicPath, 'not json')
    const both = await call('list-public')
    assert.equal(both.shared.problem, '')
    assert.equal(both.dynamic.problem, messages.dynamicNotJson)
  })
})

test('列公共：只有旧版 shared.md 时先迁移成 shared.json，旧文件改名为备份', async () => {
  await withTempDir('prompts', async (root) => {
    const { data, call } = await fixture(root)
    const legacy = '## 公共\n标签: 写作\n公共正文\n\ntips:\n来源\n'
    await writeFile(join(data, LEGACY_SHARED), legacy)

    const listed = await call('list-public')
    assert.equal(listed.shared.path, join(data, SHARED))
    assert.equal(listed.shared.problem, '')
    assert.deepEqual(
      listed.shared.prompts.map(({ title, text, tips, tags }) => ({ title, text, tips, tags })),
      [{ title: '公共', text: '公共正文', tips: '来源', tags: ['写作'] }],
    )
    const names = (await readdir(data)).sort()
    assert.deepEqual(names.slice(0, 1), [SHARED])
    assert.match(names[1], /^shared\.md\.bak-\d{8}-\d{6}$/)
    assert.equal(await readFile(join(data, names[1]), 'utf8'), legacy)
  })
})

test('三路条目字段统一：mine / shared / dynamic 输出同一组字段；dynamic 存了提示就用存的值，派生不改写文件', async () => {
  await withTempDir('prompts', async (root) => {
    const { data, call } = await fixture(root)
    await writeFile(join(data, PROMPTS), file([entry('我的', '我的正文')]))
    await writeFile(join(data, SHARED), file([entry('公共', '公共正文')]))
    const dynamicPath = join(data, DYNAMIC)
    await writeFile(
      dynamicPath,
      JSON.stringify({
        format: 1,
        updatedAt: '2026-01-02T03:04:05.000Z',
        prompts: [
          {
            title: '存了提示',
            text: '正文',
            tips: '  自己写的提示  ',
            source: '知乎',
            url: 'https://www.zhihu.com/question/1',
            fetchedAt: '2026-01-02T00:00:00.000Z',
          },
          { title: '只有来源', text: '正文二', source: '本地会话' },
        ],
      }),
    )
    const before = await readFile(dynamicPath, 'utf8')

    const mine = (await call('list-mine')).prompts[0]
    const listed = await call('list-public')
    const shared = listed.shared.prompts[0]
    const dynamic = listed.dynamic.prompts

    const fields = [
      'id',
      'title',
      'text',
      'tips',
      'tags',
      'source',
      'url',
      'fetchedAt',
      'copies',
      'inserts',
    ]
    for (const item of [mine, shared, ...dynamic]) {
      assert.deepEqual(Object.keys(item).sort(), [...fields].sort(), '三路条目同一组字段')
    }
    assert.deepEqual([mine.source, mine.url, mine.fetchedAt], ['', '', ''])
    assert.deepEqual([shared.source, shared.url, shared.fetchedAt], ['', '', ''])
    // 存了提示：用存的值（去首尾空白），不再派生
    assert.equal(dynamic[0].tips, '自己写的提示')
    // 没存提示：由来源派生，空的字段不写
    assert.equal(dynamic[1].tips, '来源：本地会话')
    assert.equal(await readFile(dynamicPath, 'utf8'), before, '派生只在读取侧，不改写 dynamic.json')

    // dynamic.json 里没有来源：整份文件算格式错，shared 那一路照常。
    await writeFile(
      dynamicPath,
      JSON.stringify({
        format: 1,
        updatedAt: '2026-01-02T03:04:05.000Z',
        prompts: [{ title: '没有来源', text: '正文', source: '  ' }],
      }),
    )
    const broken = await call('list-public')
    assert.equal(broken.dynamic.problem, messages.dynamicPromptInvalid(1))
    assert.deepEqual(broken.dynamic.prompts, [])
    assert.equal(broken.shared.problem, '')
    assert.equal(broken.shared.prompts.length, 1)
  })
})

test('列公共：state.json 损坏时刷新状态为空并写明原因；设置目录不可用时两路都说明原因', async () => {
  await withTempDir('prompts', async (root) => {
    const { call } = await fixture(root)
    await writeFile(join(root, 'config', STATE), '[]')
    const listed = await call('list-public')
    assert.deepEqual(listed.refresh, {
      requestedAt: '',
      refreshedAt: '',
      lastResult: { present: false, ok: false, at: '', message: '' },
    })
    assert.equal(listed.statsProblem, messages.stateShape)

    const unusable = createPromptsService({
      platform: 'posix',
      home: root,
      settingsRoot: '/tmp/a\u0000b',
      now: () => 0,
    })
    const refused = await unusable.api['list-public']({}, { signal: new AbortController().signal })
    assert.equal(refused.homeDataResolved, '')
    assert.deepEqual(refused.shared, {
      path: '',
      prompts: [],
      problem: messages.storeRootInvalid,
    })
    assert.deepEqual(refused.dynamic, {
      path: '',
      updatedAt: '',
      prompts: [],
      problem: messages.storeRootInvalid,
    })
  })
})

test('读取途中被取消时抛出取消错误，文件不变', async () => {
  await withTempDir('prompts', async (root) => {
    const { data } = await fixture(root)
    await writeFile(join(data, PROMPTS), file([entry('A', '正文')]))
    const before = await snapshotTree(data)
    const controller = new AbortController()
    controller.abort()
    const instance = createPromptsService({
      platform: 'posix',
      home: root,
      settingsRoot: join(root, 'config'),
      now: () => 0,
    })
    await assert.rejects(() => instance.api['list-mine']({}, { signal: controller.signal }), {
      name: 'AbortError',
    })
    await assert.rejects(() => instance.api['list-public']({}, { signal: controller.signal }), {
      name: 'AbortError',
    })
    assert.deepEqual(await snapshotTree(data), before)
  })
})
