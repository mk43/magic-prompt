import assert from 'node:assert/strict'
import {
  chmod,
  lstat,
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { test } from 'node:test'
import { messages } from '../src/host/messages.ts'
import {
  DEFAULT_HOME_DATA,
  SETTINGS_FILE,
  SettingsWriteError,
  checkSettings,
  createSettingsStore,
  defaultSettings,
  expandHomeData,
} from '../src/host/settings.ts'
import { snapshotTree, withTempDir } from './support/temp.mjs'

const HOME = '/tmp/magic-prompt-home'
const WIN_HOME = 'C:\\Users\\me'
const base = defaultSettings()
const freshSignal = () => new AbortController().signal
/** 目录树里有什么（含空目录），用来看探测有没有创建或删除任何东西。 */
async function treeEntries(directory, base = directory) {
  const found = []
  const names = await readdir(directory, { withFileTypes: true })
  for (const entry of names.sort((left, right) => left.name.localeCompare(right.name))) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) {
      found.push(`${relative(base, path)}/`)
      found.push(...(await treeEntries(path, base)))
    } else {
      found.push(relative(base, path))
    }
  }
  return found
}
/** 一次读取里该有的结论：目录不存在、最近的上级可写，所以第一次写入时会自动创建。 */
const missing = { status: 'missing', message: messages.homeDataCheckMissing }

test('默认设置：HOME DATA 目录 ~/.magic-prompt，自动刷新关', () => {
  assert.deepEqual(base, { homeData: DEFAULT_HOME_DATA, autoRefresh: false })
  assert.equal(DEFAULT_HOME_DATA, '~/.magic-prompt')
  const checked = checkSettings(base, HOME, 'posix')
  assert.equal(checked.ok, true)
  assert.deepEqual(checked.value, base)
})

test('posix：只展开 ~、~/ 与 ~\\，其余必须是绝对路径', () => {
  assert.equal(expandHomeData('~', HOME, 'posix'), HOME)
  assert.equal(expandHomeData('~/prompts', HOME, 'posix'), resolve(HOME, 'prompts'))
  assert.equal(expandHomeData('/srv/prompts/', HOME, 'posix'), '/srv/prompts')
  // ~\ 与 ~/ 一样是主目录的写法：反斜杠在这里当分隔符用。
  assert.equal(expandHomeData('~\\prompts', HOME, 'posix'), resolve(HOME, 'prompts'))
  assert.equal(expandHomeData('prompts', HOME, 'posix'), undefined)
  assert.equal(expandHomeData('./prompts', HOME, 'posix'), undefined)
  assert.equal(expandHomeData('~other/prompts', HOME, 'posix'), undefined)
  assert.equal(expandHomeData('~C:prompts', HOME, 'posix'), undefined)
  assert.equal(expandHomeData('', HOME, 'posix'), undefined)
  // 盘符与网络路径在 posix 上是相对路径。
  assert.equal(expandHomeData('C:\\prompts', HOME, 'posix'), undefined)
  assert.equal(expandHomeData('C:/prompts', HOME, 'posix'), undefined)
  assert.equal(expandHomeData('\\\\server\\share\\prompts', HOME, 'posix'), undefined)
})

test('win32：接受 ~\\、盘符绝对路径（正反斜杠与混合）与网络路径，拒绝盘符相对路径', () => {
  assert.equal(expandHomeData('~', WIN_HOME, 'win32'), WIN_HOME)
  assert.equal(expandHomeData('~/', WIN_HOME, 'win32'), WIN_HOME)
  assert.equal(expandHomeData('~/prompts', WIN_HOME, 'win32'), 'C:\\Users\\me\\prompts')
  assert.equal(expandHomeData('~\\prompts', WIN_HOME, 'win32'), 'C:\\Users\\me\\prompts')
  // ~ 后面多写的分隔符会被去掉，不会跳到盘符根。
  assert.equal(expandHomeData('~\\\\prompts', WIN_HOME, 'win32'), 'C:\\Users\\me\\prompts')
  assert.equal(expandHomeData('~\\/prompts', WIN_HOME, 'win32'), 'C:\\Users\\me\\prompts')
  assert.equal(expandHomeData('C:\\prompts', WIN_HOME, 'win32'), 'C:\\prompts')
  assert.equal(expandHomeData('C:/prompts/', WIN_HOME, 'win32'), 'C:\\prompts')
  assert.equal(expandHomeData('C:\\a/b', WIN_HOME, 'win32'), 'C:\\a\\b')
  assert.equal(expandHomeData('c:\\a\\b', WIN_HOME, 'win32'), 'c:\\a\\b')
  assert.equal(
    expandHomeData('\\\\server\\share\\prompts', WIN_HOME, 'win32'),
    '\\\\server\\share\\prompts',
  )
  assert.equal(
    expandHomeData('//server/share/prompts', WIN_HOME, 'win32'),
    '\\\\server\\share\\prompts',
  )
  assert.equal(expandHomeData('\\prompts', WIN_HOME, 'win32'), '\\prompts')
  assert.equal(expandHomeData('C:prompts', WIN_HOME, 'win32'), undefined)
  assert.equal(expandHomeData('C:', WIN_HOME, 'win32'), undefined)
  // ~ 后面的部分必须相对主目录：带盘符的写法不是。
  assert.equal(expandHomeData('~/C:prompts', WIN_HOME, 'win32'), undefined)
  assert.equal(expandHomeData('~/C:\\prompts', WIN_HOME, 'win32'), undefined)
  assert.equal(expandHomeData('~\\a:b', WIN_HOME, 'win32'), undefined)
  assert.equal(expandHomeData('~/a:b', WIN_HOME, 'win32'), undefined)
  assert.equal(expandHomeData('prompts', WIN_HOME, 'win32'), undefined)
  assert.equal(expandHomeData('~other/prompts', WIN_HOME, 'win32'), undefined)
  assert.equal(expandHomeData('', WIN_HOME, 'win32'), undefined)
})

test('主目录不是绝对路径时不展开 ~，含 ~ 的目录被拒绝', () => {
  for (const platform of ['posix', 'win32']) {
    assert.equal(expandHomeData('~', 'relative-home', platform), undefined)
    assert.equal(expandHomeData('~/prompts', '', platform), undefined)
  }
  assert.equal(expandHomeData('/srv/prompts', 'relative-home', 'posix'), '/srv/prompts')
  const checked = checkSettings(
    { homeData: '~/prompts', autoRefresh: true },
    'relative-home',
    'posix',
  )
  assert.equal(checked.ok, false)
  assert.equal(checked.message, messages.homeDataNotAbsolute)
})

test('不合法的设置被拒绝，并给出对应说明（两平台共用的规则）', () => {
  const invalid = [
    ['目录为空', { homeData: '   ' }, messages.homeDataEmpty],
    ['目录含 NUL', { homeData: '/tmp/a\u0000b' }, messages.homeDataNul],
    ['目录含换行', { homeData: '/tmp/a\nb' }, messages.homeDataLineBreak],
    ['目录含回车', { homeData: '/tmp/a\rb' }, messages.homeDataLineBreak],
    ['目录是相对路径', { homeData: 'prompts' }, messages.homeDataNotAbsolute],
    ['目录含 .. 段', { homeData: '/tmp/a/../b' }, messages.homeDataDotDot],
    ['目录以 .. 结尾', { homeData: '/tmp/a/..' }, messages.homeDataDotDot],
    ['~ 展开后含 .. 段', { homeData: '~/../b' }, messages.homeDataDotDot],
    ['目录就是 ..', { homeData: '..' }, messages.homeDataDotDot],
    ['目录过长', { homeData: `/${'x'.repeat(4096)}` }, messages.homeDataLong(4096)],
  ]
  for (const platform of ['posix', 'win32']) {
    for (const [label, patch, message] of invalid) {
      const checked = checkSettings({ ...base, ...patch }, HOME, platform)
      assert.equal(checked.ok, false, `${platform} ${label}`)
      assert.equal(checked.message, message, `${platform} ${label}`)
    }
  }
})

test('win32：拒绝非法字符、盘符以外的冒号、以 . 或空格结尾的段与过长的路径', () => {
  const invalid = [
    ['尖括号', 'C:\\a<b', messages.homeDataWindowsChar],
    ['大于号', '~/a>b', messages.homeDataWindowsChar],
    ['竖线', '~/a|b', messages.homeDataWindowsChar],
    ['问号', '~/a?b', messages.homeDataWindowsChar],
    ['星号', '~/a*b', messages.homeDataWindowsChar],
    ['双引号', '~/a"b', messages.homeDataWindowsChar],
    ['网络路径里的非法字符', '\\\\server\\sha<re\\p', messages.homeDataWindowsChar],
    ['盘符以外的冒号', 'C:\\a:b', messages.homeDataWindowsColon],
    ['~ 展开后的冒号', '~/a:b', messages.homeDataWindowsColon],
    ['第二个盘符', 'C:\\C:\\x', messages.homeDataWindowsColon],
    ['共享名里的冒号', '\\\\server\\share:x\\p', messages.homeDataWindowsColon],
    ['盘符相对路径', 'C:prompts', messages.homeDataNotAbsolute],
    ['只有盘符', 'C:', messages.homeDataNotAbsolute],
    // ~ 后面的部分必须相对主目录：带盘符的写法不是，按冒号规则拒绝。
    ['~ 后面的盘符相对路径', '~/C:prompts', messages.homeDataWindowsColon],
    ['~ 后面的盘符绝对路径', '~/C:\\prompts', messages.homeDataWindowsColon],
    ['~\\ 后面的盘符', '~\\a:b', messages.homeDataWindowsColon],
    ['段以 . 结尾', 'C:\\a.\\b', messages.homeDataWindowsTail],
    ['段以空格结尾', 'C:\\a \\b', messages.homeDataWindowsTail],
    ['最后一段以 . 结尾', '~/a.', messages.homeDataWindowsTail],
    ['最后一段以空格结尾', '~/a /b', messages.homeDataWindowsTail],
    ['结尾分隔符前以 . 结尾', 'C:\\a.\\', messages.homeDataWindowsTail],
    // 解析后的目录 205 个字符：加上分隔符与最长文件名 260，超过 259。
    ['目录过长', `C:\\${'x'.repeat(202)}`, messages.homeDataWindowsLong],
    ['~ 展开后过长', `~/${'x'.repeat(200)}`, messages.homeDataWindowsLong],
    // 同一段里几种问题都有时，按 Tool 的顺序先报冒号、再报非法字符、最后报结尾。
    ['先报冒号', 'C:\\a:<b.', messages.homeDataWindowsColon],
    ['再报非法字符', 'C:\\a<b.', messages.homeDataWindowsChar],
  ]
  for (const [label, homeData, message] of invalid) {
    const checked = checkSettings({ homeData, autoRefresh: true }, WIN_HOME, 'win32')
    assert.equal(checked.ok, false, label)
    assert.equal(checked.message, message, label)
  }
})

test('win32：合法写法原样通过，长度边界按解析后的目录算', () => {
  const accepted = [
    '~',
    '~/prompts',
    '~\\prompts',
    'C:\\',
    'C:\\Users\\me\\prompts',
    'C:/data/me/prompts',
    'C:\\Users/me\\prompts',
    '\\\\server\\share',
    '\\\\server\\share\\prompts',
    // 段里的 . 与空格不在结尾就合法。
    'C:\\a.b\\c',
    'C:\\a b\\c',
    'C:\\Users\\me\\.config\\prompts',
    // 解析后的目录 204 个字符：加上分隔符与最长文件名正好 259。
    `C:\\${'x'.repeat(201)}`,
  ]
  for (const homeData of accepted) {
    const checked = checkSettings({ homeData, autoRefresh: false }, WIN_HOME, 'win32')
    assert.equal(checked.ok, true, homeData)
    assert.deepEqual(checked.value, { homeData, autoRefresh: false })
  }
})

test('posix：win32 专属规则不生效，同样的写法都合法', () => {
  const accepted = [
    '/tmp/a<b',
    '/tmp/a|b',
    '/tmp/a:b',
    '/tmp/a.',
    '/tmp/a /b',
    `/${'x'.repeat(300)}`,
  ]
  for (const homeData of accepted) {
    const checked = checkSettings({ homeData, autoRefresh: true }, HOME, 'posix')
    assert.equal(checked.ok, true, homeData)
  }
})

test('保存时只去首尾空白，其余原样落盘；自动刷新是布尔值', () => {
  const checked = checkSettings({ homeData: '  ~/data dir/  ', autoRefresh: false }, HOME, 'posix')
  assert.deepEqual(checked, { ok: true, value: { homeData: '~/data dir/', autoRefresh: false } })
})

test('没有设置文件时回默认值且不报问题，不创建任何文件', async () => {
  await withTempDir('settings', async (root) => {
    const settingsRoot = join(root, 'config')
    const home = join(root, 'home')
    const store = createSettingsStore({ home, settingsRoot, platform: 'posix' })
    const snapshot = await store.read(freshSignal())
    assert.deepEqual(snapshot, {
      settingsRoot,
      settingsPath: join(settingsRoot, SETTINGS_FILE),
      homeData: DEFAULT_HOME_DATA,
      autoRefresh: false,
      homeDataResolved: join(home, '.magic-prompt'),
      problem: '',
      platform: 'posix',
      homeDataCheck: missing,
    })
    assert.deepEqual(await snapshotTree(root), [])
  })
})

test('保存后落盘为 format 1 的两个字段，目录 0700、文件 0600，再读回来一致', async () => {
  await withTempDir('settings', async (root) => {
    const settingsRoot = join(root, 'config')
    const home = join(root, 'home')
    const store = createSettingsStore({ home, settingsRoot, platform: 'posix' })
    const saved = await store.write({ homeData: '~/data', autoRefresh: false })
    assert.deepEqual(saved, {
      settingsRoot,
      settingsPath: join(settingsRoot, SETTINGS_FILE),
      homeData: '~/data',
      autoRefresh: false,
      homeDataResolved: join(home, 'data'),
      problem: '',
      platform: 'posix',
      homeDataCheck: missing,
    })
    assert.deepEqual(JSON.parse(await readFile(join(settingsRoot, SETTINGS_FILE), 'utf8')), {
      format: 1,
      homeData: '~/data',
      autoRefresh: false,
    })
    assert.equal((await stat(settingsRoot)).mode & 0o777, 0o700)
    assert.equal((await stat(join(settingsRoot, SETTINGS_FILE))).mode & 0o777, 0o600)

    const reread = await store.read(freshSignal())
    assert.deepEqual(reread, saved)
    assert.equal(reread.problem, '')
  })
})

test('读不到或内容无效时回默认值并说明原因，不抛错也不改文件', async () => {
  await withTempDir('settings', async (root) => {
    const settingsRoot = join(root, 'config')
    const home = join(root, 'home')
    await mkdir(settingsRoot, { recursive: true })
    const path = join(settingsRoot, SETTINGS_FILE)
    const store = createSettingsStore({ home, settingsRoot, platform: 'posix' })
    const cases = [
      ['不是 JSON', 'not json', messages.settingsNotJson],
      ['不是对象', '[]', messages.settingsInvalid(messages.settingsShape)],
      [
        'format 不是 1',
        JSON.stringify({ format: 2, ...base }),
        messages.settingsInvalid(messages.settingsFormat),
      ],
      [
        '缺字段',
        JSON.stringify({ format: 1, homeData: '~/x' }),
        messages.settingsInvalid(messages.settingsShape),
      ],
      [
        'autoRefresh 不是布尔',
        JSON.stringify({ format: 1, homeData: '~/x', autoRefresh: 'yes' }),
        messages.settingsInvalid(messages.settingsShape),
      ],
      [
        'homeData 不合法',
        JSON.stringify({ format: 1, homeData: 'relative', autoRefresh: true }),
        messages.settingsInvalid(messages.homeDataNotAbsolute),
      ],
    ]
    for (const [label, content, problem] of cases) {
      await writeFile(path, content)
      const snapshot = await store.read(freshSignal())
      assert.equal(snapshot.problem, problem, label)
      assert.equal(snapshot.homeData, DEFAULT_HOME_DATA, label)
      assert.equal(snapshot.autoRefresh, false, label)
      assert.equal(snapshot.platform, 'posix', label)
      assert.deepEqual(snapshot.homeDataCheck, missing, label)
      assert.equal(await readFile(path, 'utf8'), content, label)
    }

    await writeFile(path, 'x'.repeat(64 * 1024 + 1))
    assert.equal((await store.read(freshSignal())).problem, messages.settingsTooLarge(64 * 1024))
    await writeFile(path, '[]')
    await chmod(path, 0o000)
    const denied = await store.read(freshSignal())
    await chmod(path, 0o600)
    assert.equal(denied.problem, messages.settingsUnreadable('EACCES'))
    assert.equal(denied.homeData, DEFAULT_HOME_DATA)
  })
})

test('读设置时文件不是普通文件或不是 UTF-8，也只回默认值并说明原因', async () => {
  await withTempDir('settings', async (root) => {
    const settingsRoot = join(root, 'config')
    const home = join(root, 'home')
    await mkdir(join(settingsRoot, SETTINGS_FILE), { recursive: true })
    const store = createSettingsStore({ home, settingsRoot, platform: 'posix' })
    assert.equal((await store.read(freshSignal())).problem, messages.settingsUnreadable('EISDIR'))

    await rm(join(settingsRoot, SETTINGS_FILE), { recursive: true, force: true })
    await writeFile(join(settingsRoot, SETTINGS_FILE), Buffer.from([0xff, 0xfe, 0x00]))
    assert.equal((await store.read(freshSignal())).problem, messages.settingsUnreadable('EILSEQ'))
  })
})

test('注入的设置目录不可用时只回默认值并说明原因，写入被拒且不落任何文件', async () => {
  await withTempDir('settings', async (root) => {
    const home = join(root, 'home')
    for (const settingsRoot of ['relative/dir', '/tmp/a\u0000b']) {
      const store = createSettingsStore({ home, settingsRoot, platform: 'posix' })
      const snapshot = await store.read(freshSignal())
      assert.equal(snapshot.settingsRoot, settingsRoot)
      assert.equal(snapshot.settingsPath, '')
      assert.equal(snapshot.problem, messages.storeRootInvalid)
      assert.equal(snapshot.homeData, DEFAULT_HOME_DATA)
      assert.equal(snapshot.homeDataResolved, join(home, '.magic-prompt'))
      assert.equal(snapshot.platform, 'posix')
      assert.deepEqual(snapshot.homeDataCheck, missing)
      await assert.rejects(
        () => store.write(base),
        (error) =>
          error instanceof SettingsWriteError && error.message === messages.storeRootInvalid,
      )
    }
  })
})

test('写入失败时抛错，已有设置文件保持不变，不留临时文件', async () => {
  await withTempDir('settings', async (root) => {
    const settingsRoot = join(root, 'config')
    const home = join(root, 'home')
    await mkdir(settingsRoot, { recursive: true })
    const path = join(settingsRoot, SETTINGS_FILE)
    const store = createSettingsStore({ home, settingsRoot, platform: 'posix' })
    await store.write(base)
    const before = await snapshotTree(root)

    await chmod(settingsRoot, 0o500)
    await assert.rejects(
      () => store.write({ homeData: '~/other', autoRefresh: false }),
      (error) =>
        error instanceof SettingsWriteError &&
        error.message === messages.settingsWriteFailed('EACCES'),
    )
    await chmod(settingsRoot, 0o700)
    assert.deepEqual(await snapshotTree(root), before)
    assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), { format: 1, ...base })

    // 设置目录本身是个文件：建目录这一步就会失败。
    const asFile = join(root, 'not-a-directory')
    await writeFile(asFile, 'keep me')
    await assert.rejects(
      () => createSettingsStore({ home, settingsRoot: asFile, platform: 'posix' }).write(base),
      (error) => error instanceof SettingsWriteError,
    )
    assert.equal(await readFile(asFile, 'utf8'), 'keep me')
  })
})

test('homeDataCheck：五种状态都只读探测，不创建也不改动任何文件', async () => {
  await withTempDir('settings', async (root) => {
    const settingsRoot = join(root, 'config')
    const home = join(root, 'home')
    await mkdir(settingsRoot, { recursive: true })
    await mkdir(home)
    const file = join(root, 'plain-file')
    await writeFile(file, 'not a directory')
    const locked = join(root, 'locked')
    await mkdir(locked)
    await chmod(locked, 0o500)

    /** 把 homeData 写进设置文件再读回来：探测的结论跟着设置走，探测前后目录里什么都不变。 */
    const check = async (homeData) => {
      const store = createSettingsStore({ home, settingsRoot, platform: 'posix' })
      await store.write({ homeData, autoRefresh: true })
      const files = await snapshotTree(root)
      const listing = await treeEntries(root)
      const result = (await store.read(freshSignal())).homeDataCheck
      assert.deepEqual(await snapshotTree(root), files, `探测不应改动任何文件：${homeData}`)
      assert.deepEqual(await treeEntries(root), listing, `探测不应创建或删除任何东西：${homeData}`)
      return result
    }

    assert.deepEqual(await check(join(root, 'ready')), {
      status: 'missing',
      message: messages.homeDataCheckMissing,
    })
    await mkdir(join(root, 'ready'))
    assert.deepEqual(await check(join(root, 'ready')), {
      status: 'ok',
      message: messages.homeDataCheckOk,
    })
    assert.deepEqual(await check(join(root, 'ready', 'new', 'deeper')), {
      status: 'missing',
      message: messages.homeDataCheckMissing,
    })
    // 路径本身是普通文件。
    assert.deepEqual(await check(file), {
      status: 'not-directory',
      message: messages.homeDataCheckNotDirectory,
    })
    // 最近的上级是普通文件：不能在这里创建。
    assert.deepEqual(await check(join(file, 'child')), {
      status: 'not-directory',
      message: messages.homeDataCheckAncestorNotDirectory(file),
    })
    // 目录存在但没有写入权限。
    assert.deepEqual(await check(locked), {
      status: 'unwritable',
      message: messages.homeDataCheckUnwritable,
    })
    // 目录不存在，最近的上级没有写入权限：无法自动创建。
    assert.deepEqual(await check(join(locked, 'child')), {
      status: 'unwritable',
      message: messages.homeDataCheckAncestorUnwritable(locked),
    })
    await chmod(locked, 0o700)
  })
})

test('homeDataCheck：探测本身出错（符号链接成环）记为 invalid 并带上错误码，同样不改任何文件', async () => {
  await withTempDir('settings', async (root) => {
    const settingsRoot = join(root, 'config')
    const home = join(root, 'home')
    await mkdir(settingsRoot, { recursive: true })
    const loop = join(root, 'loop')
    await symlink('loop', loop)
    const entriesBefore = (await readdir(root)).sort()
    const loopBefore = await lstat(loop)

    const store = createSettingsStore({ home, settingsRoot, platform: 'posix' })
    await store.write({ homeData: loop, autoRefresh: true })
    const snapshot = await store.read(freshSignal())
    assert.deepEqual(snapshot.homeDataCheck, {
      status: 'invalid',
      message: messages.homeDataCheckFailed('ELOOP'),
    })
    assert.equal(snapshot.problem, '')

    assert.deepEqual((await readdir(root)).sort(), entriesBefore)
    assert.deepEqual(await lstat(loop), loopBefore)
  })
})

test('homeDataCheck：数据目录解析不出来时记为 invalid，并沿用设置文件说明的原因', async () => {
  await withTempDir('settings', async (root) => {
    const settingsRoot = join(root, 'config')
    await mkdir(settingsRoot, { recursive: true })
    // 主目录不是绝对路径：默认的 ~/.magic-prompt 展开不了。
    const store = createSettingsStore({ home: 'relative-home', settingsRoot, platform: 'posix' })
    const snapshot = await store.read(freshSignal())
    assert.equal(snapshot.homeDataResolved, '')
    assert.deepEqual(snapshot.homeDataCheck, {
      status: 'invalid',
      message: messages.homeDataNotAbsolute,
    })
    assert.deepEqual(await snapshotTree(root), [])
  })
})

test('homeDataCheck：保存返回的结论与再读一次一致', async () => {
  await withTempDir('settings', async (root) => {
    const settingsRoot = join(root, 'config')
    const home = join(root, 'home')
    await mkdir(home)
    const store = createSettingsStore({ home, settingsRoot, platform: 'posix' })
    const saved = await store.write({ homeData: '~/data', autoRefresh: true }, freshSignal())
    assert.deepEqual(saved.homeDataCheck, missing)
    assert.deepEqual((await store.read(freshSignal())).homeDataCheck, saved.homeDataCheck)
  })
})

test('win32：设置路径与数据目录按 Windows 的分隔符拼接（本机只验证字符串，不验证真实 Windows）', async () => {
  await withTempDir('settings', async (root) => {
    const store = createSettingsStore({
      home: WIN_HOME,
      settingsRoot: 'C:\\cfg',
      platform: 'win32',
    })
    const snapshot = await store.read(freshSignal())
    assert.equal(snapshot.platform, 'win32')
    assert.equal(snapshot.settingsPath, 'C:\\cfg\\settings.json')
    assert.equal(snapshot.homeDataResolved, 'C:\\Users\\me\\.magic-prompt')
    assert.equal(snapshot.problem, '')
  })
})

test('读取或保存途中被取消时抛出取消错误', async () => {
  await withTempDir('settings', async (root) => {
    const settingsRoot = join(root, 'config')
    const home = join(root, 'home')
    const store = createSettingsStore({ home, settingsRoot, platform: 'posix' })
    await store.write(base)
    const controller = new AbortController()
    controller.abort()
    await assert.rejects(() => store.read(controller.signal), { name: 'AbortError' })
    await assert.rejects(
      () => store.write({ homeData: '~/other', autoRefresh: false }, controller.signal),
      { name: 'AbortError' },
    )
  })
})
