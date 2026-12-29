import assert from 'node:assert/strict'
import { chmod, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  DynamicWriteFailedError,
  InvalidInputError,
  PromptInvalidError,
  PromptsFileBrokenError,
  PromptsFileTooLargeError,
  PromptsWriteFailedError,
  StateBrokenError,
  StateWriteFailedError,
} from '../src/shared/agent.ts'
import { createAgentService } from '../src/host/agent-service.ts'
import { DYNAMIC_FILE, MAX_DYNAMIC_PROMPTS, MAX_MESSAGE } from '../src/host/dynamic.ts'
import { promptId } from '../src/host/ids.ts'
import { messages } from '../src/host/messages.ts'
import { MAX_PROMPTS_BYTES, MAX_TEXT_BYTES } from '../src/host/prompts-file.ts'
import { createPromptsService } from '../src/host/service.ts'
import { createStateService } from '../src/host/state-service.ts'
import { bigSource, entry, file } from './support/prompts.mjs'
import { snapshotTree, withTempDir } from './support/temp.mjs'

const PROMPTS = 'prompts.json'
const SHARED = 'shared.json'
const SETTINGS = 'settings.json'
const STATE = 'state.json'
const EMPTY_LAST_RESULT = { present: false, ok: false, at: '', message: '' }

const stateFile = (entries = [], refresh = {}) =>
  JSON.stringify({
    format: 1,
    updatedAt: '2026-01-01T00:00:00.000Z',
    stats: { entries },
    refresh: { requestedAt: null, refreshedAt: null, lastResult: null, ...refresh },
  })

/** 隔离的假仓：设置目录里放 settings.json 与 state.json，HOME DATA 目录里放提示词文件。 */
async function fixture(root) {
  const settingsRoot = join(root, 'config')
  const data = join(root, 'data')
  await mkdir(settingsRoot, { recursive: true })
  await mkdir(data, { recursive: true })
  await writeFile(
    join(settingsRoot, SETTINGS),
    JSON.stringify({ format: 1, homeData: data, autoRefresh: true }),
  )
  let clock = Date.parse('2026-01-01T00:00:00.000Z')
  const now = () => (clock += 1000)
  const instance = createAgentService({ platform: 'posix', home: root, settingsRoot, now })
  const call = (action, input = {}) =>
    instance.api[action](input, { signal: new AbortController().signal })
  return {
    settingsRoot,
    data,
    dynamicPath: join(data, DYNAMIC_FILE),
    promptsPath: join(data, PROMPTS),
    call,
    now,
    prompts: () => createPromptsService({ platform: 'posix', home: root, settingsRoot, now }),
    state: () => createStateService({ platform: 'posix', settingsRoot, now }),
  }
}

test('读刷新上下文：没有设置与状态时给出默认值和空时间', async () => {
  await withTempDir('agent', async (root) => {
    const settingsRoot = join(root, 'config')
    await mkdir(settingsRoot, { recursive: true })
    const instance = createAgentService({
      platform: 'posix',
      home: root,
      settingsRoot,
      now: () => 0,
    })
    const context = await instance.api['read-refresh-context'](
      {},
      { signal: new AbortController().signal },
    )
    assert.deepEqual(context, {
      autoRefresh: false,
      homeData: '~/.magic-prompt',
      homeDataResolved: join(root, '.magic-prompt'),
      requestedAt: '',
      refreshedAt: '',
      lastResult: EMPTY_LAST_RESULT,
      problem: '',
      homeDataCheck: { status: 'missing', message: messages.homeDataCheckMissing },
    })
  })
})

test('读刷新上下文：反映保存过的设置、待处理的刷新请求与上一次结果', async () => {
  await withTempDir('agent', async (root) => {
    const { settingsRoot, call } = await fixture(root)
    const settings = createPromptsService({
      platform: 'posix',
      home: root,
      settingsRoot,
      now: () => 0,
    })
    const options = { signal: new AbortController().signal }
    await settings.api['save-settings']({ homeData: '~/shared-data', autoRefresh: false }, options)
    const state = createStateService({
      platform: 'posix',
      settingsRoot,
      now: () => Date.parse('2026-02-01T00:00:00.000Z'),
    })
    const requested = await state.api['request-refresh']({}, options)
    const refreshed = await state.api['request-refresh']({}, options)
    assert.equal(refreshed.requestedAt, requested.requestedAt)

    const context = await call('read-refresh-context')
    assert.deepEqual(context, {
      autoRefresh: false,
      homeData: '~/shared-data',
      homeDataResolved: join(root, 'shared-data'),
      requestedAt: requested.requestedAt,
      refreshedAt: '',
      lastResult: EMPTY_LAST_RESULT,
      problem: '',
      homeDataCheck: { status: 'missing', message: messages.homeDataCheckMissing },
    })
  })
})

test('读刷新上下文：设置或状态读不到时回默认值并写明原因，不抛错', async () => {
  await withTempDir('agent', async (root) => {
    const { settingsRoot, call } = await fixture(root)
    await writeFile(join(settingsRoot, STATE), 'not json')
    const stateBroken = await call('read-refresh-context')
    assert.equal(stateBroken.problem, messages.stateNotJson)
    assert.equal(stateBroken.requestedAt, '')
    assert.equal(stateBroken.homeData, join(root, 'data'))

    await writeFile(join(settingsRoot, SETTINGS), 'not json')
    const settingsBroken = await call('read-refresh-context')
    assert.equal(settingsBroken.problem, messages.settingsNotJson)
    assert.equal(settingsBroken.homeData, '~/.magic-prompt')
    assert.equal(settingsBroken.autoRefresh, false)
  })
})

test('读 dynamic.json：文件不存在、某条不合法、设置目录不可用都只写进 problem', async () => {
  await withTempDir('agent', async (root) => {
    const { dynamicPath, call } = await fixture(root)
    assert.deepEqual(await call('read-dynamic'), {
      path: dynamicPath,
      updatedAt: '',
      prompts: [],
      problem: messages.fileMissing(DYNAMIC_FILE),
    })

    const file = {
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
        { title: '本地会话', text: '## 动态正文允许小节标题', source: '本地会话' },
        {
          title: '带提示',
          text: '正文三',
          tips: '来源 https://example.com/t\n用法：直接复制',
          source: '网页检索',
        },
      ],
    }
    await writeFile(dynamicPath, JSON.stringify(file))
    const listed = await call('read-dynamic')
    assert.deepEqual(listed, {
      path: dynamicPath,
      updatedAt: '2026-01-02T03:04:05.000Z',
      prompts: [
        {
          id: promptId('dynamic', '知乎高赞', '正文'),
          title: '知乎高赞',
          text: '正文',
          tips: '',
          tags: ['写作'],
          source: '知乎',
          url: 'https://www.zhihu.com/question/1',
          fetchedAt: '2026-01-02T00:00:00.000Z',
        },
        {
          id: promptId('dynamic', '本地会话', '## 动态正文允许小节标题'),
          title: '本地会话',
          text: '## 动态正文允许小节标题',
          tips: '',
          tags: [],
          source: '本地会话',
          url: '',
          fetchedAt: '',
        },
        {
          id: promptId('dynamic', '带提示', '正文三'),
          title: '带提示',
          text: '正文三',
          // 存了提示就原样带回：Bot 读再整体写回时不会丢提示
          tips: '来源 https://example.com/t\n用法：直接复制',
          tags: [],
          source: '网页检索',
          url: '',
          fetchedAt: '',
        },
      ],
      problem: '',
    })

    await writeFile(
      dynamicPath,
      JSON.stringify({
        ...file,
        prompts: [file.prompts[0], { title: 'B', text: '正文', source: '' }],
      }),
    )
    const broken = await call('read-dynamic')
    assert.equal(broken.problem, messages.dynamicPromptInvalid(2))
    assert.deepEqual(broken.prompts, [])
    assert.equal(broken.updatedAt, '')

    const unusable = createAgentService({
      platform: 'posix',
      home: root,
      settingsRoot: 'relative',
      now: () => 0,
    })
    assert.deepEqual(
      await unusable.api['read-dynamic']({}, { signal: new AbortController().signal }),
      { path: '', updatedAt: '', prompts: [], problem: messages.storeRootInvalid },
    )
  })
})

test('写 dynamic.json：给出 prompts 时整体原子写入，并记 refreshedAt、清 requestedAt、写 lastResult', async () => {
  await withTempDir('agent', async (root) => {
    const { settingsRoot, dynamicPath, call } = await fixture(root)
    const options = { signal: new AbortController().signal }
    const state = createStateService({
      platform: 'posix',
      settingsRoot,
      now: () => Date.parse('2026-01-05T00:00:00.000Z'),
    })
    const pending = await state.api['request-refresh']({}, options)
    assert.ok(pending.requestedAt)

    const result = await call('write-dynamic', {
      prompts: [
        {
          title: ' A ',
          text: ' 正文 ',
          tips: '  来源 https://example.com/a  ',
          tags: [' x ', 'x'],
          source: ' 知乎 ',
          url: ' https://www.zhihu.com/question/1 ',
          fetchedAt: '2026-01-02T03:04:05+08:00',
        },
        { title: 'B', text: '## 动态正文允许小节标题', tips: '   ', source: '本地会话' },
      ],
      message: '写入 2 条',
    })
    assert.equal(result.path, dynamicPath)
    assert.equal(result.written, true)
    assert.equal(result.total, 2)
    assert.deepEqual(result.lastResult, {
      present: true,
      ok: true,
      at: result.refreshedAt,
      message: '写入 2 条',
    })
    assert.equal(result.updatedAt, (await call('read-dynamic')).updatedAt)

    const file = JSON.parse(await readFile(dynamicPath, 'utf8'))
    assert.deepEqual(file, {
      format: 1,
      updatedAt: result.updatedAt,
      prompts: [
        {
          title: 'A',
          text: '正文',
          tips: '来源 https://example.com/a',
          tags: ['x'],
          source: '知乎',
          url: 'https://www.zhihu.com/question/1',
          fetchedAt: '2026-01-01T19:04:05.000Z',
        },
        // 空白提示等于没有提示：不写进文件
        { title: 'B', text: '## 动态正文允许小节标题', tags: [], source: '本地会话' },
      ],
    })
    assert.equal((await stat(dynamicPath)).mode & 0o777, 0o600)

    const stored = JSON.parse(await readFile(join(settingsRoot, STATE), 'utf8'))
    assert.deepEqual(stored.refresh, {
      requestedAt: null,
      refreshedAt: result.refreshedAt,
      lastResult: { ok: true, at: result.refreshedAt, message: '写入 2 条' },
    })
    assert.deepEqual(stored.stats.entries, [])
  })
})

test('写 dynamic.json：空数组是合法的整体写入，会把已有内容清空', async () => {
  await withTempDir('agent', async (root) => {
    const { dynamicPath, call } = await fixture(root)
    await writeFile(
      dynamicPath,
      JSON.stringify({
        format: 1,
        updatedAt: '2025-01-01T00:00:00.000Z',
        prompts: [{ title: '旧', text: '旧正文', source: '网页检索' }],
      }),
    )
    const result = await call('write-dynamic', { prompts: [] })
    assert.equal(result.written, true)
    assert.equal(result.total, 0)
    assert.equal(result.lastResult.ok, true)
    assert.deepEqual(JSON.parse(await readFile(dynamicPath, 'utf8')), {
      format: 1,
      updatedAt: result.updatedAt,
      prompts: [],
    })
  })
})

test('写 dynamic.json：给出 prompts 的同时把 ok 设为 false 被拒，两个文件都不动', async () => {
  await withTempDir('agent', async (root) => {
    const { call } = await fixture(root)
    const before = await snapshotTree(root)
    await assert.rejects(
      () => call('write-dynamic', { prompts: [], ok: false }),
      (error) =>
        error instanceof InvalidInputError &&
        error.codeName === 'INVALID_INPUT' &&
        error.details.message === messages.dynamicOkWithPrompts,
    )
    assert.deepEqual(await snapshotTree(root), before)
  })
})

test('写 dynamic.json：任何一条不合规都整批拒绝，dynamic.json 与 state.json 都不动', async () => {
  await withTempDir('agent', async (root) => {
    const { dynamicPath, call } = await fixture(root)
    await writeFile(
      dynamicPath,
      JSON.stringify({ format: 1, updatedAt: '2025-01-01T00:00:00.000Z', prompts: [] }),
    )
    const before = await snapshotTree(root)
    const good = { title: 'A', text: '正文', source: '知乎' }
    const cases = [
      [[{ ...good, title: '  ' }], messages.dynamicItemInvalid(1, messages.titleEmpty)],
      [
        [{ ...good, text: 'x'.repeat(MAX_TEXT_BYTES + 1) }],
        messages.dynamicItemInvalid(1, messages.textTooLong(MAX_TEXT_BYTES)),
      ],
      [[{ ...good, tags: [''] }], messages.dynamicItemInvalid(1, messages.tagEmpty)],
      [
        [{ ...good, tips: '汉'.repeat(MAX_TEXT_BYTES / 3 + 1) }],
        messages.dynamicItemInvalid(1, messages.tipsTooLong(MAX_TEXT_BYTES)),
      ],
      [
        [{ ...good, tags: Array.from({ length: 9 }, (_, index) => `t${index}`) }],
        messages.dynamicItemInvalid(1, messages.tagsTooMany(8)),
      ],
      [[{ ...good, source: '  ' }], messages.dynamicItemInvalid(1, messages.dynamicSourceEmpty)],
      [
        [{ ...good, source: 'x'.repeat(201) }],
        messages.dynamicItemInvalid(1, messages.dynamicSourceLong(200)),
      ],
      [
        [{ ...good, url: 'ftp://example.com/x' }],
        messages.dynamicItemInvalid(1, messages.dynamicUrlInvalid),
      ],
      [
        [{ ...good, url: 'https://name:placeholder@example.com/x' }],
        messages.dynamicItemInvalid(1, messages.dynamicUrlInvalid),
      ],
      [
        [{ ...good, url: `https://example.com/${'x'.repeat(2048)}` }],
        messages.dynamicItemInvalid(1, messages.dynamicUrlLong(2048)),
      ],
      [
        [{ ...good, fetchedAt: '2026-13-01T00:00:00.000Z' }],
        messages.dynamicItemInvalid(1, messages.dynamicFetchedAtInvalid),
      ],
      [
        [good, { ...good, title: 'B', text: '' }],
        messages.dynamicItemInvalid(2, messages.textEmpty),
      ],
      [
        Array.from({ length: MAX_DYNAMIC_PROMPTS + 1 }, (_, index) => ({
          ...good,
          title: `T${index}`,
        })),
        messages.dynamicTooMany(MAX_DYNAMIC_PROMPTS),
      ],
    ]
    for (const [prompts, message] of cases) {
      await assert.rejects(
        () => call('write-dynamic', { prompts }),
        (error) =>
          error instanceof InvalidInputError &&
          error.codeName === 'INVALID_INPUT' &&
          error.details.message === message,
        message,
      )
    }
    await assert.rejects(
      () => call('write-dynamic', { message: 'x'.repeat(MAX_MESSAGE + 1) }),
      (error) =>
        error instanceof InvalidInputError &&
        error.details.message === messages.dynamicMessageLong(MAX_MESSAGE),
    )
    assert.deepEqual(await snapshotTree(root), before)

    // 提示里以 ## 开头的行不再受限制：这一批能写进去。
    const withHeading = await call('write-dynamic', {
      prompts: [{ ...good, tips: '来源\n## 提示里的标题\ntips: 提示里的提示行' }],
    })
    assert.equal(withHeading.written, true)
    assert.equal(withHeading.total, 1)
  })
})

test('写 dynamic.json：省略 prompts 时一个字节都不动 dynamic.json，只清待办并记结果', async () => {
  await withTempDir('agent', async (root) => {
    const { settingsRoot, data, dynamicPath, call } = await fixture(root)
    const options = { signal: new AbortController().signal }
    const content = JSON.stringify({
      format: 1,
      updatedAt: '2025-12-31T00:00:00.000Z',
      prompts: [{ title: '旧', text: '旧正文', source: '网页检索' }],
    })
    await writeFile(dynamicPath, content)
    await writeFile(
      join(settingsRoot, STATE),
      stateFile([], {
        requestedAt: '2026-01-04T00:00:00.000Z',
        refreshedAt: '2025-12-31T00:00:00.000Z',
        lastResult: { ok: true, at: '2025-12-31T00:00:00.000Z', message: '上次成功' },
      }),
    )
    const dataBefore = await snapshotTree(data)

    const skipped = await call('write-dynamic', { message: '自动刷新已关闭，跳过' })
    assert.deepEqual(skipped, {
      path: dynamicPath,
      written: false,
      total: 0,
      updatedAt: '',
      refreshedAt: '2025-12-31T00:00:00.000Z',
      lastResult: {
        present: true,
        ok: false,
        at: skipped.lastResult.at,
        message: '自动刷新已关闭，跳过',
      },
    })
    assert.deepEqual(await snapshotTree(data), dataBefore)
    assert.equal(await readFile(dynamicPath, 'utf8'), content)
    assert.deepEqual(JSON.parse(await readFile(join(settingsRoot, STATE), 'utf8')).refresh, {
      requestedAt: null,
      refreshedAt: '2025-12-31T00:00:00.000Z',
      lastResult: { ok: false, at: skipped.lastResult.at, message: '自动刷新已关闭，跳过' },
    })

    // 允许显式 ok:true：只记录、不写数据。
    const state = createStateService({
      platform: 'posix',
      settingsRoot,
      now: () => Date.parse('2026-01-06T00:00:00.000Z'),
    })
    await state.api['request-refresh']({}, options)
    const recorded = await call('write-dynamic', { ok: true, message: '没有新内容' })
    assert.equal(recorded.written, false)
    assert.deepEqual(recorded.lastResult, {
      present: true,
      ok: true,
      at: recorded.lastResult.at,
      message: '没有新内容',
    })
    assert.equal(recorded.refreshedAt, '2025-12-31T00:00:00.000Z')
    assert.deepEqual(await snapshotTree(data), dataBefore)
  })
})

test('写 dynamic.json：state.json 损坏时先拒绝，dynamic.json 不会被写', async () => {
  await withTempDir('agent', async (root) => {
    const { settingsRoot, call } = await fixture(root)
    await writeFile(join(settingsRoot, STATE), 'not json')
    const before = await snapshotTree(root)
    await assert.rejects(
      () => call('write-dynamic', { prompts: [{ title: 'A', text: '正文', source: '知乎' }] }),
      (error) =>
        error instanceof StateBrokenError &&
        error.codeName === 'STATE_BROKEN' &&
        error.details.message === messages.stateNotJson,
    )
    await assert.rejects(
      () => call('write-dynamic', { message: '跳过' }),
      (error) => error instanceof StateBrokenError,
    )
    assert.deepEqual(await snapshotTree(root), before)
  })
})

test('写 dynamic.json：数据文件写失败时 state.json 不记任何东西；记账失败时如实报告', async () => {
  await withTempDir('agent', async (root) => {
    const { settingsRoot, data, dynamicPath, call } = await fixture(root)
    const options = { signal: new AbortController().signal }
    const state = createStateService({
      platform: 'posix',
      settingsRoot,
      now: () => Date.parse('2026-01-05T00:00:00.000Z'),
    })
    await state.api['request-refresh']({}, options)
    const settingsBefore = await snapshotTree(settingsRoot)

    await chmod(data, 0o500)
    await assert.rejects(
      () => call('write-dynamic', { prompts: [{ title: 'A', text: '正文', source: '知乎' }] }),
      (error) =>
        error instanceof DynamicWriteFailedError &&
        error.codeName === 'DYNAMIC_WRITE_FAILED' &&
        error.details.message === messages.dynamicWriteFailed('EACCES'),
    )
    await chmod(data, 0o700)
    assert.deepEqual(await snapshotTree(settingsRoot), settingsBefore, '数据没写成时不应记成功')
    await assert.rejects(() => readFile(dynamicPath, 'utf8'), { code: 'ENOENT' })

    // 数据已经写进去、记账却失败：抛 STATE_WRITE_FAILED，dynamic.json 保留新内容。
    await chmod(settingsRoot, 0o500)
    await assert.rejects(
      () => call('write-dynamic', { prompts: [{ title: 'A', text: '正文', source: '知乎' }] }),
      (error) =>
        error instanceof StateWriteFailedError &&
        error.codeName === 'STATE_WRITE_FAILED' &&
        error.details.message === messages.stateWriteFailed('EACCES'),
    )
    await chmod(settingsRoot, 0o700)
    assert.deepEqual(await snapshotTree(settingsRoot), settingsBefore)
    assert.equal(JSON.parse(await readFile(dynamicPath, 'utf8')).prompts.length, 1)
  })
})

test('写 dynamic.json：设置目录不可用时不写任何文件', async () => {
  await withTempDir('agent', async (root) => {
    await mkdir(join(root, 'data'), { recursive: true })
    const instance = createAgentService({
      platform: 'posix',
      home: root,
      settingsRoot: 'relative',
      now: () => 0,
    })
    const options = { signal: new AbortController().signal }
    const before = await snapshotTree(root)
    await assert.rejects(
      () =>
        instance.api['write-dynamic'](
          { prompts: [{ title: 'A', text: '正文', source: '知乎' }] },
          options,
        ),
      (error) => error instanceof StateBrokenError,
    )
    assert.deepEqual(await snapshotTree(root), before)
  })
})

test('追加提示词：校验、按标题加正文去重、只追加不改已有内容', async () => {
  await withTempDir('agent', async (root) => {
    const { data, promptsPath, call, prompts } = await fixture(root)
    // 现有的 A 用另一种排版写出、也不带 tips 字段：追加之后它的四个字段不变，整份文件变成规整 JSON。
    const source = JSON.stringify({
      format: 1,
      prompts: [{ title: 'A', text: 'A 正文', tags: ['x'] }],
    })
    await writeFile(promptsPath, source)

    const appended = await call('append-prompt', {
      title: ' B ',
      text: ' B 正文 ',
      tips: ' 来源 https://example.com/b\n用法 ',
      tags: ['y'],
    })
    assert.deepEqual(appended, {
      id: promptId('mine', 'B', 'B 正文'),
      path: promptsPath,
      appended: true,
      total: 2,
    })
    assert.equal(
      await readFile(promptsPath, 'utf8'),
      file([
        entry('A', 'A 正文', '', ['x']),
        entry('B', 'B 正文', '来源 https://example.com/b\n用法', ['y']),
      ]),
    )

    // 面板读得到追加进来的提示段；没有提示的旧条目 tips 为空串。
    const listed = await prompts().api['list-mine']({}, { signal: new AbortController().signal })
    assert.deepEqual(
      listed.prompts.map(({ title, text, tips }) => ({ title, text, tips })),
      [
        { title: 'A', text: 'A 正文', tips: '' },
        { title: 'B', text: 'B 正文', tips: '来源 https://example.com/b\n用法' },
      ],
    )

    // 同标题同正文（标签、提示不同）视为同一条：不追加，文件不动。
    const before = await snapshotTree(data)
    const duplicate = await call('append-prompt', {
      title: 'B',
      text: 'B 正文',
      tips: '另一段提示',
      tags: ['z'],
    })
    assert.deepEqual(duplicate, {
      id: promptId('mine', 'B', 'B 正文'),
      path: promptsPath,
      appended: false,
      total: 2,
    })
    assert.deepEqual(await snapshotTree(data), before)

    // 同标题不同正文是另一条，照常追加。
    const sibling = await call('append-prompt', { title: 'B', text: '另一段正文' })
    assert.equal(sibling.appended, true)
    assert.equal(sibling.total, 3)
  })
})

test('追加提示词：校验不过、文件格式错、超过上限、写入失败都抛错且文件不变', async () => {
  await withTempDir('agent', async (root) => {
    const { data, promptsPath, call } = await fixture(root)
    await writeFile(promptsPath, file([entry('A', '正文')]))
    const before = await snapshotTree(data)

    for (const [input, message] of [
      [{ title: ' ', text: '正文' }, messages.titleEmpty],
      [{ title: 'B', text: ' ' }, messages.textEmpty],
      [
        { title: 'B', text: '正文', tips: '汉'.repeat(MAX_TEXT_BYTES / 3 + 1) },
        messages.tipsTooLong(MAX_TEXT_BYTES),
      ],
      [{ title: 'B', text: '正文', tags: [''] }, messages.tagEmpty],
    ]) {
      await assert.rejects(
        () => call('append-prompt', input),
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
      () => call('append-prompt', { title: 'B', text: '正文' }),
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
      () => call('append-prompt', { title: 'B', text: '正文' }),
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
      () => call('append-prompt', { title: 'B', text: '正文' }),
      (error) =>
        error instanceof PromptsWriteFailedError &&
        error.codeName === 'PROMPTS_WRITE_FAILED' &&
        error.details.message === messages.fileWriteFailed(PROMPTS, 'EACCES'),
    )
    await chmod(data, 0o700)
    assert.deepEqual(await snapshotTree(data), unwritableBefore)
  })
})

test('追加提示词：文件不存在时创建；与面板的新建并发写同一个文件时两条都在', async () => {
  await withTempDir('agent', async (root) => {
    const { settingsRoot, promptsPath, call, now } = await fixture(root)
    const options = { signal: new AbortController().signal }
    const panel = createPromptsService({ platform: 'posix', home: root, settingsRoot, now })
    const [, created] = await Promise.all([
      call('append-prompt', { title: 'Bot 追加', text: 'Bot 正文' }),
      panel.api['create-prompt']({ title: '面板新建', text: '面板正文' }, options),
    ])
    assert.ok([1, 2].includes(created.total), '谁先写完谁先看到 1 条或 2 条')
    const listed = await panel.api['list-mine']({}, options)
    assert.equal(listed.problem, '')
    assert.deepEqual(listed.prompts.map((prompt) => prompt.title).sort(), ['Bot 追加', '面板新建'])
    assert.equal((await stat(promptsPath)).mode & 0o777, 0o600)
  })
})

test('Bot 可见的动作改不了设置、写不了 shared.json，也不碰统计', async () => {
  await withTempDir('agent', async (root) => {
    const { settingsRoot, data, call } = await fixture(root)
    await writeFile(join(data, SHARED), file([entry('公共', '公共正文')]))
    await writeFile(join(data, PROMPTS), file([entry('A', '正文')]))
    const settingsBefore = await readFile(join(settingsRoot, SETTINGS), 'utf8')
    const sharedBefore = await readFile(join(data, SHARED), 'utf8')

    await call('read-refresh-context')
    await call('read-dynamic')
    await call('write-dynamic', { prompts: [{ title: 'D', text: '动态正文', source: '知乎' }] })
    await call('append-prompt', { title: 'B', text: '正文' })

    assert.equal(await readFile(join(settingsRoot, SETTINGS), 'utf8'), settingsBefore)
    assert.equal(await readFile(join(data, SHARED), 'utf8'), sharedBefore)
    const stored = JSON.parse(await readFile(join(settingsRoot, STATE), 'utf8'))
    assert.deepEqual(stored.stats.entries, [], 'Bot 的动作不记使用统计')
    assert.deepEqual(Object.keys(stored).sort(), ['format', 'refresh', 'stats', 'updatedAt'])
  })
})

test('四个动作在启动时已取消就立刻抛出取消错误，不写任何文件', async () => {
  await withTempDir('agent', async (root) => {
    const { settingsRoot } = await fixture(root)
    const controller = new AbortController()
    controller.abort()
    const before = await snapshotTree(root)
    const instance = createAgentService({
      platform: 'posix',
      home: root,
      settingsRoot,
      now: () => 0,
    })
    for (const [action, input] of [
      ['read-refresh-context', {}],
      ['read-dynamic', {}],
      ['write-dynamic', { prompts: [{ title: 'A', text: '正文', source: '知乎' }] }],
      ['append-prompt', { title: 'B', text: '正文' }],
    ]) {
      await assert.rejects(
        () => instance.api[action](input, { signal: controller.signal }),
        { name: 'AbortError' },
        action,
      )
    }
    assert.deepEqual(await snapshotTree(root), before)
  })
})
