import assert from 'node:assert/strict'
import { chmod, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  QuickFileBrokenError,
  QuickInvalidError,
  QuickWriteFailedError,
} from '../src/shared/prompts.ts'
import { messages } from '../src/host/messages.ts'
import { MAX_TEXT_BYTES } from '../src/host/prompts-file.ts'
import {
  MAX_QUICK,
  MAX_QUICK_BYTES,
  QUICK_FILE,
  QuickWriteError,
  normalizeQuick,
  parseQuick,
  readQuickFile,
  writeQuickFile,
} from '../src/host/quick.ts'
import { createPromptsService } from '../src/host/service.ts'
import { snapshotTree, withTempDir } from './support/temp.mjs'

const SETTINGS = 'settings.json'
const freshSignal = () => new AbortController().signal

/** 一个隔离的假仓：宿主设置目录里放 settings.json，HOME DATA 目录里放 quick.json。 */
async function fixture(root, { homeData } = {}) {
  const settingsRoot = join(root, 'config')
  const data = homeData ?? join(root, 'data')
  await mkdir(settingsRoot, { recursive: true })
  await writeFile(
    join(settingsRoot, SETTINGS),
    JSON.stringify({ format: 1, homeData: data, autoRefresh: false }),
  )
  const instance = createPromptsService({
    platform: 'posix',
    home: root,
    settingsRoot,
    now: () => 0,
  })
  const call = (action, input = {}, signal = freshSignal()) =>
    instance.api[action](input, { signal })
  return { data, quickPath: join(data, QUICK_FILE), call }
}

/** 写成 quick.json 的样子：两个空格缩进、结尾换行。 */
const file = (texts) =>
  JSON.stringify({ format: 1, quick: texts.map((text) => ({ text })) }, null, 2) + '\n'
const twelve = Array.from({ length: MAX_QUICK }, (_, index) => `第 ${index + 1} 条`)

test('常量：文件名、条数上限与文件大小上限', () => {
  assert.equal(QUICK_FILE, 'quick.json')
  assert.equal(MAX_QUICK, 12)
  assert.equal(MAX_QUICK_BYTES, 128 * 1024)
  assert.ok(MAX_QUICK * MAX_TEXT_BYTES < MAX_QUICK_BYTES, '12 条 × 8 KiB 正文放得进 128 KiB')
})

test('解析：合法文件读出条目；首尾空白与 CRLF 统一；空表合法', () => {
  assert.deepEqual(parseQuick('{"format":1,"quick":[{"text":"继续"},{"text":" 好的 "}]}'), {
    ok: true,
    quick: [{ text: '继续' }, { text: '好的' }],
  })
  assert.deepEqual(parseQuick(file(['a\r\nb'])), { ok: true, quick: [{ text: 'a\nb' }] })
  assert.deepEqual(parseQuick('{"format":1,"quick":[]}'), { ok: true, quick: [] })
})

/** 读不出来的文件内容与面板要显示的原因。 */
const badFiles = [
  ['不是 JSON', '{', messages.quickNotJson],
  ['是数组', '[1,2]', messages.quickShape],
  ['是 null', 'null', messages.quickShape],
  ['多出信封字段', '{"format":1,"quick":[],"note":"x"}', messages.quickUnknownKey('note')],
  ['format 不是 1', '{"format":2,"quick":[]}', messages.quickFormat],
  ['缺 format', '{"quick":[]}', messages.quickFormat],
  ['quick 不是数组', '{"format":1,"quick":{}}', messages.quickShape],
  ['缺 quick', '{"format":1}', messages.quickShape],
  ['条目不是对象', '{"format":1,"quick":["继续"]}', messages.quickItemInvalid(1)],
  [
    '条目多出字段',
    '{"format":1,"quick":[{"text":"继续","label":"x"}]}',
    messages.quickItemUnknownKey(1, 'label'),
  ],
  ['正文不是字符串', '{"format":1,"quick":[{"text":1}]}', messages.quickItemInvalid(1)],
  [
    '正文为空',
    '{"format":1,"quick":[{"text":"  "}]}',
    messages.quickItemInvalid(1, messages.textEmpty),
  ],
  [
    '正文超长',
    JSON.stringify({ format: 1, quick: [{ text: 'x'.repeat(MAX_TEXT_BYTES + 1) }] }),
    messages.quickItemInvalid(1, messages.textTooLong(MAX_TEXT_BYTES)),
  ],
  [
    '条目重复',
    '{"format":1,"quick":[{"text":"继续"},{"text":" 继续 "}]}',
    messages.quickDuplicate(2),
  ],
  ['超过 12 条', file([...twelve, '第 13 条']), messages.quickTooMany(MAX_QUICK)],
]

for (const [name, content, problem] of badFiles) {
  test(`解析：${name} 时整表拒绝并说明原因`, () => {
    assert.deepEqual(parseQuick(content), { ok: false, problem })
  })
}

test('整表校验：12 条通过、13 条拒绝；去空白后判重复；返回整理后的新数组', () => {
  const inputs = twelve.map((text) => ({ text }))
  assert.deepEqual(normalizeQuick(inputs), { ok: true, value: inputs })
  assert.notEqual(normalizeQuick(inputs).value, inputs, '不把调用方的数组原样交回去')
  assert.deepEqual(normalizeQuick([]), { ok: true, value: [] })
  assert.deepEqual(normalizeQuick([...inputs, { text: '第 13 条' }]), {
    ok: false,
    message: messages.quickTooMany(MAX_QUICK),
  })
  assert.deepEqual(normalizeQuick([{ text: ' 继续\r\n ' }, { text: '继续' }]), {
    ok: false,
    message: messages.quickDuplicate(2),
  })
  assert.deepEqual(normalizeQuick([{ text: ' 继续 ' }, { text: '' }]), {
    ok: false,
    message: messages.quickItemInvalid(2, messages.textEmpty),
  })
  const limit = normalizeQuick([{ text: ` ${'x'.repeat(MAX_TEXT_BYTES)} ` }])
  assert.equal(limit.ok, true, '去掉首尾空白后正好 8 KiB 通过')
  assert.equal(limit.ok && limit.value[0].text.length, MAX_TEXT_BYTES)
  assert.deepEqual(normalizeQuick([{ text: 'x'.repeat(MAX_TEXT_BYTES + 1) }]), {
    ok: false,
    message: messages.quickItemInvalid(1, messages.textTooLong(MAX_TEXT_BYTES)),
  })
})

test('读文件：文件不存在算 missing；读得到时给出条目；读不出来只体现在 problem 里', async () => {
  await withTempDir('quick', async (root) => {
    const path = join(root, QUICK_FILE)
    assert.deepEqual(await readQuickFile(path, freshSignal()), {
      path,
      quick: [],
      missing: true,
      problem: '',
    })

    await writeFile(path, file(['继续', '好的']))
    assert.deepEqual(await readQuickFile(path, freshSignal()), {
      path,
      quick: [{ text: '继续' }, { text: '好的' }],
      missing: false,
      problem: '',
    })

    await writeFile(path, '{')
    assert.deepEqual(await readQuickFile(path, freshSignal()), {
      path,
      quick: [],
      missing: false,
      problem: messages.quickNotJson,
    })
    assert.equal(await readFile(path, 'utf8'), '{', '只读，不改原文')
  })
})

test('读文件：没有权限、不是普通文件、不是 UTF-8、超过上限都报出原因', async () => {
  await withTempDir('quick', async (root) => {
    const path = join(root, QUICK_FILE)
    const unreadable = { path, quick: [], missing: false }

    await writeFile(path, file(['继续']))
    await chmod(path, 0o000)
    try {
      assert.deepEqual(await readQuickFile(path, freshSignal()), {
        ...unreadable,
        problem: messages.fileDenied(QUICK_FILE),
      })
    } finally {
      await chmod(path, 0o600)
    }

    await rm(path)
    await mkdir(path)
    assert.deepEqual(await readQuickFile(path, freshSignal()), {
      ...unreadable,
      problem: messages.fileNotFile(QUICK_FILE),
    })
    await rm(path, { recursive: true })

    await writeFile(path, Buffer.from([0xff, 0xfe, 0x00]))
    assert.deepEqual(await readQuickFile(path, freshSignal()), {
      ...unreadable,
      problem: messages.fileNotUtf8(QUICK_FILE),
    })

    await writeFile(path, Buffer.alloc(MAX_QUICK_BYTES + 1, 0x61))
    assert.deepEqual(await readQuickFile(path, freshSignal()), {
      ...unreadable,
      problem: messages.fileTooLarge(QUICK_FILE, MAX_QUICK_BYTES),
    })
  })
})

test('读文件：读到一半被取消时抛出取消错误', async () => {
  await withTempDir('quick', async (root) => {
    const path = join(root, QUICK_FILE)
    await writeFile(path, file(['继续']))
    const controller = new AbortController()
    controller.abort()
    await assert.rejects(() => readQuickFile(path, controller.signal), { name: 'AbortError' })
  })
})

test('写文件：目录不可写时抛 QuickWriteError 并带上 errno，已有文件不变、没有残留', async () => {
  await withTempDir('quick', async (root) => {
    const path = join(root, QUICK_FILE)
    const original = file(['继续'])
    await writeFile(path, original)
    await chmod(root, 0o500)
    try {
      await assert.rejects(
        () => writeQuickFile(path, [{ text: '好的' }]),
        (error) => {
          assert.ok(error instanceof QuickWriteError)
          assert.equal(error.name, 'QuickWriteError')
          assert.equal(error.code, 'EACCES')
          return true
        },
      )
    } finally {
      await chmod(root, 0o700)
    }
    assert.equal(await readFile(path, 'utf8'), original)
    assert.deepEqual(await readdir(root), [QUICK_FILE], '没有留下临时文件')
  })
})

test('读取：文件不存在时 missing 为 true；读得到时给出条目与路径', async () => {
  await withTempDir('quick', async (root) => {
    const { data, quickPath, call } = await fixture(root)
    assert.deepEqual(await call('read-quick'), {
      homeDataResolved: data,
      path: quickPath,
      quick: [],
      missing: true,
      problem: '',
    })

    await mkdir(data, { recursive: true })
    await writeFile(quickPath, file(['继续', '好的']))
    assert.deepEqual(await call('read-quick'), {
      homeDataResolved: data,
      path: quickPath,
      quick: [{ text: '继续' }, { text: '好的' }],
      missing: false,
      problem: '',
    })
  })
})

test('读取：现有文件读不出来时如实报原因，不抛错、不写任何东西', async () => {
  await withTempDir('quick', async (root) => {
    const { data, quickPath, call } = await fixture(root)
    await mkdir(data, { recursive: true })
    for (const [name, content, problem] of badFiles) {
      await writeFile(quickPath, content)
      const before = await snapshotTree(data)
      assert.deepEqual(
        await call('read-quick'),
        { homeDataResolved: data, path: quickPath, quick: [], missing: false, problem },
        name,
      )
      assert.deepEqual(await snapshotTree(data), before, `${name}：没有改动`)
    }
  })
})

test('读取：设置不可用时不知道 quick.json 在哪，报原因且不抛错', async () => {
  await withTempDir('quick', async (root) => {
    const instance = createPromptsService({
      platform: 'posix',
      home: root,
      settingsRoot: '/tmp/a\u0000b',
      now: () => 0,
    })
    assert.deepEqual(await instance.api['read-quick']({}, { signal: freshSignal() }), {
      homeDataResolved: '',
      path: '',
      quick: [],
      missing: true,
      problem: messages.storeRootInvalid,
    })
    assert.deepEqual(await readdir(root), [], '没有创建任何目录或文件')
  })
})

test('读取：已经取消的请求直接抛出取消错误', async () => {
  await withTempDir('quick', async (root) => {
    const { call } = await fixture(root)
    const controller = new AbortController()
    controller.abort()
    await assert.rejects(() => call('read-quick', {}, controller.signal), { name: 'AbortError' })
  })
})

test('写入：整表写入并整理正文；目录里只有 quick.json，权限 0600', async () => {
  await withTempDir('quick', async (root) => {
    const { data, quickPath, call } = await fixture(root)
    const written = await call('write-quick', {
      quick: [{ text: '  继续  ' }, { text: 'a\r\nb' }, { text: '好的' }],
    })
    assert.deepEqual(written, { path: quickPath, total: 3 })
    assert.equal(await readFile(quickPath, 'utf8'), file(['继续', 'a\nb', '好的']))
    assert.deepEqual(await readdir(data), [QUICK_FILE])
    assert.equal((await stat(quickPath)).mode & 0o777, 0o600)
    assert.deepEqual((await call('read-quick')).quick, [
      { text: '继续' },
      { text: 'a\nb' },
      { text: '好的' },
    ])
  })
})

test('写入：整表替换已有内容；空表与 12 条都允许', async () => {
  await withTempDir('quick', async (root) => {
    const { data, quickPath, call } = await fixture(root)
    await mkdir(data, { recursive: true })
    await writeFile(quickPath, file(['继续', '好的', '确认', '下一步']))

    assert.deepEqual(await call('write-quick', { quick: [{ text: '收到' }, { text: '好的' }] }), {
      path: quickPath,
      total: 2,
    })
    assert.equal(await readFile(quickPath, 'utf8'), file(['收到', '好的']))

    assert.deepEqual(await call('write-quick', { quick: [] }), { path: quickPath, total: 0 })
    assert.equal(await readFile(quickPath, 'utf8'), file([]))
    const emptied = await call('read-quick')
    assert.deepEqual([emptied.quick, emptied.missing, emptied.problem], [[], false, ''])

    assert.deepEqual(await call('write-quick', { quick: twelve.map((text) => ({ text })) }), {
      path: quickPath,
      total: MAX_QUICK,
    })
    assert.equal(await readFile(quickPath, 'utf8'), file(twelve))
    assert.deepEqual(await readdir(data), [QUICK_FILE], '没有备份，也没有临时文件')
  })
})

test('写入：数据目录还不存在时先建目录再写入', async () => {
  await withTempDir('quick', async (root) => {
    const data = join(root, 'new', 'data')
    const { quickPath, call } = await fixture(root, { homeData: data })
    assert.deepEqual(await call('write-quick', { quick: [{ text: '继续' }] }), {
      path: quickPath,
      total: 1,
    })
    assert.equal(await readFile(quickPath, 'utf8'), file(['继续']))
    assert.equal((await stat(data)).mode & 0o777, 0o700)
  })
})

/** 整表不合规的输入与工具给出的原因。 */
const invalidInputs = [
  ['正文为空', [{ text: '   ' }], messages.quickItemInvalid(1, messages.textEmpty)],
  [
    '正文超长',
    [{ text: 'x'.repeat(MAX_TEXT_BYTES + 1) }],
    messages.quickItemInvalid(1, messages.textTooLong(MAX_TEXT_BYTES)),
  ],
  ['条目重复', [{ text: '继续' }, { text: ' 继续 ' }], messages.quickDuplicate(2)],
  [
    '超过 12 条',
    [...twelve, '第 13 条'].map((text) => ({ text })),
    messages.quickTooMany(MAX_QUICK),
  ],
]

for (const [name, quick, message] of invalidInputs) {
  test(`写入：${name} 时抛 QUICK_INVALID，quick.json 一个字节都不改`, async () => {
    await withTempDir('quick', async (root) => {
      const { data, quickPath, call } = await fixture(root)
      await mkdir(data, { recursive: true })
      await writeFile(quickPath, file(['继续']))
      const before = await snapshotTree(data)
      await assert.rejects(
        () => call('write-quick', { quick }),
        (error) => {
          assert.ok(error instanceof QuickInvalidError)
          assert.equal(error.code, 11)
          assert.equal(error.codeName, 'QUICK_INVALID')
          assert.equal(error.details.message, message)
          return true
        },
      )
      assert.deepEqual(await snapshotTree(data), before)
    })
  })
}

test('写入：文件不存在时不合规的输入也不创建文件', async () => {
  await withTempDir('quick', async (root) => {
    const { data, call } = await fixture(root)
    await mkdir(data, { recursive: true })
    await assert.rejects(() => call('write-quick', { quick: [{ text: '' }] }), {
      name: 'QuickInvalidError',
    })
    assert.deepEqual(await readdir(data), [])
  })
})

for (const [name, content, problem] of badFiles) {
  test(`写入：现有 quick.json ${name} 时拒绝覆盖，抛 QUICK_FILE_BROKEN`, async () => {
    await withTempDir('quick', async (root) => {
      const { data, quickPath, call } = await fixture(root)
      await mkdir(data, { recursive: true })
      await writeFile(quickPath, content)
      const before = await snapshotTree(data)
      await assert.rejects(
        () => call('write-quick', { quick: [{ text: '继续' }] }),
        (error) => {
          assert.ok(error instanceof QuickFileBrokenError)
          assert.equal(error.code, 12)
          assert.equal(error.codeName, 'QUICK_FILE_BROKEN')
          assert.equal(error.details.message, messages.quickBroken(problem))
          return true
        },
      )
      assert.deepEqual(await snapshotTree(data), before, '文件字节与修改时间都不变')
    })
  })
}

test('写入：现有 quick.json 没有读取权限时拒绝覆盖', async () => {
  await withTempDir('quick', async (root) => {
    const { data, quickPath, call } = await fixture(root)
    await mkdir(data, { recursive: true })
    await writeFile(quickPath, file(['继续']))
    const before = await snapshotTree(data)
    await chmod(quickPath, 0o000)
    try {
      await assert.rejects(
        () => call('write-quick', { quick: [{ text: '好的' }] }),
        (error) => {
          assert.ok(error instanceof QuickFileBrokenError)
          assert.equal(error.code, 12)
          assert.equal(error.details.message, messages.quickBroken(messages.fileDenied(QUICK_FILE)))
          return true
        },
      )
    } finally {
      await chmod(quickPath, 0o600)
    }
    assert.deepEqual(await snapshotTree(data), before)
  })
})

test('写入：设置不可用时不写任何文件，抛 QUICK_FILE_BROKEN', async () => {
  await withTempDir('quick', async (root) => {
    const instance = createPromptsService({
      platform: 'posix',
      home: root,
      settingsRoot: '/tmp/a\u0000b',
      now: () => 0,
    })
    await assert.rejects(
      () => instance.api['write-quick']({ quick: [{ text: '继续' }] }, { signal: freshSignal() }),
      (error) => {
        assert.ok(error instanceof QuickFileBrokenError)
        assert.equal(error.code, 12)
        assert.equal(error.details.message, messages.storeRootInvalid)
        return true
      },
    )
    assert.deepEqual(await readdir(root), [], '没有创建任何目录或文件')
  })
})

test('写入：数据目录不可写时抛 QUICK_WRITE_FAILED，已有内容不变、没有残留', async () => {
  await withTempDir('quick', async (root) => {
    const { data, quickPath, call } = await fixture(root)
    await mkdir(data, { recursive: true })
    const original = file(['继续'])
    await writeFile(quickPath, original)
    await chmod(data, 0o500)
    try {
      await assert.rejects(
        () => call('write-quick', { quick: [{ text: '好的' }] }),
        (error) => {
          assert.ok(error instanceof QuickWriteFailedError)
          assert.equal(error.code, 13)
          assert.equal(error.codeName, 'QUICK_WRITE_FAILED')
          assert.equal(error.details.message, messages.quickWriteFailed('EACCES'))
          return true
        },
      )
    } finally {
      await chmod(data, 0o700)
    }
    assert.equal(await readFile(quickPath, 'utf8'), original)
    assert.deepEqual(await readdir(data), [QUICK_FILE], '没有留下临时文件')
  })
})

test('写入：已经取消的请求直接抛出取消错误，不写文件', async () => {
  await withTempDir('quick', async (root) => {
    const { data, call } = await fixture(root)
    await mkdir(data, { recursive: true })
    const controller = new AbortController()
    controller.abort()
    await assert.rejects(
      () => call('write-quick', { quick: [{ text: '继续' }] }, controller.signal),
      { name: 'AbortError' },
    )
    assert.deepEqual(await readdir(data), [])
  })
})
