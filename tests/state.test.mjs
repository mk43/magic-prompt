import assert from 'node:assert/strict'
import { chmod, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { StateBrokenError, StateWriteFailedError } from '../src/shared/state.ts'
import { messages } from '../src/host/messages.ts'
import { createStateService } from '../src/host/state-service.ts'
import {
  MAX_STATE_BYTES,
  MAX_STATE_ENTRIES,
  createStateStore,
  emptyRefresh,
} from '../src/host/state-store.ts'
import { snapshotTree, withTempDir } from './support/temp.mjs'

const STATE = 'state.json'
const ID = 'mine-0123456789abcdef'
const OTHER = 'dynamic-fedcba9876543210'

const stored = (value) => JSON.stringify(value)
const envelope = (entries = [], refresh = {}) => ({
  format: 1,
  updatedAt: '2026-01-01T00:00:00.000Z',
  stats: { entries },
  refresh: { requestedAt: null, refreshedAt: null, lastResult: null, ...refresh },
})

/** 隔离的宿主设置目录；时钟每次调用前进一秒。 */
async function fixture(root) {
  const settingsRoot = join(root, 'config')
  await mkdir(settingsRoot, { recursive: true })
  let clock = Date.parse('2026-01-01T00:00:00.000Z')
  let last = ''
  const now = () => {
    clock += 1000
    last = new Date(clock).toISOString()
    return clock
  }
  const instance = createStateService({ platform: 'posix', settingsRoot, now })
  const call = (action, input = {}) =>
    instance.api[action](input, { signal: new AbortController().signal })
  /** 最近一次动作用过的时间戳。 */
  const tick = () => last
  return { settingsRoot, path: join(settingsRoot, STATE), call, tick, now }
}

test('记录使用事件：按 id 记复制与插入次数，不存正文', async () => {
  await withTempDir('state', async (root) => {
    const { path, call, tick } = await fixture(root)
    const first = await call('record-event', { id: ID, kind: 'copy' })
    assert.deepEqual(first, { id: ID, copies: 1, inserts: 0, lastUsedAt: tick() })
    const second = await call('record-event', { id: ID, kind: 'insert' })
    assert.deepEqual(second, { id: ID, copies: 1, inserts: 1, lastUsedAt: tick() })
    const third = await call('record-event', { id: ID, kind: 'copy' })
    assert.deepEqual(third, { id: ID, copies: 2, inserts: 1, lastUsedAt: tick() })

    const file = JSON.parse(await readFile(path, 'utf8'))
    assert.deepEqual(file, {
      format: 1,
      updatedAt: third.lastUsedAt,
      stats: { entries: [{ id: ID, copies: 2, inserts: 1, lastUsedAt: third.lastUsedAt }] },
      refresh: { requestedAt: null, refreshedAt: null, lastResult: null },
    })
    assert.equal((await stat(path)).mode & 0o777, 0o600)
  })
})

test('宿主设置目录不存在时创建它（0700），state.json 为 0600', async () => {
  await withTempDir('state', async (root) => {
    const settingsRoot = join(root, 'fresh', 'config')
    const instance = createStateService({
      platform: 'posix',
      settingsRoot,
      now: () => Date.parse('2026-01-01T00:00:00.000Z'),
    })
    await instance.api['record-event'](
      { id: ID, kind: 'copy' },
      { signal: new AbortController().signal },
    )
    assert.equal((await stat(settingsRoot)).mode & 0o777, 0o700)
    assert.equal((await stat(join(settingsRoot, STATE))).mode & 0o777, 0o600)
  })
})

test('记录使用事件：不同分区前缀的 id 各记各的，重复记同一条只累加', async () => {
  await withTempDir('state', async (root) => {
    const { path, call } = await fixture(root)
    await call('record-event', { id: ID, kind: 'insert' })
    await call('record-event', { id: OTHER, kind: 'copy' })
    await call('record-event', { id: 'shared-00000000000000ff', kind: 'insert' })
    const file = JSON.parse(await readFile(path, 'utf8'))
    assert.deepEqual(
      file.stats.entries.map(({ id, copies, inserts }) => ({ id, copies, inserts })),
      [
        { id: ID, copies: 0, inserts: 1 },
        { id: OTHER, copies: 1, inserts: 0 },
        { id: 'shared-00000000000000ff', copies: 0, inserts: 1 },
      ],
    )
  })
})

test('记录使用事件：id 格式不对时拒绝，state.json 不会被写坏', async () => {
  await withTempDir('state', async (root) => {
    const { path, call } = await fixture(root)
    for (const id of [
      '',
      'mine',
      'mine-XYZ',
      'mine-0123456789abcde',
      'stats-0123456789abcdef',
      ID.toUpperCase(),
    ]) {
      await assert.rejects(
        () => call('record-event', { id, kind: 'copy' }),
        (error) =>
          error instanceof StateWriteFailedError &&
          error.codeName === 'STATE_WRITE_FAILED' &&
          error.details.message === messages.stateIdInvalid,
        id,
      )
    }
    await assert.rejects(() => readFile(path, 'utf8'), { code: 'ENOENT' })
  })
})

test('记录使用事件：满 2000 条后淘汰最久没用的那条，文件里仍然只有 id 与次数', async () => {
  await withTempDir('state', async (root) => {
    const { path, call } = await fixture(root)
    const entries = Array.from({ length: MAX_STATE_ENTRIES }, (_, index) => ({
      id: `mine-${index.toString(16).padStart(16, '0')}`,
      copies: index,
      inserts: 0,
      lastUsedAt: new Date(Date.parse('2026-01-01T00:00:00.000Z') + index * 1000).toISOString(),
    }))
    await writeFile(path, stored(envelope(entries)))

    const recorded = await call('record-event', { id: OTHER, kind: 'insert' })
    assert.deepEqual(recorded, {
      id: OTHER,
      copies: 0,
      inserts: 1,
      lastUsedAt: recorded.lastUsedAt,
    })
    const file = JSON.parse(await readFile(path, 'utf8'))
    assert.equal(file.stats.entries.length, MAX_STATE_ENTRIES)
    assert.equal(file.stats.entries[0].id, entries[1].id, '最久没用的那条应被淘汰')
    assert.equal(
      file.stats.entries.some((entry) => entry.id === entries[0].id),
      false,
    )
    assert.equal(file.stats.entries.at(-1).id, OTHER)
    assert.equal(
      Object.keys(file.stats.entries[0]).sort().join(','),
      'copies,id,inserts,lastUsedAt',
    )
  })
})

test('请求刷新：只写 requestedAt，重复请求保持原时间，不动统计与数据文件', async () => {
  await withTempDir('state', async (root) => {
    const { path, call, tick } = await fixture(root)
    const data = join(root, 'data')
    await mkdir(data, { recursive: true })
    await writeFile(
      join(data, 'prompts.json'),
      '{"format":1,"prompts":[{"title":"A","text":"正文"}]}\n',
    )
    const dataBefore = await snapshotTree(data)

    const first = await call('request-refresh')
    const requestedAt = tick()
    assert.deepEqual(first, {
      requestedAt,
      refreshedAt: '',
      lastResult: { present: false, ok: false, at: '', message: '' },
    })
    const second = await call('request-refresh')
    assert.equal(second.requestedAt, requestedAt, '已有未处理的请求时保持原时间')
    assert.deepEqual(await snapshotTree(data), dataBefore)

    const file = JSON.parse(await readFile(path, 'utf8'))
    assert.deepEqual(file.refresh, { requestedAt, refreshedAt: null, lastResult: null })
    assert.deepEqual(file.stats.entries, [])

    await call('record-event', { id: ID, kind: 'copy' })
    const after = await call('request-refresh')
    assert.equal(after.requestedAt, requestedAt)
    assert.equal(JSON.parse(await readFile(path, 'utf8')).stats.entries.length, 1)
  })
})

test('state.json 读不到或结构无效时，两个动作都抛 STATE_BROKEN 且一个字节都不改', async () => {
  await withTempDir('state', async (root) => {
    const { path, call } = await fixture(root)
    const entry = { id: ID, copies: 1, inserts: 0, lastUsedAt: '2026-01-01T00:00:00.000Z' }
    const cases = [
      ['不是 JSON', 'not json', messages.stateNotJson],
      ['不是对象', '[]', messages.stateShape],
      ['format 不是 1', stored({ ...envelope(), format: 2 }), messages.stateFormat],
      ['updatedAt 不是 ISO', stored({ ...envelope(), updatedAt: '昨天' }), messages.stateShape],
      ['stats 不是对象', stored({ ...envelope(), stats: [] }), messages.stateShape],
      ['entries 不是数组', stored({ ...envelope(), stats: { entries: {} } }), messages.stateShape],
      ['条目不是对象', stored(envelope(['x'])), messages.stateShape],
      ['条目 id 不合规', stored(envelope([{ ...entry, id: 'mine-zz' }])), messages.stateShape],
      ['次数为负', stored(envelope([{ ...entry, copies: -1 }])), messages.stateShape],
      ['次数不是整数', stored(envelope([{ ...entry, inserts: 1.5 }])), messages.stateShape],
      ['lastUsedAt 不是 ISO', stored(envelope([{ ...entry, lastUsedAt: 1 }])), messages.stateShape],
      ['refresh 不是对象', stored({ ...envelope(), refresh: 'x' }), messages.stateShape],
      ['requestedAt 不是 ISO', stored(envelope([], { requestedAt: 'now' })), messages.stateShape],
      [
        'lastResult 缺 ok',
        stored(envelope([], { lastResult: { at: '2026-01-01T00:00:00.000Z' } })),
        messages.stateShape,
      ],
      [
        'lastResult.at 不是 ISO',
        stored(envelope([], { lastResult: { ok: true, at: 'x', message: '' } })),
        messages.stateShape,
      ],
    ]
    for (const [label, content, message] of cases) {
      await writeFile(path, content)
      const before = await snapshotTree(root)
      for (const [action, input] of [
        ['record-event', { id: ID, kind: 'copy' }],
        ['request-refresh', {}],
      ]) {
        await assert.rejects(
          () => call(action, input),
          (error) =>
            error instanceof StateBrokenError &&
            error.codeName === 'STATE_BROKEN' &&
            error.details.message === message,
          `${label} / ${action}`,
        )
      }
      assert.deepEqual(await snapshotTree(root), before, label)
    }

    await writeFile(path, stored(envelope()))
    await chmod(path, 0o000)
    const deniedBefore = await snapshotTree(root)
    await assert.rejects(
      () => call('request-refresh'),
      (error) =>
        error instanceof StateBrokenError &&
        error.details.message === messages.stateUnreadable('EACCES'),
    )
    await chmod(path, 0o600)
    assert.deepEqual(await snapshotTree(root), deniedBefore)

    await writeFile(path, 'x'.repeat(MAX_STATE_BYTES + 1))
    const largeBefore = await snapshotTree(root)
    await assert.rejects(
      () => call('record-event', { id: ID, kind: 'insert' }),
      (error) =>
        error instanceof StateBrokenError &&
        error.details.message === messages.stateTooLarge(MAX_STATE_BYTES),
    )
    assert.deepEqual(await snapshotTree(root), largeBefore)
  })
})

test('写入失败时抛 STATE_WRITE_FAILED，已有内容保持不变，不留临时文件', async () => {
  await withTempDir('state', async (root) => {
    const { settingsRoot, path, call } = await fixture(root)
    await call('record-event', { id: ID, kind: 'copy' })
    const before = await snapshotTree(root)
    await chmod(settingsRoot, 0o500)
    await assert.rejects(
      () => call('record-event', { id: ID, kind: 'insert' }),
      (error) =>
        error instanceof StateWriteFailedError &&
        error.codeName === 'STATE_WRITE_FAILED' &&
        error.details.message === messages.stateWriteFailed('EACCES'),
    )
    await assert.rejects(
      () => call('request-refresh'),
      (error) => error instanceof StateWriteFailedError,
    )
    await chmod(settingsRoot, 0o700)
    assert.deepEqual(await snapshotTree(root), before)
    assert.equal(JSON.parse(await readFile(path, 'utf8')).stats.entries[0].inserts, 0)
  })
})

test('存储层读取：文件不存在是合法的空状态；各种问题只写进 problem，不抛错', async () => {
  await withTempDir('state', async (root) => {
    const path = join(root, STATE)
    const store = createStateStore(root, () => new Date('2026-01-01T00:00:00.000Z'))
    const signal = new AbortController().signal
    const empty = {
      ok: true,
      problem: '',
      entries: [],
      refresh: emptyRefresh(),
      updatedAt: '',
    }
    assert.deepEqual(await store.read(signal), empty)

    await writeFile(
      path,
      stored(
        envelope([{ id: ID, copies: 1, inserts: 2, lastUsedAt: '2026-01-01T00:00:00.000Z' }], {
          requestedAt: '2026-01-02T00:00:00.000Z',
        }),
      ),
    )
    assert.deepEqual(await store.read(signal), {
      ok: true,
      problem: '',
      entries: [{ id: ID, copies: 1, inserts: 2, lastUsedAt: '2026-01-01T00:00:00.000Z' }],
      refresh: {
        requestedAt: '2026-01-02T00:00:00.000Z',
        refreshedAt: '',
        lastResult: { present: false, ok: false, at: '', message: '' },
      },
      updatedAt: '2026-01-01T00:00:00.000Z',
    })

    await writeFile(path, 'not json')
    assert.deepEqual(await store.read(signal), {
      ...empty,
      ok: false,
      problem: messages.stateNotJson,
    })

    const unusable = createStateStore('relative', () => new Date())
    assert.equal(unusable.path, '')
    assert.deepEqual(await unusable.read(signal), {
      ...empty,
      ok: false,
      problem: messages.storeRootInvalid,
    })
  })
})

test('刷新记账：写入数据才更新 refreshedAt；无论成败都清 requestedAt 并记 lastResult', async () => {
  await withTempDir('state', async (root) => {
    const { path, now } = await fixture(root)
    const store = createStateStore(join(root, 'config'), () => new Date(now()))
    const signal = new AbortController().signal
    const requested = await store.requestRefresh(signal)
    const skipped = await store.applyRefresh(async (current) => {
      assert.equal(current.requestedAt, requested.requestedAt)
      return { written: false, ok: false, message: '自动刷新已关闭' }
    }, signal)
    assert.deepEqual(skipped, {
      requestedAt: '',
      refreshedAt: '',
      lastResult: {
        present: true,
        ok: false,
        at: skipped.lastResult.at,
        message: '自动刷新已关闭',
      },
    })
    assert.deepEqual(JSON.parse(await readFile(path, 'utf8')).refresh, {
      requestedAt: null,
      refreshedAt: null,
      lastResult: { ok: false, at: skipped.lastResult.at, message: '自动刷新已关闭' },
    })

    await store.requestRefresh(signal)
    const written = await store.applyRefresh(
      async () => ({ written: true, ok: true, message: '写入 3 条' }),
      signal,
    )
    assert.equal(written.requestedAt, '')
    assert.equal(written.refreshedAt, written.lastResult.at)
    assert.deepEqual(written.lastResult, {
      present: true,
      ok: true,
      at: written.refreshedAt,
      message: '写入 3 条',
    })

    // 没有写入数据的一次不更新 refreshedAt。
    const kept = await store.applyRefresh(
      async () => ({ written: false, ok: true, message: '' }),
      signal,
    )
    assert.equal(kept.refreshedAt, written.refreshedAt)
  })
})

test('刷新记账：state.json 损坏或写入失败时不改文件，失败的那次不会留下半截状态', async () => {
  await withTempDir('state', async (root) => {
    const { path, now } = await fixture(root)
    const store = createStateStore(join(root, 'config'), () => new Date(now()))
    const signal = new AbortController().signal

    await writeFile(path, 'not json')
    let called = false
    await assert.rejects(
      () =>
        store.applyRefresh(async () => {
          called = true
          return { written: true, ok: true, message: '' }
        }, signal),
      (error) => error.failure.kind === 'broken',
    )
    assert.equal(called, false, 'state.json 不可用时不应该先去写数据文件')
    assert.equal(await readFile(path, 'utf8'), 'not json')

    await writeFile(path, stored(envelope()))
    const before = await snapshotTree(root)
    await assert.rejects(
      () =>
        store.applyRefresh(async () => {
          throw new Error('dynamic.json 写入失败')
        }, signal),
      { message: 'dynamic.json 写入失败' },
    )
    assert.deepEqual(await snapshotTree(root), before)
    assert.deepEqual(JSON.parse(await readFile(path, 'utf8')).refresh, {
      requestedAt: null,
      refreshedAt: null,
      lastResult: null,
    })
  })
})

test('刷新记账：同一文件的多次记账按顺序串行，后一次看到前一次的结果', async () => {
  await withTempDir('state', async (root) => {
    const { now } = await fixture(root)
    const store = createStateStore(join(root, 'config'), () => new Date(now()))
    const signal = new AbortController().signal
    const seen = []
    const first = store.applyRefresh(async () => {
      seen.push('first')
      await new Promise((done) => setTimeout(done, 5))
      return { written: true, ok: true, message: 'first' }
    }, signal)
    const second = store.applyRefresh(async (current) => {
      seen.push(current.lastResult.message)
      return { written: false, ok: false, message: 'second' }
    }, signal)
    const [firstResult, secondResult] = await Promise.all([first, second])
    assert.deepEqual(seen, ['first', 'first'])
    assert.equal(secondResult.refreshedAt, firstResult.refreshedAt)
    assert.equal(secondResult.lastResult.message, 'second')
  })
})

test('读取与记账途中被取消时抛出取消错误，文件不变', async () => {
  await withTempDir('state', async (root) => {
    const { settingsRoot, path, call } = await fixture(root)
    await call('record-event', { id: ID, kind: 'copy' })
    const before = await snapshotTree(root)
    const controller = new AbortController()
    controller.abort()
    const instance = createStateService({ platform: 'posix', settingsRoot, now: () => 0 })
    await assert.rejects(() => instance.api['request-refresh']({}, { signal: controller.signal }), {
      name: 'AbortError',
    })
    await assert.rejects(
      () => instance.api['record-event']({ id: ID, kind: 'copy' }, { signal: controller.signal }),
      { name: 'AbortError' },
    )
    const store = createStateStore(settingsRoot, () => new Date())
    await assert.rejects(() => store.read(controller.signal), { name: 'AbortError' })
    assert.deepEqual(await snapshotTree(root), before)
    assert.equal(JSON.parse(await readFile(path, 'utf8')).stats.entries[0].copies, 1)
  })
})
