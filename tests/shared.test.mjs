import assert from 'node:assert/strict'
import { chmod, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  SharedFileBrokenError,
  SharedVerifyFailedError,
  SharedWriteFailedError,
} from '../src/shared/prompts.ts'
import { messages } from '../src/host/messages.ts'
import { samePrompts } from '../src/host/prompt-file-io.ts'
import { MAX_PROMPTS_BYTES, parsePromptsJson, serializePrompts } from '../src/host/prompts-file.ts'
import { createPromptsService } from '../src/host/service.ts'
import { DEFAULT_SHARED_PROMPTS } from '../src/host/shared-default.ts'
import { LEGACY_SHARED_FILE, SHARED_FILE } from '../src/host/shared-store.ts'
import { FileWriteError } from '../src/host/text-file.ts'
import { entry, file } from './support/prompts.mjs'
import { snapshotTree, withTempDir } from './support/temp.mjs'

const SHARED = SHARED_FILE
const LEGACY_SHARED = LEGACY_SHARED_FILE
const SETTINGS = 'settings.json'
const DEFAULT_TOTAL = 113
/** 插件自带的默认内容写成文件时的规整 JSON。 */
const DEFAULT_TEXT = serializePrompts(DEFAULT_SHARED_PROMPTS)
const CLOCK_START = Date.parse('2026-01-01T00:00:00.000Z')

const freshSignal = () => new AbortController().signal

/** 与 shared-store.ts 同一套本地时间格式：YYYYMMDD-HHMMSS。 */
function stamp(at) {
  const date = new Date(at)
  const pad = (value) => String(value).padStart(2, '0')
  return (
    `${String(date.getFullYear())}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  )
}

/**
 * 一个隔离的假仓：宿主设置目录里放 settings.json，HOME DATA 目录里放 shared.json。
 * 时钟每次调用前进一秒，便于断言备份名；hooks 替换 shared.json 的原子写入。
 */
async function fixture(root, { now, hooks } = {}) {
  const settingsRoot = join(root, 'config')
  const data = join(root, 'data')
  await mkdir(settingsRoot, { recursive: true })
  await mkdir(data, { recursive: true })
  await writeFile(
    join(settingsRoot, SETTINGS),
    JSON.stringify({ format: 1, homeData: data, autoRefresh: true }),
  )
  let clock = CLOCK_START
  const instance = createPromptsService(
    {
      platform: 'posix',
      home: root,
      settingsRoot,
      now: now ?? (() => (clock += 1000)),
    },
    hooks,
  )
  const call = (action, input = {}, signal = freshSignal()) =>
    instance.api[action](input, { signal })
  return { settingsRoot, data, sharedPath: join(data, SHARED), call }
}

test('默认内容：113 条、序列化后不超过 1 MiB、首尾标题不变；反引号、${ 与反斜杠原样保留', () => {
  const bytes = Buffer.byteLength(DEFAULT_TEXT, 'utf8')
  assert.ok(bytes > 0 && bytes <= MAX_PROMPTS_BYTES, `默认内容 ${bytes} 字节，应在 1 MiB 以内`)
  assert.ok(DEFAULT_TEXT.endsWith('\n'), '默认内容以换行结尾')
  const parsed = parsePromptsJson(DEFAULT_TEXT, SHARED)
  assert.equal(parsed.ok, true, parsed.ok ? '' : parsed.problem)
  assert.equal(parsed.prompts.length, DEFAULT_TOTAL)
  assert.equal(samePrompts(parsed.prompts, DEFAULT_SHARED_PROMPTS), true, '写出再读回逐条一致')
  assert.equal(parsed.prompts[0].title, '复述我的目标')
  assert.equal(parsed.prompts.at(-1).title, '定义你需要的输出')
  // 内嵌时转义过的三种字符：读出来的常量里必须还是原来的字符。
  const bodies = DEFAULT_SHARED_PROMPTS.map((prompt) => prompt.text)
  assert.ok(
    bodies.some((text) => text.includes('fetch(`/users/${id}`)')),
    '反引号与 ${ 原样保留',
  )
  assert.ok(
    bodies.some((text) => text.includes('`grep "^## \\[" log.md | tail -5`')),
    '反斜杠原样保留',
  )
})

test('载入默认：文件不存在时直接写入默认内容', async () => {
  await withTempDir('shared', async (root) => {
    const { data, sharedPath, call } = await fixture(root)
    const result = await call('load-default-shared')
    assert.deepEqual(result, {
      status: 'written',
      path: sharedPath,
      existing: 0,
      total: DEFAULT_TOTAL,
      backup: '',
    })
    assert.equal(await readFile(sharedPath, 'utf8'), DEFAULT_TEXT)
    assert.deepEqual(await readdir(data), [SHARED], '目录里只有 shared.json，没有备份')
    const listed = await call('list-public')
    assert.equal(listed.shared.problem, '')
    assert.equal(listed.shared.prompts.length, DEFAULT_TOTAL)
  })
})

test('载入默认：文件存在时先确认、不改文件；带确认后备份原文件并写入默认内容', async () => {
  await withTempDir('shared', async (root) => {
    const { data, sharedPath, call } = await fixture(root)
    const original = file([entry('甲', '正文甲', '提示甲', ['一', '二']), entry('乙', '正文乙')])
    await writeFile(sharedPath, original)
    const before = await snapshotTree(data)

    const asked = await call('load-default-shared')
    assert.deepEqual(asked, {
      status: 'confirm',
      path: sharedPath,
      existing: 2,
      total: DEFAULT_TOTAL,
      backup: '',
    })
    assert.deepEqual(await snapshotTree(data), before, '确认前不写任何文件')
    assert.equal(await readFile(sharedPath, 'utf8'), original)

    // 面板点「取消」时不会再调一次；这里直接带 confirm 走覆盖。
    const done = await call('load-default-shared', { confirm: true })
    assert.deepEqual(done, {
      status: 'overwritten',
      path: sharedPath,
      existing: 2,
      total: DEFAULT_TOTAL,
      backup: `${SHARED}.bak-${stamp(CLOCK_START + 1000)}`,
    })
    assert.match(done.backup, /^shared\.json\.bak-\d{8}-\d{6}$/)
    assert.equal(await readFile(sharedPath, 'utf8'), DEFAULT_TEXT)
    assert.equal(await readFile(join(data, done.backup), 'utf8'), original, '备份内容等于原文件')
    assert.deepEqual((await readdir(data)).sort(), [SHARED, done.backup].sort())
    const listed = await call('list-public')
    assert.equal(listed.shared.problem, '')
    assert.equal(listed.shared.prompts.length, DEFAULT_TOTAL)
  })
})

test('载入默认：只有空白的现有文件按合法的空文件处理，确认前同样不改文件', async () => {
  await withTempDir('shared', async (root) => {
    const { data, sharedPath, call } = await fixture(root)
    await writeFile(sharedPath, '\n  \n')
    const before = await snapshotTree(data)
    const asked = await call('load-default-shared')
    assert.deepEqual(asked, {
      status: 'confirm',
      path: sharedPath,
      existing: 0,
      total: DEFAULT_TOTAL,
      backup: '',
    })
    assert.deepEqual(await snapshotTree(data), before)
  })
})

const brokenFiles = [
  ['不是 JSON', '只有前言，没有任何小节。\n', messages.fileNotJson(SHARED)],
  ['format 不是 1', '{"format":2,"prompts":[]}', messages.fileFormat(SHARED)],
  ['有条目不合规', '{"format":1,"prompts":[{"title":"A"}]}', messages.filePromptInvalid(SHARED, 1)],
  ['不是 UTF-8', Buffer.from([0xff, 0xfe, 0x00]), messages.fileNotUtf8(SHARED)],
  [
    '超过 1 MiB',
    Buffer.alloc(MAX_PROMPTS_BYTES + 1, 0x61),
    messages.fileTooLarge(SHARED, MAX_PROMPTS_BYTES),
  ],
]

for (const [name, content, reason] of brokenFiles) {
  test(`载入默认：现有 shared.json ${name} 时一个字节都不改`, async () => {
    await withTempDir('shared', async (root) => {
      const { data, sharedPath, call } = await fixture(root)
      await writeFile(sharedPath, content)
      const before = await snapshotTree(data)
      for (const input of [{}, { confirm: true }]) {
        await assert.rejects(
          () => call('load-default-shared', input),
          (error) => {
            assert.ok(error instanceof SharedFileBrokenError)
            assert.equal(error.code, 8)
            assert.equal(error.codeName, 'SHARED_FILE_BROKEN')
            assert.equal(error.details.message, messages.sharedBroken(reason))
            return true
          },
        )
      }
      assert.deepEqual(await snapshotTree(data), before, '文件字节与修改时间都不变，也没有备份')
    })
  })
}

test('载入默认：现有 shared.json 没有读取权限时一个字节都不改', async () => {
  await withTempDir('shared', async (root) => {
    const { data, sharedPath, call } = await fixture(root)
    await writeFile(sharedPath, file([entry('甲', '正文甲')]))
    const before = await snapshotTree(data)
    await chmod(sharedPath, 0o000)
    try {
      await assert.rejects(
        () => call('load-default-shared', { confirm: true }),
        (error) => {
          assert.ok(error instanceof SharedFileBrokenError)
          assert.equal(error.details.message, messages.sharedBroken(messages.fileDenied(SHARED)))
          return true
        },
      )
    } finally {
      await chmod(sharedPath, 0o600)
    }
    assert.deepEqual(await snapshotTree(data), before)
  })
})

test('载入默认：数据目录不可写时写入失败，抛 SHARED_WRITE_FAILED，目录里没有残留', async () => {
  await withTempDir('shared', async (root) => {
    const { data, call } = await fixture(root)
    await chmod(data, 0o500)
    try {
      await assert.rejects(
        () => call('load-default-shared'),
        (error) => {
          assert.ok(error instanceof SharedWriteFailedError)
          assert.equal(error.code, 9)
          assert.equal(error.codeName, 'SHARED_WRITE_FAILED')
          assert.equal(error.details.message, messages.fileWriteFailed(SHARED, 'EACCES'))
          return true
        },
      )
      assert.deepEqual(await readdir(data), [], '没有 shared.json，也没有临时文件')
    } finally {
      await chmod(data, 0o700)
    }
  })
})

test('载入默认：备份改名失败时原文件不变', async () => {
  await withTempDir('shared', async (root) => {
    const { data, sharedPath, call } = await fixture(root)
    const original = file([entry('甲', '正文甲')])
    await writeFile(sharedPath, original)
    const before = await snapshotTree(data)
    await chmod(data, 0o500)
    try {
      await assert.rejects(
        () => call('load-default-shared', { confirm: true }),
        (error) => {
          assert.ok(error instanceof SharedWriteFailedError)
          assert.equal(error.code, 9)
          assert.equal(error.details.message, messages.fileWriteFailed(SHARED, 'EACCES'))
          return true
        },
      )
    } finally {
      await chmod(data, 0o700)
    }
    assert.deepEqual(await snapshotTree(data), before)
    assert.equal(await readFile(sharedPath, 'utf8'), original)
  })
})

test('载入默认：写后回读校验不一致时把备份改回原文件，抛 SHARED_VERIFY_FAILED', async () => {
  await withTempDir('shared', async (root) => {
    // 真的写了，但写进去的不是默认内容：回读逐条比对会发现不一致。
    const { data, sharedPath, call } = await fixture(root, {
      hooks: {
        write: async (directory, fileName) => {
          await writeFile(join(directory, fileName), file([entry('别的', '别的正文')]))
        },
      },
    })
    const original = file([entry('甲', '正文甲')])
    await writeFile(sharedPath, original)
    await assert.rejects(
      () => call('load-default-shared', { confirm: true }),
      (error) => {
        assert.ok(error instanceof SharedVerifyFailedError)
        assert.equal(error.code, 10)
        assert.equal(error.codeName, 'SHARED_VERIFY_FAILED')
        assert.equal(error.details.message, messages.sharedVerifyFailed)
        return true
      },
    )
    assert.equal(await readFile(sharedPath, 'utf8'), original, '原文件已恢复')
    assert.deepEqual(await readdir(data), [SHARED], '没有留下备份')
  })
})

test('载入默认：文件不存在时写后回读校验不一致，删除刚写入的 shared.json，抛 SHARED_VERIFY_FAILED', async () => {
  await withTempDir('shared', async (root) => {
    // 目录里原本没有 shared.json；真的写了，但写进去的不是默认内容：回读比对不一致后必须删掉它。
    const { data, call } = await fixture(root, {
      hooks: {
        write: async (directory, fileName) => {
          await writeFile(join(directory, fileName), file([entry('别的', '别的正文')]))
        },
      },
    })
    assert.deepEqual(await readdir(data), [], '调用前目录里没有 shared.json')
    await assert.rejects(
      () => call('load-default-shared'),
      (error) => {
        assert.ok(error instanceof SharedVerifyFailedError)
        assert.equal(error.code, 10)
        assert.equal(error.codeName, 'SHARED_VERIFY_FAILED')
        assert.equal(error.details.message, messages.sharedVerifyFailedRemoved)
        return true
      },
    )
    assert.deepEqual(await readdir(data), [], '没有 shared.json，也没有 .bak- 备份或临时文件')
  })
})

test('载入默认：文件不存在时回读途中被取消，删除刚写入的 shared.json 并抛出取消错误', async () => {
  await withTempDir('shared', async (root) => {
    const controller = new AbortController()
    const { data, call } = await fixture(root, {
      // 写完就取消：回读校验会抛出取消错误，此时目录必须回到没有 shared.json。
      hooks: {
        write: async (directory, fileName, text) => {
          await writeFile(join(directory, fileName), text)
          controller.abort()
        },
      },
    })
    await assert.rejects(() => call('load-default-shared', {}, controller.signal), {
      name: 'AbortError',
    })
    assert.deepEqual(await readdir(data), [], '没有 shared.json，也没有 .bak- 备份或临时文件')
  })
})

test('载入默认：文件不存在时校验不一致但删不掉刚写入的 shared.json，抛 SHARED_VERIFY_FAILED 并说明没删掉', async () => {
  await withTempDir('shared', async (root) => {
    const { data, call } = await fixture(root, {
      // 写入后把目录改成不可写：回读不一致，删除会失败，这时不能谎称已删除。
      hooks: {
        write: async (directory, fileName) => {
          await writeFile(join(directory, fileName), file([entry('别的', '别的正文')]))
          await chmod(directory, 0o500)
        },
      },
    })
    try {
      await assert.rejects(
        () => call('load-default-shared'),
        (error) => {
          assert.ok(error instanceof SharedVerifyFailedError)
          assert.equal(error.code, 10)
          assert.equal(error.codeName, 'SHARED_VERIFY_FAILED')
          assert.equal(error.details.message, messages.sharedVerifyFailedKept('EACCES'))
          return true
        },
      )
      assert.deepEqual(await readdir(data), [SHARED], '没删掉的 shared.json 如实留在目录里')
    } finally {
      await chmod(data, 0o700)
    }
  })
})

test('载入默认：覆盖时写入失败会恢复原文件，抛 SHARED_WRITE_FAILED', async () => {
  await withTempDir('shared', async (root) => {
    const { data, sharedPath, call } = await fixture(root, {
      hooks: {
        write: async () => {
          throw new FileWriteError('ENOSPC')
        },
      },
    })
    const original = file([entry('甲', '正文甲')])
    await writeFile(sharedPath, original)
    await assert.rejects(
      () => call('load-default-shared', { confirm: true }),
      (error) => {
        assert.ok(error instanceof SharedWriteFailedError)
        assert.equal(error.code, 9)
        assert.equal(error.details.message, messages.fileWriteFailed(SHARED, 'ENOSPC'))
        return true
      },
    )
    assert.equal(await readFile(sharedPath, 'utf8'), original, '原文件已恢复')
    assert.deepEqual(await readdir(data), [SHARED], '没有留下备份')
  })
})

test('载入默认：覆盖途中被取消时恢复原文件并抛出取消错误', async () => {
  await withTempDir('shared', async (root) => {
    const controller = new AbortController()
    const { data, sharedPath, call } = await fixture(root, {
      // 写完就取消：回读校验会抛出取消错误，此时必须先把原文件恢复回来。
      hooks: {
        write: async (directory, fileName, text) => {
          await writeFile(join(directory, fileName), text)
          controller.abort()
        },
      },
    })
    const original = file([entry('甲', '正文甲')])
    await writeFile(sharedPath, original)
    await assert.rejects(() => call('load-default-shared', { confirm: true }, controller.signal), {
      name: 'AbortError',
    })
    assert.equal(await readFile(sharedPath, 'utf8'), original, '原文件已恢复')
    assert.deepEqual(await readdir(data), [SHARED], '没有留下备份')
  })
})

test('载入默认：同一秒里已有同名备份时顺延一秒，不覆盖已有备份', async () => {
  await withTempDir('shared', async (root) => {
    const { data, sharedPath, call } = await fixture(root, { now: () => CLOCK_START })
    const original = file([entry('甲', '正文甲')])
    await writeFile(sharedPath, original)

    const first = await call('load-default-shared', { confirm: true })
    assert.equal(first.backup, `${SHARED}.bak-${stamp(CLOCK_START)}`)
    const second = await call('load-default-shared', { confirm: true })
    assert.equal(second.backup, `${SHARED}.bak-${stamp(CLOCK_START + 1000)}`)

    assert.equal(await readFile(join(data, first.backup), 'utf8'), original, '第一份备份没有被覆盖')
    assert.equal(
      await readFile(join(data, second.backup), 'utf8'),
      DEFAULT_TEXT,
      '第二份备份是第一次覆盖写入的默认内容',
    )
    assert.equal(await readFile(sharedPath, 'utf8'), DEFAULT_TEXT)
    assert.equal((await readdir(data)).length, 3)
  })
})

test('载入默认：只有旧版 shared.md 时先迁移成 shared.json，再按迁移后的内容确认与覆盖', async () => {
  await withTempDir('shared', async (root) => {
    const { data, sharedPath, call } = await fixture(root)
    const legacy = '## 甲\n标签: 一, 二\n正文甲\n\ntips:\n提示甲\n\n## 乙\n正文乙\n'
    const migrated = file([entry('甲', '正文甲', '提示甲', ['一', '二']), entry('乙', '正文乙')])
    await writeFile(join(data, LEGACY_SHARED), legacy)

    // 第一次调用（不带 confirm）：队列里先迁移，再确认；迁移不改写原有条目的内容。
    const asked = await call('load-default-shared')
    assert.deepEqual(asked, {
      status: 'confirm',
      path: sharedPath,
      existing: 2,
      total: DEFAULT_TOTAL,
      backup: '',
    })
    assert.equal(await readFile(sharedPath, 'utf8'), migrated)
    const names = (await readdir(data)).sort()
    assert.equal(names.length, 2)
    assert.equal(names[0], SHARED)
    assert.match(names[1], /^shared\.md\.bak-\d{8}-\d{6}$/)
    assert.equal(await readFile(join(data, names[1]), 'utf8'), legacy, '旧文件原样留作备份')

    // 第二次调用（带 confirm）：覆盖 shared.json，旧文件的备份不动。
    const done = await call('load-default-shared', { confirm: true })
    assert.equal(done.status, 'overwritten')
    assert.equal(done.existing, 2)
    assert.match(done.backup, /^shared\.json\.bak-\d{8}-\d{6}$/)
    assert.equal(await readFile(sharedPath, 'utf8'), DEFAULT_TEXT)
    assert.equal(await readFile(join(data, names[1]), 'utf8'), legacy)
  })
})

test('载入默认：旧版 shared.md 迁移失败时不写任何内容，抛 SHARED_FILE_BROKEN 并说明原因', async () => {
  await withTempDir('shared', async (root) => {
    const { data, call } = await fixture(root)
    const legacy = '## 甲\n正文甲\n'
    await writeFile(join(data, LEGACY_SHARED), legacy)
    const before = await snapshotTree(data)
    // 目录只读：写不出 shared.json，迁移失败。
    await chmod(data, 0o500)
    try {
      for (const input of [{}, { confirm: true }]) {
        await assert.rejects(
          () => call('load-default-shared', input),
          (error) => {
            assert.ok(error instanceof SharedFileBrokenError)
            assert.equal(error.code, 8)
            assert.equal(error.codeName, 'SHARED_FILE_BROKEN')
            assert.equal(
              error.details.message,
              messages.legacyNotMigrated(
                LEGACY_SHARED,
                SHARED,
                messages.fileWriteFailed(SHARED, 'EACCES'),
              ),
            )
            return true
          },
        )
      }
    } finally {
      await chmod(data, 0o700)
    }
    assert.deepEqual(await snapshotTree(data), before, '只有旧文件，没有 shared.json，也没有备份')
  })
})

test('载入默认：旧版 shared.md 格式错时报旧文件名，不写任何文件', async () => {
  await withTempDir('shared', async (root) => {
    const { data, call } = await fixture(root)
    await writeFile(join(data, LEGACY_SHARED), '没有小节\n')
    const before = await snapshotTree(data)
    await assert.rejects(
      () => call('load-default-shared', { confirm: true }),
      (error) => {
        assert.ok(error instanceof SharedFileBrokenError)
        assert.equal(error.code, 8)
        assert.equal(
          error.details.message,
          messages.sharedBroken(messages.fileNoHeading(LEGACY_SHARED)),
        )
        return true
      },
    )
    assert.deepEqual(await snapshotTree(data), before)
  })
})

test('载入默认：shared.json 在时忽略旧版 shared.md，旧文件一个字节都不动', async () => {
  await withTempDir('shared', async (root) => {
    const { data, sharedPath, call } = await fixture(root)
    const legacy = '## 旧\n旧正文\n'
    const original = file([entry('新', '新正文')])
    await writeFile(sharedPath, original)
    await writeFile(join(data, LEGACY_SHARED), legacy)
    const asked = await call('load-default-shared')
    assert.deepEqual(asked, {
      status: 'confirm',
      path: sharedPath,
      existing: 1,
      total: DEFAULT_TOTAL,
      backup: '',
    })
    assert.equal(await readFile(sharedPath, 'utf8'), original)
    assert.equal(await readFile(join(data, LEGACY_SHARED), 'utf8'), legacy)
    assert.deepEqual((await readdir(data)).sort(), [LEGACY_SHARED, SHARED].sort())
  })
})

test('载入默认：设置不可用时不写任何文件，抛 SHARED_FILE_BROKEN', async () => {
  await withTempDir('shared', async (root) => {
    const instance = createPromptsService({
      platform: 'posix',
      home: root,
      settingsRoot: '/tmp/a\u0000b',
      now: () => 0,
    })
    await assert.rejects(
      () =>
        instance.api['load-default-shared'](
          { confirm: true },
          { signal: new AbortController().signal },
        ),
      (error) => {
        assert.ok(error instanceof SharedFileBrokenError)
        assert.equal(error.code, 8)
        assert.equal(error.details.message, messages.storeRootInvalid)
        return true
      },
    )
    assert.deepEqual(await readdir(root), [], '没有创建任何目录或文件')
  })
})
