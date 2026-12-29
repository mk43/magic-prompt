import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { cleanupUi, loadUi, pluginRoot } from './support/ui.mjs'

/**
 * 贴输入框面板的纯逻辑（trigger-model.ts / trigger-dom.ts / trigger-copy.ts）与源码约束。
 * 不渲染组件：合同校验、筛选、几何、文案和「不导入宿主」的守卫都在这里。
 */

const model = await loadUi('trigger-model.ts')
const dom = await loadUi('trigger-dom.ts')
const { copy } = await loadUi('trigger-copy.ts')

after(async () => {
  await cleanupUi()
})

const SETTINGS = {
  settingsRoot: '/tmp/u/.config/magic-prompt',
  settingsPath: '/tmp/u/.config/magic-prompt/settings.json',
  homeData: '~/.magic-prompt',
  autoRefresh: true,
  homeDataResolved: '/tmp/u/.magic-prompt',
  problem: '',
  platform: 'posix',
  homeDataCheck: { status: 'ok', message: '数据目录可用' },
}
const row = (id, title, text, tags, copies = 0, inserts = 0) => ({
  id,
  title,
  text,
  tags,
  copies,
  inserts,
})
/**
 * 我的提示词：与另外两路同一组字段（id/title/text/tips/tags/source/url/fetchedAt/copies/inserts），
 * prompts.json 的文件格式里没有来源三字段，恒为空串。
 */
const mineRow = (id, title, text, tags, copies = 0, inserts = 0, tips = '') => ({
  id,
  title,
  text,
  tips,
  tags,
  source: '',
  url: '',
  fetchedAt: '',
  copies,
  inserts,
})
/** shared.json 的条目：和我的提示词同一套口径，同样带提示段；公共区只是只读。 */
const sharedRow = (id, title, text, tags, copies = 0, inserts = 0, tips = '') => ({
  id,
  title,
  text,
  tips,
  tags,
  source: '',
  url: '',
  fetchedAt: '',
  copies,
  inserts,
})
const MINE = {
  homeDataResolved: '/tmp/u/.magic-prompt',
  path: '/tmp/u/.magic-prompt/prompts.json',
  prompts: [
    mineRow(
      'mine-1111111111111111',
      '本地一',
      '正文一',
      ['研发'],
      3,
      0,
      '来源 https://example.com/a\n用法：先改主题',
    ),
    mineRow('mine-2222222222222222', '本地二', '正文二 {{名字}}', [], 0, 2),
  ],
  problem: '',
  statsProblem: '',
}
const PUBLIC = {
  homeDataResolved: '/tmp/u/.magic-prompt',
  shared: {
    path: '/tmp/u/.magic-prompt/shared.json',
    prompts: [
      sharedRow(
        'shared-aaaaaaaaaaaaaaaa',
        '公共一',
        '公共正文',
        ['写作'],
        1,
        0,
        '来源 https://example.com/s\n用法：直接复制',
      ),
    ],
    problem: '',
  },
  dynamic: {
    path: '/tmp/u/.magic-prompt/dynamic.json',
    updatedAt: '2026-01-01T00:00:00.000Z',
    prompts: [
      {
        ...row('dynamic-cccccccccccccccc', 'Bot 一', 'Bot 正文', ['研发'], 0, 2),
        // dynamic.json 里没存提示：工具的读取侧由来源三字段派生（见 tests/prompts.test.mjs）
        tips: '来源：订阅 A https://a.example/post/1\n抓取时间：2026-01-01T00:00:00.000Z',
        source: '订阅 A',
        url: 'https://a.example/post/1',
        fetchedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    problem: '',
  },
  refresh: {
    requestedAt: '',
    refreshedAt: '2026-01-01T00:00:00.000Z',
    lastResult: { present: true, ok: true, at: '2026-01-01T00:00:00.000Z', message: '' },
  },
  statsProblem: '',
}

const PREFIX = '工具返回的数据不符合合同：'

/** load-default-shared 的最小合法输出。 */
const LOAD_OK = {
  status: 'written',
  path: '/d/shared.json',
  existing: 0,
  total: 113,
  backup: '',
}

function expectContractError(run, what) {
  assert.throws(run, (error) => {
    assert.ok(
      error instanceof model.ContractError,
      `期望 ContractError，实际是 ${error && error.name}`,
    )
    assert.equal(error.name, 'ContractError')
    assert.equal(error.message, `${PREFIX}${what}`)
    return true
  })
}

test('合同校验：三个读取与三个写操作的正常输出按合同取字段，多余键忽略', () => {
  assert.equal(new model.ContractError('x').message, `${PREFIX}x`)
  assert.equal(new model.ContractError('x').name, 'ContractError')
  assert.ok(new model.ContractError('x') instanceof Error)

  assert.deepEqual(model.parseSettings(SETTINGS), SETTINGS)
  assert.deepEqual(model.parseMine(MINE), MINE)
  assert.deepEqual(model.parsePublic(PUBLIC), PUBLIC)
  assert.deepEqual(model.parseWrite({ id: 'a', path: 'p', total: 2 }, 'create-prompt'), {
    id: 'a',
    path: 'p',
    total: 2,
  })
  assert.deepEqual(model.parseUsage({ id: 'a', copies: 1, inserts: 2, lastUsedAt: '' }), {
    id: 'a',
    copies: 1,
    inserts: 2,
    lastUsedAt: '',
  })
  // 载入默认：三种结果都按合同取字段，多余键不进入结果
  assert.deepEqual(model.parseLoadDefault({ ...LOAD_OK, extra: 1 }), LOAD_OK)
  assert.equal('extra' in model.parseLoadDefault({ ...LOAD_OK, extra: 1 }), false)
  for (const status of ['written', 'confirm', 'overwritten']) {
    assert.equal(model.parseLoadDefault({ ...LOAD_OK, status }).status, status)
  }
  assert.equal(
    model.parseLoadDefault({ ...LOAD_OK, status: 'overwritten', backup: 'shared.json.bak-1' })
      .backup,
    'shared.json.bak-1',
  )

  // 多余键不进入结果
  const noisy = model.parseMine({
    ...MINE,
    extra: 1,
    prompts: [
      { ...MINE.prompts[0], extra: true },
      { ...MINE.prompts[1], extra: 'x' },
    ],
  })
  assert.deepEqual(noisy, MINE)
  assert.equal('extra' in noisy, false)
  assert.equal('extra' in noisy.prompts[0], false)
  assert.deepEqual(model.parseSettings({ ...SETTINGS, extra: 'x' }), SETTINGS)
  const noisyPublic = model.parsePublic({
    ...PUBLIC,
    extra: 'x',
    refresh: { ...PUBLIC.refresh, extra: 1 },
    shared: { ...PUBLIC.shared, prompts: [{ ...PUBLIC.shared.prompts[0], extra: true }] },
  })
  assert.deepEqual(noisyPublic, PUBLIC)
  assert.equal('extra' in noisyPublic.shared.prompts[0], false)
  assert.equal(noisyPublic.shared.prompts[0].tips, PUBLIC.shared.prompts[0].tips)
  assert.deepEqual(
    model.parsePublic({ ...PUBLIC, extra: 'x', refresh: { ...PUBLIC.refresh, extra: 1 } }),
    PUBLIC,
  )
  assert.deepEqual(model.parseWrite({ id: 'a', path: 'p', total: 0, extra: 1 }, 'delete-prompt'), {
    id: 'a',
    path: 'p',
    total: 0,
  })

  // 计数为 0 是合法的
  assert.deepEqual(model.parseUsage({ id: 'a', copies: 0, inserts: 0, lastUsedAt: '' }).copies, 0)
  assert.deepEqual(model.parseMine({ ...MINE, prompts: [] }).prompts, [])

  // 平台与数据目录检查：两个平台、五种状态都是合法值。
  for (const platform of ['posix', 'win32']) {
    for (const status of ['ok', 'missing', 'not-directory', 'unwritable', 'invalid']) {
      const snapshot = model.parseSettings({
        ...SETTINGS,
        platform,
        homeDataCheck: { status, message: `m-${status}` },
      })
      assert.equal(snapshot.platform, platform)
      assert.deepEqual(snapshot.homeDataCheck, { status, message: `m-${status}` })
    }
  }
  // homeDataCheck 里多余的键不进入结果。
  const noisyCheck = model.parseSettings({
    ...SETTINGS,
    homeDataCheck: { ...SETTINGS.homeDataCheck, extra: true },
  })
  assert.deepEqual(noisyCheck, SETTINGS)
  assert.equal('extra' in noisyCheck.homeDataCheck, false)
})

test('合同校验：类型不符整次失败，消息带字段路径；不做部分降级', () => {
  const row0 = MINE.prompts[0]
  const row1 = MINE.prompts[1]
  const shared0 = PUBLIC.shared.prompts[0]
  const dynamic0 = PUBLIC.dynamic.prompts[0]
  const last = PUBLIC.refresh.lastResult
  const cases = [
    [() => model.parseSettings(null), 'read-settings 不是对象'],
    [() => model.parseSettings([]), 'read-settings 不是对象'],
    [
      () => model.parseSettings({ ...SETTINGS, settingsRoot: 1 }),
      'read-settings.settingsRoot 不是字符串',
    ],
    [
      () => model.parseSettings({ ...SETTINGS, homeData: undefined }),
      'read-settings.homeData 不是字符串',
    ],
    [
      () => model.parseSettings({ ...SETTINGS, autoRefresh: 'yes' }),
      'read-settings.autoRefresh 不是布尔值',
    ],
    [() => model.parseSettings({ ...SETTINGS, problem: null }), 'read-settings.problem 不是字符串'],
    [
      () => model.parseSettings({ ...SETTINGS, platform: 'linux' }),
      'read-settings.platform 不是 win32 或 posix',
    ],
    [
      () => model.parseSettings({ ...SETTINGS, platform: undefined }),
      'read-settings.platform 不是 win32 或 posix',
    ],
    [
      () => model.parseSettings({ ...SETTINGS, homeDataCheck: undefined }),
      'read-settings.homeDataCheck 不是对象',
    ],
    [
      () => model.parseSettings({ ...SETTINGS, homeDataCheck: { status: 'weird', message: '' } }),
      'read-settings.homeDataCheck.status 不是已知的数据目录检查状态',
    ],
    [
      () => model.parseSettings({ ...SETTINGS, homeDataCheck: { status: 'ok', message: 1 } }),
      'read-settings.homeDataCheck.message 不是字符串',
    ],
    [() => model.parseMine(undefined), 'list-mine 不是对象'],
    [() => model.parseMine({ ...MINE, path: 1 }), 'list-mine.path 不是字符串'],
    [() => model.parseMine({ ...MINE, prompts: 'x' }), 'list-mine.prompts 不是数组'],
    [() => model.parseMine({ ...MINE, prompts: [row0, null] }), 'list-mine.prompts[1] 不是对象'],
    [
      () => model.parseMine({ ...MINE, prompts: [{ ...row0, title: null }] }),
      'list-mine.prompts[0].title 不是字符串',
    ],
    [
      () => model.parseMine({ ...MINE, prompts: [{ ...row0, tags: ['a', 2] }] }),
      'list-mine.prompts[0].tags[1] 不是字符串',
    ],
    [
      () => model.parseMine({ ...MINE, prompts: [{ ...row0, tags: '研发' }] }),
      'list-mine.prompts[0].tags 不是数组',
    ],
    [
      () => model.parseMine({ ...MINE, prompts: [{ ...row0, copies: 1.5 }] }),
      'list-mine.prompts[0].copies 不是非负整数',
    ],
    [
      () => model.parseMine({ ...MINE, prompts: [{ ...row0, copies: -1 }] }),
      'list-mine.prompts[0].copies 不是非负整数',
    ],
    [
      () => model.parseMine({ ...MINE, prompts: [{ ...row0, copies: '3' }] }),
      'list-mine.prompts[0].copies 不是非负整数',
    ],
    [
      () => model.parseMine({ ...MINE, prompts: [{ ...row0, copies: Number.NaN }] }),
      'list-mine.prompts[0].copies 不是非负整数',
    ],
    [
      () => model.parseMine({ ...MINE, prompts: [row0, { ...row1, inserts: 1.5 }] }),
      'list-mine.prompts[1].inserts 不是非负整数',
    ],
    [
      () => model.parseMine({ ...MINE, prompts: [{ ...row0, tips: 1 }] }),
      'list-mine.prompts[0].tips 不是字符串',
    ],
    [
      () => model.parseMine({ ...MINE, prompts: [row0, { ...row1, tips: undefined }] }),
      'list-mine.prompts[1].tips 不是字符串',
    ],
    [
      () => model.parseMine({ ...MINE, prompts: [{ ...row0, source: 1 }] }),
      'list-mine.prompts[0].source 不是字符串',
    ],
    [
      () => model.parseMine({ ...MINE, prompts: [row0, { ...row1, url: undefined }] }),
      'list-mine.prompts[1].url 不是字符串',
    ],
    [
      () => model.parseMine({ ...MINE, prompts: [{ ...row0, fetchedAt: null }] }),
      'list-mine.prompts[0].fetchedAt 不是字符串',
    ],
    [() => model.parseMine({ ...MINE, problem: undefined }), 'list-mine.problem 不是字符串'],
    [() => model.parseMine({ ...MINE, statsProblem: null }), 'list-mine.statsProblem 不是字符串'],
    [() => model.parsePublic(null), 'list-public 不是对象'],
    [() => model.parsePublic({ ...PUBLIC, shared: null }), 'list-public.shared 不是对象'],
    [
      () => model.parsePublic({ ...PUBLIC, shared: { ...PUBLIC.shared, path: 1 } }),
      'list-public.shared.path 不是字符串',
    ],
    [
      () => model.parsePublic({ ...PUBLIC, shared: { ...PUBLIC.shared, prompts: 'x' } }),
      'list-public.shared.prompts 不是数组',
    ],
    [
      () =>
        model.parsePublic({
          ...PUBLIC,
          shared: { ...PUBLIC.shared, prompts: [{ ...shared0, inserts: '0' }] },
        }),
      'list-public.shared.prompts[0].inserts 不是非负整数',
    ],
    [
      () =>
        model.parsePublic({
          ...PUBLIC,
          shared: { ...PUBLIC.shared, prompts: [{ ...shared0, tips: 1 }] },
        }),
      'list-public.shared.prompts[0].tips 不是字符串',
    ],
    [
      () =>
        model.parsePublic({
          ...PUBLIC,
          shared: { ...PUBLIC.shared, prompts: [{ ...shared0, tips: undefined }] },
        }),
      'list-public.shared.prompts[0].tips 不是字符串',
    ],
    [
      () =>
        model.parsePublic({
          ...PUBLIC,
          shared: { ...PUBLIC.shared, prompts: [{ ...shared0, source: 1 }] },
        }),
      'list-public.shared.prompts[0].source 不是字符串',
    ],
    [
      () =>
        model.parsePublic({
          ...PUBLIC,
          shared: { ...PUBLIC.shared, prompts: [{ ...shared0, url: undefined }] },
        }),
      'list-public.shared.prompts[0].url 不是字符串',
    ],
    [
      () =>
        model.parsePublic({
          ...PUBLIC,
          shared: { ...PUBLIC.shared, prompts: [{ ...shared0, fetchedAt: null }] },
        }),
      'list-public.shared.prompts[0].fetchedAt 不是字符串',
    ],
    [
      () => model.parsePublic({ ...PUBLIC, shared: { ...PUBLIC.shared, problem: 1 } }),
      'list-public.shared.problem 不是字符串',
    ],
    [() => model.parsePublic({ ...PUBLIC, dynamic: 'x' }), 'list-public.dynamic 不是对象'],
    [
      () => model.parsePublic({ ...PUBLIC, dynamic: { ...PUBLIC.dynamic, updatedAt: undefined } }),
      'list-public.dynamic.updatedAt 不是字符串',
    ],
    [
      () =>
        model.parsePublic({
          ...PUBLIC,
          dynamic: { ...PUBLIC.dynamic, prompts: [{ ...dynamic0, source: 7 }] },
        }),
      'list-public.dynamic.prompts[0].source 不是字符串',
    ],
    [
      () =>
        model.parsePublic({
          ...PUBLIC,
          dynamic: { ...PUBLIC.dynamic, prompts: [{ ...dynamic0, tips: 1 }] },
        }),
      'list-public.dynamic.prompts[0].tips 不是字符串',
    ],
    [
      () =>
        model.parsePublic({
          ...PUBLIC,
          dynamic: { ...PUBLIC.dynamic, prompts: [{ ...dynamic0, tips: undefined }] },
        }),
      'list-public.dynamic.prompts[0].tips 不是字符串',
    ],
    [
      () =>
        model.parsePublic({
          ...PUBLIC,
          dynamic: { ...PUBLIC.dynamic, prompts: [{ ...dynamic0, url: undefined }] },
        }),
      'list-public.dynamic.prompts[0].url 不是字符串',
    ],
    [
      () =>
        model.parsePublic({
          ...PUBLIC,
          dynamic: { ...PUBLIC.dynamic, prompts: [{ ...dynamic0, fetchedAt: null }] },
        }),
      'list-public.dynamic.prompts[0].fetchedAt 不是字符串',
    ],
    [
      () => model.parsePublic({ ...PUBLIC, dynamic: { ...PUBLIC.dynamic, problem: false } }),
      'list-public.dynamic.problem 不是字符串',
    ],
    [() => model.parsePublic({ ...PUBLIC, refresh: null }), 'list-public.refresh 不是对象'],
    [
      () => model.parsePublic({ ...PUBLIC, refresh: { ...PUBLIC.refresh, requestedAt: 0 } }),
      'list-public.refresh.requestedAt 不是字符串',
    ],
    [
      () => model.parsePublic({ ...PUBLIC, refresh: { ...PUBLIC.refresh, lastResult: null } }),
      'list-public.refresh.lastResult 不是对象',
    ],
    [
      () =>
        model.parsePublic({
          ...PUBLIC,
          refresh: { ...PUBLIC.refresh, lastResult: { ...last, ok: 'yes' } },
        }),
      'list-public.refresh.lastResult.ok 不是布尔值',
    ],
    [
      () => model.parsePublic({ ...PUBLIC, statsProblem: 1 }),
      'list-public.statsProblem 不是字符串',
    ],
    [() => model.parseWrite(null, 'create-prompt'), 'create-prompt 不是对象'],
    [
      () => model.parseWrite({ id: 'a', path: 'p', total: -1 }, 'create-prompt'),
      'create-prompt.total 不是非负整数',
    ],
    [
      () => model.parseWrite({ id: 'a', path: 'p' }, 'update-prompt'),
      'update-prompt.total 不是非负整数',
    ],
    [
      () => model.parseWrite({ id: 'a', total: 1 }, 'delete-prompt'),
      'delete-prompt.path 不是字符串',
    ],
    [
      () => model.parseUsage({ id: 'a', copies: 1, inserts: 1, lastUsedAt: 0 }),
      'record-event.lastUsedAt 不是字符串',
    ],
    [
      () => model.parseUsage({ id: 'a', copies: 1, inserts: -2, lastUsedAt: '' }),
      'record-event.inserts 不是非负整数',
    ],
    [() => model.parseLoadDefault(null), 'load-default-shared 不是对象'],
    [
      () => model.parseLoadDefault({ ...LOAD_OK, status: 'appended' }),
      'load-default-shared.status 不是已知的结果',
    ],
    [
      () => model.parseLoadDefault({ ...LOAD_OK, status: undefined }),
      'load-default-shared.status 不是已知的结果',
    ],
    [() => model.parseLoadDefault({ ...LOAD_OK, path: 1 }), 'load-default-shared.path 不是字符串'],
    [
      () => model.parseLoadDefault({ ...LOAD_OK, existing: -1 }),
      'load-default-shared.existing 不是非负整数',
    ],
    [
      () => model.parseLoadDefault({ ...LOAD_OK, total: 1.5 }),
      'load-default-shared.total 不是非负整数',
    ],
    [
      () => model.parseLoadDefault({ ...LOAD_OK, backup: 1 }),
      'load-default-shared.backup 不是字符串',
    ],
  ]
  for (const [run, what] of cases) expectContractError(run, what)

  // 第一条合法、第二条不合法：不返回半份数据
  let returned
  try {
    returned = model.parseMine({ ...MINE, prompts: [row0, { ...row1, copies: 1.5 }] })
  } catch (error) {
    returned = error
  }
  assert.ok(returned instanceof model.ContractError)
})

test('readHost：只认两个必填输入动作、可选的 submit 与 sessionId，方法以原对象作 this 调用，缺方法整体按不可用', () => {
  const marker = { name: 'host-actions' }
  const calls = []
  const actions = {
    marker,
    captureInsertion() {
      calls.push(['capture', this])
      return { start: 1 }
    },
    insertText(text, span) {
      calls.push(['insert', this, text, span])
      return true
    },
  }
  const bridge = model.readHost({
    sessionId: 'session-1',
    inputActions: actions,
    session: {},
    shell: {},
  })
  assert.deepEqual(Object.keys(bridge).sort(), ['inputActions', 'sessionId'])
  assert.equal(bridge.sessionId, 'session-1')
  assert.deepEqual(Object.keys(bridge.inputActions).sort(), ['captureInsertion', 'insertText'])

  const span = bridge.inputActions.captureInsertion()
  assert.deepEqual(span, { start: 1 })
  assert.equal(bridge.inputActions.insertText('正文', span), true)
  assert.equal(calls[0][1], actions, 'captureInsertion 的 this 是宿主给的对象')
  assert.equal(calls[1][1], actions, 'insertText 的 this 是宿主给的对象')
  assert.equal(calls[1][2], '正文')
  assert.equal(calls[1][3], span)

  // 宿主给了 submit 才带上（this 仍是宿主给的对象）；submit 不是函数就不带
  const hostActions = {
    marker,
    captureInsertion: () => ({ start: 0 }),
    insertText: () => true,
    submit() {
      calls.push(['submit', this])
    },
  }
  const withSubmit = model.readHost({ sessionId: 's', inputActions: hostActions })
  assert.deepEqual(Object.keys(withSubmit.inputActions).sort(), [
    'captureInsertion',
    'insertText',
    'submit',
  ])
  withSubmit.inputActions.submit()
  assert.deepEqual(calls.at(-1), ['submit', hostActions])
  for (const notFunction of [1, 'submit', null, {}, []]) {
    const bridge = model.readHost({
      sessionId: 's',
      inputActions: { ...actions, submit: notFunction },
    })
    assert.deepEqual(Object.keys(bridge.inputActions).sort(), ['captureInsertion', 'insertText'])
  }

  for (const broken of [
    { captureInsertion() {} },
    { insertText() {} },
    { captureInsertion: 1, insertText: 2 },
    null,
    'actions',
    [],
  ]) {
    assert.equal(model.readHost({ sessionId: 's', inputActions: broken }).inputActions, null)
  }
  assert.equal(model.readHost({ sessionId: 's' }).inputActions, null)
  assert.deepEqual(model.readHost(null), { inputActions: null, sessionId: '' })
  assert.deepEqual(model.readHost('host'), { inputActions: null, sessionId: '' })
  assert.deepEqual(model.readHost(undefined), { inputActions: null, sessionId: '' })
  assert.deepEqual(model.readHost([]), { inputActions: null, sessionId: '' })

  const wrongSession = model.readHost({ sessionId: 7, inputActions: actions })
  assert.equal(wrongSession.sessionId, '')
  assert.ok(wrongSession.inputActions)
})

test('insertInto：只有 insertText 明确返回 true 才算插入成功', () => {
  assert.deepEqual(model.insertInto(null, 'x'), { ok: false, reason: 'unavailable' })

  const span = { start: 2, end: 2 }
  const seen = []
  const ok = {
    captureInsertion: () => span,
    insertText: (text, received) => {
      seen.push([text, received])
      return true
    },
  }
  assert.deepEqual(model.insertInto(ok, '正文'), { ok: true })
  assert.deepEqual(seen, [['正文', span]], 'captureInsertion 的返回值原样传给 insertText')

  for (const value of [false, undefined, null, 'true', 1, {}]) {
    const outcome = model.insertInto({ captureInsertion: () => span, insertText: () => value }, 'x')
    assert.deepEqual(outcome, { ok: false, reason: 'rejected' })
  }

  const failure = new Error('boom')
  for (const actions of [
    {
      captureInsertion() {
        throw failure
      },
      insertText: () => true,
    },
    {
      captureInsertion: () => span,
      insertText() {
        throw failure
      },
    },
  ]) {
    const outcome = model.insertInto(actions, 'x')
    assert.deepEqual(outcome, { ok: false, reason: 'threw', failure })
    assert.equal(outcome.failure, failure)
  }
})

test('sendInto：键入成功才提交；快捷文字独占一行；没有提交入口或插入被拒都不提交', () => {
  assert.deepEqual(model.sendInto(null, 'x'), { ok: false, reason: 'unavailable' })
  assert.deepEqual(
    model.sendInto({ captureInsertion: () => ({ start: 0 }), insertText: () => true }, 'x'),
    { ok: false, reason: 'unavailable' },
    '宿主没有 submit 就不发送',
  )

  // 草稿为空：原样键入，然后提交一次
  const span = { start: 0, end: 0 }
  const seen = []
  let submitted = 0
  const actions = {
    captureInsertion: () => span,
    insertText: (text, received) => {
      seen.push([text, received])
      return true
    },
    submit: () => {
      submitted += 1
    },
  }
  assert.deepEqual(model.sendInto(actions, '继续'), { ok: true })
  assert.deepEqual(seen, [['继续', span]], 'captureInsertion 的返回值原样传给 insertText')
  assert.equal(submitted, 1)

  // 草稿里已有内容（span.start > 0）：快捷文字另起一行
  const busySpan = { start: 3, end: 7 }
  const busySeen = []
  const busy = {
    ...actions,
    captureInsertion: () => busySpan,
    insertText: (text, received) => {
      busySeen.push([text, received])
      return true
    },
  }
  assert.deepEqual(model.sendInto(busy, '继续'), { ok: true })
  assert.deepEqual(busySeen, [['\n继续', busySpan]])
  assert.equal(submitted, 2)

  // 草稿读得到时快捷文字独占一行：前面有内容前置换行，后面还有内容后置换行
  const drafted = []
  const withDraft = (span) => ({
    ...actions,
    captureInsertion: () => span,
    insertText: (text) => {
      drafted.push(text)
      return true
    },
  })
  const bodyFor = (span, draft) => {
    drafted.length = 0
    assert.deepEqual(model.sendInto(withDraft(span), '继续', draft), { ok: true })
    assert.equal(drafted.length, 1)
    return drafted[0]
  }
  assert.equal(bodyFor({ start: 0, end: 0 }, '请评审这段代码'), '继续\n', '插入点在开头、后面有内容：后面换行')
  assert.equal(bodyFor({ start: 7, end: 7 }, '请评审这段代码'), '\n继续', '插入点在末尾：前面换行')
  assert.equal(bodyFor({ start: 2, end: 2 }, '请评审这段代码'), '\n继续\n', '插入点在中段：前后都换行')
  assert.equal(bodyFor({ start: 0, end: 7 }, '请评审这段代码'), '继续', '全选：整段换成快捷文字')
  assert.equal(bodyFor({ start: 0, end: 0 }, ''), '继续', '草稿为空：原样键入')
  assert.equal(bodyFor({ start: 0, end: 0 }, '\n  '), '继续', '后面只有空白：不换行')
  assert.equal(bodyFor({ start: 2, end: 2 }, 'ab\ncd'), '\n继续\n', '段落之间的换行按一个字符算')
  assert.equal(bodyFor({ start: 5, end: 5 }, 'ab\ncd'), '\n继续', '多段落草稿的末尾')
  assert.equal(bodyFor({ start: 0 }, '请评审这段代码'), '继续\n', '宿主没给 end 时按插入点算')
  assert.equal(bodyFor({ start: 0, end: 0 }, null), '继续', '草稿读不到：退回只看前面')
  assert.equal(bodyFor({ start: 3, end: 3 }, null), '\n继续', '草稿读不到：前面有内容仍换行')

  // span 读不到 start：按草稿为空处理
  const blindSeen = []
  const blind = {
    captureInsertion: () => undefined,
    insertText: (text) => {
      blindSeen.push(text)
      return true
    },
    submit: () => {},
  }
  assert.deepEqual(model.sendInto(blind, '继续'), { ok: true })
  assert.deepEqual(blindSeen, ['继续'])

  // insertText 不返回 true：不提交
  let rejectedSubmits = 0
  const rejected = (value) => ({
    captureInsertion: () => span,
    insertText: () => value,
    submit: () => {
      rejectedSubmits += 1
    },
  })
  for (const value of [false, undefined, null, 'true', 1, {}]) {
    assert.deepEqual(model.sendInto(rejected(value), 'x'), { ok: false, reason: 'rejected' })
  }
  assert.equal(rejectedSubmits, 0)

  // 任何一步抛错：按「没有发送」处理
  const failure = new Error('boom')
  const throwing = (which) => ({
    captureInsertion() {
      if (which === 'capture') throw failure
      return span
    },
    insertText() {
      if (which === 'insert') throw failure
      return true
    },
    submit() {
      rejectedSubmits += 1
      if (which === 'submit') throw failure
    },
  })
  for (const which of ['capture', 'insert', 'submit']) {
    const outcome = model.sendInto(throwing(which), 'x')
    assert.deepEqual(outcome, { ok: false, reason: 'threw', failure })
    assert.equal(outcome.failure, failure)
  }
  assert.equal(rejectedSubmits, 1, '只有走到 submit 的那一次算提交过')
})

test('快捷输入：读回按合同取字段，文件不存在或读不出来时用内置条目，编辑完成时整理', () => {
  const QUICK = {
    homeDataResolved: '/tmp/u/.magic-prompt',
    path: '/tmp/u/.magic-prompt/quick.json',
    quick: [{ text: '继续' }, { text: '好的' }],
    missing: false,
    problem: '',
    extra: '多余键忽略',
  }
  assert.deepEqual(model.parseQuick(QUICK), {
    homeDataResolved: '/tmp/u/.magic-prompt',
    path: '/tmp/u/.magic-prompt/quick.json',
    quick: ['继续', '好的'],
    missing: false,
    problem: '',
  })
  assert.deepEqual(model.parseQuickWrite({ path: '/d/quick.json', total: 2, extra: 1 }), {
    path: '/d/quick.json',
    total: 2,
  })

  const cases = [
    [() => model.parseQuick(null), 'read-quick 不是对象'],
    [() => model.parseQuick([]), 'read-quick 不是对象'],
    [
      () => model.parseQuick({ ...QUICK, homeDataResolved: 1 }),
      'read-quick.homeDataResolved 不是字符串',
    ],
    [() => model.parseQuick({ ...QUICK, path: undefined }), 'read-quick.path 不是字符串'],
    [() => model.parseQuick({ ...QUICK, quick: 'x' }), 'read-quick.quick 不是数组'],
    [() => model.parseQuick({ ...QUICK, quick: [{}] }), 'read-quick.quick[0].text 不是字符串'],
    [
      () => model.parseQuick({ ...QUICK, quick: [{ text: 'a' }, 'b'] }),
      'read-quick.quick[1] 不是对象',
    ],
    [() => model.parseQuick({ ...QUICK, missing: 'no' }), 'read-quick.missing 不是布尔值'],
    [() => model.parseQuick({ ...QUICK, problem: null }), 'read-quick.problem 不是字符串'],
    [() => model.parseQuickWrite({ path: '/d', total: -1 }), 'write-quick.total 不是非负整数'],
    [() => model.parseQuickWrite({ path: 1, total: 0 }), 'write-quick.path 不是字符串'],
    [() => model.parseQuickWrite('x'), 'write-quick 不是对象'],
  ]
  for (const [run, what] of cases) expectContractError(run, what)

  // 第一条合法、第二条不合法：不返回半份数据
  assert.throws(
    () => model.parseQuick({ ...QUICK, quick: [{ text: 'a' }, { text: 2 }] }),
    model.ContractError,
  )

  assert.equal(model.QUICK_LIMIT, 12)
  assert.deepEqual([...model.DEFAULT_QUICK], ['继续', '好的', '确认', '下一步'])

  // 文件里有就用文件里的（返回副本）；还没读到、文件不存在、读不出来时用内置条目（也是副本）
  assert.deepEqual(model.quickEntries(model.parseQuick(QUICK)), ['继续', '好的'])
  assert.deepEqual(model.quickEntries(model.parseQuick({ ...QUICK, quick: [] })), [])
  for (const snapshot of [
    null,
    { ...QUICK, missing: true, quick: [] },
    { ...QUICK, problem: 'quick.json 读不出来' },
  ]) {
    const entries = model.quickEntries(snapshot)
    assert.deepEqual(entries, ['继续', '好的', '确认', '下一步'])
    assert.notEqual(entries, model.DEFAULT_QUICK, '不把常量本身交出去')
    entries[0] = '改了'
    assert.deepEqual(model.quickEntries(snapshot), ['继续', '好的', '确认', '下一步'])
  }

  // 整理：统一换行、去首尾空白、去掉空的、去重、截到上限，并报被去掉的条数
  assert.deepEqual(model.normalizeQuickTexts([]), { texts: [], dropped: 0 })
  assert.deepEqual(model.normalizeQuickTexts(['继续']), { texts: ['继续'], dropped: 0 })
  assert.deepEqual(model.normalizeQuickTexts([' 继续 ', '', '好的', '继续', '  ']), {
    texts: ['继续', '好的'],
    dropped: 3,
  })
  assert.deepEqual(model.normalizeQuickTexts(['a\r\nb', 'c\rd']), {
    texts: ['a\nb', 'c\nd'],
    dropped: 0,
  })
  const many = Array.from({ length: 15 }, (_, index) => `条目 ${index}`)
  assert.deepEqual(model.normalizeQuickTexts(many), {
    texts: many.slice(0, 12),
    dropped: 3,
  })
  assert.notEqual(model.normalizeQuickTexts(many).texts, many.slice(0, 12), '返回新数组')
})

test('变量：{{名字}} 去重、去首尾空白、按出现顺序；只在编辑器里提示，插入时原样保留', () => {
  assert.deepEqual(model.variablesOf(''), [])
  assert.deepEqual(model.variablesOf('没有变量'), [])
  assert.deepEqual(model.variablesOf('{{名字}}'), ['名字'])
  assert.deepEqual(model.variablesOf('{{ 名字 }}'), ['名字'])
  assert.deepEqual(model.variablesOf('{{名字}} 和 {{ 名字 }}，还有 {{城市}}'), ['名字', '城市'])
  assert.deepEqual(model.variablesOf('{{a}} {{b}} {{a}}'), ['a', 'b'])
  assert.deepEqual(model.variablesOf('{{  }}'), [], '只有空白的名字不算变量')
  assert.deepEqual(model.variablesOf('{{}}'), [])
  assert.deepEqual(model.variablesOf('{{名字}'), [], '缺右括号不算')
  assert.deepEqual(model.variablesOf('{{a{b}}'), ['a{b'])
  assert.equal(
    Object.keys(model).filter((name) => /fill|preview/i.test(name)).length,
    0,
    '面板这一侧不再有填空与预览',
  )

  // 正则不跨调用泄漏 lastIndex
  for (let round = 0; round < 3; round += 1) {
    assert.deepEqual(model.variablesOf('{{a}} {{b}}'), ['a', 'b'])
  }
})

test('formatTime：空值是「从未」，非法时间原样返回，今天只显示时分，往日带月日', () => {
  assert.equal(model.formatTime(''), copy.never)
  assert.equal(model.formatTime('not a date'), 'not a date')
  assert.equal(model.formatTime('昨天'), '昨天')

  const now = new Date(2026, 11, 13, 9, 5)
  assert.equal(model.formatTime('2026-12-13T08:07:00', now), '08:07')
  assert.equal(model.formatTime('2026-12-13T23:59:59', now), '23:59')
  assert.equal(model.formatTime('2026-12-12T23:59:59', now), '12-12 23:59')
  assert.equal(model.formatTime('2025-01-02T03:04:05', now), '01-02 03:04')
  // 用本地时间构造再转 ISO，结果不依赖运行机器的时区
  assert.equal(model.formatTime(new Date(2026, 11, 13, 8, 7).toISOString(), now), '08:07')
  assert.equal(model.formatTime(new Date(2026, 11, 12, 8, 7).toISOString(), now), '12-12 08:07')
})

test('fileName：卡片上只显示文件名，分隔符按平台', () => {
  assert.equal(model.fileName('/tmp/u/.magic-prompt/prompts.json', 'x'), 'prompts.json')
  assert.equal(model.fileName('prompts.json', 'x'), 'prompts.json')
  assert.equal(model.fileName('/tmp/u/prompts.json/', 'x'), 'prompts.json')
  assert.equal(model.fileName('', 'prompts.json'), 'prompts.json')
  assert.equal(model.fileName('/', 'prompts.json'), 'prompts.json')
  // 迁移失败时读到的是旧文件名：同样只显示最后一段。
  assert.equal(model.fileName('/tmp/u/.magic-prompt/prompts.md', 'x'), 'prompts.md')
  // posix 上反斜杠是文件名的一部分；win32 上两种分隔符都切段。
  assert.equal(
    model.fileName('C:\\Users\\u\\prompts.json', 'x', 'posix'),
    'C:\\Users\\u\\prompts.json',
  )
  assert.equal(model.fileName('C:\\Users\\u\\prompts.json', 'x', 'win32'), 'prompts.json')
  assert.equal(model.fileName('C:/data/u/prompts.json', 'x', 'win32'), 'prompts.json')
  assert.equal(model.fileName('\\\\server\\share\\prompts.json', 'x', 'win32'), 'prompts.json')
  assert.equal(model.fileName('C:\\Users\\u\\', 'x', 'win32'), 'u')
})

test('卡片：我的可编辑、公共只读，来源文案区分 shared 与 dynamic', () => {
  assert.deepEqual(model.mineCards(null), [])
  assert.deepEqual(model.publicCards(null), [])
  assert.deepEqual(model.cardsOf('settings', MINE, PUBLIC), [])

  const mine = model.mineCards(MINE)
  assert.deepEqual(mine, [
    {
      id: 'mine-1111111111111111',
      title: '本地一',
      text: '正文一',
      tips: '来源 https://example.com/a\n用法：先改主题',
      tags: ['研发'],
      origin: 'prompts.json',
      originTitle: MINE.path,
      editable: true,
      locked: false,
    },
    {
      id: 'mine-2222222222222222',
      title: '本地二',
      text: '正文二 {{名字}}',
      tips: '',
      tags: [],
      origin: 'prompts.json',
      originTitle: MINE.path,
      editable: true,
      locked: false,
    },
  ])
  const pub = model.publicCards(PUBLIC)
  assert.deepEqual(
    pub.map((card) => [card.id, card.origin, card.originTitle, card.editable, card.locked]),
    [
      ['shared-aaaaaaaaaaaaaaaa', 'shared.json · 只读', PUBLIC.shared.path, false, true],
      ['dynamic-cccccccccccccccc', '动态 · 订阅 A', PUBLIC.dynamic.path, false, false],
    ],
  )
  assert.deepEqual(
    pub.map((card) => card.tips),
    [
      '来源 https://example.com/s\n用法：直接复制',
      '来源：订阅 A https://a.example/post/1\n抓取时间：2026-01-01T00:00:00.000Z',
    ],
    '三路卡片都带提示段：shared.json 存的值与 dynamic.json 读取侧派生的值',
  )
  assert.deepEqual(
    pub.map((card) => card.text),
    ['公共正文', 'Bot 正文'],
    '提示段不进正文',
  )
  assert.deepEqual(model.cardsOf('mine', MINE, PUBLIC), mine)
  assert.deepEqual(model.cardsOf('public', MINE, PUBLIC), pub)

  const noSource = model.publicCards({
    ...PUBLIC,
    dynamic: { ...PUBLIC.dynamic, prompts: [{ ...PUBLIC.dynamic.prompts[0], source: '' }] },
  })
  assert.equal(noSource[1].origin, '动态')

  const noPath = model.publicCards({
    ...PUBLIC,
    shared: { ...PUBLIC.shared, path: '' },
    dynamic: { ...PUBLIC.dynamic, path: '' },
  })
  assert.deepEqual(
    noPath.map((card) => [card.origin, card.originTitle]),
    [
      ['shared.json · 只读', 'shared.json'],
      ['动态 · 订阅 A', 'dynamic.json'],
    ],
  )
  assert.deepEqual(
    model.mineCards({ ...MINE, path: '' }).map((card) => card.originTitle),
    ['prompts.json', 'prompts.json'],
  )

  // win32：路径用反斜杠，来源仍只显示文件名，完整路径留在 title 里。
  const windowsMinePath = 'C:\\Users\\u\\.magic-prompt\\prompts.json'
  const windowsSharedPath = 'C:\\Users\\u\\.magic-prompt\\shared.json'
  const windowsDynamicPath = 'C:\\Users\\u\\.magic-prompt\\dynamic.json'
  assert.deepEqual(
    model
      .mineCards({ ...MINE, path: windowsMinePath }, 'win32')
      .map((card) => [card.origin, card.originTitle]),
    [
      ['prompts.json', windowsMinePath],
      ['prompts.json', windowsMinePath],
    ],
  )
  assert.deepEqual(
    model
      .publicCards(
        {
          ...PUBLIC,
          shared: { ...PUBLIC.shared, path: windowsSharedPath },
          dynamic: { ...PUBLIC.dynamic, path: windowsDynamicPath },
        },
        'win32',
      )
      .map((card) => [card.origin, card.originTitle]),
    [
      ['shared.json · 只读', windowsSharedPath],
      ['动态 · 订阅 A', windowsDynamicPath],
    ],
  )
  assert.deepEqual(model.cardsOf('mine', MINE, PUBLIC, 'win32'), model.mineCards(MINE, 'win32'))
  assert.deepEqual(
    model.cardsOf('public', MINE, PUBLIC, 'win32'),
    model.publicCards(PUBLIC, 'win32'),
  )
})

test('添加到我的：公共卡片与「我的」里同标题同正文的条目算已添加；可编辑卡片不算', () => {
  const pub = model.publicCards(PUBLIC)
  assert.deepEqual(model.addedCardIds(pub, null), new Set())
  assert.deepEqual(model.addedCardIds(pub, { ...MINE, prompts: [] }), new Set())

  // 标题与正文都相同才算
  const same = model.addedCardIds(pub, {
    ...MINE,
    prompts: [
      mineRow('mine-9999999999999999', '公共一', '公共正文', []),
      mineRow('mine-8888888888888888', 'Bot 一', '别的正文', []),
    ],
  })
  assert.deepEqual([...same], ['shared-aaaaaaaaaaaaaaaa'])

  // 写入工具会统一换行并去掉首尾空白：比较前同样规范化
  const spaced = model.addedCardIds(pub, {
    ...MINE,
    prompts: [mineRow('mine-7777777777777777', ' Bot 一 ', 'Bot 正文\r\n', [])],
  })
  assert.deepEqual([...spaced], ['dynamic-cccccccccccccccc'])

  // 只同标题、或只同正文都不算
  const other = model.addedCardIds(pub, {
    ...MINE,
    prompts: [
      mineRow('mine-6666666666666666', '公共一', '公共正文二', []),
      mineRow('mine-5555555555555555', '公共二', '公共正文', []),
    ],
  })
  assert.deepEqual(other, new Set())

  // 「我的」自己的卡片永远不算
  assert.deepEqual(model.addedCardIds(model.mineCards(MINE), MINE), new Set())
})

test('搜索与筛选：标题 / 正文 / 任一标签整串包含；标签单选与搜索词同时生效', () => {
  const cards = model.mineCards(MINE)
  assert.equal(model.searchNeedle('  正文  '), '正文')
  assert.equal(model.searchNeedle('ABC'), 'abc')
  assert.equal(model.searchNeedle('   '), '')

  const item = { title: 'ABC', text: 'DEF', tags: ['GHI'] }
  assert.equal(model.matchesQuery(item, ''), true)
  assert.equal(model.matchesQuery(item, 'abc'), true, '不区分大小写')
  assert.equal(model.matchesQuery(item, 'ef'), true)
  assert.equal(model.matchesQuery(item, 'gh'), true)
  assert.equal(model.matchesQuery(item, 'ad'), false, '整串包含，不跨字段拼')
  assert.equal(model.matchesQuery(item, 'cde'), false)

  assert.deepEqual(model.filterCards(cards, '', ''), cards)
  assert.deepEqual(
    model.filterCards(cards, '研发', '').map((card) => card.id),
    ['mine-1111111111111111'],
  )
  assert.deepEqual(
    model.filterCards(cards, '', '正文二').map((card) => card.id),
    ['mine-2222222222222222'],
  )
  assert.deepEqual(model.filterCards(cards, '研发', '正文二'), [])
  assert.deepEqual(model.filterCards(cards, '没有这个', ''), [])
  assert.deepEqual(model.filterCards(cards, '', 'example.com'), [], '提示段不参与搜索')
  assert.equal(cards.length, 2, '筛选不改原数组')
})

test('标签计数：按出现次数降序，同次数按中文拼音排序', () => {
  const card = (id, tags) => ({
    id,
    title: '',
    text: '',
    tags,
    origin: '',
    originTitle: '',
    editable: false,
  })
  assert.deepEqual(model.tagCounts([]), [])
  assert.deepEqual(
    model.tagCounts([
      card('1', ['研发', '写作']),
      card('2', ['研发']),
      card('3', ['写作', '灵感']),
    ]),
    [
      { name: '写作', count: 2 },
      { name: '研发', count: 2 },
      { name: '灵感', count: 1 },
    ],
  )
  // 按出现次数算（与 #W38 companion 的 client.js:643 一致）；编辑器写入前会去重，同一张卡不会有重复标签
  assert.deepEqual(model.tagCounts([card('1', ['研发', '研发'])]), [{ name: '研发', count: 2 }])
})

test('当前项：越界收敛到末项；箭头键首尾循环', () => {
  assert.equal(model.clampIndex(0, 0), 0)
  assert.equal(model.clampIndex(5, 0), 0)
  assert.equal(model.clampIndex(0, 3), 0)
  assert.equal(model.clampIndex(2, 3), 2)
  assert.equal(model.clampIndex(7, 3), 2)

  assert.equal(model.stepIndex(0, 1, 1), 0)
  assert.equal(model.stepIndex(0, 1, -1), 0)
  assert.equal(model.stepIndex(0, 3, 1), 1)
  assert.equal(model.stepIndex(2, 3, 1), 0)
  assert.equal(model.stepIndex(0, 3, -1), 2)
  assert.equal(model.stepIndex(2, 3, -1), 1)
  assert.equal(model.stepIndex(9, 3, 1), 0, '先收敛再走')
  assert.equal(model.stepIndex(9, 3, -1), 1)
  // 网格里 ↑↓ 走一整行：step 是格数，不是方向
  assert.equal(model.stepIndex(0, 5, 2), 2)
  assert.equal(model.stepIndex(1, 5, 2), 3)
  assert.equal(model.stepIndex(4, 5, 2), 1, '越过末尾回到开头')
  assert.equal(model.stepIndex(0, 5, -2), 3, '越过开头回到末尾')
  assert.equal(model.stepIndex(0, 0, 2), 0, '空列表没有当前项')
})

test('网格列数：数计算样式里的轨道；none、空串按一列', () => {
  assert.equal(model.columnCount('367px 367px'), 2)
  assert.equal(model.columnCount('  300px   300px  300px '), 3)
  assert.equal(model.columnCount('360px'), 1)
  assert.equal(model.columnCount('none'), 1)
  assert.equal(model.columnCount(''), 1)
  assert.equal(model.columnCount('   '), 1)
})

test('编辑器草稿：预填、按字段修改、去重解析标签、不静默截断的校验', () => {
  assert.deepEqual(model.LIMITS, { title: 200, text: 8192, tips: 8192, tag: 32, tags: 8 })

  const base = model.draftFrom(model.mineCards(MINE)[0])
  assert.deepEqual(base, {
    id: 'mine-1111111111111111',
    title: '本地一',
    tags: '研发',
    text: '正文一',
    tips: '来源 https://example.com/a\n用法：先改主题',
    dirty: false,
  })
  assert.deepEqual(model.draftFrom(null), {
    id: null,
    title: '',
    tags: '',
    text: '',
    tips: '',
    dirty: false,
  })
  assert.deepEqual(model.draftFrom(model.mineCards(MINE)[1]).tags, '')
  assert.equal(model.draftFrom(model.mineCards(MINE)[1]).tips, '', '没有提示时预填空串')

  assert.deepEqual(model.draftWith(base, 'title', 'x'), { ...base, title: 'x', dirty: true })
  assert.deepEqual(model.draftWith(base, 'tags', 'y'), { ...base, tags: 'y', dirty: true })
  assert.deepEqual(model.draftWith(base, 'text', 'z'), { ...base, text: 'z', dirty: true })
  assert.deepEqual(model.draftWith(base, 'tips', 'w'), { ...base, tips: 'w', dirty: true })
  assert.deepEqual(base, model.draftFrom(model.mineCards(MINE)[0]), '原草稿不被改写')
  assert.deepEqual(
    model.draftWith(
      { id: null, title: ' ', tags: '', text: '', tips: '', dirty: true },
      'title',
      '',
    ),
    { id: null, title: '', tags: '', text: '', tips: '', dirty: false },
    '全是空白不算脏',
  )

  assert.deepEqual(model.parseTags(''), [])
  assert.deepEqual(model.parseTags('  '), [])
  assert.deepEqual(model.parseTags('研发'), ['研发'])
  assert.deepEqual(model.parseTags('研发, 写作，研发 ，'), ['研发', '写作'])
  assert.deepEqual(model.parseTags('a，b,c'), ['a', 'b', 'c'])
  assert.deepEqual(model.parseTags('x'.repeat(40)), ['x'.repeat(40)], '不截断，超限交给校验')

  const draft = (title, tags, text, tips = '') => ({
    id: null,
    title,
    tags,
    text,
    tips,
    dirty: true,
  })
  assert.deepEqual(model.checkDraft(draft('  标题  ', '研发, 写作', '正文\n')), {
    ok: true,
    title: '标题',
    text: '正文\n',
    tips: '',
    tags: ['研发', '写作'],
  })
  assert.deepEqual(
    model.checkDraft(draft('标题', '', '正文', '  提示  ')),
    {
      ok: true,
      title: '标题',
      text: '正文',
      tips: '  提示  ',
      tags: [],
    },
    '提示原样交给工具层去首尾空白',
  )
  assert.deepEqual(model.checkDraft(draft('', '', '正文')), {
    ok: false,
    problem: copy.editor.titleEmpty,
  })
  assert.deepEqual(model.checkDraft(draft('   ', '', '正文')), {
    ok: false,
    problem: copy.editor.titleEmpty,
  })
  assert.deepEqual(model.checkDraft(draft('标'.repeat(201), '', '正文')), {
    ok: false,
    problem: copy.editor.titleLong,
  })
  assert.equal(model.checkDraft(draft('标'.repeat(200), '', '正文')).ok, true)
  assert.deepEqual(model.checkDraft(draft('标题', '', '   \n ')), {
    ok: false,
    problem: copy.editor.textEmpty,
  })
  assert.deepEqual(model.checkDraft(draft('标题', '', 'x'.repeat(8193))), {
    ok: false,
    problem: copy.editor.textLong,
  })
  assert.equal(model.checkDraft(draft('标题', '', 'x'.repeat(8192))).ok, true)
  assert.deepEqual(model.checkDraft(draft('标题', '', '正文', 'x'.repeat(8193))), {
    ok: false,
    problem: copy.editor.tipsLong,
  })
  assert.equal(model.checkDraft(draft('标题', '', '正文', 'x'.repeat(8192))).ok, true)
  assert.deepEqual(model.checkDraft(draft('标题', `a,${'x'.repeat(33)}`, '正文')), {
    ok: false,
    problem: copy.editor.tagLong('x'.repeat(33)),
  })
  assert.equal(model.checkDraft(draft('标题', 'x'.repeat(32), '正文')).ok, true)
  const nine = Array.from({ length: 9 }, (_, index) => `t${index}`)
  assert.deepEqual(model.checkDraft(draft('标题', nine.join(','), '正文')), {
    ok: false,
    problem: copy.editor.tagsTooMany(9),
  })
  assert.equal(model.checkDraft(draft('标题', nine.slice(0, 8).join(','), '正文')).ok, true)
  // 判定顺序：标题先于正文，正文先于提示，提示先于标签
  assert.deepEqual(model.checkDraft(draft('', 'x'.repeat(33), '')), {
    ok: false,
    problem: copy.editor.titleEmpty,
  })
  assert.deepEqual(model.checkDraft(draft('标题', 'x'.repeat(33), '  ')), {
    ok: false,
    problem: copy.editor.textEmpty,
  })
  assert.deepEqual(model.checkDraft(draft('标题', 'x'.repeat(33), '正文', 'x'.repeat(8193))), {
    ok: false,
    problem: copy.editor.tipsLong,
  })
})

test('设置表单与未保存改动：只比较目录与开关；离开时编辑器优先', () => {
  assert.deepEqual(model.formOf(SETTINGS), { homeData: '~/.magic-prompt', autoRefresh: true })
  assert.deepEqual(model.formWith(null, { homeData: '~/x' }), {
    homeData: '~/x',
    autoRefresh: false,
  })
  assert.deepEqual(model.formWith({ homeData: 'a', autoRefresh: false }, { autoRefresh: true }), {
    homeData: 'a',
    autoRefresh: true,
  })
  assert.equal(model.settingsDirty(null, { homeData: '', autoRefresh: false }), false)
  assert.equal(model.settingsDirty(SETTINGS, null), false)
  assert.equal(model.settingsDirty(SETTINGS, model.formOf(SETTINGS)), false)
  assert.equal(model.settingsDirty(SETTINGS, { homeData: '~/other', autoRefresh: true }), true)
  assert.equal(
    model.settingsDirty(SETTINGS, { homeData: '~/.magic-prompt', autoRefresh: false }),
    true,
  )
  assert.equal(
    model.settingsDirty(SETTINGS, { homeData: ' ~/.magic-prompt ', autoRefresh: true }),
    true,
    '不做 trim 比较',
  )

  assert.equal(model.leaveProblem('close', false, false), '')
  assert.equal(model.leaveProblem('close', true, false), copy.guard.close)
  assert.equal(model.leaveProblem('close', false, true), copy.guard.close)
  assert.equal(model.leaveProblem('close', true, true), copy.guard.close)
  assert.equal(model.leaveProblem('tab', false, false), '')
  assert.equal(model.leaveProblem('tab', true, false), copy.guard.editor)
  assert.equal(model.leaveProblem('tab', false, true), copy.guard.settings)
  assert.equal(model.leaveProblem('tab', true, true), copy.guard.editor, '编辑器优先')
  assert.equal(model.leaveProblem('new', false, false), '')
  assert.equal(model.leaveProblem('new', true, false), copy.guard.editor)
  assert.equal(model.leaveProblem('new', false, true), '', '新建不拦设置里的未保存改动')
  assert.equal(model.leaveProblem('new', true, true), copy.guard.editor)
  assert.equal(model.leaveProblem('close', false, false, true), copy.guard.close)
  assert.equal(model.leaveProblem('tab', false, false, true), copy.guard.quick)
  assert.equal(model.leaveProblem('new', false, false, true), copy.guard.quick)
  assert.equal(model.leaveProblem('tab', true, false, true), copy.guard.editor, '编辑器优先')
  assert.equal(model.leaveProblem('tab', false, true, true), copy.guard.quick, '快捷优先于设置')
  assert.equal(model.leaveProblem('close', false, false, false), '')
})

test('信息条、文件表与自动刷新提示', () => {
  const base = {
    notice: null,
    tab: 'mine',
    mode: 'list',
    editorVariables: 0,
    settings: SETTINGS,
    mine: MINE,
    pub: PUBLIC,
    refreshedLabel: '01-01 08:00',
  }
  assert.deepEqual(model.infoLine(base), { tone: '', text: copy.info.mineReady(2) })
  // 编辑器视图：变量个数 + 保存快捷键；操作结果仍然优先
  assert.deepEqual(model.infoLine({ ...base, mode: 'edit' }), {
    tone: '',
    text: `${copy.editor.variablesNone} · ${copy.editor.saveHint}`,
  })
  assert.deepEqual(model.infoLine({ ...base, mode: 'edit', editorVariables: 2 }), {
    tone: '',
    text: `${copy.editor.variablesFound(2)} · ${copy.editor.saveHint}`,
  })
  assert.deepEqual(
    model.infoLine({
      ...base,
      mode: 'edit',
      editorVariables: 2,
      notice: { tone: 'warn', text: '标题不能为空。' },
    }),
    { tone: 'warn', text: '标题不能为空。' },
  )
  assert.deepEqual(model.infoLine({ ...base, notice: { tone: 'warn', text: '提示' } }), {
    tone: 'warn',
    text: '提示',
  })
  assert.deepEqual(model.infoLine({ ...base, notice: { tone: 'good', text: '完成' } }), {
    tone: 'good',
    text: '完成',
  })
  assert.deepEqual(model.infoLine({ ...base, mine: null }), {
    tone: '',
    text: copy.info.mineLoading,
  })
  assert.deepEqual(
    model.infoLine({ ...base, mine: { ...MINE, problem: 'prompts.json 读不出来' } }),
    {
      tone: 'warn',
      text: 'prompts.json 读不出来',
    },
  )
  assert.deepEqual(model.infoLine({ ...base, tab: 'settings' }), {
    tone: '',
    text: copy.info.settingsResolved('/tmp/u/.magic-prompt'),
  })
  assert.deepEqual(model.infoLine({ ...base, tab: 'settings', settings: null }), {
    tone: '',
    text: copy.info.settingsLoading,
  })
  assert.deepEqual(
    model.infoLine({ ...base, tab: 'settings', settings: { ...SETTINGS, problem: '没有目录' } }),
    {
      tone: 'warn',
      text: '没有目录',
    },
  )
  assert.deepEqual(
    model.infoLine({ ...base, tab: 'settings', settings: { ...SETTINGS, homeDataResolved: '' } }),
    {
      tone: '',
      text: copy.info.settingsResolved(''),
    },
  )
  assert.deepEqual(model.infoLine({ ...base, tab: 'public' }), {
    tone: '',
    text: copy.info.publicReady(1, 1, '01-01 08:00'),
  })
  assert.deepEqual(model.infoLine({ ...base, tab: 'public', pub: null }), {
    tone: '',
    text: copy.info.publicLoading,
  })
  for (const [patch, problem] of [
    [{ shared: { ...PUBLIC.shared, problem: 'shared.json 读不出来' } }, 'shared.json 读不出来'],
    [{ dynamic: { ...PUBLIC.dynamic, problem: 'dynamic.json 坏了' } }, 'dynamic.json 坏了'],
    [{ statsProblem: '统计文件坏了' }, '统计文件坏了'],
  ]) {
    assert.deepEqual(model.infoLine({ ...base, tab: 'public', pub: { ...PUBLIC, ...patch } }), {
      tone: 'warn',
      text: problem,
    })
  }

  assert.equal(model.refreshRequested(null), false)
  assert.equal(model.refreshRequested(PUBLIC), false)
  assert.equal(
    model.refreshRequested({
      ...PUBLIC,
      refresh: { ...PUBLIC.refresh, requestedAt: '2026-01-03T00:00:00.000Z' },
    }),
    true,
  )

  // 写待办的返回值只取 requestedAt：缺字段、类型不对、根本不是对象都当没有时间，不抛错
  const requestedAt = '2026-01-03T00:00:00.000Z'
  assert.equal(model.requestedAtOf({ ...PUBLIC.refresh, requestedAt }), requestedAt)
  assert.equal(model.requestedAtOf({ requestedAt }), requestedAt, '只带时间字段也算')
  assert.equal(
    model.requestedAtOf({ ...PUBLIC.refresh, requestedAt, extra: 1 }),
    requestedAt,
    '多余键不影响',
  )
  assert.equal(model.requestedAtOf(PUBLIC.refresh), '')
  assert.equal(model.requestedAtOf({ ...PUBLIC.refresh, requestedAt: '' }), '')
  assert.equal(model.requestedAtOf({ ...PUBLIC.refresh, requestedAt: 0 }), '')
  assert.equal(model.requestedAtOf({ ...PUBLIC.refresh, requestedAt: null }), '')
  assert.equal(model.requestedAtOf({ ...PUBLIC.refresh, requestedAt: new Date(requestedAt) }), '')
  assert.equal(model.requestedAtOf({}), '')
  assert.equal(model.requestedAtOf(null), '')
  assert.equal(model.requestedAtOf(undefined), '')
  assert.equal(model.requestedAtOf([]), '')
  assert.equal(model.requestedAtOf(requestedAt), '')
  assert.equal(model.refreshLabel(null), copy.never)
  const pub = {
    ...PUBLIC,
    refresh: { ...PUBLIC.refresh, refreshedAt: new Date(2026, 0, 1, 8, 0).toISOString() },
  }
  assert.equal(model.refreshLabel(pub, new Date(2026, 0, 2, 12, 0)), '01-01 08:00')
  const today = {
    ...PUBLIC,
    refresh: { ...PUBLIC.refresh, refreshedAt: new Date(2026, 0, 2, 8, 0).toISOString() },
  }
  assert.equal(model.refreshLabel(today, new Date(2026, 0, 2, 12, 0)), '08:00')

  assert.deepEqual(model.fileRows(MINE, PUBLIC, '01-01 08:00'), [
    {
      name: 'prompts.json',
      who: copy.settings.whoMine,
      desc: copy.settings.fileMine,
      status: '2 条',
      failed: false,
      title: MINE.path,
    },
    {
      name: 'shared.json',
      who: copy.settings.whoShared,
      desc: copy.settings.fileShared,
      status: '1 条',
      failed: false,
      title: PUBLIC.shared.path,
    },
    {
      name: 'dynamic.json',
      who: copy.settings.whoDynamic,
      desc: copy.settings.fileDynamic,
      status: '1 条 · 01-01 08:00',
      failed: false,
      title: PUBLIC.dynamic.path,
    },
    {
      name: 'quick.json',
      who: copy.settings.whoQuick,
      desc: copy.settings.fileQuick,
      status: copy.settings.statusLoading,
      failed: false,
      title: '',
    },
  ])
  assert.deepEqual(
    model.fileRows(null, null, copy.never).map((item) => [item.status, item.failed, item.title]),
    [
      [copy.settings.statusLoading, false, ''],
      [copy.settings.statusLoading, false, ''],
      [copy.settings.statusLoading, false, ''],
      [copy.settings.statusLoading, false, ''],
    ],
  )
  assert.deepEqual(
    model
      .fileRows(
        { ...MINE, problem: '读不出来' },
        {
          ...PUBLIC,
          shared: { ...PUBLIC.shared, problem: 'shared 坏了' },
          dynamic: { ...PUBLIC.dynamic, problem: 'dynamic 坏了' },
        },
        'x',
      )
      .map((item) => [item.status, item.failed, item.title]),
    [
      [copy.settings.statusFailed('读不出来'), true, '读不出来'],
      [copy.settings.statusFailed('shared 坏了'), true, 'shared 坏了'],
      [copy.settings.statusFailed('dynamic 坏了'), true, 'dynamic 坏了'],
      [copy.settings.statusLoading, false, ''],
    ],
  )

  // 快捷输入一行：文件存在报条数，不存在报内置条数，读不出来按失败
  const QUICK = {
    homeDataResolved: '/tmp/u/.magic-prompt',
    path: '/tmp/u/.magic-prompt/quick.json',
    quick: ['继续', '好的'],
    missing: false,
    problem: '',
  }
  const quickRow = (quick) => model.fileRows(MINE, PUBLIC, '01-01 08:00', quick)[3]
  assert.deepEqual(quickRow(QUICK), {
    name: 'quick.json',
    who: copy.settings.whoQuick,
    desc: copy.settings.fileQuick,
    status: '2 条',
    failed: false,
    title: QUICK.path,
  })
  assert.deepEqual(quickRow({ ...QUICK, missing: true, quick: [] }), {
    name: 'quick.json',
    who: copy.settings.whoQuick,
    desc: copy.settings.fileQuick,
    status: copy.settings.statusDefault(4),
    failed: false,
    title: QUICK.path,
  })
  assert.deepEqual(quickRow({ ...QUICK, problem: 'quick 坏了' }), {
    name: 'quick.json',
    who: copy.settings.whoQuick,
    desc: copy.settings.fileQuick,
    status: copy.settings.statusFailed('quick 坏了'),
    failed: true,
    title: 'quick 坏了',
  })

  assert.equal(
    model.autoRefreshTip(true, '01-01 08:00', false),
    copy.settings.autoOn + copy.settings.lastRefreshed('01-01 08:00'),
  )
  assert.equal(
    model.autoRefreshTip(false, copy.never, true),
    copy.settings.autoOff + copy.settings.lastRefreshed(copy.never) + copy.settings.pendingRequest,
  )
})

test('定位：左右与锚点对齐、贴锚点上沿向上展开；放不下时缩高，再不够贴顶', () => {
  assert.deepEqual(model.PANEL_GEOMETRY, {
    maxHeight: 470,
    gap: 10,
    edge: 8,
    minWidth: 280,
    minHeight: 180,
  })
  const tall = { width: 1280, height: 800 }
  assert.deepEqual(model.placePanel({ top: 600, left: 40, width: 800 }, tall), {
    left: 40,
    top: 120,
    width: 800,
    height: 470,
  })
  // 矮视口：按 62% 缩高
  assert.deepEqual(
    model.placePanel({ top: 600, left: 40, width: 800 }, { width: 1280, height: 400 }),
    {
      left: 40,
      top: 342,
      width: 800,
      height: 248,
    },
  )
  // 输入框上方的空间不够：缩到剩余空间
  assert.deepEqual(
    model.placePanel({ top: 200, left: 40, width: 800 }, { width: 1280, height: 300 }),
    {
      left: 40,
      top: 8,
      width: 800,
      height: 182,
    },
  )
  // 连最小高度都放不下：贴顶
  assert.deepEqual(model.placePanel({ top: 100, left: 40, width: 800 }, tall), {
    left: 40,
    top: 8,
    width: 800,
    height: 82,
  })
  // 窄输入框：不低于最小宽度
  assert.deepEqual(model.placePanel({ top: 600, left: 40, width: 200 }, tall), {
    left: 40,
    top: 120,
    width: 280,
    height: 470,
  })
  // 右侧溢出：往左收
  assert.deepEqual(model.placePanel({ top: 600, left: 1000, width: 800 }, tall), {
    left: 472,
    top: 120,
    width: 800,
    height: 470,
  })
  // 左侧出界：贴左边距
  assert.deepEqual(model.placePanel({ top: 600, left: -40, width: 800 }, tall), {
    left: 8,
    top: 120,
    width: 800,
    height: 470,
  })
})

test('悬浮详情：贴卡片侧面，顶部与卡片对齐；离下边界太近往上收', () => {
  assert.deepEqual(model.DETAIL_GEOMETRY, {
    width: 320,
    gap: 8,
    edge: 8,
    maxHeight: 360,
    minHeight: 120,
  })
  assert.deepEqual(model.DETAIL_TIMING, { show: 280, hide: 200 })
  const tall = { width: 1280, height: 800 }
  // 右边放得下：贴右边
  assert.deepEqual(model.placeDetail({ top: 200, left: 40, width: 360 }, tall), {
    left: 408,
    top: 200,
    width: 320,
    maxHeight: 360,
  })
  // 右边放不下、左边放得下：换到左边
  assert.deepEqual(model.placeDetail({ top: 200, left: 900, width: 360 }, tall), {
    left: 572,
    top: 200,
    width: 320,
    maxHeight: 360,
  })
  // 两边都放不下：贴右边距
  assert.deepEqual(model.placeDetail({ top: 200, left: 100, width: 1000 }, tall), {
    left: 952,
    top: 200,
    width: 320,
    maxHeight: 360,
  })
  // 卡片贴着窗口底部：往上收，浮层里滚动
  assert.deepEqual(model.placeDetail({ top: 700, left: 40, width: 360 }, tall), {
    left: 408,
    top: 672,
    width: 320,
    maxHeight: 120,
  })
  // 窄视口：仍然不越界
  assert.deepEqual(
    model.placeDetail({ top: 200, left: 40, width: 200 }, { width: 400, height: 800 }),
    {
      left: 72,
      top: 200,
      width: 320,
      maxHeight: 360,
    },
  )
  // 下边界是面板底边（窗口还很高）：先缩到下边界，够不着最小高度才上收
  assert.deepEqual(model.placeDetail({ top: 500, left: 40, width: 360 }, tall, 700), {
    left: 408,
    top: 500,
    width: 320,
    maxHeight: 200,
  })
  assert.deepEqual(model.placeDetail({ top: 500, left: 40, width: 360 }, tall, 560), {
    left: 408,
    top: 440,
    width: 320,
    maxHeight: 120,
  })
  // 下边界比窗口底边还低：以窗口底边为准
  assert.deepEqual(model.placeDetail({ top: 700, left: 40, width: 360 }, tall, 900), {
    left: 408,
    top: 672,
    width: 320,
    maxHeight: 120,
  })
  // 量到了卡片高度与动作组左缘、但侧面放得下：仍然贴侧面，宽窗口行为不变
  assert.deepEqual(
    model.placeDetail({ top: 200, left: 40, width: 360, height: 124, actsLeft: 300 }, tall),
    { left: 408, top: 200, width: 320, maxHeight: 360 },
  )
})

test('悬浮详情：窄窗口两侧都放不下时改到卡片下方或上方，不再盖住卡片右上角的动作按钮', () => {
  assert.equal(model.DETAIL_STACK_MIN_WIDTH, 160)
  const narrow = { width: 500, height: 800 }
  const card = { top: 225, left: 8, width: 230, height: 124 }

  // 下方放得下最小高度：贴卡片下沿向下展开
  assert.deepEqual(model.placeDetail(card, narrow), {
    left: 8,
    top: 357,
    width: 320,
    maxHeight: 360,
  })
  // 动作组左缘量得到：详情收窄到动作组左边，下一行卡片的按钮不被盖住
  assert.deepEqual(model.placeDetail({ ...card, actsLeft: 240 }, narrow), {
    left: 8,
    top: 357,
    width: 224,
    maxHeight: 360,
  })
  // 动作组左边太窄：退回全宽
  assert.deepEqual(model.placeDetail({ ...card, actsLeft: 120 }, narrow), {
    left: 8,
    top: 357,
    width: 320,
    maxHeight: 360,
  })
  // 卡片偏右：详情往左收，不出窗口
  assert.deepEqual(model.placeDetail({ ...card, left: 200, width: 100, actsLeft: 200 }, narrow), {
    left: 172,
    top: 357,
    width: 320,
    maxHeight: 360,
  })
  // 下方不够最小高度、上方够：改到卡片上方，底边贴着卡片上沿
  assert.deepEqual(model.placeDetail({ ...card, top: 700 }, narrow), {
    left: 8,
    top: 332,
    width: 320,
    maxHeight: 360,
  })
  // 下边界是面板底边：下方不够就往上
  assert.deepEqual(model.placeDetail({ ...card, top: 400, height: 100 }, narrow, 520), {
    left: 8,
    top: 32,
    width: 320,
    maxHeight: 360,
  })
  // 上下都不够最小高度：取更宽的一侧并限高；上方更宽时贴顶
  assert.deepEqual(
    model.placeDetail({ top: 130, left: 8, width: 230, height: 130 }, { width: 500, height: 300 }),
    { left: 8, top: 8, width: 320, maxHeight: 114 },
  )
  assert.deepEqual(
    model.placeDetail({ top: 130, left: 8, width: 230, height: 20 }, { width: 500, height: 280 }),
    { left: 8, top: 158, width: 320, maxHeight: 114 },
  )
  // 量不到卡片高度：退回侧面落点（与 0.2.5 同一口径）
  assert.deepEqual(model.placeDetail({ top: 225, left: 8, width: 230 }, narrow), {
    left: 172,
    top: 225,
    width: 320,
    maxHeight: 360,
  })
})

test('提示浮层：贴图标按钮下方展开，下方不够向上，都不够限高内部滚动；左右不出面板', () => {
  assert.deepEqual(model.TIPS_GEOMETRY, { width: 260, gap: 4, edge: 6 })
  const panel = { top: 0, left: 0, width: 400, height: 400 }
  const icon = (top, left) => ({ top, left, width: 26, height: 26 })

  // 下方放得下：贴着按钮下沿向下展开，不限高
  assert.deepEqual(model.placeTips(icon(100, 300), panel, 60), {
    left: 66,
    top: 130,
    width: 260,
    maxHeight: 60,
  })
  // 下方放不下、上方放得下：向上展开
  assert.deepEqual(model.placeTips(icon(330, 300), panel, 60), {
    left: 66,
    top: 266,
    width: 260,
    maxHeight: 60,
  })
  // 两边都放不下、下方更宽：向下限高，浮层内部滚动
  assert.deepEqual(model.placeTips(icon(150, 300), panel, 300), {
    left: 66,
    top: 180,
    width: 260,
    maxHeight: 214,
  })
  // 两边都放不下、上方更宽：贴面板上沿限高
  assert.deepEqual(model.placeTips(icon(250, 300), panel, 300), {
    left: 66,
    top: 6,
    width: 260,
    maxHeight: 240,
  })
  // 按钮在面板右边缘：浮层往左收，不越过右边界
  assert.deepEqual(model.placeTips(icon(100, 380), panel, 40), {
    left: 134,
    top: 130,
    width: 260,
    maxHeight: 40,
  })
  // 按钮在面板左边缘：浮层往右收，不越过左边界
  assert.deepEqual(model.placeTips(icon(100, 10), panel, 40), {
    left: 6,
    top: 130,
    width: 260,
    maxHeight: 40,
  })
  // 窄面板：宽度跟着面板收
  const narrow = { top: 0, left: 0, width: 200, height: 300 }
  assert.deepEqual(model.placeTips(icon(50, 100), narrow, 40), {
    left: 6,
    top: 80,
    width: 188,
    maxHeight: 40,
  })
  // 面板自身有偏移：落点按面板内坐标算
  const offset = { top: 50, left: 20, width: 400, height: 300 }
  assert.deepEqual(model.placeTips(icon(200, 300), offset, 60), {
    left: 66,
    top: 230,
    width: 260,
    maxHeight: 60,
  })

  // 不变量：任何位置的按钮、任何长度的提示，浮层都在面板内
  for (const frame of [panel, narrow, offset, { top: 10, left: 10, width: 320, height: 180 }]) {
    const inset = Math.min(model.TIPS_GEOMETRY.edge, frame.width / 2)
    for (let top = frame.top; top <= frame.top + frame.height - 26; top += 7) {
      for (const left of [
        frame.left,
        frame.left + frame.width / 2,
        frame.left + frame.width - 26,
      ]) {
        for (const natural of [0, 1, 40, 200, 1000]) {
          const box = model.placeTips({ top, left, width: 26, height: 26 }, frame, natural)
          const what = `panel=${JSON.stringify(frame)} anchor=${top}/${left} natural=${natural}`
          assert.ok(box.width > 0 && box.width <= model.TIPS_GEOMETRY.width, what)
          assert.ok(box.maxHeight >= 0, what)
          assert.ok(box.left >= frame.left + inset, `${what} 左边界`)
          assert.ok(box.left + box.width <= frame.left + frame.width - inset, `${what} 右边界`)
          assert.ok(box.top >= frame.top + inset, `${what} 上边界`)
          assert.ok(box.top + box.maxHeight <= frame.top + frame.height - inset, `${what} 下边界`)
        }
      }
    }
  }
})

test('失败说明：优先业务错误的 details.message，其次异常 message，都没有就是「未知错误」', () => {
  assert.equal(
    model.describeFailure({
      details: { details: { message: '内层' }, message: '外层' },
      message: '顶层',
    }),
    '内层',
  )
  assert.equal(model.describeFailure({ details: { message: '外层' }, message: '顶层' }), '外层')
  assert.equal(model.describeFailure(new Error('顶层')), '顶层')
  assert.equal(
    model.describeFailure(Object.assign(new Error('顶层'), { details: { message: '业务' } })),
    '业务',
  )
  assert.equal(model.describeFailure('字符串'), copy.failureUnknown)
  assert.equal(model.describeFailure(null), copy.failureUnknown)
  assert.equal(model.describeFailure(undefined), copy.failureUnknown)
  assert.equal(model.describeFailure({}), copy.failureUnknown)
  assert.equal(model.describeFailure({ message: '' }), copy.failureUnknown)
  assert.equal(model.describeFailure({ details: { message: '' }, message: '顶层' }), '顶层')
  assert.equal(model.describeFailure({ details: '不是对象', message: '顶层' }), '顶层')
  assert.equal(
    model.describeFailure({ details: { details: { message: 7 } }, message: '顶层' }),
    '顶层',
  )
  assert.equal(
    model.describeFailure(new model.ContractError('list-mine.prompts 不是数组')),
    `${PREFIX}list-mine.prompts 不是数组`,
  )
})

test('文案：逐字快照（#W38 实测口径），改文案只改 trigger-copy.ts', () => {
  assert.deepEqual(model.TABS, [
    { id: 'mine', label: '我的' },
    { id: 'public', label: '公共' },
    { id: 'settings', label: '设置' },
  ])
  // 函数值不能 JSON 化，这里只快照字符串，再逐个核对函数的输出
  assert.deepEqual(JSON.parse(JSON.stringify(copy)), {
    triggerLabel: 'magic',
    panelLabel: 'magic',
    closeLabel: '关闭',
    closeTip: '关闭 · Esc',
    tabMine: '我的',
    tabPublic: '公共',
    tabSettings: '设置',
    searchLabel: '搜索提示词',
    searchPlaceholder: '搜索…',
    newPrompt: '新建提示词',
    allTags: '全部',
    empty: '这里还没有提示词。',
    noMatch: '没有匹配的提示词',
    never: '从未',
    failureUnknown: '未知错误',
    files: {
      mine: 'prompts.json',
      shared: 'shared.json',
      dynamic: 'dynamic.json',
      quick: 'quick.json',
    },
    info: {
      settingsLoading: '读取设置…',
      mineLoading: '读取 prompts.json…',
      publicLoading: '读取公共提示词…',
    },
    refresh: {
      idle: '立即刷新',
      busy: '请求中…',
      requested: '已请求',
      done: '已请求刷新：Bot 下次被唤醒或定时任务到点时处理。',
      notRecorded: '刷新请求没有写进状态文件。',
    },
    origin: {},
    card: {
      copy: '复制',
      copied: '已复制',
      insert: '键入输入框',
      edit: '编辑',
      delete: '删除',
      confirmDelete: '再点一次确认删除',
      tips: '提示',
      add: '添加到我的',
      added: '已添加到我的',
    },
    guard: {
      close: '有未保存的改动：先保存或放弃，再关闭。',
      editor: '编辑器里还有没保存的内容：先保存或取消。',
      settings: '设置里有未保存的改动：先保存或放弃，再切换。',
      quick: '快捷输入还有没保存的改动：先完成或取消。',
    },
    quick: {
      label: '快捷',
      edit: '编辑快捷',
      empty: '（空）',
      placeholder: '要发送的一句话',
      up: '上移',
      down: '下移',
      remove: '删除这一条',
      add: '添加一条',
      cancel: '取消',
      done: '完成',
      sendUnavailable: '宿主没有提供提交入口，没有发送；请手动键入。',
      note: '顶部的快捷行就是预览：文字就是会发送的原文。「完成」写入数据目录的 quick.json。',
      saving: '写入中…',
    },
    clipboard: {
      unsupported: '浏览器不支持剪贴板。',
      rejected: '复制失败：浏览器拒绝了剪贴板访问。',
    },
    insert: {
      unavailable: '当前会话的输入框不可用，没有可插入的位置。',
      rejected: '草稿已变化或输入框已锁定，没有插入；请重试。',
    },
    schedule: {
      taskName: '刷新 magic-prompt 动态提示词',
      create: `请帮我建一个定时任务，刷新 magic-prompt 的动态提示词。

任务名：刷新 magic-prompt 动态提示词
频率：每天 08:00（北京时间），target 用 this_session

每次到点请按下面步骤执行：

1. 调用 magic_prompt_read_refresh_context 读取设置。
   - 记下返回里的 homeDataResolved，它是数据目录解析后的绝对路径。后面各步提到的「数据目录」都指这个值，不要写死路径。
   - 如果 homeDataCheck.status 既不是 ok 也不是 missing，说明数据目录不可用：用一句话告诉我它的 message，然后结束，不做后面的步骤。
   - 如果 autoRefresh 为 false：调用 magic_prompt_write_dynamic，省略 prompts（不要传 prompts），ok 传 true，message 写「自动刷新已关闭，跳过」，然后结束，不做后面的步骤。
2. 全网检索最近一年内新发布的、可直接复制使用的提示词，时间以运行当天往前推 12 个月为界：优先搜 Simon Willison、Ethan Mollick、Karpathy、Matt Pocock、Lauren Tan（土豆姐）的博客、X 帖和 GitHub，再搜知乎、掘金上最近一年的提示词分享。
   按你实际可用的能力选一种检索方式，优先级从高到低：
   - A 搜索工具：宿主提供网络搜索工具时，直接用它检索。
   - B 浏览器：没有搜索工具但能用浏览器（browser use）操作网页时，用浏览器打开相关站点和页面，从页面内容里收集。
   - C 抓取固定入口：两者都没有但能抓取网址时，逐个抓取这些固定入口的公开页面查看：https://simonwillison.net/ 、https://www.oneusefulthing.org/ 、https://github.com/search?q=prompts&type=repositories 、https://www.zhihu.com/search?type=content&q=提示词 、https://juejin.cn/search?query=提示词 。
   - D 没有可用的联网方式（没有以上任何一种工具），按检索失败处理，不要编造任何条目。
   - A、B、C 尝试后全部访问失败，同样按检索失败处理。
   - 只收「键入后就能直接使用」的提示词，不要观点文、教程和新闻。
   - 每条提示词必须有：可访问的原文链接、作者、发布日期；发布日期核实不到的不收，早于最近一年的也不收。
   - 正文用中文；原文是英文的翻译成中文，代码和专有名词保留原文。
   - 同一主题只收一条；已在数据目录下 shared.json 里出现过的不再收。
3. 把结果交给 magic_prompt_write_dynamic 写入：
   - 先把检索结果存成一个 JSON 文件（每条一个对象，字段同下），再照它填写工具参数；这个文件是下一步比对的基准。
   - 每条填 title、text、tags、source、url、fetchedAt；tips 可选，写一句使用方法；title、text、source 必填。
   - title 不超过 200 字符；text 不超过 8 KiB。
   - source 写作者名加平台，例如「Simon Willison 博客」；fetchedAt 用 ISO 8601 时间。
   - 检索成功但一条合格的新提示词都没有时，prompts 传空数组，message 写「本次没有新的合格提示词」，ok 不要传。
   - 检索失败时，省略 prompts（不要传 prompts），ok 传 false，message 写明失败原因和尝试过的方案。这时 dynamic.json 原有内容保持不变。
4. 核对写入结果：
   - 检索成功时，用脚本读取数据目录下的 dynamic.json，把 prompts 里的 title、text、tags、source、url 与第 3 步的 JSON 文件逐字段比对。
     - 正文是手抄进工具参数的，可能抄错；只要有一处不一致，就更正后重新整体写入，再比对一次，直到完全一致。
   - 检索失败时跳过比对。
   - 再调用 magic_prompt_read_refresh_context，确认 refreshedAt 与 lastResult：成功时 refreshedAt 是刚才的时间、lastResult.ok 为 true；失败时 lastResult.ok 为 false、lastResult.message 是刚才写的原因。
5. 结束后用一句话告诉我：这次用的是哪种检索方式（A 搜索工具 / B 浏览器 / C 抓取固定入口 / D 没有可用的联网方式）；写进了几条，来源分别是什么；如果有来源访问不了，也一并说明。

不要修改数据目录下的 shared.json、prompts.json 和 quick.json。`,
      remove: `请帮我删除名为「刷新 magic-prompt 动态提示词」的定时任务。

任务名：刷新 magic-prompt 动态提示词

删除后请用一句话告诉我结果：删掉了几个；如果没有找到同名任务，或者删除失败，也请说明原因。`,
    },
    editor: {
      titleLabel: '标题',
      tagsLabel: '标签',
      textLabel: '正文',
      tipsLabel: '提示',
      titlePlaceholder: '标题',
      tagsPlaceholder: '标签，逗号分隔，最多 8 个',
      textPlaceholder: '正文，可用 {{变量}}',
      tipsPlaceholder: '来源、用法等，可留空',
      variablesNone: '没有 {{变量}}',
      saving: '保存中…',
      save: '保存',
      cancel: '取消',
      discard: '放弃改动',
      saveHint: '⌘/Ctrl + Enter 保存',
      titleEmpty: '标题不能为空。',
      titleLong: '标题最多 200 个字符。',
      textEmpty: '正文不能为空。',
      textLong: '正文最多 8192 个字符。',
      tipsLong: '提示最多 8192 个字符。',
    },
    settings: {
      homeDataLabel: '数据目录',
      homeDataSub: '提示词文件都放在这个目录里。',
      homeDataPlaceholder: '~/.magic-prompt',
      autoRefreshLabel: '自动刷新',
      autoRefreshSub: '打开并保存后，输入框里会出现建任务的指令，发送即可。',
      taskInfo: '任务「刷新 magic-prompt 动态提示词」· 每天 08:00（北京时间）',
      autoOn: '已开启',
      autoOff: '已关闭',
      pendingRequest: ' · 有待处理的请求',
      checkOk: '可用',
      checkMissing: '目录还不存在，首次写入时自动创建',
      checkSyntaxOk: '格式正确，保存后检查目录',
      checkPending: '保存后检查目录是否可用',
      errorHomeDataControl: '输入里有不可见的控制字符，请重新填写。',
      errorHomeDataDotDot: 'HOME DATA 目录不能包含 .. 段。',
      errorHomeDataLong: 'HOME DATA 目录不能超过 4096 个字符。',
      errorHomeDataShape: 'HOME DATA 目录必须是绝对路径，或以 ~、~/ 或 ~\\ 开头。',
      errorHomeDataWindowsChar: 'HOME DATA 目录不能包含 < > " | ? * 这些字符（Windows 不允许）。',
      errorHomeDataWindowsColon:
        'HOME DATA 目录除盘符外不能包含冒号（Windows 会把它当成备用数据流）。',
      errorHomeDataWindowsTail:
        'HOME DATA 目录的每一段都不能以 . 或空格结尾（Windows 会悄悄去掉）。',
      errorHomeDataWindowsLong:
        'HOME DATA 目录解析后加上文件名超过 259 个字符（Windows 的路径上限），请换一个更短的目录。',
      scheduleQueued: '指令已放入输入框，发送后生效。',
      filesTitle: '提示词文件',
      filesSub: '文件名固定，不能单独配置。',
      filesLayers: '提示词分三层：私有、团队共享、动态抓取；快捷输入单独一个文件。',
      whoMine: '可读写',
      whoShared: '可载入',
      whoDynamic: '只读',
      whoQuick: '可读写',
      fileMine: '私有：只有你自己的提示词。在「我的」里新建、编辑和删除，不会同步给别人。',
      fileShared:
        '团队共享：大家共用的提示词，在「公共」里复制和插入。点右侧「载入默认」可以把插件自带的默认提示词放进这个文件。',
      fileDynamic:
        '动态：Bot 全网抓取回来的提示词，由 Bot 定时写入，你只能在「公共」里复制和插入。',
      fileQuick:
        '快捷输入：面板顶部那一行的条目。点文字只键入输入框，点右侧图标键入并立即发送；用那一行右侧的铅笔增删和排序。',
      statusLoading: '…',
      saving: '保存中…',
      save: '保存',
      discard: '放弃改动',
      homeDataEmpty: '数据目录不能为空。',
      saved: '已保存，提示词与快捷输入文件会立即重新读取。',
      discarded: '已放弃改动。',
      loadDefault: {
        button: '载入默认',
        confirmButton: '覆盖（先自动备份）',
        cancel: '取消',
      },
    },
  })

  assert.equal(
    copy.rereadFailed('已写入 prompts.json：「甲」。', '读不出来'),
    '已写入 prompts.json：「甲」。但重新读取失败：读不出来',
  )
  assert.equal(copy.info.settingsResolved(''), '数据目录 （未解析）')
  assert.equal(copy.filtered(3), '筛选出 3 条')
  assert.equal(copy.info.mineReady(0), 'prompts.json · 0 条')
  assert.equal(copy.info.publicReady(2, 3, '从未'), 'shared.json 2 · 动态 3 · 刷新 从未')
  assert.equal(copy.refresh.rereadFailed('读不出来'), '已请求刷新，但重新读取失败：读不出来')
  assert.equal(copy.refresh.failed('写不进去'), '请求刷新失败：写不进去')
  assert.equal(copy.refresh.requestedAt('08:00'), '已请求 · 08:00')
  assert.equal(copy.origin.sharedReadonly('shared.json'), 'shared.json · 只读')
  assert.equal(copy.origin.dynamic('订阅 A'), '动态 · 订阅 A')
  assert.equal(copy.origin.dynamic(''), '动态')
  assert.equal(copy.card.uses(0, 3), '插入 0 · 复制 3')
  assert.equal(copy.card.addDone('甲'), '已添加到 prompts.json：「甲」')
  assert.equal(copy.editor.variablesFound(2), '{{变量}} 2 个')
  assert.equal(copy.editor.tagLong('太长'), '每个标签最多 32 个字符：「太长」太长了。')
  assert.equal(copy.editor.tagsTooMany(9), '标签最多 8 个（现在 9 个）。')
  assert.equal(copy.editor.created('甲'), '已写入 prompts.json：「甲」')
  assert.equal(copy.editor.updated('甲', true), '已更新 prompts.json：「甲」（统计从 0 重计）')
  assert.equal(copy.editor.updated('甲', false), '已更新 prompts.json：「甲」')
  assert.equal(copy.editor.removed('甲'), '已从 prompts.json 删除：「甲」')
  assert.equal(copy.settings.lastRefreshed('08:00'), ' · 上次刷新 08:00')
  assert.equal(copy.settings.statusFailed('读不出来'), '读取失败：读不出来')
  assert.equal(copy.settings.statusCount(2), '2 条')
  assert.equal(copy.settings.statusCountRefreshed(1, '08:00'), '1 条 · 08:00')
  assert.equal(copy.settings.statusDefault(4), '未创建 · 默认 4 条')
  assert.equal(copy.quick.type('继续'), '键入输入框：继续')
  assert.equal(copy.quick.send('继续'), '键入并发送：继续')
  assert.equal(copy.quick.rowLabel(3), '快捷 3')
  assert.equal(copy.quick.saved(4, 0), '已写入 quick.json：4 条')
  assert.equal(copy.quick.saved(3, 2), '已写入 quick.json：3 条（去掉 2 条空的、重复的或超限的）')
  assert.equal(copy.quick.saveFailed('没有权限'), '没能写入 quick.json：没有权限')
  assert.equal(copy.quick.readFailed('没有权限'), '读取 quick.json 失败：没有权限')
  assert.equal(
    copy.quick.broken('不是 JSON'),
    'quick.json 读不了（不是 JSON），先修好或删掉它再保存；现在显示的是默认条目。',
  )
  assert.equal(
    copy.settings.scheduleFailed('输入框不可用'),
    '设置已保存，但没能把指令放进输入框：输入框不可用',
  )
  assert.equal(copy.vars, undefined, '面板不再有变量对话框文案')
})

test('文案：载入默认的三句提示（直接写入、覆盖确认、覆盖完成）逐字固定', () => {
  const load = copy.settings.loadDefault
  assert.equal(load.written(113), '已载入 113 条默认提示词。')
  assert.equal(
    load.confirm(2, 113),
    'shared.json 已有 2 条。覆盖会先自动备份为 shared.json.bak-{时间戳}，再写入插件自带的 113 条默认提示词。',
  )
  assert.equal(
    load.overwritten('shared.json.bak-20260101-000000'),
    '已覆盖，原文件备份为 shared.json.bak-20260101-000000。',
  )
  // 确认说明里没有真实的备份名：只有覆盖完成后才知道。
  assert.equal(load.confirm(0, 1).includes('shared.json.bak-{时间戳}'), true)
})

test('数据目录语法校验：空、控制字符、.. 段、长度、形状的顺序与 Tool 一致', () => {
  for (const platform of ['posix', 'win32']) {
    const check = (value) => model.checkHomeData(value, platform)
    assert.equal(check(''), copy.settings.homeDataEmpty, platform)
    assert.equal(check('   '), copy.settings.homeDataEmpty, platform)
    assert.equal(check('/srv/\u0000x'), copy.settings.errorHomeDataControl, platform)
    assert.equal(check('/srv/\nx'), copy.settings.errorHomeDataControl, platform)
    assert.equal(check('/srv/\u007fx'), copy.settings.errorHomeDataControl, platform)
    assert.equal(check('../\u0000'), copy.settings.errorHomeDataControl, '控制字符先于 .. 段')
    assert.equal(check('/srv/../x'), copy.settings.errorHomeDataDotDot, platform)
    assert.equal(check('C:\\..'), copy.settings.errorHomeDataDotDot, platform)
    assert.equal(check('/srv/..hidden'), '', platform)
    assert.equal(check(`/${'a'.repeat(4096)}`), copy.settings.errorHomeDataLong, platform)
    // 恰好 4096 个字符：共用规则放行；win32 另有长度规则，由下一个用例覆盖。
    assert.equal(
      check(`/${'a'.repeat(4095)}`),
      platform === 'posix' ? '' : copy.settings.errorHomeDataWindowsLong,
      platform,
    )
    assert.equal(check('prompts'), copy.settings.errorHomeDataShape, platform)
    assert.equal(check('C:prompts'), copy.settings.errorHomeDataShape, platform)
    assert.equal(check('~'), '', platform)
    assert.equal(check('~/'), '', platform)
    assert.equal(check('~\\'), '', platform)
    assert.equal(check('  ~/.magic-prompt  '), '', '去首尾空白后判读')
  }
})

test('数据目录语法校验：posix 只认 / 开头；win32 接受盘符与网络路径并拒绝非法字符、冒号、结尾的 . 与空格和过长的路径', () => {
  const posix = (value) => model.checkHomeData(value, 'posix')
  // 盘符、网络路径与 \ 开头在 posix 上都是相对路径。
  assert.equal(posix('C:\\prompts'), copy.settings.errorHomeDataShape)
  assert.equal(posix('C:/prompts'), copy.settings.errorHomeDataShape)
  assert.equal(posix('\\\\server\\share'), copy.settings.errorHomeDataShape)
  assert.equal(posix('\\prompts'), copy.settings.errorHomeDataShape)
  // win32 专属规则在 posix 上不生效。
  assert.equal(posix('/srv/a<b'), '')
  assert.equal(posix('/srv/a:b'), '')
  assert.equal(posix('/srv/a.'), '')
  assert.equal(posix('/srv/a /b'), '')

  const win32 = (value) => model.checkHomeData(value, 'win32')
  const accepted = [
    'C:\\prompts',
    'C:/prompts',
    'C:\\a/b',
    'C:\\a\\.\\b',
    'C:\\a.b\\c',
    'C:\\a b\\c',
    '\\\\server\\share',
    '\\\\server\\share\\prompts',
    '\\prompts',
    '~\\prompts',
    // ~ 开头的写法在界面侧不知道主目录，长度交给 Tool 在保存时判断。
    `~/${'x'.repeat(300)}`,
    // 解析后的目录 204 个字符：加上分隔符与最长文件名正好 259。
    `C:\\${'x'.repeat(201)}`,
  ]
  for (const value of accepted) assert.equal(win32(value), '', value)

  const rejected = [
    ['C:prompts', copy.settings.errorHomeDataShape],
    ['C:', copy.settings.errorHomeDataShape],
    // ~ 后面的部分必须相对主目录：带盘符的写法不是。
    ['~/C:prompts', copy.settings.errorHomeDataWindowsColon],
    ['~/C:\\prompts', copy.settings.errorHomeDataWindowsColon],
    ['~\\a:b', copy.settings.errorHomeDataWindowsColon],
    ['~/a:b', copy.settings.errorHomeDataWindowsColon],
    ['C:\\a:b', copy.settings.errorHomeDataWindowsColon],
    ['\\\\server\\share:x', copy.settings.errorHomeDataWindowsColon],
    ['C:\\a<b', copy.settings.errorHomeDataWindowsChar],
    ['~/a>b', copy.settings.errorHomeDataWindowsChar],
    ['~/a|b', copy.settings.errorHomeDataWindowsChar],
    ['~/a?b', copy.settings.errorHomeDataWindowsChar],
    ['~/a*b', copy.settings.errorHomeDataWindowsChar],
    ['~/a"b', copy.settings.errorHomeDataWindowsChar],
    ['C:\\a.\\b', copy.settings.errorHomeDataWindowsTail],
    ['C:\\a \\b', copy.settings.errorHomeDataWindowsTail],
    ['~/a.', copy.settings.errorHomeDataWindowsTail],
    ['~/a /b', copy.settings.errorHomeDataWindowsTail],
    // 解析后的目录 205 个字符：加上分隔符与最长文件名 260，超过 259。
    [`C:\\${'x'.repeat(202)}`, copy.settings.errorHomeDataWindowsLong],
    // 同一段里几种问题都有时，顺序与 Tool 一致：冒号、非法字符、结尾。
    ['C:\\a:<b.', copy.settings.errorHomeDataWindowsColon],
    ['C:\\a<b.', copy.settings.errorHomeDataWindowsChar],
  ]
  for (const [value, problem] of rejected) assert.equal(win32(value), problem, value)
})

test('数据目录校验结果行：未编辑以 Tool 的结论为准，编辑中只做语法校验', () => {
  // 还没读到设置：一句中性提示，不带图标。
  assert.deepEqual(model.pathCheck(null, '~/.magic-prompt'), {
    status: '',
    icon: 'none',
    path: '',
    text: copy.settings.checkPending,
    title: copy.settings.checkPending,
  })

  const settings = (status, message, platform = 'posix') => ({
    ...SETTINGS,
    platform,
    homeDataCheck: { status, message },
  })
  const resolved = SETTINGS.homeDataResolved

  // 未编辑、目录可用：图标 + 解析后的路径 + 「可用」。
  assert.deepEqual(model.pathCheck(settings('ok', '数据目录可用'), SETTINGS.homeData), {
    status: 'ok',
    icon: 'check',
    path: resolved,
    text: copy.settings.checkOk,
    title: `${resolved} · ${copy.settings.checkOk}`,
  })
  // 未编辑、目录还不存在：不是错误，用提示图标。
  assert.deepEqual(model.pathCheck(settings('missing', '目录不存在'), SETTINGS.homeData), {
    status: 'missing',
    icon: 'info',
    path: resolved,
    text: copy.settings.checkMissing,
    title: `${resolved} · ${copy.settings.checkMissing}`,
  })
  // 未编辑、其余三种状态：不可用，文字用 Tool 给的原因。
  for (const status of ['not-directory', 'unwritable', 'invalid']) {
    assert.deepEqual(model.pathCheck(settings(status, `原因：${status}`), SETTINGS.homeData), {
      status: 'bad',
      icon: 'cross',
      path: resolved,
      text: `原因：${status}`,
      title: `${resolved} · 原因：${status}`,
    })
  }

  // 编辑中、写法合法：只说格式正确，目录等保存后由 Tool 检查。
  assert.deepEqual(model.pathCheck(settings('ok', '数据目录可用'), '/srv/prompts'), {
    status: 'ok',
    icon: 'info',
    path: '/srv/prompts',
    text: copy.settings.checkSyntaxOk,
    title: `/srv/prompts · ${copy.settings.checkSyntaxOk}`,
  })
  // 编辑中、写法不合法：直接给原因，不带路径。
  assert.deepEqual(model.pathCheck(settings('ok', '数据目录可用'), 'prompts'), {
    status: 'bad',
    icon: 'cross',
    path: '',
    text: copy.settings.errorHomeDataShape,
    title: copy.settings.errorHomeDataShape,
  })
  // 编辑中按 Tool 报告的平台判读。
  const windowsOk = model.pathCheck(settings('ok', '数据目录可用', 'win32'), 'C:\\prompts')
  assert.equal(windowsOk.status, 'ok')
  assert.equal(windowsOk.path, 'C:\\prompts')
  const windowsBad = model.pathCheck(settings('ok', '数据目录可用', 'win32'), 'C:\\a<b')
  assert.equal(windowsBad.status, 'bad')
  assert.equal(windowsBad.text, copy.settings.errorHomeDataWindowsChar)
  // 改回原值：重新以 Tool 的结论为准。
  assert.equal(model.pathCheck(settings('unwritable', '不可写'), SETTINGS.homeData).status, 'bad')
  // 只差首尾空白也算编辑中：语法合法，等保存后由 Tool 检查。
  assert.equal(
    model.pathCheck(settings('ok', '数据目录可用'), ` ${SETTINGS.homeData} `).text,
    copy.settings.checkSyntaxOk,
  )
})

test('自动刷新联动：scheduleQuery 打开给建任务指令、关闭给删任务指令，纯函数、不碰宿主', async () => {
  const on = model.scheduleQuery(true)
  const off = model.scheduleQuery(false)
  assert.equal(on, copy.schedule.create)
  assert.equal(off, copy.schedule.remove)
  assert.notEqual(on, off)
  assert.equal(model.scheduleQuery(true), on, '同样的入参得到同样的输出')
  assert.equal(model.scheduleQuery(false), off)

  // 任务名与频率固定，两条指令都点名同一个任务名。
  assert.ok(on.includes(copy.schedule.taskName), '建任务指令带任务名')
  assert.ok(on.includes('每天 08:00（北京时间）'), '建任务指令带频率')
  assert.ok(on.includes('this_session'), '建任务指令带 target')
  assert.ok(off.includes(copy.schedule.taskName), '删任务指令点名同一个任务名')

  // 建任务指令：到点先读设置，关掉了就跳过并写明原因。
  assert.ok(on.includes('magic_prompt_read_refresh_context'), '先读设置')
  assert.ok(on.includes('autoRefresh 为 false'), '有跳过条件')
  assert.ok(on.includes('自动刷新已关闭，跳过'), '跳过时写明原因')
  assert.ok(on.includes('magic_prompt_write_dynamic'), '写入动态提示词')
  // 不改用户自己的两个文件。
  assert.ok(on.includes('不要修改数据目录下的 shared.json、prompts.json 和 quick.json。'))
  // 指令里不写数据目录的路径：目录由用户在设置里配置，Bot 运行时从 read_hrefresh_hcontext 取。
  assert.ok(on.includes('homeDataResolved'), '建任务指令让 Bot 记下 homeDataResolved')
  assert.ok(
    on.includes('如果 homeDataCheck.status 既不是 ok 也不是 missing'),
    '数据目录不可用时按说明结束',
  )
  assert.ok(!on.includes('~/'), '建任务指令不出现 ~/')
  assert.ok(!on.includes('.magic-prompt'), '建任务指令不出现默认目录名')
  // 检索入口 URL 与方案分隔符（A / B / C / D）除外，不出现任何路径。
  const noPaths = on
    .replace(/https?:\/\/\S+/g, '')
    .replace('A 搜索工具 / B 浏览器 / C 抓取固定入口 / D 没有可用的联网方式', '')
  assert.ok(!noPaths.includes('/') && !noPaths.includes('\\'), '建任务指令不出现任何路径')
  assert.ok(!/[A-Za-z]:[\\/]/.test(noPaths), '建任务指令不出现盘符路径')
  // 检索的时间范围是滚动的最近一年，不写死年份（0.2.9）。
  assert.ok(!on.includes('2026'), '建任务指令不出现 2026')
  assert.ok(on.includes('最近一年内新发布的'), '建任务指令按最近一年检索')
  assert.ok(on.includes('早于最近一年的也不收'), '早于最近一年的不收')
  assert.ok(!off.includes('magic_prompt_write_dynamic'), '删任务指令不碰数据')
  // 检索给多种方案，取不到数按失败处理；写入区分无新条目与检索失败。
  assert.ok(on.includes('A 搜索工具'), '给出搜索工具方案')
  assert.ok(on.includes('B 浏览器'), '给出浏览器方案')
  assert.ok(on.includes('C 抓取固定入口'), '给出抓取固定入口方案')
  assert.ok(on.includes('D 没有可用的联网方式'), '给出无联网方案')
  assert.ok(on.includes('不要编造任何条目'), '取不到数不编造')
  assert.ok(on.includes('本次没有新的合格提示词'), '成功但无新条目')
  assert.ok(on.includes('ok 传 false'), '检索失败传 false')

  // 删任务指令：要求回报结果与失败原因。
  assert.ok(off.includes('删掉了几个'))
  assert.ok(off.includes('原因'))

  // 面板不调宿主：源码里除了 scheduleQuery 没有别处拼这两条指令。
  const panel = await readFile(join(pluginRoot, 'src', 'client', 'trigger-panel.tsx'), 'utf8')
  assert.ok(panel.includes('scheduleQuery('), '面板通过纯函数取指令')
  assert.equal((panel.match(/scheduleQuery\(/g) ?? []).length, 1, '只有保存后的那一次插入用')
})

test('trigger-dom：向上找包住输入框的祖先，太窄的继续往上；落点找不到输入框就退回触发按钮', () => {
  const previous = globalThis.document
  try {
    const body = {}
    globalThis.document = { body }

    const input = { focus() {} }
    const seen = []
    const hasInput = () => (selector) => {
      seen.push(selector)
      return selector === 'textarea, [contenteditable="true"]' ? input : null
    }
    const composer = {
      querySelector: hasInput(),
      getBoundingClientRect: () => ({ top: 600, left: 40, width: 800 }),
      parentElement: body,
    }
    const toolRow = {
      querySelector: hasInput(),
      getBoundingClientRect: () => ({ top: 600, left: 40, width: 200 }),
      parentElement: composer,
    }
    const button = {
      querySelector: () => null,
      getBoundingClientRect: () => ({ top: 620, left: 40, width: 120 }),
      parentElement: toolRow,
    }

    assert.equal(dom.findComposer(button), composer, '工具行太窄，继续往上')
    assert.equal(dom.composerSeat(button), null, '没有宿主标记就没有座位')
    assert.deepEqual(
      dom.findPanelAnchor(button),
      { top: 600, left: 40, width: 800 },
      '没有座位标记、没有 elementsFromPoint：退回输入框容器本身',
    )
    assert.equal(dom.composerInput(button), input)
    assert.ok(
      seen.length > 0 &&
        seen.every((selector) => selector === 'textarea, [contenteditable="true"]'),
    )

    const orphan = {
      querySelector: () => null,
      getBoundingClientRect: () => ({ top: 1, left: 2, width: 3 }),
      parentElement: body,
    }
    assert.equal(dom.findComposer(orphan), null)
    assert.deepEqual(
      dom.findPanelAnchor(orphan),
      { top: 1, left: 2, width: 3 },
      '找不到输入框时退回触发按钮本身',
    )
    assert.equal(dom.composerInput(orphan), null)

    const narrow = {
      querySelector: hasInput(),
      getBoundingClientRect: () => ({ width: 359 }),
      parentElement: body,
    }
    assert.equal(dom.findComposer(narrow), null, '刚好不够宽的盒子不算输入框容器')

    // body 是终点：即使 body 自己带输入框也不返回
    const bodyInput = {
      querySelector: hasInput(),
      getBoundingClientRect: () => ({ width: 900 }),
      parentElement: null,
    }
    globalThis.document = { body: bodyInput }
    assert.equal(dom.findComposer(bodyInput), null)
    assert.equal(dom.findComposer(null), null)
    assert.equal(dom.findPanelAnchor(null), null)
    assert.equal(dom.composerInput(null), null)
  } finally {
    if (previous === undefined) delete globalThis.document
    else globalThis.document = previous
  }
})

test('trigger-dom：草稿文本按宿主插入坐标拼（段落之间一个换行），读不到输入框返回 null', () => {
  const previous = globalThis.document
  try {
    const body = {}
    globalThis.document = { body }
    const buttonOf = (input) => ({
      querySelector: () => null,
      getBoundingClientRect: () => ({ top: 620, left: 40, width: 120 }),
      parentElement: {
        querySelector: (selector) =>
          selector === 'textarea, [contenteditable="true"]' ? input : null,
        getBoundingClientRect: () => ({ top: 600, left: 40, width: 800 }),
        parentElement: body,
      },
    })

    assert.equal(
      dom.draftText(buttonOf({ value: '第一段\n第二段' })),
      '第一段\n第二段',
      'textarea 取 value',
    )
    assert.equal(
      dom.draftText(
        buttonOf({
          children: [{ textContent: '第一段' }, { textContent: null }, { textContent: '第三段' }],
        }),
      ),
      '第一段\n\n第三段',
      '顶层段落之间算一个换行，空段落算空串',
    )
    assert.equal(
      dom.draftText(buttonOf({ children: [], textContent: '只有文字' })),
      '只有文字',
      '没有段落时取 textContent',
    )
    assert.equal(dom.draftText(buttonOf({})), null, '读不到草稿时返回 null')

    const orphan = {
      querySelector: () => null,
      getBoundingClientRect: () => ({ width: 3 }),
      parentElement: body,
    }
    assert.equal(dom.draftText(orphan), null, '找不到输入框时返回 null')
    assert.equal(dom.draftText(null), null)
  } finally {
    if (previous === undefined) delete globalThis.document
    else globalThis.document = previous
  }
})

test('trigger-dom：落点顶边取输入区上沿，左右取输入框露出来的那一段', () => {
  const previous = globalThis.document
  try {
    const body = {}
    const input = { focus() {} }
    const inner = { closest: () => null }
    const overlay = { closest: () => null }
    const own = { closest: (selector) => (selector === '.mpc-root' ? own : null) }
    // 截图里的真实数值：输入框 11.5–1001，上方 420 处是 To-dos 停靠卡片的顶边
    const rect = { top: 600, left: 11.5, width: 989.5, height: 43 }
    const seat = { getBoundingClientRect: () => ({ top: 420, left: 11.5, width: 989.5 }) }
    const composer = {
      querySelector: (selector) =>
        selector === 'textarea, [contenteditable="true"]' ? input : null,
      getBoundingClientRect: () => rect,
      parentElement: body,
      contains: (target) => target === input || target === inner,
      closest: (selector) => (selector === '[data-composer-seat]' ? seat : null),
    }
    const toolRow = {
      querySelector: (selector) =>
        selector === 'textarea, [contenteditable="true"]' ? input : null,
      getBoundingClientRect: () => ({ top: 600, left: 11.5, width: 200 }),
      parentElement: composer,
    }
    const button = {
      querySelector: () => null,
      getBoundingClientRect: () => ({ top: 620, left: 11.5, width: 120 }),
      parentElement: toolRow,
    }
    const withHits = (pick) => {
      globalThis.document = { body, elementsFromPoint: pick }
    }

    withHits(() => [inner])
    assert.equal(dom.composerSeat(button), seat)

    // 左侧 52 以内被别的浮层盖住：左缘收到 52
    withHits((x) => (x < 52 ? [overlay] : [inner]))
    let anchor = dom.findPanelAnchor(button)
    assert.equal(anchor.top, 420, '顶边是输入区上沿，面板落在停靠卡片之上')
    assert.ok(Math.abs(anchor.left - 52) < 0.5, `左缘收到浮层右缘：${anchor.left}`)
    assert.ok(Math.abs(anchor.width - 949) < 0.5, `宽度随之收窄：${anchor.width}`)

    // 右侧 900 以外被盖住：右缘收到 900
    withHits((x) => (x > 900 ? [overlay] : [inner]))
    anchor = dom.findPanelAnchor(button)
    assert.equal(anchor.left, 11.5, '露出的那一端保持原样')
    assert.ok(Math.abs(anchor.left + anchor.width - 900) < 0.5, `右缘收到 900：${anchor.width}`)

    // 只盖住下面两行：还有一行露着就算露出
    withHits((x, y) => (y > 620 ? [overlay] : [inner]))
    assert.deepEqual(dom.findPanelAnchor(button), { top: 420, left: 11.5, width: 989.5 })

    // 本插件自己的浮层（面板、遮罩、悬浮详情）不算遮挡
    withHits(() => [own, inner])
    assert.deepEqual(dom.findPanelAnchor(button), { top: 420, left: 11.5, width: 989.5 })

    // 两头都被盖住：判断不出露出范围，退回完整盒子
    withHits((x) => (x < 52 || x > 900 ? [overlay] : [inner]))
    assert.deepEqual(dom.findPanelAnchor(button), { top: 420, left: 11.5, width: 989.5 })

    // 整段都被盖住：同样退回完整盒子
    withHits(() => [overlay])
    assert.deepEqual(dom.findPanelAnchor(button), { top: 420, left: 11.5, width: 989.5 })

    // 座位比输入框还低（异常布局）：以输入框上沿为准
    seat.getBoundingClientRect = () => ({ top: 700, left: 11.5, width: 989.5 })
    withHits(() => [inner])
    assert.equal(dom.findPanelAnchor(button).top, 600)

    // 宿主没有座位标记：顶边退回输入框上沿
    composer.closest = () => null
    assert.equal(dom.composerSeat(button), null)
    assert.equal(dom.findPanelAnchor(button).top, 600)
  } finally {
    if (previous === undefined) delete globalThis.document
    else globalThis.document = previous
  }
})

test('trigger-dom：安静聚焦不滚动页面；没有目标或聚焦失败都不影响已完成的操作', () => {
  const calls = []
  dom.focusQuietly({ focus: (options) => calls.push(options) })
  assert.deepEqual(calls, [{ preventScroll: true }])
  assert.doesNotThrow(() => dom.focusQuietly(null))
  assert.doesNotThrow(() => dom.focusQuietly({}))
  assert.doesNotThrow(() => dom.focusQuietly({ focus: 'not a function' }))
  assert.doesNotThrow(() =>
    dom.focusQuietly({
      focus() {
        throw new Error('不可聚焦')
      },
    }),
  )
})

test('trigger-dom：点在输入框容器或输入框里都算在输入框里；按钮、遮罩、浮层不算', () => {
  const previous = globalThis.document
  try {
    const body = {}
    globalThis.document = { body }

    const child = {}
    const textNode = {}
    const input = { focus() {}, contains: (target) => target === textNode }
    const hasInput = () => (selector) =>
      selector === 'textarea, [contenteditable="true"]' ? input : null
    const composer = {
      querySelector: hasInput(),
      getBoundingClientRect: () => ({ top: 600, left: 40, width: 800 }),
      parentElement: body,
      contains: (target) => target === child,
    }
    const toolRow = {
      querySelector: hasInput(),
      getBoundingClientRect: () => ({ top: 600, left: 40, width: 200 }),
      parentElement: composer,
    }
    const button = {
      querySelector: () => null,
      getBoundingClientRect: () => ({ top: 620, left: 40, width: 120 }),
      parentElement: toolRow,
    }

    assert.equal(dom.insideComposer(button, composer), true, '容器本身')
    assert.equal(dom.insideComposer(button, child), true, '容器里的元素')
    assert.equal(dom.insideComposer(button, input), true, '输入框本身')
    assert.equal(dom.insideComposer(button, textNode), true, '输入框里的文字')
    assert.equal(dom.insideComposer(button, button), false)
    assert.equal(dom.insideComposer(button, {}), false)

    const orphan = {
      querySelector: () => null,
      getBoundingClientRect: () => ({ top: 1, left: 2, width: 3 }),
      parentElement: body,
    }
    assert.equal(dom.insideComposer(orphan, child), false, '找不到输入框容器就都算外面')
    assert.equal(dom.insideComposer(null, child), false)
  } finally {
    if (previous === undefined) delete globalThis.document
    else globalThis.document = previous
  }
})

const SOURCES = [
  'trigger.tsx',
  'trigger-panel.tsx',
  'trigger-icon.tsx',
  'trigger-model.ts',
  'trigger-copy.ts',
  'trigger-dom.ts',
]
const ALLOWED_IMPORTS = new Set([
  'react',
  'react-dom',
  './trigger-copy.ts',
  './trigger-dom.ts',
  './trigger-icon.tsx',
  './trigger-model.ts',
  './trigger-panel.tsx',
  '../shared/panel.ts',
])
const BANNED = [
  'fetch(',
  'XMLHttpRequest',
  'WebSocket',
  'localStorage',
  'sessionStorage',
  'createContext(',
  'shell.overlay',
  '__ModuleLoader__',
  'import.meta',
  'globalThis',
]

test('源码守卫：只导入 React、自己的模块与生成类型；不碰网络、存储与宿主模块', async () => {
  const sources = new Map()
  for (const file of SOURCES)
    sources.set(file, await readFile(join(pluginRoot, 'src', 'client', file), 'utf8'))

  for (const [file, source] of sources) {
    for (const match of source.matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g)) {
      assert.ok(ALLOWED_IMPORTS.has(match[1]), `${file} 不应导入 ${match[1]}`)
    }
    for (const banned of BANNED) assert.ok(!source.includes(banned), `${file} 不应出现 ${banned}`)
    assert.ok(!/\bimport\s*\(/.test(source), `${file} 不应有动态导入`)
    assert.ok(!/\brequire\s*\(/.test(source), `${file} 不应有 require`)
    assert.ok(!/\bany\b/.test(source), `${file} 不应出现 any`)
    assert.ok(!/^(let|var)\s/m.test(source), `${file} 不应有模块级可变状态`)
  }

  const entry = sources.get('trigger.tsx')
  const panel = sources.get('trigger-panel.tsx')
  assert.ok(entry.includes('createPortal('), '面板由入口 portal 出去')
  assert.ok(entry.includes('document.body'))
  assert.ok(/export default function/.test(entry), '入口是默认导出')
  assert.ok(!panel.includes('createPortal('), '面板自己不 portal')
  assert.ok(!panel.includes('document.body'))
  for (const file of SOURCES) {
    if (file !== 'trigger.tsx')
      assert.ok(!/export default/.test(sources.get(file)), `${file} 不应是默认导出入口`)
  }
  for (const file of ['trigger-model.ts', 'trigger-copy.ts']) {
    assert.ok(!/\b(window|document|navigator)\b/.test(sources.get(file)), `${file} 应保持纯逻辑`)
  }
  // document.body 只出现在入口（portal）与 trigger-dom（向上查找的终点）
  const bodyUsers = SOURCES.filter((file) => sources.get(file).includes('document.body'))
  assert.deepEqual(bodyUsers.sort(), ['trigger-dom.ts', 'trigger.tsx'])
})

test('样式：四段外框的高度与类名和 TSX 一一对应；颜色跟宿主 token，不声明明暗方案', async () => {
  const css = await readFile(join(pluginRoot, 'src', 'client', 'trigger.css'), 'utf8')
  assert.ok(!css.includes('color-scheme'), '不声明 color-scheme')
  assert.ok(!css.includes('prefers-color-scheme'), '不声明明暗方案')
  assert.ok(css.includes('prefers-reduced-motion'), '动效尊重系统的减少动态效果设置')
  // 规则体按「选择器在行首 + 花括号」取，声明值允许冒号后有空白：不依赖一行一规则的写法
  const rule = (selector) =>
    css.match(
      new RegExp(
        `(?:^|\\n)\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`,
      ),
    )?.[1] ?? ''
  assert.match(rule('.mpc-head'), /height:\s*48px/)
  assert.match(rule('.mpc-filters'), /height:\s*44px/)
  assert.match(rule('.mpc-foot'), /height:\s*48px/)
  assert.match(rule('.mpc-hint'), /height:\s*28px/)
  assert.match(rule('.mpc-pop'), /position:\s*fixed/)
  assert.match(rule('.mpc-scrim'), /position:\s*fixed/)
  assert.match(rule('.mpc-detail'), /position:\s*fixed/)
  assert.match(rule('.mpc-trigger'), /height:\s*28px/)
  assert.match(rule('.mpc-list'), /overflow-y:\s*auto/)
  assert.match(rule('.mpc-list'), /display:\s*grid/)
  // 页签是分段控件：轨道用宿主的模块底色，滑块绝对定位并跟着选中项平移
  // 颜色一律经 .mpc-root 的映射取宿主 token，映射之外不写死任何颜色（否则暗色主题会失配）
  assert.match(rule('.mpc-root'), /--mpc-well:\s*var\(--dsw-alias-bg-module-platform/)
  assert.match(rule('.mpc-root'), /--mpc-fill:\s*var\(--dsw-alias-button-primary-fill/)
  assert.match(rule('.mpc-tabs'), /background:\s*var\(--mpc-well\)/)
  assert.match(rule('.mpc-tabs-ind'), /position:\s*absolute/)
  assert.match(rule('.mpc-tabs-ind'), /transition:\s*transform/)
  // 卡片动作是图标按钮：正方形、不换行；主色按钮与主按钮同色
  assert.match(rule('.mpc-icon'), /width:\s*26px/)
  assert.match(rule('.mpc-icon'), /height:\s*26px/)
  assert.match(rule('.mpc-icon-primary'), /background:\s*var\(--mpc-fill\)/)
  assert.match(rule('.mpc-btn-primary'), /background:\s*var\(--mpc-fill\)/)
  const outsideRoot = css
    .replace(/(?:^|\n)\s*\.mpc-root\s*\{[^}]*\}/, '')
    .replace(/var\(--dsw-[a-z0-9-]+,[\s\S]*?\)\s*\)?/g, '')
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(outsideRoot), '映射之外不写十六进制颜色')
  assert.ok(!/\b(rgba?|hsla?)\(/.test(outsideRoot), '映射之外不写 rgb/hsl 颜色')
  // 编辑器一屏放下：正文框自己长高，不让用户拖拽改高度；提示框固定高度、同样不可拖拽
  assert.match(rule('.mpc-field-text .mpc-textarea'), /resize:\s*none/)
  assert.match(rule('.mpc-field-tips .mpc-textarea'), /resize:\s*none/)
  assert.match(rule('.mpc-field-tips .mpc-textarea'), /min-height:\s*0/)
  // 标签小片在卡片最下面一行；角标绝对定位不占布局；提示浮层固定定位、按面板内坐标落点，不被列表裁掉
  assert.match(rule('.mpc-card-tags'), /margin-top:\s*auto/)
  assert.match(rule('.mpc-badge'), /position:\s*absolute/)
  assert.match(rule('.mpc-tips'), /position:\s*fixed/)
  assert.match(rule('.mpc-tips'), /overflow-y:\s*auto/)
  assert.ok(!css.includes('mpc-card-meta'), '卡片左下角不再有统计那一行')
  // 公共卡片底部：只读来源用锁形图标，不写来源文字
  assert.match(rule('.mpc-card-foot'), /display:\s*flex/)
  assert.match(rule('.mpc-lock'), /flex:\s*none/)
  // 遮罩全透明：不压暗会话，也不再有遮罩颜色变量
  assert.match(rule('.mpc-scrim'), /background:\s*transparent/)
  assert.ok(!css.includes('--mpc-mask'), '不保留遮罩颜色变量')
  // 动作在表头右侧、X 的左边；底栏只剩提示区
  assert.match(rule('.mpc-head-acts'), /margin-left:\s*auto/)
  assert.match(rule('.mpc-head-sep'), /width:\s*1px/)
  assert.ok(!css.includes('mpc-foot-acts'), '底栏没有动作区')
  // 字层：标题 14/600，副标题与说明 12/400，文件名 13/600 等宽，卡片标题也是 14/600
  assert.match(rule('.mpc-sec-title'), /font-size:\s*14px/)
  assert.match(rule('.mpc-sec-title'), /font-weight:\s*600/)
  assert.match(rule('.mpc-sec-sub'), /font-size:\s*12px/)
  assert.match(rule('.mpc-file-name'), /600 13px/)
  assert.match(rule('.mpc-card-head h4'), /font-size:\s*14px/)
  assert.match(rule('.mpc-card-head h4'), /font-weight:\s*600/)

  const tsx =
    (await readFile(join(pluginRoot, 'src', 'client', 'trigger.tsx'), 'utf8')) +
    (await readFile(join(pluginRoot, 'src', 'client', 'trigger-panel.tsx'), 'utf8')) +
    (await readFile(join(pluginRoot, 'src', 'client', 'trigger-icon.tsx'), 'utf8'))
  const used = new Set(
    [...tsx.matchAll(/className="([^"]+)"/g)]
      .flatMap((match) => match[1].split(/\s+/))
      .filter(Boolean),
  )
  const styled = new Set([...css.matchAll(/\.(mpc-[a-z0-9-]+)/g)].map((match) => match[1]))
  assert.deepEqual([...used].sort(), [...styled].sort())
})

test('图标：入口与面板共用一套 24 视框图标，全部对读屏隐藏、不抢焦点', async () => {
  const source = await readFile(join(pluginRoot, 'src', 'client', 'trigger-icon.tsx'), 'utf8')
  const names = [...source.matchAll(/export function (\w+Icon)\(/g)].map((match) => match[1])
  assert.deepEqual(names, [
    'SparkleIcon',
    'CloseIcon',
    'PlusIcon',
    'PencilIcon',
    'TrashIcon',
    'CopyIcon',
    'CheckIcon',
    'AddIcon',
    'InsertIcon',
    'TipsIcon',
    'LockIcon',
    'CheckCircleIcon',
    'CrossIcon',
    'RefreshIcon',
    'UndoIcon',
    'SearchIcon',
    'SendIcon',
    'UpIcon',
    'DownIcon',
  ])
  // 描边图标共用一组属性：一次定义，Outline 包装；双四芒星是实心
  assert.match(source, /'aria-hidden': true/)
  assert.match(source, /focusable: 'false'/)
  assert.equal((source.match(/aria-hidden/g) ?? []).length, 2)
  assert.match(source, /fill="currentColor"/)
  assert.match(source, /stroke: 'currentColor'/)
  // 键入图标：输入框里一根文字光标，不再是「箭头落进托盘」（用户 2026-12-14 指出那像下载）
  const insert = source.slice(source.indexOf('export function InsertIcon('))
  assert.ok(insert.includes('<rect'), '键入图标有输入框')
  assert.ok(!insert.includes('M12 4.5v10.5'), '不再画向下的箭头')
  const panel = await readFile(join(pluginRoot, 'src', 'client', 'trigger-panel.tsx'), 'utf8')
  for (const name of names) assert.ok(panel.includes(`<${name} />`), `面板应使用 ${name}`)
})
