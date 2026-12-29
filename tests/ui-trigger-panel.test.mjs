import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { cleanupUi, deferred, loadUi, settle } from './support/ui.mjs'

/**
 * 贴输入框入口与面板的运行时行为（react-test-renderer 驱动，没有浏览器）。
 *
 * 假 DOM 只实现源码真正用到的那几样：事件目标、document.body、activeElement、
 * 节点尺寸与聚焦；不模拟布局，所以这里只断言 style 上算出来的数值与调用记录，
 * 视觉观感留给隔离实例。
 */

const model = await loadUi('trigger-model.ts')
const { copy } = await loadUi('trigger-copy.ts')
const { default: Trigger } = await loadUi('trigger.tsx')

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')

function setClipboard(clipboard) {
  Object.defineProperty(globalThis, 'navigator', {
    value: { clipboard },
    configurable: true,
    writable: true,
  })
}

/* -------------------------------------------------------------------------- */
/* 夹具                                                                        */
/* -------------------------------------------------------------------------- */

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
/** 三路条目统一的来源三字段：prompts.json / shared.json 的文件格式里没有，恒为空串。 */
const NO_ORIGIN = { source: '', url: '', fetchedAt: '' }
/** 我的提示词：比公共行多一个提示段；没有提示时是空串。 */
const mineRow = (id, title, text, tags, copies = 0, inserts = 0, tips = '') => ({
  id,
  title,
  text,
  tips,
  tags,
  ...NO_ORIGIN,
  copies,
  inserts,
})
/** shared.json 的条目：和我的提示词同一套字段，同样带提示段。 */
const sharedRow = (id, title, text, tags, copies = 0, inserts = 0, tips = '') => ({
  id,
  title,
  text,
  tips,
  tags,
  ...NO_ORIGIN,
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
/** 快捷输入文件与 prompts.json 同一个数据目录。 */
const QUICK_PATH = '/tmp/u/.magic-prompt/quick.json'
const DYNAMIC_ORIGIN = {
  source: '订阅 A',
  url: 'https://a.example/post/1',
  fetchedAt: '2026-01-01T00:00:00.000Z',
}
/** 工具层在读取侧为 dynamic 条目派生的提示段（与 src/tool/service.ts 的 tipsOf 同一口径）。 */
const DYNAMIC_TIPS = '来源：订阅 A https://a.example/post/1\n抓取时间：2026-01-01T00:00:00.000Z'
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
        tips: DYNAMIC_TIPS,
        ...DYNAMIC_ORIGIN,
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

/* -------------------------------------------------------------------------- */
/* 假浏览器                                                                    */
/* -------------------------------------------------------------------------- */

class FakeNode {}

class FakeEvent extends Event {
  constructor(type, init = {}) {
    super(type, { cancelable: true })
    const { target, ...rest } = init
    Object.assign(this, rest)
    if (target !== undefined) Object.defineProperty(this, 'target', { value: target })
  }
}

/** 带 ref 的宿主节点按创建顺序登记在这里；nodeOf 取同名的最新一个。 */
const registry = new Map()
let sinceTrigger = []
let panelRoot = null
let detailRoot = null
let composerAvailable = true
/** 假输入区座位的顶边；null 表示宿主没有座位标记（面板退回输入框上沿）。 */
let seatTop = null

/** 面板 padding box 的尺寸（clientWidth / clientHeight）与提示浮层的量测结果。 */
let panelSize = { width: 800, height: 470 }
/** 面板外框在视口里的位置与边框宽度：浮层落点要先按 padding box 内坐标算，再加回原点换算成视口坐标。 */
const panelFrame = { top: 120, left: 184, border: 1 }
/** 提示图标按钮在视口里的矩形（假 DOM 里量到的 getBoundingClientRect）。 */
let tipsAnchor = { top: 321, left: 885, width: 26, height: 26 }
/** 提示浮层不限高时的自然高度。 */
let tipsNatural = 60
/** false 时面板节点量不到（createNodeMock 返回 null），浮层拿不到面板尺寸。 */
let panelMeasurable = true

function fakeElement() {
  const node = Object.create(FakeNode.prototype)
  node.style = {}
  node.focusCalls = []
  node.scrolled = []
  node.hits = []
  node.open = false
  node.parentElement = null
  node.focus = function focus(options) {
    this.focusCalls.push(options)
    globalThis.document.activeElement = this
  }
  node.getBoundingClientRect = () => ({ top: 620, left: 40, width: 120 })
  node.scrollIntoView = function scrollIntoView(options) {
    this.scrolled.push(options)
  }
  node.querySelector = () => null
  // 面板的子孙带 panelRoot，悬浮详情的子孙带 detailRoot；遮罩两边都不属于
  node.contains = function contains(other) {
    return (
      other === this || Boolean(other && (other.panelRoot === this || other.detailRoot === this))
    )
  }
  return node
}

function createNodeMock(element) {
  const props = element.props ?? {}
  const node = fakeElement()
  node.type = element.type
  node.props = props
  if (typeof props.onClose === 'function') {
    node.showModal = function showModal() {
      this.open = true
    }
    node.close = function close() {
      this.open = false
      this.props.onClose()
    }
  }
  if (props['data-mpc-list'] !== undefined) {
    node.querySelector = (selector) => ({
      scrollIntoView: (options) => node.hits.push({ selector, options }),
    })
  }
  if (props['data-mpc-trigger'] !== undefined) {
    sinceTrigger = []
    panelRoot = null
    detailRoot = null
    if (composerAvailable) {
      // 按钮 → 工具行（有输入框但太窄）→ 输入框容器 → body
      const input = fakeElement()
      const composer = fakeElement()
      const toolRow = fakeElement()
      composer.getBoundingClientRect = () => ({ top: 600, left: 40, width: 800 })
      toolRow.getBoundingClientRect = () => ({ top: 600, left: 40, width: 200 })
      const find = (selector) => (selector === 'textarea, [contenteditable="true"]' ? input : null)
      composer.querySelector = find
      toolRow.querySelector = find
      // 座位：输入框连同它上方停靠的卡片（To-dos 等）
      const seat = fakeElement()
      seat.getBoundingClientRect = () => ({ top: seatTop, left: 40, width: 800 })
      composer.closest = (selector) =>
        selector === '[data-composer-seat]' && seatTop !== null ? seat : null
      node.parentElement = toolRow
      toolRow.parentElement = composer
      composer.parentElement = globalThis.document.body
      node.composerInput = input
      node.composer = composer
      node.seat = seat
    } else {
      node.parentElement = globalThis.document.body
      node.composerInput = null
      node.composer = null
    }
  } else {
    sinceTrigger.push(node)
    if (panelRoot) node.panelRoot = panelRoot
    if (detailRoot) node.detailRoot = detailRoot
  }
  if (props['data-mpc-scrim'] !== undefined) node.scrim = true
  if (props['data-mpc-panel'] !== undefined) {
    if (!panelMeasurable) return null
    // 遮罩在面板之前创建，但不在面板里：不能回填给遮罩
    panelRoot = node
    detailRoot = null
    for (const child of sinceTrigger) if (!child.scrim) child.panelRoot = node
    // 面板外框不在视口原点上：浮层要先按 padding box 内坐标算，再加回原点
    node.getBoundingClientRect = () => ({
      top: panelFrame.top,
      left: panelFrame.left,
      width: panelSize.width + panelFrame.border * 2,
      height: panelSize.height + panelFrame.border * 2,
    })
    node.clientLeft = panelFrame.border
    node.clientTop = panelFrame.border
    node.clientWidth = panelSize.width
    node.clientHeight = panelSize.height
  }
  if (props['data-mpc-detail'] !== undefined) detailRoot = node
  if (props['data-mpc-act'] === 'tips') node.getBoundingClientRect = () => ({ ...tipsAnchor })
  if (props['data-mpc-tips'] !== undefined) node.offsetHeight = tipsNatural
  for (const [name, value] of Object.entries(props)) {
    if (!name.startsWith('data-mpc-')) continue
    const entries = registry.get(name) ?? []
    entries.push({ node, value })
    registry.set(name, entries)
  }
  return node
}

function nodeOf(name, value) {
  const entries = registry.get(`data-mpc-${name}`) ?? []
  const found =
    value === undefined ? entries.at(-1) : entries.filter((entry) => entry.value === value).at(-1)
  assert.ok(found, `没有创建过 data-mpc-${name}${value === undefined ? '' : `="${value}"`} 的节点`)
  return found.node
}

function installDom() {
  const document = new EventTarget()
  // 面板经 createPortal 挂到 body，渲染器会从 portal 容器上取 createNodeMock
  document.body = { nodeType: 1, children: [], createNodeMock }
  document.activeElement = null
  globalThis.document = document

  const window = new EventTarget()
  window.innerWidth = 1280
  window.innerHeight = 800
  window.matchMedia = (query) => ({ matches: true, media: query })
  // 默认没有 getComputedStyle：键盘导航按一列算
  globalThis.window = window

  globalThis.Node = FakeNode
  registry.clear()
  sinceTrigger = []
  panelRoot = null
  detailRoot = null
  composerAvailable = true
  seatTop = null
  panelSize = { width: 800, height: 470 }
  tipsAnchor = { top: 321, left: 885, width: 26, height: 26 }
  tipsNatural = 60
  panelMeasurable = true
}

beforeEach(() => {
  installDom()
  setClipboard(undefined)
})

after(async () => {
  await cleanupUi()
  if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)
  delete globalThis.window
  delete globalThis.document
  delete globalThis.Node
})

/* -------------------------------------------------------------------------- */
/* 工具与宿主假件                                                              */
/* -------------------------------------------------------------------------- */

/**
 * 模拟本插件 Tool 的十二个 action。默认行为贴近真实工具：内容变了 id 就变、统计归零，
 * record-event 递增计数，request-refresh 只写待办时间，load-default-shared 文件已存在时
 * 不带确认只回数字，quick.json 默认还不存在（missing）。handlers 可逐个覆盖。
 */
function createTools(handlers = {}) {
  const calls = []
  const store = {
    settings: { ...SETTINGS },
    mine: MINE.prompts.map((item) => ({ ...item, tags: [...item.tags] })),
    pub: structuredClone(PUBLIC),
    /** true 表示数据目录下还没有 shared.json：载入默认直接写入，不备份。 */
    sharedMissing: false,
    /** quick.json：missing 表示文件还不存在（面板显示内置条目）；problem 非空表示读不出来。 */
    quick: { entries: [], missing: true, problem: '' },
    nextId: 1,
  }
  const sameTags = (left, right) => left.join('\u0000') === right.join('\u0000')
  const defaults = {
    'read-settings': (input, s) => ({ ...s.settings }),
    'save-settings': (input, s) => {
      s.settings = {
        ...s.settings,
        homeData: input.homeData,
        autoRefresh: input.autoRefresh,
        homeDataResolved: input.homeData.replace(/^~\/?/, '/tmp/u/'),
        problem: '',
      }
      return { ...s.settings }
    },
    'list-mine': (input, s) => ({
      ...MINE,
      homeDataResolved: s.settings.homeDataResolved,
      prompts: s.mine.map((item) => ({ ...item, tags: [...item.tags] })),
    }),
    'create-prompt': (input, s) => {
      const id = `mine-new-${String(s.nextId).padStart(4, '0')}`
      s.nextId += 1
      s.mine.push({
        id,
        title: input.title,
        text: input.text,
        // 工具层去首尾空白：空白提示等于没有提示
        tips: (input.tips ?? '').trim(),
        tags: [...input.tags],
        ...NO_ORIGIN,
        copies: 0,
        inserts: 0,
      })
      return { id, path: MINE.path, total: s.mine.length }
    },
    'update-prompt': (input, s) => {
      const index = s.mine.findIndex((item) => item.id === input.id)
      if (index < 0) throw { details: { message: '条目不存在' } }
      const before = s.mine[index]
      // 提示不进 id 公式：只改提示不算内容变了，统计保留
      const changed =
        before.title !== input.title ||
        before.text !== input.text ||
        !sameTags(before.tags, input.tags)
      const id = changed ? `${before.id}-r${String(s.nextId).padStart(4, '0')}` : before.id
      if (changed) s.nextId += 1
      s.mine[index] = {
        id,
        title: input.title,
        text: input.text,
        tips: (input.tips ?? '').trim(),
        tags: [...input.tags],
        ...NO_ORIGIN,
        copies: changed ? 0 : before.copies,
        inserts: changed ? 0 : before.inserts,
      }
      return { id, path: MINE.path, total: s.mine.length }
    },
    'delete-prompt': (input, s) => {
      const index = s.mine.findIndex((item) => item.id === input.id)
      if (index < 0) throw { details: { message: '条目不存在' } }
      s.mine.splice(index, 1)
      return { id: input.id, path: MINE.path, total: s.mine.length }
    },
    'list-public': (input, s) => structuredClone(s.pub),
    'read-quick': (input, s) => ({
      homeDataResolved: s.settings.homeDataResolved,
      path: QUICK_PATH,
      quick: s.quick.entries.map((text) => ({ text })),
      missing: s.quick.missing,
      problem: s.quick.problem,
    }),
    'write-quick': (input, s) => {
      // 与真实工具一致：现有文件读不出来时拒绝覆盖
      if (s.quick.problem)
        throw { details: { message: `quick.json 读不了（${s.quick.problem}），没有写入` } }
      s.quick.entries = input.quick.map((item) => item.text)
      s.quick.missing = false
      return { path: QUICK_PATH, total: s.quick.entries.length }
    },
    'load-default-shared': (input, s) => {
      const path = s.pub.shared.path
      const total = 2
      const defaults = () => [
        sharedRow('shared-default-00000001', '默认甲', '默认正文甲', ['写作']),
        sharedRow('shared-default-00000002', '默认乙', '默认正文乙', []),
      ]
      // 文件不存在：直接写入，没有备份
      if (s.sharedMissing) {
        s.sharedMissing = false
        s.pub.shared.prompts = defaults()
        return { status: 'written', path, existing: 0, total, backup: '' }
      }
      const existing = s.pub.shared.prompts.length
      // 文件已存在：不带确认只回数字，一个字节都不改
      if (input.confirm !== true) return { status: 'confirm', path, existing, total, backup: '' }
      s.pub.shared.prompts = defaults()
      return {
        status: 'overwritten',
        path,
        existing,
        total,
        backup: 'shared.json.bak-20260101-000000',
      }
    },
    'record-event': (input, s) => {
      const target = [...s.mine, ...s.pub.shared.prompts, ...s.pub.dynamic.prompts].find(
        (item) => item.id === input.id,
      )
      if (!target) throw { details: { message: '条目不存在' } }
      if (input.kind === 'copy') target.copies += 1
      else if (input.kind === 'insert') target.inserts += 1
      else throw { details: { message: '未知的 kind' } }
      return {
        id: target.id,
        copies: target.copies,
        inserts: target.inserts,
        lastUsedAt: '2026-01-03T00:00:00.000Z',
      }
    },
    'request-refresh': (input, s) => {
      s.pub.refresh = { ...s.pub.refresh, requestedAt: '2026-01-03T00:00:00.000Z' }
      return structuredClone(s.pub.refresh)
    },
  }
  const tools = { prompts: {}, state: {} }
  for (const [action, fallback] of Object.entries(defaults)) {
    const group =
      action === 'record-event' || action === 'request-refresh' ? tools.state : tools.prompts
    group[action] = async (input, options) => {
      const call = { action, input, options }
      calls.push(call)
      const handler = handlers[action] ?? fallback
      return handler(input, store, call)
    }
  }
  const of = (action) => calls.filter((call) => call.action === action)
  return {
    tools,
    store,
    calls,
    count: (action) => of(action).length,
    last: (action) => of(action).at(-1),
  }
}

/**
 * 宿主的 inputActions 假件：记录调用，并验证方法是以宿主对象作 this 调用的。
 * 默认没有提交入口（面板不显示快捷输入行）；第三个参数为 true 时带上 submit。
 */
function createHost(overrides = {}, hostOverrides = {}, withSubmit = false) {
  const calls = { capture: 0, insert: [], submit: 0 }
  const inputActions = {
    marker: 'host-actions',
    captureInsertion() {
      calls.capture += 1
      return { start: 3, end: 7 }
    },
    insertText(text, span) {
      calls.insert.push({ text, span, self: this.marker })
      return true
    },
    ...(withSubmit
      ? {
          submit() {
            calls.submit += 1
          },
        }
      : {}),
    ...overrides,
  }
  return { calls, host: { sessionId: 'session-1', inputActions, ...hostOverrides } }
}

/* -------------------------------------------------------------------------- */
/* 驱动与查询                                                                  */
/* -------------------------------------------------------------------------- */

function element(client, host) {
  return React.createElement(Trigger, {
    ...host,
    tools: client.tools,
  })
}

function mount(client, host = createHost().host) {
  let tree
  act(() => {
    tree = TestRenderer.create(element(client, host), { createNodeMock })
  })
  return { tree, unmount: () => act(() => tree.unmount()) }
}

const isHost = (node) => typeof node.type === 'string'
const byClass = (tree, name) =>
  tree.root.findAll(
    (node) =>
      isHost(node) &&
      typeof node.props.className === 'string' &&
      node.props.className.split(' ').includes(name),
  )
const byHook = (tree, name, value) =>
  tree.root.findAll((node) => isHost(node) && node.props[name] === value)
const actOf = (tree, name) => byHook(tree, 'data-mpc-act', name)
const cardOf = (tree, id) => byHook(tree, 'data-mpc-card', id)[0]
const cardAct = (tree, id, name) =>
  cardOf(tree, id).findAll((node) => isHost(node) && node.props['data-mpc-act'] === name)[0]
const panelOf = (tree) => byHook(tree, 'data-mpc-panel', 'true')[0]
const triggerOf = (tree) => byHook(tree, 'data-mpc-trigger', 'true')[0]
const tabOf = (tree, id) => byHook(tree, 'data-mpc-tab', id)[0]
const fieldOf = (tree, name) => byHook(tree, 'data-mpc-field', name)[0]
const infoOf = (tree) => byHook(tree, 'data-mpc-info', 'true')[0]
const infoText = (tree) => textOf(byClass(tree, 'mpc-txt')[0])
const infoTone = (tree) => infoOf(tree).props['data-tone']
const chipsOf = (tree) => byClass(tree, 'mpc-chip')
const cardsOf = (tree) => byClass(tree, 'mpc-card')
const idsOf = (tree) => cardsOf(tree).map((card) => card.props['data-mpc-card'])
const activeFlags = (tree) => cardsOf(tree).map((card) => card.props['data-active'])
const searchOf = (tree) => byHook(tree, 'data-mpc-search', 'true')[0]
const listOf = (tree) => byClass(tree, 'mpc-list')[0]
const detailOf = (tree) => byHook(tree, 'data-mpc-detail', 'true')[0]
const countOf = (tree) => Number(listOf(tree)?.props['data-count'] ?? 0)
/** 悬浮详情里的使用统计是「图标 + 数字」：整句只在 aria-label / title 里。 */
const usesLabels = (tree) => byClass(tree, 'mpc-uses').map((node) => node.props['aria-label'])
/** 角标：键入与复制次数，0 不显示；数字在图标按钮里的 mpc-badge 里。 */
const badgesOf = (tree) => byClass(tree, 'mpc-badge').map(textOf)
const badgeOf = (tree, id, act) => byClassOf(cardAct(tree, id, act), 'mpc-badge').map(textOf)
/** 图标按钮的文案：角标数字是 aria-hidden 的装饰，不算按钮文字。 */
function textOfButton(button) {
  return button.children
    .filter((child) => typeof child === 'string' || child.props.className !== 'mpc-badge')
    .map((child) => (typeof child === 'string' ? child : textOf(child)))
    .join('')
}
/** 只在一棵子树里按 class 找节点（详情浮层与面板共用 byClass 的写法，但作用域收窄）。 */
function byClassOf(root, name) {
  return root.findAll(
    (node) =>
      isHost(node) &&
      typeof node.props.className === 'string' &&
      node.props.className.split(' ').includes(name),
  )
}

/**
 * 模拟指针停在一张卡片上 / 离开卡片 / 键盘焦点落在卡片里。
 * 卡片本身不带 ref，渲染器不为它建节点；源码只拿它量位置，所以给一个固定尺寸的假盒子。
 */
const cardBox = () => fakeElement()
function hover(tree, id) {
  act(() => cardOf(tree, id).props.onPointerEnter({ currentTarget: cardBox() }))
}
function leave(tree, id) {
  act(() => cardOf(tree, id).props.onPointerLeave())
}
function focusCard(tree, id) {
  act(() => cardOf(tree, id).props.onFocus({ currentTarget: cardBox() }))
}
function blurCard(tree, id) {
  act(() => cardOf(tree, id).props.onBlur({ currentTarget: cardBox(), relatedTarget: null }))
}

function textOf(node) {
  return node.children.map((child) => (typeof child === 'string' ? child : textOf(child))).join('')
}

async function click(node) {
  await act(async () => {
    // 浏览器不会给 disabled 的按钮派发 click
    if (!node.props.disabled) node.props.onClick()
    await settle()
  })
}

function change(node, value) {
  act(() => node.props.onChange({ target: { value } }))
}

function toggle(node, checked) {
  act(() => node.props.onChange({ target: { checked } }))
}

/** 保存类按钮是 type="submit" 且没有 onClick：只能走表单的 onSubmit。 */
async function submit(form) {
  await act(async () => {
    form.props.onSubmit({ preventDefault() {} })
    await settle()
  })
}

const flush = () => act(async () => settle())
const wait = (ms) =>
  act(async () => {
    await new Promise((done) => setTimeout(done, ms))
  })

function keyEvent(key, init = {}) {
  return new FakeEvent('keydown', {
    key,
    code: '',
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    isComposing: false,
    ...init,
  })
}

function press(key, init) {
  const event = keyEvent(key, init)
  act(() => globalThis.document.dispatchEvent(event))
  return event
}

function pointerDown(target) {
  const event = new FakeEvent('pointerdown', { target })
  act(() => globalThis.document.dispatchEvent(event))
  return event
}

async function quiet(run) {
  const error = console.error
  const warn = console.warn
  console.error = () => {}
  console.warn = () => {}
  try {
    return await run()
  } finally {
    console.error = error
    console.warn = warn
  }
}

async function openPanel(client, host = createHost()) {
  const mounted = mount(client, host.host)
  await click(triggerOf(mounted.tree))
  return { ...mounted, client, host }
}

/* -------------------------------------------------------------------------- */
/* 入口                                                                        */
/* -------------------------------------------------------------------------- */

test('入口：未打开只有按钮且不读数据；打开后面板 portal 到 body，四次读取带取消信号，四段外框与定位到位', async () => {
  const client = createTools()
  const host = createHost()
  const { tree, unmount } = mount(client, host.host)
  const trigger = () => triggerOf(tree)

  assert.equal(trigger().props.className, 'mpc-root mpc-trigger')
  assert.equal(trigger().props.type, 'button')
  assert.equal(trigger().props['data-open'], 'false')
  assert.equal(trigger().props['aria-expanded'], 'false')
  assert.equal(trigger().props.title, copy.triggerLabel)
  assert.equal(trigger().props['aria-label'], copy.triggerLabel)
  assert.equal(textOf(trigger()), '')
  assert.equal(trigger().findAllByType('span').length, 0)
  const icon = trigger().findAllByType('svg')[0]
  assert.equal(icon.props['aria-hidden'], 'true')
  assert.equal(icon.props.viewBox, '0 0 24 24')
  assert.equal(icon.props.fill, 'currentColor')
  const stars = icon.findAllByType('path')
  assert.equal(stars.length, 2, '图标是一大一小两颗四芒星')
  for (const star of stars) {
    assert.match(star.props.d, /Z$/, '闭合路径')
    assert.equal(
      star.props.d.match(/-?\d+(?:\.\d+)?/g).length,
      18,
      '四芒星：一个起点 + 四段二次曲线',
    )
  }
  assert.equal(panelOf(tree), undefined)
  assert.equal(client.calls.length, 0, '未打开不读数据')
  assert.equal(globalThis.document.body.children.length, 0)

  await click(trigger())

  assert.equal(trigger().props['data-open'], 'true')
  assert.equal(trigger().props['aria-expanded'], 'true')
  const pop = panelOf(tree)
  assert.equal(pop.props.role, 'dialog')
  assert.equal(pop.props['aria-label'], copy.panelLabel)
  assert.equal(pop.props['data-open'], '1')
  assert.equal(pop.props['data-tab'], 'mine')
  assert.equal(pop.props['data-mode'], 'list')
  assert.equal(
    globalThis.document.body.children.length,
    2,
    '遮罩与面板一起固定 portal 到 document.body',
  )
  assert.deepEqual(
    pop.children.filter((child) => typeof child !== 'string').map((child) => child.props.className),
    ['mpc-head', 'mpc-filters', 'mpc-body', 'mpc-foot'],
    '外框四段：表头（含页签与 X）、筛选行、主体、底栏',
  )
  const scrim = byClass(tree, 'mpc-scrim')[0]
  assert.equal(scrim.props['aria-hidden'], 'true')
  // 表头四个视图同一套：图标 + magic + 页签 + 当前动作 + X；提示统一在底栏
  const head = byClass(tree, 'mpc-head')[0]
  assert.equal(head.findAllByType('svg').length, 3, '双星图标、新建与关闭的 X')
  assert.deepEqual(
    head.children
      .filter((child) => typeof child !== 'string')
      .map((child) => child.props.className ?? 'svg'),
    ['svg', 'mpc-pop-title', 'mpc-tabs', 'mpc-head-acts', 'mpc-head-sep', 'mpc-x'],
    '表头顺序：图标、名字、页签、动作、分隔线、X',
  )
  assert.equal(textOf(byClass(tree, 'mpc-pop-title')[0]), copy.panelLabel)
  assert.equal(byClass(tree, 'mpc-hint').length, 1, '提示区只有一个，在底栏里')
  assert.equal(
    byClass(tree, 'mpc-foot')[0].findAll((node) => node.props['data-mpc-info'] === 'true').length,
    1,
  )
  assert.equal(byClass(tree, 'mpc-count').length, 0, '没筛选时不显示条数')

  assert.deepEqual(client.calls.map((call) => call.action).sort(), [
    'list-mine',
    'list-public',
    'read-quick',
    'read-settings',
  ])
  for (const call of client.calls) {
    assert.deepEqual(call.input, {})
    assert.ok(call.options.signal instanceof AbortSignal, '读取带取消信号')
  }

  assert.deepEqual(nodeOf('panel').style, {
    left: '40px',
    top: '120px',
    width: '800px',
    height: '470px',
  })
  assert.deepEqual(nodeOf('scrim').style, { height: '600px' }, '遮罩从顶铺到输入框上沿')
  assert.equal(globalThis.document.activeElement, nodeOf('search'), '打开后键盘交给搜索框')

  assert.equal(searchOf(tree).props.placeholder, copy.searchPlaceholder)
  assert.equal(searchOf(tree).props['aria-label'], copy.searchLabel)
  assert.equal(searchOf(tree).props.value, '')
  // 动作按钮一律是图标按钮：文字只在 aria-label / title 里
  const add = actOf(tree, 'new')[0]
  assert.equal(add.props.className, 'mpc-icon mpc-icon-primary')
  assert.equal(textOf(add), '', '新建按钮不写文字')
  assert.equal(add.props['aria-label'], copy.newPrompt)
  assert.equal(add.props.title, copy.newPrompt)
  assert.equal(add.findAllByType('svg').length, 1)
  const close = byClass(tree, 'mpc-x')[0]
  assert.equal(textOf(close), '', '关闭是 X 图标，不写 Esc')
  assert.equal(close.props['aria-label'], copy.closeLabel)
  assert.equal(close.props.title, copy.closeTip)
  assert.equal(close.findAllByType('svg').length, 1)

  const tabs = byClass(tree, 'mpc-tabs')[0].findAllByType('button')
  assert.equal(tabs[0].props.role, 'tab')
  assert.deepEqual(
    tabs.map((tab) => [tab.props['data-mpc-tab'], textOf(tab), tab.props['aria-selected']]),
    [
      ['mine', copy.tabMine, 'true'],
      ['public', copy.tabPublic, 'false'],
      ['settings', copy.tabSettings, 'false'],
    ],
  )
  // 分段页签：滑块跟在当前页签上，宽度是三等分
  const indicator = byClass(tree, 'mpc-tabs-ind')
  assert.equal(indicator.length, 1)
  assert.equal(indicator[0].props['aria-hidden'], 'true')
  assert.equal(indicator[0].props.style.width, 'calc((100% - 4px) / 3)')
  assert.equal(indicator[0].props.style.transform, 'translateX(0%)')

  assert.equal(infoText(tree), copy.info.mineReady(2))
  assert.equal(infoTone(tree), '')
  assert.equal(actOf(tree, 'refresh').length, 0, '立即刷新只在公共页签')

  assert.deepEqual(
    chipsOf(tree).map((chip) => [
      chip.props['data-mpc-chip'],
      textOf(chip),
      chip.props['aria-pressed'],
    ]),
    [
      ['__all__', `${copy.allTags}2`, 'true'],
      ['研发', '研发1', 'false'],
    ],
  )

  assert.deepEqual(idsOf(tree), ['mine-1111111111111111', 'mine-2222222222222222'])
  assert.deepEqual(activeFlags(tree), ['false', 'false'], '没按过键盘不高亮当前项')
  const first = cardOf(tree, 'mine-1111111111111111')
  const second = cardOf(tree, 'mine-2222222222222222')
  assert.equal(first.props.role, 'listitem')
  assert.equal(textOf(first.findAllByType('h4')[0]), '本地一', '标题行只放标题')
  assert.equal(textOf(first.findAllByType('p')[0]), '正文一')
  assert.equal(byClass(tree, 'mpc-src').length, 0, '我的提示词不显示来源')
  assert.equal(byClass(tree, 'mpc-uses').length, 0, '卡片左下角不再有统计')
  // 标签小片挪到卡片最下面一行；没有标签就不占这一行
  assert.deepEqual(byClassOf(first, 'mpc-card-tags').map(textOf), ['研发'])
  assert.deepEqual(byClassOf(second, 'mpc-card-tags'), [])
  assert.equal(
    byClassOf(byClassOf(first, 'mpc-card-head')[0], 'mpc-tag').length,
    0,
    '标题行里没有标签',
  )
  // 统计改成右上角图标上的角标：键入与复制各一个，0 不显示
  assert.deepEqual(badgesOf(tree), ['3', '2'], '复制 3、键入 2；0 不显示')
  assert.deepEqual(badgeOf(tree, 'mine-1111111111111111', 'copy'), ['3'])
  assert.deepEqual(badgeOf(tree, 'mine-1111111111111111', 'insert'), [])
  assert.deepEqual(badgeOf(tree, 'mine-2222222222222222', 'copy'), [])
  assert.deepEqual(badgeOf(tree, 'mine-2222222222222222', 'insert'), ['2'])
  assert.ok(
    byClass(tree, 'mpc-badge').every((node) => node.props['aria-hidden'] === 'true'),
    '角标对读屏隐藏',
  )
  // 卡片动作：右上角图标按钮，文字只在 aria-label / title 里，插入是主色；有提示才有提示图标
  const acts = first.findAllByType('button')
  assert.equal(acts.length, 5, '编辑、删除、提示、复制、插入')
  assert.deepEqual(
    acts.map((button) => button.props['data-mpc-act']),
    ['edit', 'delete', 'tips', 'copy', 'insert'],
  )
  assert.deepEqual(
    acts.map((button) => button.props['aria-label']),
    [copy.card.edit, copy.card.delete, copy.card.tips, copy.card.copy, copy.card.insert],
  )
  for (const button of acts) {
    assert.equal(textOfButton(button), '', '图标按钮不写文字')
    assert.equal(button.findAllByType('svg').length, 1)
  }
  assert.equal(acts[4].props.className, 'mpc-icon mpc-icon-primary')
  assert.equal(second.findAllByType('button').length, 4, '没有提示的卡片不显示提示图标')
  const cardHead = byClassOf(first, 'mpc-card-head')[0]
  assert.equal(byClassOf(cardHead, 'mpc-acts').length, 1, '动作在卡片头部（右上角）')
  assert.deepEqual(
    first.children
      .filter((child) => typeof child !== 'string')
      .map((child) => child.props.className),
    ['mpc-card-head', undefined, 'mpc-card-tags'],
    '标题动作、摘要、底部标签',
  )
  assert.deepEqual(
    second.children
      .filter((child) => typeof child !== 'string')
      .map((child) => child.props.className),
    ['mpc-card-head', undefined],
    '没有标签就不占底部这一行',
  )
  assert.equal(listOf(tree).props.role, 'list')
  assert.equal(listOf(tree).props['data-mpc-list'], 'mine')
  assert.equal(countOf(tree), 2)

  await click(byClass(tree, 'mpc-x')[0])
  assert.equal(panelOf(tree), undefined)
  assert.equal(globalThis.document.body.children.length, 0)
  assert.equal(trigger().props['data-open'], 'false')
  assert.equal(globalThis.document.activeElement, nodeOf('trigger'), '关闭后焦点回到触发按钮')
  assert.deepEqual(nodeOf('trigger').focusCalls.at(-1), { preventScroll: true })
  assert.equal(client.calls.length, 4, '关闭不重读')
  unmount()
})

/* -------------------------------------------------------------------------- */
/* 搜索与标签                                                                  */
/* -------------------------------------------------------------------------- */

test('搜索：列表按 120ms 防抖后的词筛选；标题、正文、标签整串命中；无匹配与空态文案不同；筛选后在标签行尾显示条数', async () => {
  const { tree, unmount } = await openPanel(createTools())
  const counts = () => byClass(tree, 'mpc-count').map(textOf)

  assert.deepEqual(counts(), [], '没筛选时不显示')
  change(searchOf(tree), '正文二')
  assert.equal(countOf(tree), 2, '防抖窗口内列表不变')
  await wait(160)
  assert.equal(countOf(tree), 1)
  assert.deepEqual(counts(), [copy.filtered(1)])
  assert.deepEqual(idsOf(tree), ['mine-2222222222222222'])

  change(searchOf(tree), '本地')
  await wait(160)
  assert.deepEqual(idsOf(tree), ['mine-1111111111111111', 'mine-2222222222222222'])

  change(searchOf(tree), '研发')
  await wait(160)
  assert.deepEqual(idsOf(tree), ['mine-1111111111111111'])

  change(searchOf(tree), '一正文')
  await wait(160)
  assert.equal(countOf(tree), 0)
  assert.equal(listOf(tree).props['data-count'], '0')
  assert.equal(textOf(byClass(tree, 'mpc-empty')[0]), copy.noMatch)
  assert.deepEqual(counts(), [copy.filtered(0)])

  change(searchOf(tree), '  ')
  await wait(160)
  assert.equal(countOf(tree), 2)
  assert.equal(byClass(tree, 'mpc-empty').length, 0)
  assert.deepEqual(counts(), [], '空白搜索词不算筛选')

  // 连续输入只按最后那个词筛
  change(searchOf(tree), '正文一')
  change(searchOf(tree), '正文二')
  await wait(160)
  assert.deepEqual(idsOf(tree), ['mine-2222222222222222'])
  unmount()
})

test('标签行：单选带计数，计数按全部卡片算；再点一次取消', async () => {
  const { tree, unmount } = await openPanel(createTools())

  await click(chipsOf(tree)[1])
  assert.deepEqual(idsOf(tree), ['mine-1111111111111111'])
  assert.deepEqual(byClass(tree, 'mpc-count').map(textOf), [copy.filtered(1)], '按标签筛也算筛选')
  assert.deepEqual(
    chipsOf(tree).map((chip) => chip.props['aria-pressed']),
    ['false', 'true'],
  )

  change(searchOf(tree), '正文一')
  await wait(160)
  assert.deepEqual(chipsOf(tree).map(textOf), [`${copy.allTags}2`, '研发1'], '计数不受搜索影响')

  await click(chipsOf(tree)[1])
  assert.deepEqual(
    chipsOf(tree).map((chip) => chip.props['aria-pressed']),
    ['true', 'false'],
  )
  assert.deepEqual(idsOf(tree), ['mine-1111111111111111'], '搜索词还在')
  change(searchOf(tree), '')
  await wait(160)
  assert.deepEqual(idsOf(tree), ['mine-1111111111111111', 'mine-2222222222222222'])
  unmount()
})

/* -------------------------------------------------------------------------- */
/* 新建 / 编辑 / 校验 / 删除                                                   */
/* -------------------------------------------------------------------------- */

test('新建：写入后重读我的列表，新条目排末尾并成为当前项', async () => {
  const client = createTools()
  const { tree, unmount } = await openPanel(client)
  const form = () => byHook(tree, 'data-mpc-editor', 'true')[0]

  await click(actOf(tree, 'new')[0])
  assert.equal(panelOf(tree).props['data-mode'], 'edit')
  assert.equal(form().findAllByType('h5').length, 0, '编辑器没有标题行，字段靠占位符')
  assert.equal(form().props.id, 'mpc-editor-form')
  assert.deepEqual(
    panelOf(tree)
      .children.filter((child) => typeof child !== 'string')
      .map((child) => child.props.className),
    ['mpc-head', 'mpc-body', 'mpc-foot'],
    '编辑器不渲染筛选行，其余三段与列表视图相同',
  )
  assert.deepEqual(
    byClass(tree, 'mpc-row')[0]
      .findAllByType('input')
      .map((input) => input.props['data-mpc-field']),
    ['title', 'tags'],
    '标题与标签并排',
  )
  assert.deepEqual(
    ['title', 'tags', 'text', 'tips'].map((name) => [
      fieldOf(tree, name).props['aria-label'],
      fieldOf(tree, name).props.placeholder,
    ]),
    [
      [copy.editor.titleLabel, copy.editor.titlePlaceholder],
      [copy.editor.tagsLabel, copy.editor.tagsPlaceholder],
      [copy.editor.textLabel, copy.editor.textPlaceholder],
      [copy.editor.tipsLabel, copy.editor.tipsPlaceholder],
    ],
  )
  assert.deepEqual(
    form()
      .findAllByType('textarea')
      .map((input) => input.props['data-mpc-field']),
    ['text', 'tips'],
    '提示框在正文下面',
  )
  assert.equal(fieldOf(tree, 'tips').props.rows, 3, '提示框三行高')
  assert.equal(byClass(tree, 'mpc-field-tips').length, 1, '提示框有自己的紧凑样式')
  assert.equal(fieldOf(tree, 'title').props.value, '')
  assert.equal(fieldOf(tree, 'tags').props.value, '')
  assert.equal(fieldOf(tree, 'text').props.value, '')
  assert.equal(fieldOf(tree, 'tips').props.value, '')
  assert.equal(infoText(tree), `${copy.editor.variablesNone} · ${copy.editor.saveHint}`)
  // 保存与取消在表头右侧；保存按钮在表单外，用 form 属性关联
  const save = actOf(tree, 'editor-save')[0]
  const cancel = actOf(tree, 'editor-cancel')[0]
  assert.equal(save.props.type, 'submit')
  assert.equal(save.props.form, 'mpc-editor-form')
  assert.equal(save.props.className, 'mpc-btn mpc-btn-primary')
  assert.equal(textOf(save), copy.editor.save)
  assert.equal(save.findAllByType('svg').length, 1, '保存带勾图标')
  assert.equal(cancel.props.type, 'button')
  assert.equal(textOf(cancel), '', '取消是图标按钮')
  assert.equal(cancel.props['aria-label'], copy.editor.cancel)
  assert.equal(globalThis.document.activeElement, nodeOf('field', 'title'))
  assert.equal(byClass(tree, 'mpc-card').length, 0, '编辑时列表不渲染')

  change(fieldOf(tree, 'title'), '  新条目  ')
  change(fieldOf(tree, 'tags'), '研发， 写作 ,研发')
  change(fieldOf(tree, 'text'), '新正文 {{名字}}')
  change(fieldOf(tree, 'tips'), '来源 https://example.com/c\n用法：先改主题')
  assert.equal(infoText(tree), `${copy.editor.variablesFound(1)} · ${copy.editor.saveHint}`)

  await submit(form())
  assert.deepEqual(client.last('create-prompt').input, {
    title: '新条目',
    text: '新正文 {{名字}}',
    tips: '来源 https://example.com/c\n用法：先改主题',
    tags: ['研发', '写作'],
  })
  assert.equal(client.last('create-prompt').options, undefined, '写操作不带取消信号')
  assert.equal(client.count('update-prompt'), 0)
  assert.equal(client.count('list-mine'), 2, '写入后重读')
  assert.equal(panelOf(tree).props['data-mode'], 'list')
  assert.deepEqual(idsOf(tree), ['mine-1111111111111111', 'mine-2222222222222222', 'mine-new-0001'])
  assert.equal(
    cardAct(tree, 'mine-new-0001', 'tips').props['aria-label'],
    copy.card.tips,
    '新条目带提示图标',
  )
  assert.deepEqual(
    activeFlags(tree),
    ['false', 'false', 'false'],
    '新条目成为当前项并滚进视野，但没按过键盘不高亮',
  )
  assert.equal(infoText(tree), copy.editor.created('新条目'))
  assert.equal(infoTone(tree), 'good')
  assert.ok(
    nodeOf('list').hits.some(
      (hit) =>
        hit.selector === '[data-mpc-card="mine-new-0001"]' && hit.options.block === 'nearest',
    ),
    '刚写入的卡片滚进视野',
  )
  unmount()
})

test('编辑：内容变了 id 就变、统计从 0 重计；原样保存与只改提示 id 不变、统计保留', async () => {
  const client = createTools()
  const { tree, unmount } = await openPanel(client)
  const form = () => byHook(tree, 'data-mpc-editor', 'true')[0]
  const tips = '来源 https://example.com/a\n用法：先改主题'

  await click(cardAct(tree, 'mine-1111111111111111', 'edit'))
  assert.equal(form().findAllByType('h5').length, 0, '编辑与新建是同一个编辑器，没有标题行')
  assert.equal(fieldOf(tree, 'title').props.value, '本地一')
  assert.equal(fieldOf(tree, 'tags').props.value, '研发')
  assert.equal(fieldOf(tree, 'text').props.value, '正文一')
  assert.equal(fieldOf(tree, 'tips').props.value, tips, '提示预填进编辑框')

  change(fieldOf(tree, 'text'), '改过的正文')
  await submit(form())
  assert.deepEqual(client.last('update-prompt').input, {
    id: 'mine-1111111111111111',
    title: '本地一',
    text: '改过的正文',
    tips,
    tags: ['研发'],
  })
  assert.equal(client.count('create-prompt'), 0)
  assert.equal(infoText(tree), copy.editor.updated('本地一', true))
  assert.deepEqual(idsOf(tree), ['mine-1111111111111111-r0001', 'mine-2222222222222222'])
  assert.deepEqual(badgesOf(tree), ['2'], '统计归零后不显示角标；第二条的键入 2 还在')

  await click(cardAct(tree, 'mine-2222222222222222', 'edit'))
  assert.equal(fieldOf(tree, 'tips').props.value, '', '没有提示时编辑框为空')
  await submit(form())
  assert.deepEqual(client.last('update-prompt').input, {
    id: 'mine-2222222222222222',
    title: '本地二',
    text: '正文二 {{名字}}',
    tips: '',
    tags: [],
  })
  assert.equal(infoText(tree), copy.editor.updated('本地二', false))
  assert.deepEqual(idsOf(tree), ['mine-1111111111111111-r0001', 'mine-2222222222222222'])
  assert.deepEqual(badgesOf(tree), ['2'], '原样保存不动统计')

  // 只改提示：id 不变、统计保留，卡片上多出提示图标
  assert.equal(cardAct(tree, 'mine-2222222222222222', 'tips'), undefined)
  await click(cardAct(tree, 'mine-2222222222222222', 'edit'))
  change(fieldOf(tree, 'tips'), '来源 https://example.com/b')
  await submit(form())
  assert.deepEqual(client.last('update-prompt').input, {
    id: 'mine-2222222222222222',
    title: '本地二',
    text: '正文二 {{名字}}',
    tips: '来源 https://example.com/b',
    tags: [],
  })
  assert.equal(infoText(tree), copy.editor.updated('本地二', false), '只改提示不算内容变了')
  assert.deepEqual(idsOf(tree), ['mine-1111111111111111-r0001', 'mine-2222222222222222'])
  assert.deepEqual(badgesOf(tree), ['2'], '只改提示不重置统计')
  assert.equal(cardAct(tree, 'mine-2222222222222222', 'tips').props['aria-label'], copy.card.tips)

  // 把提示清空：图标消失，id 与统计仍然不动
  await click(cardAct(tree, 'mine-2222222222222222', 'edit'))
  change(fieldOf(tree, 'tips'), '   ')
  await submit(form())
  assert.equal(client.last('update-prompt').input.tips, '   ', '空白提示原样交给工具层')
  assert.equal(infoText(tree), copy.editor.updated('本地二', false))
  assert.equal(cardAct(tree, 'mine-2222222222222222', 'tips'), undefined, '清空后不显示提示图标')
  assert.deepEqual(badgesOf(tree), ['2'])
  unmount()
})

test('编辑器校验：标题空、正文空、提示超长、标签超长、标签超过 8 个都不发请求，并说出原因', async () => {
  const client = createTools()
  const { tree, unmount } = await openPanel(client)
  await click(actOf(tree, 'new')[0])
  const form = () => byHook(tree, 'data-mpc-editor', 'true')[0]

  change(fieldOf(tree, 'text'), '正文')
  await submit(form())
  assert.equal(infoText(tree), copy.editor.titleEmpty)
  assert.equal(infoTone(tree), 'warn')
  assert.equal(panelOf(tree).props['data-mode'], 'edit')

  change(fieldOf(tree, 'title'), '标题')
  change(fieldOf(tree, 'text'), '   \n ')
  await submit(form())
  assert.equal(infoText(tree), copy.editor.textEmpty)

  change(fieldOf(tree, 'text'), '正文')
  change(fieldOf(tree, 'tips'), 'x'.repeat(8193))
  await submit(form())
  assert.equal(infoText(tree), copy.editor.tipsLong)
  assert.equal(client.count('create-prompt'), 0)

  change(fieldOf(tree, 'tips'), '')
  change(fieldOf(tree, 'tags'), `研发,${'x'.repeat(33)}`)
  await submit(form())
  assert.equal(infoText(tree), copy.editor.tagLong('x'.repeat(33)))

  const nine = Array.from({ length: 9 }, (_, index) => `t${index}`)
  change(fieldOf(tree, 'tags'), nine.join(','))
  await submit(form())
  assert.equal(infoText(tree), copy.editor.tagsTooMany(9))
  assert.equal(client.count('create-prompt'), 0, '超限不静默截断，也不发请求')

  const eight = [...nine.slice(0, 7), 'y'.repeat(32)]
  change(fieldOf(tree, 'tags'), eight.join(','))
  await submit(form())
  assert.equal(client.count('create-prompt'), 1)
  assert.deepEqual(client.last('create-prompt').input.tags, eight)
  unmount()
})

test('删除：第一次只进入确认，第二次才落盘并重读；别的操作会撤掉确认', async () => {
  const client = createTools()
  const { tree, unmount } = await openPanel(client)
  const del = () => cardAct(tree, 'mine-1111111111111111', 'delete')
  const other = () => cardAct(tree, 'mine-2222222222222222', 'delete')

  await click(del())
  assert.equal(del().props['aria-label'], copy.card.confirmDelete, '图标不变，文字换成确认')
  assert.equal(del().props.title, copy.card.confirmDelete)
  assert.equal(del().props['data-armed'], 'true')
  assert.equal(other().props['data-armed'], 'false')
  assert.equal(client.count('delete-prompt'), 0)

  await click(other())
  assert.equal(del().props['data-armed'], 'false')
  assert.equal(other().props['data-armed'], 'true')

  change(searchOf(tree), '')
  assert.equal(other().props['data-armed'], 'false', '搜索框一动就撤掉确认')

  await click(del())
  await click(del())
  assert.deepEqual(client.last('delete-prompt').input, { id: 'mine-1111111111111111' })
  assert.equal(client.count('list-mine'), 2)
  assert.deepEqual(idsOf(tree), ['mine-2222222222222222'])
  assert.equal(infoText(tree), copy.editor.removed('本地一'))
  unmount()
})

test('工具拒绝与重读失败：原样说出工具给的原因；被拒绝时留在编辑器且不重读；删除失败撤掉确认', async () => {
  const rejected = createTools({
    'create-prompt': () => {
      throw { details: { message: 'prompts.json 不是合法 JSON。' } }
    },
  })
  const first = await openPanel(rejected)
  await click(actOf(first.tree, 'new')[0])
  change(fieldOf(first.tree, 'title'), '写到一半')
  change(fieldOf(first.tree, 'text'), '正文一')
  await submit(byHook(first.tree, 'data-mpc-editor', 'true')[0])
  assert.equal(infoText(first.tree), 'prompts.json 不是合法 JSON。')
  assert.equal(infoTone(first.tree), 'warn')
  assert.equal(first.client.count('list-mine'), 1, '被拒绝不重读')
  assert.equal(panelOf(first.tree).props['data-mode'], 'edit', '留在编辑器里')
  assert.equal(fieldOf(first.tree, 'text').props.value, '正文一', '草稿还在')
  first.unmount()

  let rounds = 0
  const rereadFailed = createTools({
    'list-mine': (input, store) => {
      rounds += 1
      if (rounds === 2) throw new Error('重读失败')
      return {
        ...MINE,
        homeDataResolved: store.settings.homeDataResolved,
        prompts: store.mine.map((item) => ({ ...item, tags: [...item.tags] })),
      }
    },
  })
  const second = await openPanel(rereadFailed)
  await click(actOf(second.tree, 'new')[0])
  change(fieldOf(second.tree, 'title'), '写进去了')
  change(fieldOf(second.tree, 'text'), '正文')
  await submit(byHook(second.tree, 'data-mpc-editor', 'true')[0])
  assert.equal(second.client.count('create-prompt'), 1)
  assert.equal(panelOf(second.tree).props['data-mode'], 'list', '写入成功就离开编辑器')
  assert.equal(
    infoText(second.tree),
    copy.rereadFailed(copy.editor.created('写进去了'), '重读失败'),
  )
  assert.equal(infoTone(second.tree), 'warn')
  assert.deepEqual(
    idsOf(second.tree),
    ['mine-1111111111111111', 'mine-2222222222222222'],
    '列表还是旧的',
  )
  second.unmount()

  const deleteFailed = createTools({
    'delete-prompt': () => {
      throw { details: { message: 'prompts.json 写不进去' } }
    },
  })
  const third = await openPanel(deleteFailed)
  await click(cardAct(third.tree, 'mine-1111111111111111', 'delete'))
  await click(cardAct(third.tree, 'mine-1111111111111111', 'delete'))
  assert.equal(infoText(third.tree), 'prompts.json 写不进去')
  assert.equal(
    cardAct(third.tree, 'mine-1111111111111111', 'delete').props['data-armed'],
    'false',
    '失败后撤掉确认',
  )
  assert.equal(third.client.count('list-mine'), 1)
  assert.deepEqual(idsOf(third.tree), ['mine-1111111111111111', 'mine-2222222222222222'])
  third.unmount()
})

/* -------------------------------------------------------------------------- */
/* 复制与插入                                                                  */
/* -------------------------------------------------------------------------- */

test('复制：写剪贴板后记一次 copy 并回写次数；按钮 900ms 后复位；剪贴板不可用或被拒都不记账', async () => {
  const client = createTools()
  const { tree, unmount } = await openPanel(client)
  const written = []
  setClipboard({
    writeText: async (text) => {
      written.push(text)
    },
  })
  const copyButton = () => cardAct(tree, 'mine-1111111111111111', 'copy')

  await click(copyButton())
  assert.deepEqual(written, ['正文一'], '只复制正文，不带提示')
  assert.deepEqual(client.last('record-event').input, { id: 'mine-1111111111111111', kind: 'copy' })
  assert.equal(client.last('record-event').options, undefined)
  assert.equal(copyButton().props['aria-label'], copy.card.copied, '复制后图标变勾')
  assert.equal(cardAct(tree, 'mine-2222222222222222', 'copy').props['aria-label'], copy.card.copy)
  assert.deepEqual(badgeOf(tree, 'mine-1111111111111111', 'copy'), ['4'], '复制角标 3 → 4')
  assert.equal(infoText(tree), copy.info.mineReady(2), '复制不弹提示')

  await wait(950)
  assert.equal(copyButton().props['aria-label'], copy.card.copy)

  setClipboard({
    writeText: async () => {
      throw new Error('denied')
    },
  })
  await click(copyButton())
  assert.equal(infoText(tree), copy.clipboard.rejected)
  assert.equal(infoTone(tree), 'warn')
  assert.equal(client.count('record-event'), 1)

  setClipboard(undefined)
  await click(copyButton())
  assert.equal(infoText(tree), copy.clipboard.unsupported)
  assert.equal(client.count('record-event'), 1)
  unmount()
})

test('插入：没有变量直接写进输入框，记一次 insert，关闭面板并把焦点交给输入框', async () => {
  const client = createTools()
  const host = createHost()
  const { tree, unmount } = await openPanel(client, host)

  await click(cardAct(tree, 'mine-1111111111111111', 'insert'))
  assert.equal(host.calls.capture, 1)
  assert.deepEqual(
    host.calls.insert,
    [{ text: '正文一', span: { start: 3, end: 7 }, self: 'host-actions' }],
    '只键入正文，不带提示',
  )
  assert.deepEqual(client.last('record-event').input, {
    id: 'mine-1111111111111111',
    kind: 'insert',
  })
  assert.equal(panelOf(tree), undefined)
  assert.equal(globalThis.document.body.children.length, 0)
  const input = nodeOf('trigger').composerInput
  assert.equal(globalThis.document.activeElement, input, '焦点回到会话输入框')
  assert.deepEqual(input.focusCalls, [{ preventScroll: true }])
  unmount()
})

test('插入：带 {{变量}} 的提示词也一步插入原文，不弹任何编辑框，记一次 insert 并关闭面板', async () => {
  const client = createTools()
  const host = createHost()
  const { tree, unmount } = await openPanel(client, host)

  await click(cardAct(tree, 'mine-2222222222222222', 'insert'))
  assert.deepEqual(
    host.calls.insert.map((call) => call.text),
    ['正文二 {{名字}}'],
    '变量原样进输入框',
  )
  assert.deepEqual(client.last('record-event').input, {
    id: 'mine-2222222222222222',
    kind: 'insert',
  })
  assert.equal(panelOf(tree), undefined)
  assert.equal(byHook(tree, 'data-mpc-vars', 'true').length, 0, '没有变量对话框')
  assert.equal(byClass(tree, 'mpc-dlg').length, 0)
  assert.equal(globalThis.document.body.children.length, 0)
  const input = nodeOf('trigger').composerInput
  assert.equal(globalThis.document.activeElement, input, '焦点回到会话输入框')
  assert.deepEqual(input.focusCalls, [{ preventScroll: true }])
  unmount()
})

test('插入失败：insertText 返回 false、动作抛错、没有 inputActions 都不记账，面板留着并提示', async () => {
  const client = createTools()

  const rejected = createHost({ insertText: () => false })
  const first = await openPanel(client, rejected)
  await click(cardAct(first.tree, 'mine-1111111111111111', 'insert'))
  assert.equal(infoText(first.tree), copy.insert.rejected)
  assert.equal(infoTone(first.tree), 'warn')
  assert.ok(panelOf(first.tree), '没插进去面板不关')
  assert.equal(client.count('record-event'), 0)
  first.unmount()

  const threw = createHost({
    insertText() {
      throw new Error('boom')
    },
  })
  const second = await openPanel(client, threw)
  await quiet(async () => {
    await click(cardAct(second.tree, 'mine-1111111111111111', 'insert'))
  })
  assert.equal(infoText(second.tree), copy.insert.rejected)
  assert.equal(client.count('record-event'), 0)
  second.unmount()

  const captureThrew = createHost({
    captureInsertion() {
      throw new Error('boom')
    },
  })
  const third = await openPanel(client, captureThrew)
  await quiet(async () => {
    await click(cardAct(third.tree, 'mine-1111111111111111', 'insert'))
  })
  assert.equal(infoText(third.tree), copy.insert.rejected)
  assert.equal(client.count('record-event'), 0)
  third.unmount()

  const none = createHost()
  delete none.host.inputActions
  const fourth = await openPanel(client, none)
  await click(cardAct(fourth.tree, 'mine-1111111111111111', 'insert'))
  assert.equal(infoText(fourth.tree), copy.insert.unavailable)
  assert.ok(panelOf(fourth.tree))
  assert.equal(client.count('record-event'), 0)
  fourth.unmount()
})

/* -------------------------------------------------------------------------- */
/* 快捷输入                                                                    */
/* -------------------------------------------------------------------------- */

const quickRowOf = (tree) => byHook(tree, 'data-mpc-quick', 'true')[0]
const quickTextsOf = (tree) => byClass(tree, 'mpc-q-text')
const quickSendsOf = (tree) => byClass(tree, 'mpc-q-send')
const quickPencilOf = (tree) => byClass(tree, 'mpc-quick-edit')[0]
const quickFormOf = (tree) => byHook(tree, 'data-mpc-qedit', 'true')[0]
const quickFieldsOf = (tree) =>
  tree.root
    .findAll((node) => isHost(node) && node.props['data-mpc-qfield'] !== undefined)
    .sort(
      (left, right) =>
        Number(left.props['data-mpc-qfield']) - Number(right.props['data-mpc-qfield']),
    )
const quickValuesOf = (tree) => quickFieldsOf(tree).map((field) => field.props.value)
const quickRowButtons = (tree, index) =>
  byHook(tree, 'data-mpc-qrow', String(index))[0].findAllByType('button')
const openQuick = (tree) => click(quickPencilOf(tree))
const submitQuick = (tree) => submit(quickFormOf(tree))

test('快捷输入：宿主没有提交入口时不显示这一行；有提交入口时在表头与筛选行之间显示，条目来自 read-quick', async () => {
  const without = await openPanel(createTools())
  assert.equal(quickRowOf(without.tree), undefined, '没有提交入口就没有这一行')
  assert.equal(byClass(without.tree, 'mpc-q').length, 0)
  without.unmount()

  const client = createTools({
    'read-quick': (input, s) => ({
      homeDataResolved: s.settings.homeDataResolved,
      path: QUICK_PATH,
      quick: [{ text: '继续' }, { text: '好的' }],
      missing: false,
      problem: '',
    }),
  })
  const { tree, unmount } = await openPanel(client, createHost({}, {}, true))
  assert.deepEqual(
    panelOf(tree)
      .children.filter((child) => typeof child !== 'string')
      .map((child) => child.props.className),
    ['mpc-head', 'mpc-quick', 'mpc-filters', 'mpc-body', 'mpc-foot'],
    '快捷行在表头与筛选行之间',
  )
  assert.equal(textOf(byClass(tree, 'mpc-quick-label')[0]), copy.quick.label)
  assert.deepEqual(
    byClass(tree, 'mpc-q').map((node) => node.props['data-mpc-q']),
    ['0', '1'],
  )
  const texts = quickTextsOf(tree)
  const sends = quickSendsOf(tree)
  assert.deepEqual(texts.map(textOf), ['继续', '好的'])
  assert.deepEqual(
    texts.map((button) => [button.props['aria-label'], button.props.title]),
    [
      [copy.quick.type('继续'), copy.quick.type('继续')],
      [copy.quick.type('好的'), copy.quick.type('好的')],
    ],
  )
  assert.deepEqual(
    sends.map((button) => [button.props['aria-label'], button.props.title]),
    [
      [copy.quick.send('继续'), copy.quick.send('继续')],
      [copy.quick.send('好的'), copy.quick.send('好的')],
    ],
  )
  assert.deepEqual(
    [...texts, ...sends].map((button) => button.props.disabled),
    [false, false, false, false],
  )
  assert.deepEqual(
    sends.map((button) => button.findAllByType('svg').length),
    [1, 1],
    '发送是图标按钮',
  )
  const pencil = quickPencilOf(tree)
  assert.equal(pencil.props['aria-label'], copy.quick.edit)
  assert.equal(pencil.props.title, copy.quick.edit)
  assert.equal(pencil.props['data-on'], 'false')
  assert.equal(pencil.props.disabled, false)
  assert.equal(client.count('read-quick'), 1)

  // 设置页签同样有这一行；进编辑器后不显示
  await click(tabOf(tree, 'settings'))
  assert.ok(quickRowOf(tree), '设置页也显示')
  await click(tabOf(tree, 'mine'))
  await click(actOf(tree, 'new')[0])
  assert.equal(panelOf(tree).props['data-mode'], 'edit')
  assert.equal(quickRowOf(tree), undefined, '编辑器里不显示')
  unmount()
})

test('快捷输入：点文字只键入输入框，点右侧图标键入并立即提交（草稿非空时另起一行）；成功后面板收起、不记账', async () => {
  const client = createTools()
  const typed = createHost({}, {}, true)
  const first = await openPanel(client, typed)
  assert.deepEqual(
    quickTextsOf(first.tree).map(textOf),
    [...model.DEFAULT_QUICK],
    '文件还不存在时显示内置条目',
  )
  assert.ok(client.last('read-quick').options.signal instanceof AbortSignal, '读取带取消信号')

  await click(quickTextsOf(first.tree)[0])
  assert.equal(typed.calls.capture, 1)
  assert.deepEqual(typed.calls.insert, [
    { text: '继续', span: { start: 3, end: 7 }, self: 'host-actions' },
  ])
  assert.equal(typed.calls.submit, 0, '点文字只键入，不提交')
  assert.equal(panelOf(first.tree), undefined, '键入成功后面板收起')
  assert.equal(client.count('record-event'), 0, '快捷输入不记使用次数')
  assert.equal(globalThis.document.activeElement, nodeOf('trigger').composerInput)
  first.unmount()

  const sent = createHost({}, {}, true)
  const second = await openPanel(client, sent)
  await click(quickSendsOf(second.tree)[1])
  assert.deepEqual(
    sent.calls.insert,
    [{ text: '\n好的', span: { start: 3, end: 7 }, self: 'host-actions' }],
    '草稿里已有内容时快捷文字另起一行',
  )
  assert.equal(sent.calls.submit, 1, '键入成功后立即提交')
  assert.equal(panelOf(second.tree), undefined)
  assert.equal(client.count('record-event'), 0)
  assert.equal(globalThis.document.activeElement, nodeOf('trigger').composerInput)
  second.unmount()
})

test('快捷输入：插入被拒、提交抛错、提交入口中途消失都不提交，面板留着并说明原因', async () => {
  const client = createTools()

  const rejected = createHost({ insertText: () => false }, {}, true)
  const first = await openPanel(client, rejected)
  await click(quickSendsOf(first.tree)[0])
  assert.equal(rejected.calls.submit, 0, '插入被拒就不提交')
  assert.equal(infoText(first.tree), copy.insert.rejected)
  assert.equal(infoTone(first.tree), 'warn')
  assert.ok(panelOf(first.tree), '没发出去面板不关')
  first.unmount()

  const threw = createHost(
    {
      submit() {
        throw new Error('boom')
      },
    },
    {},
    true,
  )
  const second = await openPanel(client, threw)
  await quiet(async () => {
    await click(quickSendsOf(second.tree)[0])
  })
  assert.equal(infoText(second.tree), copy.insert.rejected)
  assert.ok(panelOf(second.tree))
  second.unmount()

  // 面板开着时宿主换掉了输入动作（没有提交入口了）：这一行还在，发送按不可用处理
  const gone = createHost({}, {}, true)
  const third = await openPanel(client, gone)
  act(() =>
    third.tree.update(
      element(client, { sessionId: 'session-1', inputActions: createHost().host.inputActions }),
    ),
  )
  await flush()
  await click(quickSendsOf(third.tree)[0])
  assert.equal(infoText(third.tree), copy.quick.sendUnavailable)
  assert.equal(infoTone(third.tree), 'warn')
  assert.ok(panelOf(third.tree))
  third.unmount()
})

test('快捷输入：铅笔进编辑态，顶行是预览；增删、排序、改字后「完成」整表写入并重读；「取消」不写盘', async () => {
  const client = createTools()
  const { tree, unmount } = await openPanel(client, createHost({}, {}, true))
  assert.equal(client.count('read-quick'), 1)

  await openQuick(tree)
  assert.equal(panelOf(tree).props['data-mode'], 'quick-edit')
  assert.equal(byClass(tree, 'mpc-filters').length, 0, '编辑态不显示筛选行')
  assert.equal(globalThis.document.activeElement, nodeOf('qfield', '0'), '键盘交给第一行')
  // 表头：取消 + 完成；完成是表单外的提交按钮
  assert.deepEqual(
    byClass(tree, 'mpc-head-acts')[0]
      .findAllByType('button')
      .map((button) => button.props['data-mpc-act']),
    ['quick-cancel', 'quick-save'],
  )
  assert.equal(textOf(actOf(tree, 'quick-cancel')[0]), '', '取消是图标按钮')
  const done = actOf(tree, 'quick-save')[0]
  assert.equal(textOf(done), copy.quick.done)
  assert.equal(done.props.type, 'submit')
  assert.equal(done.props.form, quickFormOf(tree).props.id)
  // 顶部的行是预览：草稿原样、按钮不可点、铅笔高亮且禁用
  assert.deepEqual(quickTextsOf(tree).map(textOf), [...model.DEFAULT_QUICK])
  assert.ok(quickTextsOf(tree).every((button) => button.props.disabled))
  assert.ok(quickSendsOf(tree).every((button) => button.props.disabled))
  assert.equal(quickPencilOf(tree).props['data-on'], 'true')
  assert.equal(quickPencilOf(tree).props.disabled, true)
  // 编辑行：输入框 + 上移 / 下移 / 删除；首行不能上移，末行不能下移
  assert.deepEqual(quickValuesOf(tree), [...model.DEFAULT_QUICK])
  assert.deepEqual(
    quickRowButtons(tree, 0).map((button) => [
      button.props['aria-label'],
      Boolean(button.props.disabled),
    ]),
    [
      [copy.quick.up, true],
      [copy.quick.down, false],
      [copy.quick.remove, false],
    ],
  )
  assert.deepEqual(
    quickRowButtons(tree, 3).map((button) => [
      button.props['aria-label'],
      Boolean(button.props.disabled),
    ]),
    [
      [copy.quick.up, false],
      [copy.quick.down, true],
      [copy.quick.remove, false],
    ],
  )
  assert.equal(quickFieldsOf(tree)[0].props['aria-label'], copy.quick.rowLabel(1))
  assert.equal(quickFieldsOf(tree)[0].props.placeholder, copy.quick.placeholder)
  assert.equal(textOf(byClass(tree, 'mpc-qedit-note')[0]), copy.quick.note)
  const add = actOf(tree, 'add')[0]
  assert.equal(add.props.disabled, false)
  assert.equal(textOf(add), copy.quick.add)

  // 改第一条、加一条并填字、把新行上移一位、删掉第二行
  change(quickFieldsOf(tree)[0], '  继续吧  ')
  await click(actOf(tree, 'add')[0])
  change(quickFieldsOf(tree)[4], '收到')
  assert.deepEqual(
    quickTextsOf(tree).map(textOf),
    ['  继续吧  ', '好的', '确认', '下一步', '收到'],
    '预览跟着草稿走',
  )
  await click(quickRowButtons(tree, 4)[0])
  assert.deepEqual(quickValuesOf(tree), ['  继续吧  ', '好的', '确认', '收到', '下一步'])
  await click(quickRowButtons(tree, 1)[2])
  assert.deepEqual(quickValuesOf(tree), ['  继续吧  ', '确认', '收到', '下一步'])
  assert.deepEqual(quickTextsOf(tree).map(textOf), ['  继续吧  ', '确认', '收到', '下一步'])

  // 完成：整理后整表写入，再重读；回到列表
  await submitQuick(tree)
  assert.equal(client.count('write-quick'), 1)
  assert.deepEqual(client.last('write-quick').input, {
    quick: [{ text: '继续吧' }, { text: '确认' }, { text: '收到' }, { text: '下一步' }],
  })
  assert.equal(client.count('read-quick'), 2, '写完重读')
  assert.deepEqual(client.store.quick, {
    entries: ['继续吧', '确认', '收到', '下一步'],
    missing: false,
    problem: '',
  })
  assert.equal(panelOf(tree).props['data-mode'], 'list')
  assert.equal(quickFormOf(tree), undefined)
  assert.deepEqual(quickTextsOf(tree).map(textOf), ['继续吧', '确认', '收到', '下一步'])
  assert.equal(infoText(tree), copy.quick.saved(4, 0))
  assert.equal(infoTone(tree), 'good')

  // 再进编辑态改一个字后取消：不写盘，草稿丢弃
  await openQuick(tree)
  change(quickFieldsOf(tree)[1], '不保存')
  await click(actOf(tree, 'quick-cancel')[0])
  assert.equal(client.count('write-quick'), 1, '取消不写盘')
  assert.equal(panelOf(tree).props['data-mode'], 'list')
  assert.deepEqual(quickTextsOf(tree).map(textOf), ['继续吧', '确认', '收到', '下一步'])

  // 键盘：⌘/Ctrl+Enter 完成；方向键不导航列表
  await openQuick(tree)
  change(quickFieldsOf(tree)[0], '继续')
  press('ArrowDown')
  assert.ok(quickFormOf(tree), '编辑态里方向键不导航列表')
  press('Enter', { metaKey: true })
  await flush()
  assert.equal(client.count('write-quick'), 2)
  assert.deepEqual(client.store.quick.entries, ['继续', '确认', '收到', '下一步'])
  unmount()
})

test('快捷输入：编辑态有改动时拒绝关闭、切页签与新建；空行在预览里显示「（空）」；到 12 条不能再加；文件读不了时不覆盖', async () => {
  const client = createTools()
  const { tree, unmount } = await openPanel(client, createHost({}, {}, true))
  await openQuick(tree)
  change(quickFieldsOf(tree)[0], '改了')

  const escape = press('Escape')
  assert.equal(escape.defaultPrevented, true)
  assert.ok(panelOf(tree), '有未保存改动时 Esc 关不掉')
  assert.equal(infoText(tree), copy.guard.close)

  await click(tabOf(tree, 'public'))
  assert.equal(panelOf(tree).props['data-tab'], 'mine')
  assert.equal(infoText(tree), copy.guard.quick)

  assert.equal(
    actOf(tree, 'new').length,
    0,
    '编辑态表头没有「新建」：不会在丢掉草稿的情况下再开一条',
  )

  await click(triggerOf(tree))
  assert.ok(panelOf(tree), '点触发按钮也关不掉')
  pointerDown({})
  assert.ok(panelOf(tree), '点面板外也关不掉')
  assert.deepEqual(quickValuesOf(tree), ['改了', '好的', '确认', '下一步'], '草稿没有丢')

  // 取消之后没有未保存改动：Esc 正常收起面板
  await click(actOf(tree, 'quick-cancel')[0])
  assert.equal(panelOf(tree).props['data-mode'], 'list')
  press('Escape')
  assert.equal(panelOf(tree), undefined)
  unmount()

  // 空行与上限
  const second = await openPanel(client, createHost({}, {}, true))
  await openQuick(second.tree)
  await click(actOf(second.tree, 'add')[0])
  assert.deepEqual(
    quickTextsOf(second.tree).map(textOf),
    [...model.DEFAULT_QUICK, copy.quick.empty],
    '空行在预览里显示「（空）」',
  )
  assert.equal(quickTextsOf(second.tree).at(-1).props.disabled, true)
  for (let index = 4; index < model.QUICK_LIMIT; index += 1) {
    await click(actOf(second.tree, 'add')[0])
  }
  assert.equal(quickValuesOf(second.tree).length, model.QUICK_LIMIT)
  assert.equal(actOf(second.tree, 'add')[0].props.disabled, true, '到 12 条不能再加')
  await submitQuick(second.tree)
  assert.deepEqual(client.last('write-quick').input, {
    quick: model.DEFAULT_QUICK.map((text) => ({ text })),
  })
  assert.equal(infoText(second.tree), copy.quick.saved(4, 8), '空行被去掉，并报去掉的条数')
  second.unmount()

  // 现有文件读不出来：显示内置条目，说明里写清原因，「完成」不覆盖
  const broken = createTools({
    'read-quick': (input, s) => ({
      homeDataResolved: s.settings.homeDataResolved,
      path: QUICK_PATH,
      quick: [],
      missing: false,
      problem: '不是 JSON',
    }),
  })
  const third = await openPanel(broken, createHost({}, {}, true))
  assert.deepEqual(quickTextsOf(third.tree).map(textOf), [...model.DEFAULT_QUICK])
  await openQuick(third.tree)
  assert.equal(textOf(byClass(third.tree, 'mpc-qedit-note')[0]), copy.quick.broken('不是 JSON'))
  change(quickFieldsOf(third.tree)[0], '改了')
  await submitQuick(third.tree)
  assert.equal(broken.count('write-quick'), 0, '读不了就不写盘')
  assert.equal(infoText(third.tree), copy.quick.broken('不是 JSON'))
  assert.equal(infoTone(third.tree), 'warn')
  assert.equal(panelOf(third.tree).props['data-mode'], 'quick-edit', '留在编辑态')
  third.unmount()

  // 写入失败：说出原因，草稿留着
  const failing = createTools({
    'write-quick': () => {
      throw { details: { message: '没有写入权限' } }
    },
  })
  const fourth = await openPanel(failing, createHost({}, {}, true))
  await openQuick(fourth.tree)
  change(quickFieldsOf(fourth.tree)[0], '改了')
  await submitQuick(fourth.tree)
  assert.equal(infoText(fourth.tree), copy.quick.saveFailed('没有写入权限'))
  assert.equal(infoTone(fourth.tree), 'warn')
  assert.equal(panelOf(fourth.tree).props['data-mode'], 'quick-edit')
  assert.deepEqual(quickValuesOf(fourth.tree), ['改了', '好的', '确认', '下一步'])
  fourth.unmount()

  // 读取失败：提示原因，照常显示内置条目
  const unreadable = createTools({
    'read-quick': () => {
      throw new Error('没有权限')
    },
  })
  const fifth = await openPanel(unreadable, createHost({}, {}, true))
  assert.equal(infoText(fifth.tree), copy.quick.readFailed('没有权限'))
  assert.equal(infoTone(fifth.tree), 'warn')
  assert.deepEqual(quickTextsOf(fifth.tree).map(textOf), [...model.DEFAULT_QUICK])
  fifth.unmount()
})

/* -------------------------------------------------------------------------- */
/* 公共页签与立即刷新                                                          */
/* -------------------------------------------------------------------------- */

test('公共页签：shared 与 dynamic 合成一个只读列表；shared 用锁形图标、dynamic 显示来源文字；卡片版式与「我的」一致', async () => {
  const { tree, unmount, host } = await openPanel(createTools())
  await click(tabOf(tree, 'public'))

  assert.equal(panelOf(tree).props['data-tab'], 'public')
  assert.deepEqual(idsOf(tree), ['shared-aaaaaaaaaaaaaaaa', 'dynamic-cccccccccccccccc'])

  const sharedId = 'shared-aaaaaaaaaaaaaaaa'
  const dynamicId = 'dynamic-cccccccccccccccc'
  const shared = cardOf(tree, sharedId)
  const dynamic = cardOf(tree, dynamicId)
  const sharedOnly = copy.origin.sharedReadonly('shared.json')
  const classNames = (node) =>
    node.children.filter((child) => typeof child !== 'string').map((child) => child.props.className)

  // 来源：shared.json 是锁形图标，文字只在悬停提示与无障碍标签里；dynamic 仍显示来源文字
  const locks = byClass(tree, 'mpc-lock')
  assert.equal(locks.length, 1)
  assert.equal(locks[0].props.role, 'img')
  assert.equal(locks[0].props['aria-label'], sharedOnly)
  assert.equal(locks[0].props.title, sharedOnly)
  assert.equal(textOf(locks[0]), '', '锁形图标不写文字')
  assert.equal(locks[0].findAllByType('svg').length, 1)
  assert.deepEqual(
    byClass(tree, 'mpc-src').map((node) => [textOf(node), node.props.title]),
    [[copy.origin.dynamic('订阅 A'), PUBLIC.dynamic.path]],
    '来源文字只剩 dynamic 那一行',
  )
  assert.equal(actOf(tree, 'edit').length, 0)
  assert.equal(actOf(tree, 'delete').length, 0)
  assert.equal(actOf(tree, 'new').length, 0)
  assert.equal(actOf(tree, 'add').length, 2, '两张公共卡片都有「添加到我的」')
  assert.equal(
    actOf(tree, 'tips').length,
    2,
    'shared.json 存了提示段，dynamic.json 由来源派生：两张都有提示图标',
  )
  assert.equal(cardAct(tree, sharedId, 'tips').props['aria-label'], copy.card.tips)
  assert.equal(cardAct(tree, sharedId, 'tips').props.title, copy.card.tips)
  assert.equal(cardAct(tree, dynamicId, 'tips').props['aria-label'], copy.card.tips)
  assert.equal(cardAct(tree, dynamicId, 'tips').props.title, copy.card.tips)
  assert.deepEqual(
    byClassOf(shared, 'mpc-acts')[0]
      .findAllByType('button')
      .map((button) => button.props['data-mpc-act']),
    ['add', 'tips', 'copy', 'insert'],
    '动作顺序：添加到我的、提示、复制、键入',
  )
  assert.equal(actOf(tree, 'copy').length, 2)
  assert.equal(actOf(tree, 'insert').length, 2)
  assert.deepEqual(chipsOf(tree).map(textOf), [`${copy.allTags}2`, '写作1', '研发1'])
  assert.equal(byClass(tree, 'mpc-uses').length, 0, '公共卡片左下角没有统计行')

  // 角标规则与「我的」相同：复制 1 次、键入 2 次各显示在对应图标上，0 不显示
  assert.deepEqual(badgesOf(tree), ['1', '2'])
  assert.deepEqual(badgeOf(tree, sharedId, 'copy'), ['1'])
  assert.deepEqual(badgeOf(tree, sharedId, 'insert'), [])
  assert.deepEqual(badgeOf(tree, dynamicId, 'copy'), [])
  assert.deepEqual(badgeOf(tree, dynamicId, 'insert'), ['2'])

  // 标题行只放标题；标签在卡片最下面一行
  assert.deepEqual(
    cardsOf(tree).map((card) => textOf(card.findAllByType('h4')[0])),
    ['公共一', 'Bot 一'],
    '公共卡片标题行只有标题',
  )
  assert.deepEqual(classNames(shared), ['mpc-card-head', undefined, 'mpc-card-foot'])
  assert.deepEqual(classNames(dynamic), ['mpc-card-head', undefined, 'mpc-card-foot'])
  assert.deepEqual(classNames(byClassOf(shared, 'mpc-card-foot')[0]), ['mpc-lock', 'mpc-card-tags'])
  assert.deepEqual(classNames(byClassOf(dynamic, 'mpc-card-foot')[0]), ['mpc-src', 'mpc-card-tags'])
  assert.equal(
    byClassOf(byClassOf(shared, 'mpc-card-head')[0], 'mpc-tag').length,
    0,
    '标签不在标题行',
  )
  assert.deepEqual(byClassOf(shared, 'mpc-card-tags').map(textOf), ['写作'])
  assert.deepEqual(byClassOf(dynamic, 'mpc-card-tags').map(textOf), ['研发'])
  assert.equal(textOf(shared.findAllByType('p')[0]), '公共正文', '提示段不进正文')
  assert.equal(textOf(shared).includes('example.com/s'), false, '来源与用法不出现在卡片上')

  assert.equal(infoText(tree), copy.info.publicReady(1, 1, model.refreshLabel(PUBLIC)))
  assert.equal(listOf(tree).props['data-mpc-list'], 'public')

  const refresh = actOf(tree, 'refresh')[0]
  assert.equal(textOf(refresh), '', '刷新是图标按钮')
  assert.equal(refresh.props['aria-label'], copy.refresh.idle)
  assert.equal(refresh.props.title, copy.refresh.idle)
  assert.equal(refresh.props.disabled, false)
  assert.equal(byClass(tree, 'mpc-tabs-ind')[0].props.style.transform, 'translateX(100%)')

  // 点开提示：浮层显示 shared.json 里的提示全文，按面板内坐标算落点后换算成视口坐标
  await click(cardAct(tree, sharedId, 'tips'))
  const pop = byHook(tree, 'data-mpc-tips', 'true')[0]
  assert.equal(
    textOf(byClassOf(pop, 'mpc-tips-text')[0]),
    '来源 https://example.com/s\n用法：直接复制',
  )
  assert.deepEqual(pop.props.style, {
    left: '651px',
    top: '351px',
    width: '260px',
    maxHeight: '60px',
  })
  assert.equal(
    byClassOf(byClassOf(shared, 'mpc-acts')[0], 'mpc-tips').length,
    1,
    '浮层挂在动作行里，不撑高卡片',
  )

  // dynamic 条目：提示段是读取侧由来源 / 链接 / 抓取时间派生的
  await click(cardAct(tree, sharedId, 'tips'))
  assert.equal(byHook(tree, 'data-mpc-tips', 'true').length, 0, '再点一次收起')
  await click(cardAct(tree, dynamicId, 'tips'))
  const dynamicPop = byHook(tree, 'data-mpc-tips', 'true')[0]
  assert.equal(textOf(byClassOf(dynamicPop, 'mpc-tips-text')[0]), DYNAMIC_TIPS)
  assert.deepEqual(dynamicPop.props.style, {
    left: '651px',
    top: '351px',
    width: '260px',
    maxHeight: '60px',
  })
  assert.equal(
    byClassOf(byClassOf(cardOf(tree, dynamicId), 'mpc-acts')[0], 'mpc-tips').length,
    1,
    'dynamic 的浮层同样挂在自己的动作行里',
  )
  await click(cardAct(tree, dynamicId, 'tips'))

  // 键入只用正文，不带提示
  await click(cardAct(tree, sharedId, 'insert'))
  assert.deepEqual(
    host.calls.insert,
    [{ text: '公共正文', span: { start: 3, end: 7 }, self: 'host-actions' }],
    '公共卡片只键入正文，不带提示',
  )
  assert.equal(panelOf(tree), undefined)
  unmount()
})

test('添加到我的：原样追加到 prompts.json，按钮变对勾并禁用，同时重读「我的」且不切页签；dynamic 用派生提示', async () => {
  const client = createTools()
  const { tree, unmount } = await openPanel(client)
  await click(tabOf(tree, 'public'))
  const sharedId = 'shared-aaaaaaaaaaaaaaaa'
  const dynamicId = 'dynamic-cccccccccccccccc'
  const addOf = (id) => cardAct(tree, id, 'add')

  // 点击前：加号图标，文字只在 title 与 aria-label 里
  assert.equal(addOf(sharedId).props['aria-label'], copy.card.add)
  assert.equal(addOf(sharedId).props.title, copy.card.add)
  assert.equal(addOf(sharedId).props['data-added'], 'false')
  assert.equal(addOf(sharedId).props.disabled, false)
  assert.equal(textOfButton(addOf(sharedId)), '', '图标按钮不写文字')
  assert.equal(addOf(sharedId).findAllByType('svg').length, 1)
  assert.equal(client.count('create-prompt'), 0)

  await click(addOf(sharedId))

  assert.deepEqual(client.last('create-prompt').input, {
    title: '公共一',
    text: '公共正文',
    tips: '来源 https://example.com/s\n用法：直接复制',
    tags: ['写作'],
  })
  assert.equal(client.last('create-prompt').options, undefined, '写操作不带取消信号')
  assert.equal(addOf(sharedId).props['data-added'], 'true')
  assert.equal(addOf(sharedId).props.disabled, true)
  assert.equal(addOf(sharedId).props['aria-label'], copy.card.added)
  assert.equal(addOf(sharedId).props.title, copy.card.added)
  assert.equal(panelOf(tree).props['data-tab'], 'public', '不切页签')
  assert.equal(client.count('list-mine'), 2, '写成功后重读「我的」')
  assert.equal(infoText(tree), copy.card.addDone('公共一'))
  assert.equal(infoTone(tree), 'good')
  assert.equal(addOf(dynamicId).props['data-added'], 'false', '另一张卡片不受影响')

  // 已添加的按钮禁用：再点不会二次写入
  await click(addOf(sharedId))
  assert.equal(client.count('create-prompt'), 1)

  // dynamic 条目：提示用读取侧派生出来的，来源不丢
  await click(addOf(dynamicId))
  assert.deepEqual(client.last('create-prompt').input, {
    title: 'Bot 一',
    text: 'Bot 正文',
    tips: DYNAMIC_TIPS,
    tags: ['研发'],
  })

  await click(tabOf(tree, 'mine'))
  assert.deepEqual(idsOf(tree), [
    'mine-1111111111111111',
    'mine-2222222222222222',
    'mine-new-0001',
    'mine-new-0002',
  ])
  assert.equal(
    cardAct(tree, 'mine-new-0001', 'tips').props['aria-label'],
    copy.card.tips,
    '加进来的条目带提示段',
  )
  assert.equal(cardAct(tree, 'mine-new-0002', 'tips').props['aria-label'], copy.card.tips)
  unmount()
})

test('添加到我的：「我的」里已有同标题同正文的条目时按钮初始就是已添加，不重复写入', async () => {
  const client = createTools({
    'list-mine': (input, store) => ({
      ...MINE,
      prompts: [
        ...store.mine,
        mineRow('mine-9999999999999999', '公共一', '公共正文', ['别的标签']),
      ],
    }),
  })
  const { tree, unmount } = await openPanel(client)
  await click(tabOf(tree, 'public'))
  const sharedId = 'shared-aaaaaaaaaaaaaaaa'
  const dynamicId = 'dynamic-cccccccccccccccc'
  const addOf = (id) => cardAct(tree, id, 'add')

  assert.equal(addOf(sharedId).props['data-added'], 'true')
  assert.equal(addOf(sharedId).props.disabled, true)
  assert.equal(addOf(sharedId).props['aria-label'], copy.card.added)
  assert.equal(addOf(sharedId).props.title, copy.card.added)
  assert.equal(addOf(dynamicId).props['data-added'], 'false', '标题或正文不同就不算已添加')

  await click(addOf(sharedId))
  assert.equal(client.count('create-prompt'), 0)
  unmount()
})

test('添加到我的：写入失败说明原因且按钮不变；重读失败时按钮仍按已添加并说明原因', async () => {
  const failed = createTools({
    'create-prompt': () => {
      throw { details: { message: 'prompts.json 写不进去' } }
    },
  })
  const first = await openPanel(failed)
  await click(tabOf(first.tree, 'public'))
  const id = 'shared-aaaaaaaaaaaaaaaa'
  await click(cardAct(first.tree, id, 'add'))
  assert.equal(infoText(first.tree), 'prompts.json 写不进去')
  assert.equal(infoTone(first.tree), 'warn')
  assert.equal(cardAct(first.tree, id, 'add').props['data-added'], 'false')
  assert.equal(cardAct(first.tree, id, 'add').props.disabled, false)
  assert.equal(failed.count('list-mine'), 1, '写失败不重读')
  first.unmount()

  const rereadFailed = createTools({
    'list-mine': (input, store) => {
      if (store.mine.length > MINE.prompts.length) {
        throw { details: { message: 'prompts.json 读不出来' } }
      }
      return { ...MINE, prompts: store.mine.map((item) => ({ ...item, tags: [...item.tags] })) }
    },
  })
  const second = await openPanel(rereadFailed)
  await click(tabOf(second.tree, 'public'))
  await click(cardAct(second.tree, id, 'add'))
  assert.equal(rereadFailed.count('create-prompt'), 1)
  assert.equal(
    cardAct(second.tree, id, 'add').props['data-added'],
    'true',
    '写成功就生效，不等重读',
  )
  assert.equal(cardAct(second.tree, id, 'add').props.disabled, true)
  assert.equal(infoTone(second.tree), 'warn')
  assert.equal(
    infoText(second.tree),
    copy.rereadFailed(copy.card.addDone('公共一'), 'prompts.json 读不出来'),
  )
  await click(cardAct(second.tree, id, 'add'))
  assert.equal(rereadFailed.count('create-prompt'), 1, '重读失败也不会重复写入')
  second.unmount()
})

test('窄窗口：悬浮详情改到卡片下方并收窄到动作组以左，不再盖住卡片右上角的动作按钮', async () => {
  globalThis.window.innerWidth = 500
  const { tree, unmount } = await openPanel(createTools())
  const id = 'mine-1111111111111111'
  const card = { top: 200, left: 8, width: 230, height: 124, actsLeft: 240 }
  // 500 宽窗口里的卡片：量得到高度，也量得到动作组左缘
  const narrowBox = () => {
    const node = fakeElement()
    node.getBoundingClientRect = () => ({
      top: card.top,
      left: card.left,
      width: card.width,
      height: card.height,
    })
    node.querySelector = (selector) =>
      selector === '.mpc-acts' ? { getBoundingClientRect: () => ({ left: card.actsLeft }) } : null
    return node
  }

  act(() => cardOf(tree, id).props.onFocus({ currentTarget: narrowBox() }))
  const detail = detailOf(tree)
  assert.ok(detail, '焦点落在卡片上立刻出详情')
  assert.deepEqual(detail.props.style, {
    left: '8px',
    top: '332px',
    width: '224px',
    maxHeight: '258px',
  })
  // 详情在卡片下沿之下：与卡片不相交，按钮第一次点击就落得到
  assert.ok(Number(detail.props.style.top.slice(0, -2)) >= card.top + card.height + 8)
  // 下一行卡片的动作按钮在详情右边：详情右缘不越过动作组左缘
  assert.ok(Number(detail.props.style.left.slice(0, -2)) + 224 <= card.actsLeft)

  // 面板底下放不下：改到卡片上方
  act(() => listOf(tree).props.onScroll())
  assert.equal(detailOf(tree), undefined)
  act(() =>
    cardOf(tree, id).props.onFocus({
      currentTarget: Object.assign(narrowBox(), {
        getBoundingClientRect: () => ({
          top: 520,
          left: card.left,
          width: card.width,
          height: card.height,
        }),
      }),
    }),
  )
  assert.deepEqual(detailOf(tree).props.style, {
    left: '8px',
    top: '152px',
    width: '224px',
    maxHeight: '360px',
  })
  unmount()
})

test('立即刷新：只写待办；请求中按钮变「请求中…」，写进状态后变「已请求」并禁用', async () => {
  const gate = deferred()
  const client = createTools({
    'request-refresh': (input, store) => {
      store.pub.refresh = { ...store.pub.refresh, requestedAt: '2026-01-03T00:00:00.000Z' }
      return gate.promise
    },
  })
  const { tree, unmount } = await openPanel(client)
  await click(tabOf(tree, 'public'))
  const refresh = () => actOf(tree, 'refresh')[0]

  await click(refresh())
  assert.equal(refresh().props['aria-label'], copy.refresh.busy)
  assert.equal(refresh().props.disabled, true)
  assert.deepEqual(client.last('request-refresh').input, {})
  assert.equal(client.last('request-refresh').options, undefined)
  assert.equal(client.count('list-public'), 1, '还没落盘不重读')

  act(() => gate.resolve(structuredClone(client.store.pub.refresh)))
  await flush()
  assert.equal(client.count('list-public'), 2, '写完待办重读公共')
  assert.equal(refresh().props['aria-label'], copy.refresh.requested)
  assert.equal(refresh().props.disabled, true)
  assert.equal(
    refresh().props.title,
    copy.refresh.requested,
    '重读成功后按钮只跟 list-public 走，不带悬停时间',
  )
  assert.equal(infoText(tree), copy.refresh.done)
  assert.equal(infoTone(tree), 'good')

  await click(refresh())
  assert.equal(refresh().props.disabled, true)
  assert.equal(client.count('request-refresh'), 1, '已请求的按钮是禁用的，浏览器不会再派发点击')
  unmount()
})

test('立即刷新：写成功就立刻变「已请求」并禁用，不等重读；悬停显示这次请求的时间', async () => {
  const reread = deferred()
  let rounds = 0
  const client = createTools({
    'list-public': (input, store) => {
      rounds += 1
      return rounds === 2 ? reread.promise : structuredClone(store.pub)
    },
  })
  const { tree, unmount } = await openPanel(client)
  await click(tabOf(tree, 'public'))
  const refresh = () => actOf(tree, 'refresh')[0]
  const at = '2026-01-03T00:00:00.000Z'

  assert.equal(refresh().props.title, copy.refresh.idle)
  await click(refresh())
  assert.equal(client.count('request-refresh'), 1)
  assert.equal(client.count('list-public'), 2, '写完待办开始重读')
  assert.equal(refresh().props['aria-label'], copy.refresh.requested, '不等重读完成')
  assert.equal(refresh().props.disabled, true)
  assert.equal(refresh().props.title, copy.refresh.requestedAt(model.formatTime(at)))
  assert.equal(
    infoText(tree),
    copy.info.publicReady(1, 1, model.refreshLabel(PUBLIC)),
    '重读没回来之前信息条还是旧状态',
  )

  act(() => reread.resolve(structuredClone(client.store.pub)))
  await flush()
  assert.equal(refresh().props['aria-label'], copy.refresh.requested)
  assert.equal(refresh().props.disabled, true)
  assert.equal(refresh().props.title, copy.refresh.requested, '重读成功后回到只跟 list-public 走')
  assert.equal(infoText(tree), copy.refresh.done)
  unmount()
})

test('立即刷新：状态里没写进请求时间、写请求失败、重读失败都如实提示', async () => {
  const notRecorded = createTools({
    'request-refresh': () => ({ ...PUBLIC.refresh, requestedAt: '' }),
  })
  const first = await openPanel(notRecorded)
  await click(tabOf(first.tree, 'public'))
  await click(actOf(first.tree, 'refresh')[0])
  assert.equal(infoText(first.tree), copy.refresh.notRecorded)
  assert.equal(actOf(first.tree, 'refresh')[0].props['aria-label'], copy.refresh.idle)
  assert.equal(actOf(first.tree, 'refresh')[0].props.disabled, false)
  first.unmount()

  const failed = createTools({
    'request-refresh': () => {
      throw { details: { message: '状态文件写不进去' } }
    },
  })
  const second = await openPanel(failed)
  await click(tabOf(second.tree, 'public'))
  const secondRefresh = () => actOf(second.tree, 'refresh')[0]
  await click(secondRefresh())
  assert.equal(infoText(second.tree), copy.refresh.failed('状态文件写不进去'))
  assert.equal(second.client.count('list-public'), 1, '写失败不重读')
  assert.equal(secondRefresh().props['aria-label'], copy.refresh.idle)
  assert.equal(secondRefresh().props.disabled, false)
  await click(secondRefresh())
  assert.equal(second.client.count('request-refresh'), 2, '写失败后按钮仍可点')
  assert.equal(infoText(second.tree), copy.refresh.failed('状态文件写不进去'))
  second.unmount()

  // 写成功但重读失败：按钮停在「已请求」并禁用，信息条照旧给出重读失败的原因
  let rounds = 0
  const rereadFailed = createTools({
    'list-public': (input, store) => {
      rounds += 1
      if (rounds === 2) throw new Error('重读失败')
      return structuredClone(store.pub)
    },
  })
  const third = await openPanel(rereadFailed)
  await click(tabOf(third.tree, 'public'))
  const thirdRefresh = () => actOf(third.tree, 'refresh')[0]
  await click(thirdRefresh())
  assert.equal(infoText(third.tree), copy.refresh.rereadFailed('重读失败'))
  assert.equal(thirdRefresh().props['aria-label'], copy.refresh.requested)
  assert.equal(thirdRefresh().props.disabled, true)
  assert.equal(
    thirdRefresh().props.title,
    copy.refresh.requestedAt(model.formatTime('2026-01-03T00:00:00.000Z')),
  )
  await click(thirdRefresh())
  assert.equal(third.client.count('request-refresh'), 1, '禁用后不再发第二次请求')
  assert.equal(third.client.count('list-public'), 2)
  await click(tabOf(third.tree, 'settings'))
  await click(tabOf(third.tree, 'public'))
  assert.equal(thirdRefresh().props['aria-label'], copy.refresh.requested, '切页签不丢')
  assert.equal(thirdRefresh().props.disabled, true)
  third.unmount()

  // 返回值里没有可用的请求时间：仍算写成功，按钮同样停在「已请求」，只是不显示时间
  let fourthRounds = 0
  const noTime = createTools({
    'request-refresh': (input, store) => {
      store.pub.refresh = { ...store.pub.refresh, requestedAt: '2026-01-03T00:00:00.000Z' }
      return { ok: true }
    },
    'list-public': (input, store) => {
      fourthRounds += 1
      if (fourthRounds === 2) throw new Error('重读失败')
      return structuredClone(store.pub)
    },
  })
  const fourth = await openPanel(noTime)
  await click(tabOf(fourth.tree, 'public'))
  const fourthRefresh = () => actOf(fourth.tree, 'refresh')[0]
  await click(fourthRefresh())
  assert.equal(infoText(fourth.tree), copy.refresh.rereadFailed('重读失败'))
  assert.equal(fourthRefresh().props['aria-label'], copy.refresh.requested)
  assert.equal(fourthRefresh().props.disabled, true)
  assert.equal(fourthRefresh().props.title, copy.refresh.requested)
  fourth.unmount()
})

/* -------------------------------------------------------------------------- */
/* 设置                                                                        */
/* -------------------------------------------------------------------------- */

test('设置：只有目录与自动刷新开关；改动后才可保存；保存后四个文件立即重读；放弃只改草稿', async () => {
  const client = createTools()
  const { tree, unmount, host } = await openPanel(client)
  await click(tabOf(tree, 'settings'))
  const home = () => fieldOf(tree, 'homeData')
  const auto = () => fieldOf(tree, 'autoRefresh')
  const save = () => actOf(tree, 'save')[0]
  const discard = () => actOf(tree, 'discard')[0]
  const form = () => byHook(tree, 'data-mpc-form', 'settings')[0]
  const tip = () => byHook(tree, 'data-mpc-auto-tip', 'true')[0]
  const row = () => byHook(tree, 'data-mpc-path-check', 'true')[0]
  const refreshed = model.refreshLabel(PUBLIC)

  assert.equal(panelOf(tree).props['data-tab'], 'settings')
  assert.equal(textOf(byClass(tree, 'mpc-pop-title')[0]), copy.panelLabel, '表头与其它页签相同')
  assert.equal(byHook(tree, 'data-mpc-search', 'true').length, 0)
  assert.equal(actOf(tree, 'new').length, 0)
  assert.equal(chipsOf(tree).length, 0)
  assert.equal(
    globalThis.document.activeElement,
    nodeOf('field', 'homeData'),
    '切到设置时键盘交给目录输入框',
  )
  assert.equal(home().props.value, SETTINGS.homeData)
  assert.equal(home().props.placeholder, copy.settings.homeDataPlaceholder)
  assert.equal(auto().props.checked, true)
  assert.equal(save().props.disabled, true)
  assert.equal(discard().props.disabled, true)
  assert.equal(infoText(tree), copy.info.settingsResolved(SETTINGS.homeDataResolved))
  assert.equal(textOf(tip()), copy.settings.autoOn + copy.settings.lastRefreshed(refreshed))

  // 数据目录输入框下方固定一行校验结果：图标 + 解析后的路径 + 结论；没有文字按钮
  assert.equal(byHook(tree, 'data-mpc-path-check', 'true').length, 1)
  assert.equal(home().props['aria-describedby'], 'mpc-path-check')
  assert.equal(row().props.id, 'mpc-path-check')
  assert.equal(row().props.className, 'mpc-check')
  assert.equal(row().props['data-status'], 'ok')
  assert.equal(row().props.title, `${SETTINGS.homeDataResolved} · ${copy.settings.checkOk}`)
  assert.equal(row().findAllByType('svg').length, 1, '只用图标，不加文字按钮')
  assert.equal(row().findAllByType('button').length, 0)
  assert.deepEqual(byClassOf(row(), 'mpc-check-path').map(textOf), [SETTINGS.homeDataResolved])
  assert.deepEqual(byClassOf(row(), 'mpc-check-text').map(textOf), [copy.settings.checkOk])
  // 自动刷新卡片里写明任务名与频率
  assert.equal(textOf(byClass(tree, 'mpc-task')[0]), copy.settings.taskInfo)

  // 设置页不渲染筛选行；保存与放弃在表头右侧，保存按钮用 form 属性关联表单
  assert.equal(byClass(tree, 'mpc-filters').length, 0)
  assert.deepEqual(
    panelOf(tree)
      .children.filter((child) => typeof child !== 'string')
      .map((child) => child.props.className),
    ['mpc-head', 'mpc-body', 'mpc-foot'],
  )
  assert.equal(byClass(tree, 'mpc-tabs-ind')[0].props.style.transform, 'translateX(200%)')
  assert.equal(form().props.id, 'mpc-settings-form')
  assert.equal(save().props.type, 'submit')
  assert.equal(save().props.form, 'mpc-settings-form')
  assert.equal(save().props.className, 'mpc-btn mpc-btn-primary')
  assert.equal(textOf(save()), copy.settings.save)
  assert.equal(save().findAllByType('svg').length, 1, '保存带勾图标')
  assert.equal(discard().props.type, 'button')
  assert.equal(textOf(discard()), '', '放弃是图标按钮')
  assert.equal(discard().props['aria-label'], copy.settings.discard)
  assert.deepEqual(
    byClass(tree, 'mpc-head-acts')[0]
      .findAllByType('button')
      .map((button) => button.props['data-mpc-act']),
    ['discard', 'save'],
    '放弃在左、保存在右',
  )
  assert.equal(byClass(tree, 'mpc-conv').length, 0)
  // 三个分区：标题、副标题、卡片；左栏是数据目录与自动刷新，右栏是提示词文件
  assert.deepEqual(byClass(tree, 'mpc-sec-title').map(textOf), [
    copy.settings.homeDataLabel,
    copy.settings.autoRefreshLabel,
    copy.settings.filesTitle,
  ])
  assert.deepEqual(byClass(tree, 'mpc-sec-sub').map(textOf), [
    copy.settings.homeDataSub,
    copy.settings.autoRefreshSub,
    copy.settings.filesSub,
    copy.settings.filesLayers,
  ])
  assert.equal(auto().props['aria-label'], copy.settings.autoRefreshLabel)
  assert.equal(tip().props['data-on'], 'true')
  const rows = byHook(tree, 'data-mpc-files', 'true')[0].findAllByType('li')
  assert.deepEqual(
    rows.map((item) => [
      textOf(byClassOf(item, 'mpc-file-name')[0]),
      textOf(byClassOf(item, 'mpc-pill')[0]),
      textOf(byClassOf(item, 'mpc-file-status')[0]),
      textOf(byClassOf(item, 'mpc-file-desc')[0]),
    ]),
    [
      [
        copy.files.mine,
        copy.settings.whoMine,
        copy.settings.statusCount(2),
        copy.settings.fileMine,
      ],
      [
        copy.files.shared,
        copy.settings.whoShared,
        copy.settings.statusCount(1),
        copy.settings.fileShared,
      ],
      [
        copy.files.dynamic,
        copy.settings.whoDynamic,
        copy.settings.statusCountRefreshed(1, refreshed),
        copy.settings.fileDynamic,
      ],
      [
        copy.files.quick,
        copy.settings.whoQuick,
        copy.settings.statusDefault(model.DEFAULT_QUICK.length),
        copy.settings.fileQuick,
      ],
    ],
  )
  assert.deepEqual(
    rows.map((item) => byClassOf(item, 'mpc-pill')[0].props['data-write']),
    ['true', 'false', 'false', 'true'],
    '可读写的文件是实心胶囊',
  )
  assert.deepEqual(
    rows.map((item) => byClassOf(item, 'mpc-file-status')[0].props.title),
    [MINE.path, PUBLIC.shared.path, PUBLIC.dynamic.path, QUICK_PATH],
  )
  assert.deepEqual(
    rows.map((item) => byClassOf(item, 'mpc-file-status')[0].props['data-failed']),
    ['false', 'false', 'false', 'false'],
  )

  // 空目录不发请求；结果行同步给出原因
  change(home(), '   ')
  assert.equal(save().props.disabled, false)
  await submit(form())
  assert.equal(infoText(tree), copy.settings.homeDataEmpty)
  assert.equal(client.count('save-settings'), 0)
  assert.equal(row().props['data-status'], 'bad')
  assert.deepEqual(byClassOf(row(), 'mpc-check-text').map(textOf), [copy.settings.homeDataEmpty])

  // 开关只改草稿：提示行跟着变，改回原值后没有可保存的改动
  change(home(), SETTINGS.homeData)
  assert.equal(save().props.disabled, true)
  toggle(auto(), false)
  assert.equal(auto().props.checked, false)
  assert.equal(tip().props['data-on'], 'false')
  assert.equal(textOf(tip()), copy.settings.autoOff + copy.settings.lastRefreshed(refreshed))
  assert.equal(save().props.disabled, false)
  toggle(auto(), true)
  assert.equal(save().props.disabled, true)

  // 保存（开关没变：只保存，不往输入框放指令）
  change(home(), '  ~/prompts  ')
  await submit(form())
  assert.deepEqual(client.last('save-settings').input, {
    homeData: '~/prompts',
    autoRefresh: true,
  })
  assert.equal(client.last('save-settings').options, undefined)
  assert.equal(client.count('list-mine'), 2)
  assert.equal(client.count('list-public'), 2)
  assert.equal(client.count('read-quick'), 2, '数据目录换了：快捷输入也重读')
  assert.equal(host.calls.insert.length, 0, '开关没变就不放指令')
  assert.equal(home().props.value, '~/prompts')
  assert.equal(auto().props.checked, true)
  assert.equal(save().props.disabled, true)
  assert.equal(infoText(tree), copy.settings.saved)
  assert.equal(infoTone(tree), 'good')
  assert.equal(textOf(tip()), copy.settings.autoOn + copy.settings.lastRefreshed(refreshed))
  // 保存后以 Tool 的结果为准
  assert.equal(row().props['data-status'], 'ok')
  assert.deepEqual(byClassOf(row(), 'mpc-check-path').map(textOf), ['/tmp/u/prompts'])

  // 放弃
  change(home(), '/srv/other')
  assert.equal(save().props.disabled, false)
  assert.equal(row().props['data-status'], 'ok')
  assert.deepEqual(byClassOf(row(), 'mpc-check-path').map(textOf), ['/srv/other'])
  assert.deepEqual(byClassOf(row(), 'mpc-check-text').map(textOf), [copy.settings.checkSyntaxOk])
  await click(discard())
  assert.equal(home().props.value, '~/prompts')
  assert.equal(auto().props.checked, true)
  assert.equal(save().props.disabled, true)
  assert.equal(infoText(tree), copy.settings.discarded)
  assert.equal(client.count('save-settings'), 1)
  assert.deepEqual(byClassOf(row(), 'mpc-check-path').map(textOf), ['/tmp/u/prompts'])
  unmount()
})

test('设置页校验结果行：未编辑以 Tool 的结论为准；编辑中只做语法校验', async () => {
  const rowOf = (tree) => byHook(tree, 'data-mpc-path-check', 'true')[0]
  const open = async (check, platform = 'posix', homeData = SETTINGS.homeData) => {
    const client = createTools({
      'read-settings': (input, store) => ({
        ...store.settings,
        homeData,
        homeDataResolved:
          platform === 'win32' ? 'C:\\Users\\u\\.magic-prompt' : SETTINGS.homeDataResolved,
        platform,
        homeDataCheck: check,
      }),
    })
    const opened = await openPanel(client)
    await click(tabOf(opened.tree, 'settings'))
    return opened
  }
  const shape = (tree) => {
    const row = rowOf(tree)
    return {
      status: row.props['data-status'],
      title: row.props.title,
      icons: row.findAllByType('svg').length,
      path: byClassOf(row, 'mpc-check-path').map(textOf),
      text: byClassOf(row, 'mpc-check-text').map(textOf),
    }
  }
  const resolved = SETTINGS.homeDataResolved

  // 列表页签没有这一行
  const list = await openPanel(createTools())
  assert.equal(byHook(list.tree, 'data-mpc-path-check', 'true').length, 0)
  list.unmount()

  // 目录可用
  let { tree, unmount } = await open({ status: 'ok', message: '数据目录可用' })
  assert.deepEqual(shape(tree), {
    status: 'ok',
    title: `${resolved} · ${copy.settings.checkOk}`,
    icons: 1,
    path: [resolved],
    text: [copy.settings.checkOk],
  })

  // 目录还不存在：不是错误
  unmount()
  ;({ tree, unmount } = await open({ status: 'missing', message: '目录不存在' }))
  assert.deepEqual(shape(tree), {
    status: 'missing',
    title: `${resolved} · ${copy.settings.checkMissing}`,
    icons: 1,
    path: [resolved],
    text: [copy.settings.checkMissing],
  })

  // 其它三种状态：不可用，文字是 Tool 给的原因
  for (const status of ['not-directory', 'unwritable', 'invalid']) {
    unmount()
    ;({ tree, unmount } = await open({ status, message: `原因：${status}` }))
    assert.deepEqual(shape(tree), {
      status: 'bad',
      title: `${resolved} · 原因：${status}`,
      icons: 1,
      path: [resolved],
      text: [`原因：${status}`],
    })
  }

  // 编辑中：只做语法校验，不碰磁盘
  const home = () => fieldOf(tree, 'homeData')
  change(home(), '  /srv/prompts  ')
  assert.deepEqual(shape(tree), {
    status: 'ok',
    title: `/srv/prompts · ${copy.settings.checkSyntaxOk}`,
    icons: 1,
    path: ['/srv/prompts'],
    text: [copy.settings.checkSyntaxOk],
  })
  change(home(), 'prompts')
  assert.deepEqual(shape(tree), {
    status: 'bad',
    title: copy.settings.errorHomeDataShape,
    icons: 1,
    path: [],
    text: [copy.settings.errorHomeDataShape],
  })
  change(home(), '/srv/../x')
  assert.deepEqual(byClassOf(rowOf(tree), 'mpc-check-text').map(textOf), [
    copy.settings.errorHomeDataDotDot,
  ])
  // 改回原值：重新以 Tool 的结论为准
  change(home(), SETTINGS.homeData)
  assert.equal(shape(tree).status, 'bad')
  assert.deepEqual(shape(tree).text, ['原因：invalid'])
  unmount()

  // Windows 形态：按 Tool 报告的平台判读（Tool 的返回是伪造的，真实 Windows 未验证）
  ;({ tree, unmount } = await open(
    { status: 'ok', message: '数据目录可用' },
    'win32',
    'C:\\Users\\u\\.magic-prompt',
  ))
  assert.deepEqual(shape(tree).path, ['C:\\Users\\u\\.magic-prompt'])
  change(fieldOf(tree, 'homeData'), 'C:\\Users\\u\\prompts')
  assert.equal(shape(tree).status, 'ok')
  assert.deepEqual(shape(tree).path, ['C:\\Users\\u\\prompts'])
  change(fieldOf(tree, 'homeData'), 'C:\\a<b')
  assert.equal(shape(tree).status, 'bad')
  assert.deepEqual(shape(tree).text, [copy.settings.errorHomeDataWindowsChar])
  change(fieldOf(tree, 'homeData'), 'C:prompts')
  assert.deepEqual(shape(tree).text, [copy.settings.errorHomeDataShape])
  unmount()
})

test('自动刷新联动：只有开关变了才往输入框放指令；放成功后提示并收起；放失败在设置页说明原因', async () => {
  const openSettings = async (client, host = createHost()) => {
    const opened = await openPanel(client, host)
    await click(tabOf(opened.tree, 'settings'))
    return { ...opened, host }
  }
  const autoOf = (tree) => fieldOf(tree, 'autoRefresh')
  const saveForm = (tree) => submit(byHook(tree, 'data-mpc-form', 'settings')[0])

  // 打开 → 关闭：放删任务指令，提示后 1.2 秒收起，焦点回到输入框
  {
    const { tree, unmount, host } = await openSettings(createTools())
    toggle(autoOf(tree), false)
    await saveForm(tree)
    assert.equal(host.calls.capture, 1)
    assert.deepEqual(host.calls.insert, [
      { text: model.scheduleQuery(false), span: { start: 3, end: 7 }, self: 'host-actions' },
    ])
    assert.equal(infoText(tree), copy.settings.scheduleQueued)
    assert.equal(infoTone(tree), 'good')
    assert.ok(panelOf(tree), '指令放进去后先让用户看到提示')
    await wait(500)
    assert.ok(panelOf(tree), '1.2 秒内不收起')
    await wait(900)
    assert.equal(panelOf(tree), undefined, '随后收起')
    assert.equal(triggerOf(tree).props['data-open'], 'false')
    assert.equal(globalThis.document.activeElement, nodeOf('trigger').composerInput)
    unmount()
  }

  // 关闭 → 打开：放建任务指令；等待期间又改了设置：留着面板，不收起
  {
    const client = createTools({
      'read-settings': (input, store) => ({ ...store.settings, autoRefresh: false }),
    })
    const { tree, unmount, host } = await openSettings(client)
    assert.equal(autoOf(tree).props.checked, false)
    toggle(autoOf(tree), true)
    await saveForm(tree)
    assert.deepEqual(
      host.calls.insert.map((call) => call.text),
      [model.scheduleQuery(true)],
    )
    assert.equal(infoText(tree), copy.settings.scheduleQueued)
    change(fieldOf(tree, 'homeData'), '/srv/other')
    await wait(1400)
    assert.ok(panelOf(tree), '等待期间有未保存改动时不收起')
    assert.equal(fieldOf(tree, 'homeData').props.value, '/srv/other', '草稿还在')
    unmount()
  }

  // 开关改回原值再保存：不放指令
  {
    const client = createTools()
    const { tree, unmount, host } = await openSettings(client)
    toggle(autoOf(tree), false)
    toggle(autoOf(tree), true)
    change(fieldOf(tree, 'homeData'), '/srv/prompts')
    await saveForm(tree)
    assert.equal(client.count('save-settings'), 1)
    assert.equal(host.calls.insert.length, 0)
    assert.equal(infoText(tree), copy.settings.saved)
    assert.ok(panelOf(tree))
    unmount()
  }

  // 放失败：设置已保存，面板留着并说明原因
  const rejected = createHost({ insertText: () => false })
  const unavailable = createHost({}, { inputActions: undefined })
  const threw = createHost({
    insertText() {
      throw new Error('宿主报错')
    },
  })
  const failures = [
    // unavailable：宿主根本没给输入框接口，一次都不调用
    ['rejected', rejected, copy.insert.rejected, 1],
    ['unavailable', unavailable, copy.insert.unavailable, 0],
    ['threw', threw, '宿主报错', 1],
  ]
  for (const [name, host, reason, captured] of failures) {
    const client = createTools()
    const { tree, unmount } = await openSettings(client, host)
    toggle(autoOf(tree), false)
    await quiet(() => saveForm(tree))
    assert.equal(client.count('save-settings'), 1, `${name}：设置已保存`)
    assert.equal(host.calls.capture, captured, `${name}：宿主试过放指令`)
    assert.equal(host.calls.insert.length, 0, `${name}：被覆盖的插入不记录调用`)
    assert.equal(infoText(tree), copy.settings.scheduleFailed(reason), name)
    assert.equal(infoTone(tree), 'warn', name)
    assert.equal(autoOf(tree).props.checked, false, `${name}：开关停在保存后的值`)
    await wait(1400)
    assert.ok(panelOf(tree), `${name}：放失败不收起`)
    unmount()
  }
})

/* -------------------------------------------------------------------------- */
/* 载入默认 shared.json                                                        */
/* -------------------------------------------------------------------------- */

const loadCopy = copy.settings.loadDefault
const BACKUP = 'shared.json.bak-20260101-000000'

test('载入默认：入口只在 shared.json 那一行；文件不存在时直接写入，提示条数并重读公共列表', async () => {
  const client = createTools()
  client.store.sharedMissing = true
  client.store.pub.shared.prompts = []
  const { tree, unmount } = await openPanel(client)
  await click(tabOf(tree, 'settings'))

  const rows = byHook(tree, 'data-mpc-files', 'true')[0].findAllByType('li')
  assert.deepEqual(
    rows.map((item) => byClassOf(item, 'mpc-file-load').length),
    [0, 1, 0, 0],
    '入口只有一处：shared.json 那一行',
  )
  const button = actOf(tree, 'load-default')[0]
  assert.equal(button.props.type, 'button')
  assert.equal(button.props.className, 'mpc-btn mpc-file-load')
  assert.equal(textOf(button), loadCopy.button)
  assert.equal(button.props.disabled, false)
  assert.equal(byClassOf(rows[1], 'mpc-file-load')[0], button)
  assert.equal(byHook(tree, 'data-mpc-load', 'true').length, 0)
  assert.equal(client.count('load-default-shared'), 0, '打开设置不调用工具')
  assert.equal(textOf(byClassOf(rows[1], 'mpc-file-status')[0]), copy.settings.statusCount(0))

  const reads = client.count('list-public')
  const mines = client.count('list-mine')
  await click(button)

  assert.equal(client.count('load-default-shared'), 1)
  assert.deepEqual(client.last('load-default-shared').input, {}, '先不带确认')
  assert.equal(byHook(tree, 'data-mpc-load', 'true').length, 0, '文件不存在不弹确认')
  assert.equal(client.count('list-public'), reads + 1, '写成功后重读公共列表')
  assert.equal(client.count('list-mine'), mines, '不重读「我的」')
  assert.equal(infoText(tree), loadCopy.written(2))
  assert.equal(infoTone(tree), 'good')
  assert.equal(button.props.disabled, false)
  const after = byHook(tree, 'data-mpc-files', 'true')[0].findAllByType('li')
  assert.equal(textOf(byClassOf(after[1], 'mpc-file-status')[0]), copy.settings.statusCount(2))

  // 公共页签里已经是默认内容
  await click(tabOf(tree, 'public'))
  assert.deepEqual(idsOf(tree), [
    'shared-default-00000001',
    'shared-default-00000002',
    'dynamic-cccccccccccccccc',
  ])
  unmount()
})

test('载入默认：文件已存在时先弹确认且不写文件；取消不写；Esc 与 cancel 事件只收对话框；覆盖后提示备份名并重读公共列表', async () => {
  const client = createTools()
  const { tree, unmount } = await openPanel(client)
  await click(tabOf(tree, 'settings'))
  const button = () => actOf(tree, 'load-default')[0]
  const dialog = () => byHook(tree, 'data-mpc-load', 'true')[0]
  const buttonsOf = (box) => byClassOf(box, 'mpc-dialog-acts')[0].findAllByType('button')
  const reads = client.count('list-public')

  await click(button())
  assert.equal(client.count('load-default-shared'), 1)
  assert.deepEqual(client.last('load-default-shared').input, {})
  assert.equal(client.store.pub.shared.prompts.length, 1, '没带确认，文件一个字节都不改')
  const box = dialog()
  assert.equal(box.props.className, 'mpc-dialog')
  assert.equal(box.props['aria-labelledby'], 'mpc-load-text')
  assert.equal(nodeOf('load', 'true').open, true, 'showModal 打开')
  const text = byClassOf(box, 'mpc-dialog-sub')[0]
  assert.equal(text.props.id, 'mpc-load-text')
  assert.equal(textOf(text), loadCopy.confirm(1, 2))
  assert.deepEqual(buttonsOf(box).map(textOf), [loadCopy.cancel, loadCopy.confirmButton])
  assert.deepEqual(
    buttonsOf(box).map((item) => item.props.className),
    ['mpc-btn', 'mpc-btn mpc-btn-primary'],
  )
  assert.equal(buttonsOf(box)[0].props.disabled, undefined, '取消不随调用禁用')
  assert.equal(buttonsOf(box)[1].props.disabled, false)
  assert.equal(client.count('list-public'), reads, '没写文件就不重读')

  // 取消：不写，不重读，对话框收起
  await click(buttonsOf(box)[0])
  assert.equal(dialog(), undefined)
  assert.equal(nodeOf('load', 'true').open, false)
  assert.equal(client.count('load-default-shared'), 1)
  assert.equal(client.count('list-public'), reads)
  assert.equal(client.store.pub.shared.prompts.length, 1)

  // Esc：只收对话框，面板留着
  await click(button())
  assert.ok(dialog())
  const escape = press('Escape')
  assert.equal(escape.defaultPrevented, true)
  assert.equal(dialog(), undefined)
  assert.ok(panelOf(tree), 'Esc 不关面板')
  assert.equal(client.count('load-default-shared'), 2)

  // 浏览器里对话框自己发的 cancel 事件：同样只收对话框
  await click(button())
  let prevented = false
  act(() => dialog().props.onCancel({ preventDefault: () => (prevented = true) }))
  assert.equal(prevented, true)
  assert.equal(dialog(), undefined)
  assert.ok(panelOf(tree))
  assert.equal(client.count('load-default-shared'), 3)
  assert.equal(client.store.pub.shared.prompts.length, 1)

  // 覆盖：带确认再调一次（前面四次调用都是不带确认的询问）
  await click(button())
  assert.equal(client.count('load-default-shared'), 4)
  await click(buttonsOf(dialog())[1])
  assert.equal(client.count('load-default-shared'), 5)
  assert.deepEqual(client.last('load-default-shared').input, { confirm: true })
  assert.equal(dialog(), undefined)
  assert.equal(client.count('list-public'), reads + 1)
  assert.equal(infoText(tree), loadCopy.overwritten(BACKUP))
  assert.equal(infoTone(tree), 'good')
  const rows = byHook(tree, 'data-mpc-files', 'true')[0].findAllByType('li')
  assert.equal(textOf(byClassOf(rows[1], 'mpc-file-status')[0]), copy.settings.statusCount(2))
  unmount()
})

test('载入默认：失败时原样显示工具给的原因，对话框收起，不重读公共列表，按钮恢复可用', async () => {
  const broken = 'shared.json 不是合法 JSON。没有改动。'
  const failed = 'shared.json 写入失败（ENOSPC），已有内容保持不变。'
  let mode = 'first'
  const client = createTools({
    'load-default-shared': (input, s) => {
      if (mode === 'first') throw { details: { message: broken } }
      if (input.confirm !== true) {
        return { status: 'confirm', path: s.pub.shared.path, existing: 1, total: 2, backup: '' }
      }
      throw { details: { message: failed } }
    },
  })
  const { tree, unmount } = await openPanel(client)
  await click(tabOf(tree, 'settings'))
  const button = () => actOf(tree, 'load-default')[0]
  const reads = client.count('list-public')

  // 第一次调用就失败：没有对话框
  await click(button())
  assert.equal(infoText(tree), broken)
  assert.equal(infoTone(tree), 'warn')
  assert.equal(byHook(tree, 'data-mpc-load', 'true').length, 0)
  assert.equal(client.count('list-public'), reads)
  assert.equal(button().props.disabled, false)

  // 确认后覆盖失败：对话框收起，原因原样显示
  mode = 'confirm'
  await click(button())
  const box = byHook(tree, 'data-mpc-load', 'true')[0]
  assert.ok(box)
  await click(byClassOf(box, 'mpc-dialog-acts')[0].findAllByType('button')[1])
  assert.equal(byHook(tree, 'data-mpc-load', 'true').length, 0)
  assert.equal(nodeOf('load', 'true').open, false)
  assert.equal(infoText(tree), failed)
  assert.equal(infoTone(tree), 'warn')
  assert.equal(client.count('list-public'), reads)
  assert.equal(button().props.disabled, false, '失败后按钮恢复可用')
  unmount()
})

test('载入默认：调用期间按钮禁用，表头的保存按钮不受影响；返回后恢复', async () => {
  const gate = deferred()
  const client = createTools({ 'load-default-shared': () => gate.promise })
  const { tree, unmount } = await openPanel(client)
  await click(tabOf(tree, 'settings'))
  const button = () => actOf(tree, 'load-default')[0]
  const save = () => actOf(tree, 'save')[0]
  assert.equal(button().props.disabled, false)

  await click(button())
  assert.equal(client.count('load-default-shared'), 1)
  assert.equal(button().props.disabled, true, '调用期间禁用')
  assert.equal(textOf(save()), copy.settings.save, '表头不显示「保存中…」')

  await act(async () => {
    gate.resolve({
      status: 'written',
      path: PUBLIC.shared.path,
      existing: 0,
      total: 2,
      backup: '',
    })
    await settle()
  })
  assert.equal(button().props.disabled, false)
  assert.equal(client.count('load-default-shared'), 1)
  assert.equal(infoText(tree), loadCopy.written(2))
  unmount()
})

/* -------------------------------------------------------------------------- */
/* 键盘                                                                        */
/* -------------------------------------------------------------------------- */

test('键盘：Alt+P 开关（带 ctrl/meta 或别的键不响应）；Esc 关闭；↑↓ 首尾循环并滚动；Enter 插入当前项', async () => {
  const client = createTools()
  const host = createHost()
  const { tree, unmount } = mount(client, host.host)

  const ignored = [
    ['p', { altKey: false, code: 'KeyP' }],
    ['p', { altKey: true, code: 'KeyP', ctrlKey: true }],
    ['p', { altKey: true, code: 'KeyP', metaKey: true }],
    ['p', { altKey: true, code: 'KeyQ' }],
    ['q', { altKey: false, code: 'KeyQ' }],
  ]
  for (const [key, init] of ignored) {
    const event = press(key, init)
    assert.equal(panelOf(tree), undefined, `${key} ${JSON.stringify(init)} 不应打开面板`)
    assert.equal(event.defaultPrevented, false)
  }

  const openEvent = press('p', { altKey: true, code: 'KeyP' })
  assert.equal(openEvent.defaultPrevented, true)
  assert.ok(panelOf(tree))
  await flush()

  assert.deepEqual(activeFlags(tree), ['false', 'false'], '没按过键盘不高亮')
  press('ArrowDown')
  assert.deepEqual(activeFlags(tree), ['false', 'true'])
  assert.deepEqual(nodeOf('list').hits.at(-1), {
    selector: '[data-active="true"]',
    options: { block: 'nearest' },
  })
  press('ArrowDown')
  assert.deepEqual(activeFlags(tree), ['true', 'false'])
  press('ArrowUp')
  assert.deepEqual(activeFlags(tree), ['false', 'true'])
  press('ArrowUp')
  assert.deepEqual(activeFlags(tree), ['true', 'false'])

  // 焦点不在搜索框、或者输入法组字中，Enter 都不插入
  const input = nodeOf('trigger').composerInput
  globalThis.document.activeElement = input
  press('Enter')
  assert.equal(host.calls.insert.length, 0)
  globalThis.document.activeElement = nodeOf('search')
  const composing = press('Enter', { isComposing: true })
  assert.equal(host.calls.insert.length, 0)
  assert.equal(composing.defaultPrevented, false)

  const enter = press('Enter')
  assert.equal(enter.defaultPrevented, true)
  assert.deepEqual(
    host.calls.insert.map((call) => call.text),
    ['正文一'],
  )
  assert.equal(panelOf(tree), undefined)
  assert.equal(globalThis.document.activeElement, input)

  // 面板关了之后 Alt+P 还能再开；Esc 关闭并把焦点还给按钮
  press('p', { altKey: true, code: 'KeyP' })
  await flush()
  assert.ok(panelOf(tree))
  const escape = press('Escape')
  assert.equal(escape.defaultPrevented, true)
  assert.equal(panelOf(tree), undefined)
  assert.equal(globalThis.document.activeElement, nodeOf('trigger'))
  unmount()
})

test('键盘：设置页签不响应箭头与 Enter；编辑器里只有 ⌘/Ctrl+Enter 保存', async () => {
  const client = createTools()
  const host = createHost()
  const { tree, unmount } = await openPanel(client, host)

  await click(tabOf(tree, 'settings'))
  press('ArrowDown')
  press('Enter')
  assert.equal(host.calls.insert.length, 0)
  assert.equal(fieldOf(tree, 'homeData').props.value, SETTINGS.homeData)
  assert.equal(panelOf(tree).props['data-mode'], 'list')

  await click(tabOf(tree, 'mine'))
  await click(actOf(tree, 'new')[0])
  change(fieldOf(tree, 'title'), '键盘保存')
  change(fieldOf(tree, 'text'), '键盘正文')
  press('ArrowDown')
  press('Enter')
  assert.equal(client.count('create-prompt'), 0, '普通 Enter 在编辑器里不保存')
  assert.equal(panelOf(tree).props['data-mode'], 'edit')

  const meta = press('Enter', { metaKey: true })
  await flush()
  assert.equal(meta.defaultPrevented, true)
  assert.equal(client.count('create-prompt'), 1)
  assert.deepEqual(client.last('create-prompt').input, {
    title: '键盘保存',
    text: '键盘正文',
    tips: '',
    tags: [],
  })
  assert.equal(panelOf(tree).props['data-mode'], 'list')

  await click(cardAct(tree, 'mine-2222222222222222', 'edit'))
  const ctrl = press('Enter', { ctrlKey: true })
  await flush()
  assert.equal(ctrl.defaultPrevented, true)
  assert.equal(client.count('update-prompt'), 1)
  unmount()
})

test('键盘：网格里 ↑↓ 走一整行；列数从计算样式读，读不到或 none 按一列', async () => {
  const client = createTools({
    'list-mine': (input, store) => ({
      ...MINE,
      homeDataResolved: store.settings.homeDataResolved,
      prompts: [...store.mine, mineRow('mine-3333333333333333', '本地三', '正文三', [], 0, 0)],
    }),
  })
  const { tree, unmount } = await openPanel(client)
  assert.deepEqual(idsOf(tree).length, 3)
  assert.deepEqual(activeFlags(tree), ['false', 'false', 'false'], '没按过键盘不高亮')

  press('ArrowDown')
  assert.deepEqual(activeFlags(tree), ['false', 'true', 'false'], '读不到列数：走一格')

  globalThis.window.getComputedStyle = () => ({ gridTemplateColumns: '360px 360px' })
  press('ArrowUp')
  assert.deepEqual(activeFlags(tree), ['false', 'false', 'true'], '两列：往上走一整行')
  press('ArrowDown')
  assert.deepEqual(activeFlags(tree), ['false', 'true', 'false'], '两列：往下走一整行')
  press('ArrowDown')
  assert.deepEqual(activeFlags(tree), ['true', 'false', 'false'], '越过末尾回到开头')
  press('ArrowUp')
  assert.deepEqual(activeFlags(tree), ['false', 'true', 'false'], '越过开头回到末尾')

  globalThis.window.getComputedStyle = () => ({ gridTemplateColumns: 'none' })
  press('ArrowDown')
  assert.deepEqual(activeFlags(tree), ['false', 'false', 'true'], 'none 按一列')
  unmount()
})

test('悬浮详情：指针停 280ms 才出，移开 200ms 后收；移进浮层保活；滚动、换页签、进编辑器、被筛掉都立刻收', async () => {
  const { tree, unmount } = await openPanel(createTools())
  const id = 'mine-1111111111111111'
  const inDetail = (detail, name) =>
    detail
      .findAll(
        (node) =>
          isHost(node) &&
          typeof node.props.className === 'string' &&
          node.props.className.split(' ').includes(name),
      )
      .map(textOf)

  assert.equal(detailOf(tree), undefined)

  hover(tree, id)
  assert.equal(detailOf(tree), undefined, '刚碰到不出')
  await wait(60)
  assert.equal(detailOf(tree), undefined, '还没停够 280ms')
  await wait(280)
  const detail = detailOf(tree)
  assert.ok(detail, '停够时间就出')
  assert.equal(globalThis.document.body.children.length, 3, '悬浮详情与面板同在一个 portal 里')
  assert.equal(detail.props.role, 'tooltip')
  assert.deepEqual(
    detail.props.style,
    {
      left: '168px',
      top: '470px',
      width: '320px',
      maxHeight: '120px',
    },
    '底边不越过面板底边，不压到输入区里停靠的卡片',
  )
  assert.equal(textOf(detail.findAllByType('h5')[0]), '本地一')
  assert.deepEqual(inDetail(detail, 'mpc-tag'), ['研发'])
  assert.equal(textOf(detail.findAllByType('p')[0]), '正文一')
  assert.equal(textOf(detail).includes('example.com'), false, '悬浮详情只显示正文，不带提示')
  assert.equal(byClassOf(detail, 'mpc-tips').length, 0)
  assert.deepEqual(inDetail(detail, 'mpc-src'), ['prompts.json'])
  assert.deepEqual(inDetail(detail, 'mpc-uses'), ['03'], '详情里统计同样是图标 + 数字')
  assert.deepEqual(usesLabels(tree), ['插入 0 · 复制 3'])
  assert.equal(byClassOf(detail, 'mpc-uses').length, 1, '不套两层同样的 class')
  assert.equal(detail.findAllByType('button').length, 0, '详情只读')
  assert.deepEqual(
    byClass(tree, 'mpc-src').map((node) => [textOf(node), node.props.title]),
    [['prompts.json', MINE.path]],
    '详情里补上来源',
  )

  // 移开 200ms 后收
  leave(tree, id)
  assert.ok(detailOf(tree), '刚移开不收')
  await wait(260)
  assert.equal(detailOf(tree), undefined)
  assert.equal(globalThis.document.body.children.length, 2, '收起后只剩遮罩与面板')
  assert.equal(byClass(tree, 'mpc-src').length, 0)

  // 指针走进浮层：取消收起计时
  hover(tree, id)
  await wait(340)
  leave(tree, id)
  act(() => detailOf(tree).props.onPointerEnter())
  await wait(340)
  assert.ok(detailOf(tree), '移进浮层后保持')
  act(() => detailOf(tree).props.onPointerLeave())
  await wait(260)
  assert.equal(detailOf(tree), undefined)

  // 键盘焦点落在卡片里：立刻出；焦点离开按 200ms 收
  focusCard(tree, id)
  assert.ok(detailOf(tree), '焦点进入立刻出')
  blurCard(tree, id)
  await wait(260)
  assert.equal(detailOf(tree), undefined)

  // 列表滚动立刻收
  focusCard(tree, id)
  act(() => listOf(tree).props.onScroll())
  assert.equal(detailOf(tree), undefined, '列表滚动立刻收')

  // 卡片被筛掉就收
  focusCard(tree, id)
  change(searchOf(tree), '正文二')
  await wait(160)
  assert.equal(detailOf(tree), undefined, '卡片不在列表里就收')

  // 换页签立刻收
  change(searchOf(tree), '')
  await wait(160)
  focusCard(tree, id)
  await click(tabOf(tree, 'public'))
  assert.equal(detailOf(tree), undefined, '换页签立刻收')
  await click(tabOf(tree, 'mine'))

  // 进编辑器立刻收
  focusCard(tree, id)
  await click(cardAct(tree, id, 'edit'))
  assert.equal(detailOf(tree), undefined, '进编辑器立刻收')
  assert.equal(panelOf(tree).props['data-mode'], 'edit')
  unmount()
})

/* -------------------------------------------------------------------------- */
/* 未保存改动、空态、重置、读取失败                                            */
/* -------------------------------------------------------------------------- */

test('未保存改动：拒绝关闭与切换并说明原因；放弃之后恢复；编辑器里没有会丢草稿的入口', async () => {
  const { tree, unmount } = await openPanel(createTools())

  await click(tabOf(tree, 'settings'))
  change(fieldOf(tree, 'homeData'), '~/other')
  const escape = press('Escape')
  assert.equal(escape.defaultPrevented, true)
  assert.ok(panelOf(tree))
  assert.equal(infoText(tree), copy.guard.close)

  await click(tabOf(tree, 'mine'))
  assert.equal(panelOf(tree).props['data-tab'], 'settings')
  assert.equal(infoText(tree), copy.guard.settings)

  await click(triggerOf(tree))
  assert.ok(panelOf(tree), '点触发按钮也关不掉')
  pointerDown({})
  assert.ok(panelOf(tree), '点面板外也关不掉')
  assert.equal(infoText(tree), copy.guard.close)

  await click(actOf(tree, 'discard')[0])
  await click(tabOf(tree, 'mine'))
  assert.equal(panelOf(tree).props['data-tab'], 'mine')

  await click(actOf(tree, 'new')[0])
  change(fieldOf(tree, 'title'), '没保存的标题')
  press('Escape')
  assert.ok(panelOf(tree))
  assert.equal(infoText(tree), copy.guard.close)

  // 编辑器里表头右侧只有取消与保存，没有「新建」：不会在丢掉草稿的情况下再开一条
  assert.equal(actOf(tree, 'new').length, 0)
  assert.deepEqual(
    byClass(tree, 'mpc-head-acts')[0]
      .findAllByType('button')
      .map((button) => button.props['data-mpc-act']),
    ['editor-cancel', 'editor-save'],
  )
  assert.equal(panelOf(tree).props['data-mode'], 'edit')
  assert.equal(fieldOf(tree, 'title').props.value, '没保存的标题', '没有丢掉草稿')

  await click(tabOf(tree, 'public'))
  assert.equal(panelOf(tree).props['data-tab'], 'mine')
  assert.equal(infoText(tree), copy.guard.editor)

  await click(actOf(tree, 'editor-cancel')[0])
  assert.equal(panelOf(tree).props['data-mode'], 'list')
  press('Escape')
  assert.equal(panelOf(tree), undefined, '没有未保存改动后可以关闭')
  unmount()
})

test('空态：没有提示词与筛选后为空给出不同的说明；公共为空也能请求刷新', async () => {
  const empty = createTools({
    'list-mine': () => ({ ...MINE, prompts: [] }),
    'list-public': () => ({
      ...PUBLIC,
      shared: { ...PUBLIC.shared, prompts: [] },
      dynamic: { ...PUBLIC.dynamic, prompts: [] },
    }),
  })
  const { tree, unmount } = await openPanel(empty)
  assert.equal(textOf(byClass(tree, 'mpc-empty')[0]), copy.empty)
  assert.equal(infoText(tree), copy.info.mineReady(0))
  assert.deepEqual(chipsOf(tree).map(textOf), [`${copy.allTags}0`])
  assert.equal(byClass(tree, 'mpc-card').length, 0)

  await click(tabOf(tree, 'public'))
  assert.equal(textOf(byClass(tree, 'mpc-empty')[0]), copy.empty)
  assert.equal(infoText(tree), copy.info.publicReady(0, 0, model.refreshLabel(PUBLIC)))
  assert.equal(actOf(tree, 'refresh').length, 1)
  unmount()
})

test('关闭即重置：搜索词、标签、当前项、删除确认、提示浮层都不带到下一次打开', async () => {
  const client = createTools()
  const { tree, unmount } = await openPanel(client)
  change(searchOf(tree), '正文一')
  await wait(160)
  await click(chipsOf(tree)[1])
  press('ArrowDown')
  await click(cardAct(tree, 'mine-1111111111111111', 'delete'))
  assert.equal(cardAct(tree, 'mine-1111111111111111', 'delete').props['data-armed'], 'true')
  await click(cardAct(tree, 'mine-1111111111111111', 'tips'))
  assert.equal(byHook(tree, 'data-mpc-tips', 'true').length, 1)

  await click(byClass(tree, 'mpc-x')[0])
  assert.equal(panelOf(tree), undefined)
  await click(triggerOf(tree))
  assert.equal(searchOf(tree).props.value, '')
  assert.deepEqual(
    chipsOf(tree).map((chip) => chip.props['aria-pressed']),
    ['true', 'false'],
  )
  assert.deepEqual(idsOf(tree), ['mine-1111111111111111', 'mine-2222222222222222'])
  assert.deepEqual(activeFlags(tree), ['false', 'false'], '高亮也不带到下一次打开')
  assert.deepEqual(
    actOf(tree, 'delete').map((node) => node.props['data-armed']),
    ['false', 'false'],
  )
  assert.equal(byHook(tree, 'data-mpc-tips', 'true').length, 0, '提示浮层也不带到下一次打开')
  assert.equal(cardAct(tree, 'mine-1111111111111111', 'tips').props['data-open'], 'false')
  assert.equal(client.count('list-mine'), 2, '重开时重新读取')
  unmount()
})

test('读取失败与合同不符：只提示原因，其余数据照常；合同不符整次按失败处理', async () => {
  const failed = createTools({
    'list-mine': () => {
      throw { details: { message: 'prompts.json 读不出来' } }
    },
  })
  const first = await openPanel(failed)
  assert.equal(infoText(first.tree), copy.info.readMineFailed('prompts.json 读不出来'))
  assert.equal(infoTone(first.tree), 'warn')
  assert.equal(textOf(byClass(first.tree, 'mpc-empty')[0]), copy.empty)
  await click(tabOf(first.tree, 'public'))
  assert.deepEqual(
    idsOf(first.tree),
    ['shared-aaaaaaaaaaaaaaaa', 'dynamic-cccccccccccccccc'],
    '公共数据照常',
  )
  await click(tabOf(first.tree, 'settings'))
  const mineFile = byHook(first.tree, 'data-mpc-files', 'true')[0].findAllByType('li')[0]
  assert.equal(textOf(byClassOf(mineFile, 'mpc-file-status')[0]), copy.settings.statusLoading)
  first.unmount()

  const broken = createTools({
    'list-mine': () => ({ ...MINE, prompts: [{ ...MINE.prompts[0], copies: '3' }] }),
  })
  const second = await openPanel(broken)
  assert.equal(
    infoText(second.tree),
    copy.info.readMineFailed('工具返回的数据不符合合同：list-mine.prompts[0].copies 不是非负整数'),
  )
  assert.equal(byClass(second.tree, 'mpc-card').length, 0, '整次读取失败，不做部分降级')
  second.unmount()

  const tipsBroken = createTools({
    'list-mine': () => ({
      ...MINE,
      prompts: [{ ...MINE.prompts[0], tips: 1 }, MINE.prompts[1]],
    }),
  })
  const fourth = await openPanel(tipsBroken)
  assert.equal(
    infoText(fourth.tree),
    copy.info.readMineFailed('工具返回的数据不符合合同：list-mine.prompts[0].tips 不是字符串'),
  )
  assert.equal(byClass(fourth.tree, 'mpc-card').length, 0, '提示不是字符串同样整次失败')
  fourth.unmount()

  const settingsBroken = createTools({
    'read-settings': () => {
      throw new Error('宿主没有给目录')
    },
  })
  const third = await openPanel(settingsBroken)
  assert.deepEqual(idsOf(third.tree), ['mine-1111111111111111', 'mine-2222222222222222'])
  assert.equal(infoText(third.tree), copy.info.readSettingsFailed('宿主没有给目录'))
  // 与 companion 一致：切页签会清掉这条提示，设置页签随后只显示读取中的短提示
  await click(tabOf(third.tree, 'settings'))
  assert.equal(infoText(third.tree), copy.info.settingsLoading)
  assert.equal(fieldOf(third.tree, 'homeData').props.value, '')
  third.unmount()
})

test('关闭与卸载都会取消进行中的读取；取消后不再写状态', async () => {
  const gate = deferred()
  const client = createTools({ 'read-settings': () => gate.promise })
  const { tree, unmount } = mount(client)
  await click(triggerOf(tree))
  assert.equal(client.count('read-settings'), 1)
  const signal = client.last('read-settings').options.signal
  assert.equal(signal.aborted, false)

  await click(triggerOf(tree))
  assert.equal(panelOf(tree), undefined)
  assert.equal(signal.aborted, true, '关闭时取消读取')

  act(() => gate.resolve({ ...SETTINGS }))
  await flush()
  assert.equal(client.count('read-settings'), 1, '取消后不再重试')

  const second = deferred()
  const other = createTools({ 'read-settings': () => second.promise })
  const mounted = mount(other)
  await click(triggerOf(mounted.tree))
  const otherSignal = other.last('read-settings').options.signal
  mounted.unmount()
  assert.equal(otherSignal.aborted, true, '卸载整棵树时同样取消')
  act(() => second.resolve({ ...SETTINGS }))
  await flush()
  unmount()
})

/* -------------------------------------------------------------------------- */
/* 宿主、会话、定位、指针                                                      */
/* -------------------------------------------------------------------------- */

test('会话换了就重读并回到初始状态；只换输入动作时不重读，插入走最新的 inputActions', async () => {
  const client = createTools()
  const first = createHost()
  const { tree, unmount } = mount(client, first.host)
  await click(triggerOf(tree))
  change(searchOf(tree), '正文')
  await wait(160)

  act(() => tree.update(element(client, { ...first.host, sessionId: 'session-2' })))
  await flush()
  assert.equal(client.count('read-settings'), 2)
  assert.equal(client.count('list-mine'), 2)
  assert.equal(client.count('list-public'), 2)
  assert.equal(searchOf(tree).props.value, '')
  assert.ok(panelOf(tree), '面板不关')

  const second = createHost({}, { sessionId: 'session-2' })
  act(() => tree.update(element(client, second.host)))
  await flush()
  assert.equal(client.count('read-settings'), 2, '只换输入动作不重读')
  await click(cardAct(tree, 'mine-1111111111111111', 'insert'))
  assert.equal(first.calls.insert.length, 0)
  assert.deepEqual(
    second.calls.insert.map((call) => call.text),
    ['正文一'],
  )
  unmount()
})

test('定位：视口变化时重新贴到输入框上沿，窄视口往左收；遮罩从顶铺到输入框上沿', async () => {
  const { unmount } = await openPanel(createTools())
  assert.deepEqual(nodeOf('panel').style, {
    left: '40px',
    top: '120px',
    width: '800px',
    height: '470px',
  })
  assert.deepEqual(nodeOf('scrim').style, { height: '600px' })

  globalThis.window.innerHeight = 400
  act(() => globalThis.window.dispatchEvent(new Event('resize')))
  assert.deepEqual(nodeOf('panel').style, {
    left: '40px',
    top: '342px',
    width: '800px',
    height: '248px',
  })
  assert.deepEqual(nodeOf('scrim').style, { height: '400px' }, '遮罩不超过视口')

  globalThis.window.innerWidth = 400
  act(() => globalThis.window.dispatchEvent(new Event('resize')))
  assert.deepEqual(nodeOf('panel').style, {
    left: '8px',
    top: '342px',
    width: '384px',
    height: '248px',
  })
  assert.deepEqual(nodeOf('scrim').style, { height: '400px' })
  unmount()
})

test('定位：输入区上沿有停靠卡片时面板落在卡片之上，不与 To-dos 重叠；座位高度变化时重新定位', async () => {
  const observers = []
  class FakeResizeObserver {
    constructor(callback) {
      this.callback = callback
      this.targets = []
      observers.push(this)
    }
    observe(target) {
      this.targets.push(target)
    }
    disconnect() {
      this.targets = []
    }
  }
  globalThis.ResizeObserver = FakeResizeObserver
  seatTop = 420
  try {
    const { unmount } = await openPanel(createTools())
    assert.deepEqual(nodeOf('panel').style, {
      left: '40px',
      top: '8px',
      width: '800px',
      height: '402px',
    })
    assert.deepEqual(nodeOf('scrim').style, { height: '420px' }, '遮罩到输入区上沿')
    assert.equal(observers.length, 1)
    const trigger = nodeOf('trigger')
    assert.equal(observers[0].targets[0], trigger.seat, '观察座位')
    assert.equal(observers[0].targets[1], trigger.composer, '观察输入框容器')

    // To-dos 收起：座位顶边回到输入框上沿
    seatTop = 600
    act(() => observers[0].callback())
    assert.deepEqual(nodeOf('panel').style, {
      left: '40px',
      top: '120px',
      width: '800px',
      height: '470px',
    })
    assert.deepEqual(nodeOf('scrim').style, { height: '600px' })

    unmount()
    assert.equal(observers[0].targets.length, 0, '关闭后不再观察')
  } finally {
    delete globalThis.ResizeObserver
    seatTop = null
  }
})

test('定位：找不到输入框时退回触发按钮本身，关闭时焦点仍回按钮', async () => {
  composerAvailable = false
  try {
    const { tree, unmount } = await openPanel(createTools())
    assert.deepEqual(nodeOf('panel').style, {
      left: '40px',
      top: '140px',
      width: '280px',
      height: '470px',
    })
    assert.deepEqual(nodeOf('scrim').style, { height: '620px' })
    await click(byClass(tree, 'mpc-x')[0])
    assert.equal(panelOf(tree), undefined)
    assert.equal(globalThis.document.activeElement, nodeOf('trigger'))
    unmount()
  } finally {
    composerAvailable = true
  }
})

test('指针：点遮罩或面板外关闭；点面板里、触发按钮上、悬浮详情里、输入框里都不关', async () => {
  const { tree, unmount } = await openPanel(createTools())
  const triggerNode = nodeOf('trigger')
  const inComposer = Object.create(FakeNode.prototype)
  inComposer.panelRoot = triggerNode.composer

  for (const target of [
    nodeOf('panel'),
    nodeOf('search'),
    nodeOf('list'),
    triggerNode,
    triggerNode.composerInput,
    inComposer,
  ]) {
    pointerDown(target)
    assert.ok(panelOf(tree), '点在里面不关')
  }

  focusCard(tree, 'mine-1111111111111111')
  pointerDown(nodeOf('detail'))
  assert.ok(panelOf(tree), '点悬浮详情里不关')

  pointerDown(nodeOf('scrim'))
  assert.equal(panelOf(tree), undefined, '点遮罩关闭')
  assert.equal(globalThis.document.activeElement, triggerNode)

  await click(triggerOf(tree))
  pointerDown({})
  assert.equal(panelOf(tree), undefined, '点面板外关闭')
  assert.equal(globalThis.document.activeElement, triggerNode)
  unmount()
})

/* -------------------------------------------------------------------------- */
/* 提示浮层                                                                    */
/* -------------------------------------------------------------------------- */

test('提示：只有带提示的卡片有图标；点开显示全文，再点、点别处、Esc、换页签、进编辑器、被筛掉都收；键入只用正文', async () => {
  const client = createTools()
  const { tree, unmount, host } = await openPanel(client)
  const id = 'mine-1111111111111111'
  const other = 'mine-2222222222222222'
  const tips = '来源 https://example.com/a\n用法：先改主题'
  const popOf = () => byHook(tree, 'data-mpc-tips', 'true')
  const toggleOf = () => cardAct(tree, id, 'tips')

  // 图标只在有提示的卡片上；没有提示的卡片不显示这个图标
  assert.equal(actOf(tree, 'tips').length, 1)
  assert.equal(cardAct(tree, other, 'tips'), undefined)
  assert.equal(toggleOf().props['aria-label'], copy.card.tips)
  assert.equal(toggleOf().props.title, copy.card.tips)
  assert.equal(toggleOf().props['data-open'], 'false')
  assert.equal(toggleOf().props['aria-expanded'], false)
  assert.equal(toggleOf().findAllByType('svg').length, 1)
  assert.equal(popOf().length, 0, '默认不弹')

  // 悬浮详情开着时点提示图标：详情收起，浮层弹出
  focusCard(tree, id)
  assert.ok(detailOf(tree))
  await click(toggleOf())
  assert.equal(detailOf(tree), undefined, '浮层开着时不显示悬浮详情')
  assert.equal(toggleOf().props['data-open'], 'true')
  assert.equal(toggleOf().props['aria-expanded'], true)
  const pop = popOf()[0]
  assert.equal(pop.props.role, 'note')
  assert.equal(pop.props['aria-label'], copy.card.tips)
  assert.equal(textOf(byClassOf(pop, 'mpc-tips-text')[0]), tips, '浮层显示提示全文')
  assert.equal(pop.findAllByType('a').length, 0, '链接只是可见文本，不要求可点')
  assert.deepEqual(
    pop.props.style,
    { left: '651px', top: '351px', width: '260px', maxHeight: '60px' },
    '浮层按面板内坐标算落点、再换算成视口坐标（面板原点 185,121），不跟着卡片走',
  )
  assert.equal(
    byClassOf(byClassOf(cardOf(tree, id), 'mpc-acts')[0], 'mpc-tips').length,
    1,
    '浮层挂在动作行里（固定定位，不撑高卡片、不被列表裁掉）',
  )
  // 浮层开着时，悬浮与聚焦都不再弹详情
  hover(tree, id)
  focusCard(tree, id)
  await wait(340)
  assert.equal(detailOf(tree), undefined)

  // 点浮层里面、点图标本身都不收
  pointerDown(nodeOf('tips'))
  assert.equal(popOf().length, 1, '点浮层里面不收')
  pointerDown(nodeOf('act', 'tips'))
  assert.equal(popOf().length, 1, '点图标本身交给点击处理，pointerdown 不收')
  // 再点一次图标收起
  await click(toggleOf())
  assert.equal(popOf().length, 0)
  assert.equal(toggleOf().props['data-open'], 'false')
  assert.equal(toggleOf().props['aria-expanded'], false)

  // 点别处：只收浮层，面板留着
  await click(toggleOf())
  assert.equal(popOf().length, 1)
  pointerDown(nodeOf('search'))
  assert.equal(popOf().length, 0, '点别处收浮层')
  assert.ok(panelOf(tree), '面板留着')

  // Esc：只收浮层，面板留着
  await click(toggleOf())
  const escape = press('Escape')
  assert.equal(escape.defaultPrevented, true)
  assert.equal(popOf().length, 0, 'Esc 收浮层')
  assert.ok(panelOf(tree), 'Esc 不关面板')

  // 列表滚动收：浮层不跟列表一起滚
  await click(toggleOf())
  assert.equal(popOf().length, 1)
  act(() => listOf(tree).props.onScroll())
  assert.equal(popOf().length, 0, '列表滚动收浮层')
  assert.ok(panelOf(tree), '列表滚动不关面板')

  // 窗口尺寸变了收：落点不再贴着卡片
  await click(toggleOf())
  assert.equal(popOf().length, 1)
  act(() => globalThis.window.dispatchEvent(new Event('resize')))
  assert.equal(popOf().length, 0, '窗口尺寸变化收浮层')
  assert.ok(panelOf(tree), '窗口尺寸变化不关面板')

  // 换页签收
  await click(toggleOf())
  await click(tabOf(tree, 'public'))
  assert.equal(popOf().length, 0, '换页签收浮层')
  await click(tabOf(tree, 'mine'))
  assert.equal(popOf().length, 0)
  assert.equal(actOf(tree, 'tips').length, 1)

  // 进编辑器收
  await click(toggleOf())
  await click(cardAct(tree, id, 'edit'))
  assert.equal(popOf().length, 0, '进编辑器收浮层')
  assert.equal(panelOf(tree).props['data-mode'], 'edit')
  await click(actOf(tree, 'editor-cancel')[0])
  assert.equal(panelOf(tree).props['data-mode'], 'list')

  // 卡片被筛掉收
  await click(toggleOf())
  assert.equal(popOf().length, 1)
  change(searchOf(tree), '正文二')
  await wait(160)
  assert.equal(popOf().length, 0, '卡片被筛掉收浮层')
  change(searchOf(tree), '')
  await wait(160)

  // 浮层开着时键入：只键入正文，不带提示，面板关闭
  await click(toggleOf())
  assert.equal(popOf().length, 1)
  await click(cardAct(tree, id, 'insert'))
  assert.deepEqual(
    host.calls.insert,
    [{ text: '正文一', span: { start: 3, end: 7 }, self: 'host-actions' }],
    '只键入正文，不带提示',
  )
  assert.equal(panelOf(tree), undefined)
  unmount()
})

test('提示：点另一张卡片的提示图标直接切换；同一时刻只开一个；关闭重开不保留', async () => {
  const client = createTools({
    'list-mine': (input, store) => ({
      ...MINE,
      homeDataResolved: store.settings.homeDataResolved,
      prompts: store.mine.map((item) => ({
        ...item,
        tags: [...item.tags],
        tips: item.tips || '第二条的提示',
      })),
    }),
  })
  const { tree, unmount } = await openPanel(client)
  const popOf = () => byHook(tree, 'data-mpc-tips', 'true')
  const shown = () => popOf().map((node) => textOf(byClassOf(node, 'mpc-tips-text')[0]))
  const openFlags = () => actOf(tree, 'tips').map((node) => node.props['data-open'])

  assert.equal(actOf(tree, 'tips').length, 2, '两条都有提示')
  await click(cardAct(tree, 'mine-1111111111111111', 'tips'))
  assert.deepEqual(shown(), ['来源 https://example.com/a\n用法：先改主题'])

  // 浏览器里先派发 pointerdown 再派发 click：pointerdown 收掉旧浮层，click 打开新的
  const otherToggle = Object.create(FakeNode.prototype)
  otherToggle.panelRoot = nodeOf('panel')
  pointerDown(otherToggle)
  assert.equal(popOf().length, 0, '点别的卡片先收旧浮层')
  assert.ok(panelOf(tree), '面板留着')
  await click(cardAct(tree, 'mine-2222222222222222', 'tips'))
  assert.deepEqual(shown(), ['第二条的提示'])
  assert.deepEqual(openFlags(), ['false', 'true'], '同一时刻只开一个')

  // 关闭重开不保留
  await click(byClass(tree, 'mpc-x')[0])
  assert.equal(panelOf(tree), undefined)
  await click(triggerOf(tree))
  assert.equal(popOf().length, 0)
  assert.deepEqual(openFlags(), ['false', 'false'])
  unmount()
})

test('提示浮层落点：贴图标按钮下方展开，下方不够向上，仍不够限高在浮层内部滚动，左右不出面板；量不到面板时不可见', async () => {
  const id = 'mine-1111111111111111'
  const popOf = (tree) => byHook(tree, 'data-mpc-tips', 'true')
  const open = async (tree) => {
    await click(cardAct(tree, id, 'tips'))
    return popOf(tree)[0].props.style
  }
  const close = async (tree) => {
    if (popOf(tree).length) await click(cardAct(tree, id, 'tips'))
    assert.equal(popOf(tree).length, 0)
  }

  // 下方放得下：贴图标按钮下沿向下展开（面板原点 185,121，落点先按面板内坐标算再换算成视口坐标）
  const { tree, unmount } = await openPanel(createTools())
  assert.deepEqual(await open(tree), {
    left: '651px',
    top: '351px',
    width: '260px',
    maxHeight: '60px',
  })
  await close(tree)

  // 下方放不下、上方放得下：向上展开，底边贴图标按钮上沿
  tipsAnchor = { top: 541, left: 885, width: 26, height: 26 }
  assert.deepEqual(await open(tree), {
    left: '651px',
    top: '477px',
    width: '260px',
    maxHeight: '60px',
  })
  await close(tree)

  // 两边都放不下：按面板内沿限高，全文在浮层内部滚动
  tipsAnchor = { top: 321, left: 885, width: 26, height: 26 }
  tipsNatural = 600
  assert.deepEqual(await open(tree), {
    left: '651px',
    top: '351px',
    width: '260px',
    maxHeight: '234px',
  })
  await close(tree)

  // 两边都放不下、上方更大：向上展开并限高
  tipsAnchor = { top: 541, left: 885, width: 26, height: 26 }
  assert.deepEqual(await open(tree), {
    left: '651px',
    top: '127px',
    width: '260px',
    maxHeight: '410px',
  })
  await close(tree)

  // 窄面板：右边缘收到面板内沿，不越界
  panelSize = { width: 320, height: 300 }
  tipsAnchor = { top: 221, left: 465, width: 26, height: 26 }
  tipsNatural = 60
  assert.deepEqual(await open(tree), {
    left: '231px',
    top: '251px',
    width: '260px',
    maxHeight: '60px',
  })
  await close(tree)
  unmount()

  // 量不到面板：浮层保持不可见，不给没量过的位置
  panelMeasurable = false
  const blind = await openPanel(createTools())
  assert.deepEqual(await open(blind.tree), { visibility: 'hidden', animation: 'none' })
  blind.unmount()
})
