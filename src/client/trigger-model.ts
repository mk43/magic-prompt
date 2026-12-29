/**
 * 贴输入框的提示词面板：纯逻辑与运行时校验。
 *
 * 不依赖 React，也不导入任何宿主类型：工具输出与宿主给的输入动作都按 unknown
 * 校验后再用。行为口径来自 #W38 在隔离实例里实测过的 companion
 * （dsh-companion/client.js）；组件只负责把状态接到这些函数上。
 */
import { copy } from './trigger-copy.ts'

/* -------------------------------------------------------------------------- */
/* 类型                                                                        */
/* -------------------------------------------------------------------------- */

export type Tab = 'mine' | 'public' | 'settings'
export type Mode = 'list' | 'edit'
export type Tone = '' | 'warn' | 'good'
export type FocusTarget = 'trigger' | 'composer'

export const TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: 'mine', label: copy.tabMine },
  { id: 'public', label: copy.tabPublic },
  { id: 'settings', label: copy.tabSettings },
]

export interface Usage {
  copies: number
  inserts: number
}

export interface PromptRow extends Usage {
  id: string
  title: string
  text: string
  tags: string[]
}

/** 来源三字段：三路条目统一输出，prompts.json 与 shared.json 的文件格式里没有，恒为空串。 */
export interface OriginFields {
  source: string
  url: string
  fetchedAt: string
}

/** 我的提示词：比公共行多一个提示段；没有提示时是空串。 */
export interface MineRow extends PromptRow, OriginFields {
  tips: string
}

/** 公共提示词（shared.json）：与我的提示词同一套口径，同样带提示段；只是只读。 */
export interface SharedRow extends PromptRow, OriginFields {
  tips: string
}

/** 动态提示词（dynamic.json）：带提示段（存的值，或读取侧由来源三字段派生）与来源三字段。 */
export interface DynamicRow extends PromptRow, OriginFields {
  tips: string
}

/** 路径按哪个平台的实现判读；与 Tool 的 ResolvedPaths.platform 同一个取值。 */
export type PathPlatform = 'win32' | 'posix'

/** 数据目录探测的结论：只有这五种状态，message 由 Tool 给出。 */
export type HomeDataCheckStatus = 'ok' | 'missing' | 'not-directory' | 'unwritable' | 'invalid'

export interface HomeDataCheck {
  status: HomeDataCheckStatus
  message: string
}

export interface SettingsSnapshot {
  settingsRoot: string
  settingsPath: string
  homeData: string
  autoRefresh: boolean
  homeDataResolved: string
  problem: string
  platform: PathPlatform
  homeDataCheck: HomeDataCheck
}

export interface MineSnapshot {
  homeDataResolved: string
  path: string
  prompts: MineRow[]
  problem: string
  statsProblem: string
}

export interface RefreshResult {
  present: boolean
  ok: boolean
  at: string
  message: string
}

export interface RefreshState {
  requestedAt: string
  refreshedAt: string
  lastResult: RefreshResult
}

export interface PublicSnapshot {
  homeDataResolved: string
  shared: { path: string; prompts: SharedRow[]; problem: string }
  dynamic: { path: string; updatedAt: string; prompts: DynamicRow[]; problem: string }
  refresh: RefreshState
  statsProblem: string
}

export interface WriteResult {
  id: string
  path: string
  total: number
}

export interface UsageResult extends Usage {
  id: string
  lastUsedAt: string
}

/** load-default-shared 的结果：confirm 是「文件已存在，等用户确认」，其余两种是已写入。 */
export interface LoadDefaultResult {
  status: 'written' | 'confirm' | 'overwritten'
  path: string
  existing: number
  total: number
  backup: string
}

export interface PromptCard {
  id: string
  title: string
  text: string
  /** 提示段：prompts.json、shared.json 与 dynamic.json 的条目都可能有，没有时是空串。 */
  tips: string
  tags: string[]
  origin: string
  originTitle: string
  editable: boolean
  /** 只读来源（shared.json）：卡片底部用锁形图标代替来源文字。 */
  locked: boolean
}

export interface TagCount {
  name: string
  count: number
}

export interface Notice {
  tone: 'warn' | 'good'
  text: string
  /** 定时清掉的毫秒数；sticky 的留到下一次操作。 */
  ms?: number
  sticky?: boolean
}

export interface InfoLine {
  tone: Tone
  text: string
}

export interface EditorDraft {
  id: string | null
  title: string
  tags: string
  text: string
  tips: string
  dirty: boolean
}

export type EditorField = 'title' | 'tags' | 'text' | 'tips'

export interface SettingsForm {
  homeData: string
  autoRefresh: boolean
}

/** 设置页「提示词文件」卡片里的一行：文件名、权限胶囊、一句说明、右侧状态。 */
export interface FileRow {
  name: string
  who: string
  desc: string
  status: string
  /** 读取失败：状态用警示色，完整原因在 title 里。 */
  failed: boolean
  title: string
}

/* -------------------------------------------------------------------------- */
/* 运行时校验：工具输出                                                         */
/* -------------------------------------------------------------------------- */

/** 工具输出与合同不符：整次读取按失败处理，不做部分降级，也不猜字段。 */
export class ContractError extends Error {
  constructor(what: string) {
    super(`工具返回的数据不符合合同：${what}`)
    this.name = 'ContractError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

interface Reader {
  /** 不校验类型地取值；枚举字段用专门的函数判读。 */
  raw(key: string): unknown
  text(key: string): string
  flag(key: string): boolean
  count(key: string): number
  strings(key: string): string[]
  objects(key: string): unknown[]
  child(key: string): Reader
}

/** 按字段名逐个取值；类型不对就抛 ContractError，并在消息里带上字段路径。 */
function reader(value: unknown, what: string): Reader {
  if (!isRecord(value)) throw new ContractError(`${what} 不是对象`)
  const source = value
  const at = (key: string): string => `${what}.${key}`
  return {
    raw(key) {
      return source[key]
    },
    text(key) {
      const item = source[key]
      if (typeof item !== 'string') throw new ContractError(`${at(key)} 不是字符串`)
      return item
    },
    flag(key) {
      const item = source[key]
      if (typeof item !== 'boolean') throw new ContractError(`${at(key)} 不是布尔值`)
      return item
    },
    count(key) {
      const item = source[key]
      if (typeof item !== 'number' || !Number.isInteger(item) || item < 0)
        throw new ContractError(`${at(key)} 不是非负整数`)
      return item
    },
    strings(key) {
      const item = source[key]
      if (!Array.isArray(item)) throw new ContractError(`${at(key)} 不是数组`)
      return item.map((entry, index) => {
        if (typeof entry !== 'string') throw new ContractError(`${at(key)}[${index}] 不是字符串`)
        return entry
      })
    },
    objects(key) {
      const item = source[key]
      if (!Array.isArray(item)) throw new ContractError(`${at(key)} 不是数组`)
      return item
    },
    child(key) {
      return reader(source[key], at(key))
    },
  }
}

function promptRow(value: unknown, what: string): PromptRow {
  const row = reader(value, what)
  return {
    id: row.text('id'),
    title: row.text('title'),
    text: row.text('text'),
    tags: row.strings('tags'),
    copies: row.count('copies'),
    inserts: row.count('inserts'),
  }
}

/** 来源三字段：三路条目同一组字段，读取时逐个按字符串校验。 */
function originRow(value: unknown, what: string): OriginFields {
  const row = reader(value, what)
  return { source: row.text('source'), url: row.text('url'), fetchedAt: row.text('fetchedAt') }
}

function dynamicRow(value: unknown, what: string): DynamicRow {
  const row = reader(value, what)
  return { ...promptRow(value, what), tips: row.text('tips'), ...originRow(value, what) }
}

function mineRow(value: unknown, what: string): MineRow {
  const row = reader(value, what)
  return { ...promptRow(value, what), tips: row.text('tips'), ...originRow(value, what) }
}

function sharedRow(value: unknown, what: string): SharedRow {
  const row = reader(value, what)
  return { ...promptRow(value, what), tips: row.text('tips'), ...originRow(value, what) }
}

function refreshFrom(root: Reader): RefreshState {
  const last = root.child('lastResult')
  return {
    requestedAt: root.text('requestedAt'),
    refreshedAt: root.text('refreshedAt'),
    lastResult: {
      present: last.flag('present'),
      ok: last.flag('ok'),
      at: last.text('at'),
      message: last.text('message'),
    },
  }
}

function platformOf(value: unknown, what: string): PathPlatform {
  if (value === 'win32' || value === 'posix') return value
  throw new ContractError(`${what} 不是 win32 或 posix`)
}

function checkStatusOf(value: unknown, what: string): HomeDataCheckStatus {
  if (
    value === 'ok' ||
    value === 'missing' ||
    value === 'not-directory' ||
    value === 'unwritable' ||
    value === 'invalid'
  )
    return value
  throw new ContractError(`${what} 不是已知的数据目录检查状态`)
}

export function parseSettings(value: unknown): SettingsSnapshot {
  const root = reader(value, 'read-settings')
  const snapshot = {
    settingsRoot: root.text('settingsRoot'),
    settingsPath: root.text('settingsPath'),
    homeData: root.text('homeData'),
    autoRefresh: root.flag('autoRefresh'),
    homeDataResolved: root.text('homeDataResolved'),
    problem: root.text('problem'),
    platform: platformOf(root.raw('platform'), 'read-settings.platform'),
  }
  const check = root.child('homeDataCheck')
  return {
    ...snapshot,
    homeDataCheck: {
      status: checkStatusOf(check.raw('status'), 'read-settings.homeDataCheck.status'),
      message: check.text('message'),
    },
  }
}

export function parseMine(value: unknown): MineSnapshot {
  const root = reader(value, 'list-mine')
  return {
    homeDataResolved: root.text('homeDataResolved'),
    path: root.text('path'),
    prompts: root
      .objects('prompts')
      .map((item, index) => mineRow(item, `list-mine.prompts[${index}]`)),
    problem: root.text('problem'),
    statsProblem: root.text('statsProblem'),
  }
}

export function parsePublic(value: unknown): PublicSnapshot {
  const root = reader(value, 'list-public')
  const shared = root.child('shared')
  const dynamic = root.child('dynamic')
  return {
    homeDataResolved: root.text('homeDataResolved'),
    shared: {
      path: shared.text('path'),
      prompts: shared
        .objects('prompts')
        .map((item, index) => sharedRow(item, `list-public.shared.prompts[${index}]`)),
      problem: shared.text('problem'),
    },
    dynamic: {
      path: dynamic.text('path'),
      updatedAt: dynamic.text('updatedAt'),
      prompts: dynamic
        .objects('prompts')
        .map((item, index) => dynamicRow(item, `list-public.dynamic.prompts[${index}]`)),
      problem: dynamic.text('problem'),
    },
    refresh: refreshFrom(root.child('refresh')),
    statsProblem: root.text('statsProblem'),
  }
}

export function parseWrite(value: unknown, what: string): WriteResult {
  const root = reader(value, what)
  return { id: root.text('id'), path: root.text('path'), total: root.count('total') }
}

export function parseUsage(value: unknown): UsageResult {
  const root = reader(value, 'record-event')
  return {
    id: root.text('id'),
    copies: root.count('copies'),
    inserts: root.count('inserts'),
    lastUsedAt: root.text('lastUsedAt'),
  }
}

export function parseLoadDefault(value: unknown): LoadDefaultResult {
  const root = reader(value, 'load-default-shared')
  const status = root.raw('status')
  if (status !== 'written' && status !== 'confirm' && status !== 'overwritten')
    throw new ContractError('load-default-shared.status 不是已知的结果')
  return {
    status,
    path: root.text('path'),
    existing: root.count('existing'),
    total: root.count('total'),
    backup: root.text('backup'),
  }
}

/**
 * 从 state.request-refresh 的返回值里取这次请求的时间。
 *
 * 写成功只看工具有没有抛错：返回值里没有 requestedAt、或它不是字符串，就当没有时间，
 * 不把已经写进状态文件的请求当成失败。读取类输出仍走 parse*，整份不符就失败。
 */
export function requestedAtOf(value: unknown): string {
  if (!isRecord(value)) return ''
  const at = value.requestedAt
  return typeof at === 'string' ? at : ''
}

/* -------------------------------------------------------------------------- */
/* 运行时校验：宿主的输入动作                                                   */
/* -------------------------------------------------------------------------- */

export interface InputActions {
  captureInsertion(): unknown
  insertText(text: string, span: unknown): unknown
  /** 可选：键入后立即提交（等同回车）。宿主没有这个方法时面板不显示快捷发送。 */
  submit?: () => unknown
}

export interface HostBridge {
  inputActions: InputActions | null
  /** 没有会话 id 时是空串；面板只用它判断会话是否换了。 */
  sessionId: string
}

/**
 * 宿主的 host 记录只读：只认 inputActions 的两个必填方法、可选的 submit 与 sessionId，其余键不看。
 * 方法用原对象作 this 调用，避免宿主实现依赖 this；缺必填方法就整体按不可用处理。
 */
export function readHost(value: unknown): HostBridge {
  const source = isRecord(value) ? value : null
  const sessionId = source && typeof source.sessionId === 'string' ? source.sessionId : ''
  const actions = source && isRecord(source.inputActions) ? source.inputActions : null
  if (
    !actions ||
    typeof actions.captureInsertion !== 'function' ||
    typeof actions.insertText !== 'function'
  ) {
    return { inputActions: null, sessionId }
  }
  const captureInsertion = actions.captureInsertion as () => unknown
  const insertText = actions.insertText as (text: string, span: unknown) => unknown
  const submit = typeof actions.submit === 'function' ? (actions.submit as () => unknown) : null
  return {
    sessionId,
    inputActions: {
      captureInsertion: () => captureInsertion.call(actions),
      insertText: (text, span) => insertText.call(actions, text, span),
      ...(submit ? { submit: () => submit.call(actions) } : {}),
    },
  }
}

export type InsertOutcome =
  | { ok: true }
  | { ok: false; reason: 'unavailable' }
  | { ok: false; reason: 'rejected' }
  | { ok: false; reason: 'threw'; failure: unknown }

/** 只有 insertText 明确返回 true 才算插入成功；抛错按「没有插入」处理。 */
export function insertInto(actions: InputActions | null, text: string): InsertOutcome {
  if (!actions) return { ok: false, reason: 'unavailable' }
  try {
    const span = actions.captureInsertion()
    return actions.insertText(text, span) === true
      ? { ok: true }
      : { ok: false, reason: 'rejected' }
  } catch (failure) {
    return { ok: false, reason: 'threw', failure }
  }
}

/** 插入坐标：宿主给的是 detect 坐标（段落之间算一个换行，引用片按一个字算）。 */
function spanOffset(span: unknown, key: 'start' | 'end', fallback: number): number {
  const value = isRecord(span) ? span[key] : undefined
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback
}

/**
 * 快捷发送的正文：快捷文字独占一行。插入点前面有内容就在前面换行，后面还有内容就在后面换行；
 * 草稿为空时原样键入。draft 是按宿主插入坐标拼出的草稿文本，读不到（null）时只看前面。
 */
function sendBody(text: string, span: unknown, draft: string | null): string {
  const start = spanOffset(span, 'start', 0)
  const end = spanOffset(span, 'end', start)
  const after = draft !== null && draft.slice(end).trim() !== ''
  return `${start > 0 ? '\n' : ''}${text}${after ? '\n' : ''}`
}

/**
 * 键入后立即提交：宿主没有提交入口按不可用处理；只有 insertText 明确返回 true 才提交，
 * 草稿已变化或输入框已锁定时 insertText 返回 false，这时不提交。抛错按「没有发送」处理。
 * draft 传输入框里现在的草稿文本（trigger-dom 的 draftText），用来让快捷文字独占一行。
 */
export function sendInto(
  actions: InputActions | null,
  text: string,
  draft: string | null = null,
): InsertOutcome {
  if (!actions || typeof actions.submit !== 'function') return { ok: false, reason: 'unavailable' }
  try {
    const span = actions.captureInsertion()
    if (actions.insertText(sendBody(text, span, draft), span) !== true)
      return { ok: false, reason: 'rejected' }
    actions.submit()
    return { ok: true }
  } catch (failure) {
    return { ok: false, reason: 'threw', failure }
  }
}

/* -------------------------------------------------------------------------- */
/* 快捷输入                                                                    */
/* -------------------------------------------------------------------------- */

/** read-quick 的输出：面板顶部快捷输入行的条目。 */
export interface QuickSnapshot {
  homeDataResolved: string
  path: string
  quick: string[]
  /** quick.json 不存在：面板用内置条目，第一次编辑才落盘。 */
  missing: boolean
  problem: string
}

export interface QuickWriteResult {
  path: string
  total: number
}

/** 面板快捷输入的条数上限；与 Tool 的 MAX_QUICK 同一个值。 */
export const QUICK_LIMIT = 12

/** quick.json 不存在或读不出来时面板显示的内置条目。 */
export const DEFAULT_QUICK: readonly string[] = ['继续', '好的', '确认', '下一步']

export function parseQuick(value: unknown): QuickSnapshot {
  const root = reader(value, 'read-quick')
  return {
    homeDataResolved: root.text('homeDataResolved'),
    path: root.text('path'),
    quick: root
      .objects('quick')
      .map((item, index) => reader(item, `read-quick.quick[${index}]`).text('text')),
    missing: root.flag('missing'),
    problem: root.text('problem'),
  }
}

export function parseQuickWrite(value: unknown): QuickWriteResult {
  const root = reader(value, 'write-quick')
  return { path: root.text('path'), total: root.count('total') }
}

/** 面板上显示的条目：文件里有就用文件里的，文件不存在或读不出来时用内置条目。 */
export function quickEntries(snapshot: QuickSnapshot | null): string[] {
  if (!snapshot || snapshot.missing || snapshot.problem) return [...DEFAULT_QUICK]
  return [...snapshot.quick]
}

export interface QuickTexts {
  texts: string[]
  /** 被去掉的条数：空的、重复的、超出上限的。 */
  dropped: number
}

/** 编辑态「完成」时的整理：去首尾空白、去掉空的、去重、截到上限。 */
export function normalizeQuickTexts(texts: readonly string[]): QuickTexts {
  const kept: string[] = []
  let dropped = 0
  for (const raw of texts) {
    const text = raw.replace(/\r\n?/g, '\n').trim()
    if (!text || kept.includes(text) || kept.length >= QUICK_LIMIT) {
      dropped += 1
      continue
    }
    kept.push(text)
  }
  return { texts: kept, dropped }
}

/* -------------------------------------------------------------------------- */
/* 文本工具                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * companion 的变量写法：`{{名字}}`，名字去首尾空白后不能为空。
 * 与旧页面 model.ts 的严格写法（不允许换行、要求紧贴）不同，按 #W38 基线保留。
 */
function variablePattern(): RegExp {
  return /\{\{([^}]+)\}\}/g
}

/** 正文里去重后的 {{变量}} 名字，按出现顺序；只在编辑器里提示用，插入时原样保留。 */
export function variablesOf(text: string): string[] {
  const found: string[] = []
  for (const match of text.matchAll(variablePattern())) {
    const name = match[1].trim()
    if (name && !found.includes(name)) found.push(name)
  }
  return found
}

/** 今天显示 HH:mm，往日显示 MM-DD HH:mm；没有时间显示「从未」。 */
export function formatTime(iso: string, now: Date = new Date()): string {
  if (!iso) return copy.never
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const pad = (value: number): string => String(value).padStart(2, '0')
  const hm = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  return sameDay ? hm : `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${hm}`
}

/** 卡片上只显示文件名，完整路径放在 title 里；按平台的分隔符取最后一段。 */
export function fileName(path: string, fallback: string, platform: PathPlatform = 'posix'): string {
  const name = path
    .split(platform === 'win32' ? /[\\/]/ : '/')
    .filter(Boolean)
    .pop()
  return name || fallback
}

/* -------------------------------------------------------------------------- */
/* 卡片、筛选、标签                                                             */
/* -------------------------------------------------------------------------- */

export function mineCards(
  mine: MineSnapshot | null,
  platform: PathPlatform = 'posix',
): PromptCard[] {
  if (!mine) return []
  const name = fileName(mine.path, copy.files.mine, platform)
  return mine.prompts.map((item) => ({
    id: item.id,
    title: item.title,
    text: item.text,
    tips: item.tips,
    tags: item.tags,
    origin: name,
    originTitle: mine.path || name,
    editable: true,
    locked: false,
  }))
}

export function publicCards(
  pub: PublicSnapshot | null,
  platform: PathPlatform = 'posix',
): PromptCard[] {
  if (!pub) return []
  const sharedName = fileName(pub.shared.path, copy.files.shared, platform)
  const dynamicPath = pub.dynamic.path || copy.files.dynamic
  return [
    ...pub.shared.prompts.map((item) => ({
      id: item.id,
      title: item.title,
      text: item.text,
      tips: item.tips,
      tags: item.tags,
      origin: copy.origin.sharedReadonly(sharedName),
      originTitle: pub.shared.path || sharedName,
      editable: false,
      locked: true,
    })),
    ...pub.dynamic.prompts.map((item) => ({
      id: item.id,
      title: item.title,
      text: item.text,
      tips: item.tips,
      tags: item.tags,
      origin: copy.origin.dynamic(item.source),
      originTitle: dynamicPath,
      editable: false,
      locked: false,
    })),
  ]
}

/**
 * 写入工具会统一换行并去掉标题与正文的首尾空白；比较「我的」与公共条目时用同一套规范化。
 */
function promptKey(title: string, text: string): string {
  return `${title.replace(/\r\n?/g, '\n').trim()}\u0000${text.replace(/\r\n?/g, '\n').trim()}`
}

/**
 * 公共卡片里已经在「我的」中的条目 id：标题与正文都相同就算已添加。
 * 「添加到我的」按钮初始状态用它判定，避免重复写入。
 */
export function addedCardIds(cards: PromptCard[], mine: MineSnapshot | null): Set<string> {
  const keys = new Set((mine?.prompts ?? []).map((item) => promptKey(item.title, item.text)))
  return new Set(
    cards
      .filter((item) => !item.editable && keys.has(promptKey(item.title, item.text)))
      .map((item) => item.id),
  )
}

/** 当前页签的卡片：设置页签没有卡片。 */
export function cardsOf(
  tab: Tab,
  mine: MineSnapshot | null,
  pub: PublicSnapshot | null,
  platform: PathPlatform = 'posix',
): PromptCard[] {
  if (tab === 'mine') return mineCards(mine, platform)
  if (tab === 'public') return publicCards(pub, platform)
  return []
}

/** 搜索：整串包含，标题 / 正文 / 任一标签命中即可（与 v5 原型逐字段匹配一致）。 */
export function matchesQuery(
  item: { title: string; text: string; tags: string[] },
  needle: string,
): boolean {
  if (!needle) return true
  return (
    item.title.toLowerCase().includes(needle) ||
    item.text.toLowerCase().includes(needle) ||
    item.tags.some((name) => name.toLowerCase().includes(needle))
  )
}

export function searchNeedle(query: string): string {
  return query.trim().toLowerCase()
}

/** 标签单选 + 搜索词同时生效；计数行按全部卡片算，不受搜索影响。 */
export function filterCards(items: PromptCard[], tag: string, needle: string): PromptCard[] {
  return items.filter((item) => (!tag || item.tags.includes(tag)) && matchesQuery(item, needle))
}

export function tagCounts(items: PromptCard[]): TagCount[] {
  const count = new Map<string, number>()
  for (const item of items) {
    for (const name of item.tags) count.set(name, (count.get(name) ?? 0) + 1)
  }
  return [...count.entries()]
    .sort((left, right) =>
      right[1] !== left[1] ? right[1] - left[1] : left[0].localeCompare(right[0], 'zh'),
    )
    .map(([name, n]) => ({ name, count: n }))
}

export function clampIndex(active: number, length: number): number {
  return length ? Math.min(active, length - 1) : 0
}

/** 箭头键首尾循环（与 v5 原型一致）；step 是移动的格数，网格里 ↑↓ 传一整行的列数。 */
export function stepIndex(active: number, length: number, step: number): number {
  if (length <= 0) return 0
  const current = clampIndex(active, length)
  return (((current + step) % length) + length) % length
}

/** 网格有几列：读计算样式里 grid-template-columns 的轨道数，读不到（none、空串）按一列。 */
export function columnCount(gridTemplateColumns: string): number {
  const tracks = gridTemplateColumns.trim().split(/\s+/).filter(Boolean)
  return tracks.length > 0 && tracks[0] !== 'none' ? tracks.length : 1
}

/* -------------------------------------------------------------------------- */
/* 编辑器                                                                      */
/* -------------------------------------------------------------------------- */

/** 面板预检用的上限；工具层按同样的数值做最后一道校验（正文与提示在工具层按 UTF-8 字节计）。 */
export const LIMITS = { title: 200, text: 8192, tips: 8192, tag: 32, tags: 8 } as const

export function draftFrom(card: PromptCard | null): EditorDraft {
  return card
    ? {
        id: card.id,
        title: card.title,
        tags: card.tags.join(', '),
        text: card.text,
        tips: card.tips,
        dirty: false,
      }
    : { id: null, title: '', tags: '', text: '', tips: '', dirty: false }
}

export function draftWith(draft: EditorDraft, field: EditorField, value: string): EditorDraft {
  const next: EditorDraft =
    field === 'title'
      ? { ...draft, title: value }
      : field === 'tags'
        ? { ...draft, tags: value }
        : field === 'text'
          ? { ...draft, text: value }
          : { ...draft, tips: value }
  return {
    ...next,
    dirty: [next.title, next.tags, next.text, next.tips].some((item) => item.trim() !== ''),
  }
}

/** 逗号（中英）分隔、去首尾空白、去重；不截断，超限由 checkDraft 给出提示。 */
export function parseTags(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(/[,，]/)
        .map((name) => name.trim())
        .filter(Boolean),
    ),
  ]
}

export type DraftCheck =
  | { ok: true; title: string; text: string; tips: string; tags: string[] }
  | { ok: false; problem: string }

/** 不做静默截断：超限先说清楚原因，工具仍然是最后一道校验。 */
export function checkDraft(draft: EditorDraft): DraftCheck {
  const title = draft.title.trim()
  const text = draft.text
  const tips = draft.tips
  const tags = parseTags(draft.tags)
  if (!title) return { ok: false, problem: copy.editor.titleEmpty }
  if (title.length > LIMITS.title) return { ok: false, problem: copy.editor.titleLong }
  if (!text.trim()) return { ok: false, problem: copy.editor.textEmpty }
  if (text.length > LIMITS.text) return { ok: false, problem: copy.editor.textLong }
  if (tips.length > LIMITS.tips) return { ok: false, problem: copy.editor.tipsLong }
  const tooLong = tags.find((name) => name.length > LIMITS.tag)
  if (tooLong) return { ok: false, problem: copy.editor.tagLong(tooLong) }
  if (tags.length > LIMITS.tags) return { ok: false, problem: copy.editor.tagsTooMany(tags.length) }
  return { ok: true, title, text, tips, tags }
}

/* -------------------------------------------------------------------------- */
/* 设置表单与未保存改动                                                         */
/* -------------------------------------------------------------------------- */

export function formOf(snapshot: SettingsSnapshot): SettingsForm {
  return { homeData: snapshot.homeData, autoRefresh: snapshot.autoRefresh }
}

export function formWith(form: SettingsForm | null, patch: Partial<SettingsForm>): SettingsForm {
  return { ...(form ?? { homeData: '', autoRefresh: false }), ...patch }
}

export function settingsDirty(
  settings: SettingsSnapshot | null,
  form: SettingsForm | null,
): boolean {
  if (!settings || !form) return false
  return form.homeData !== settings.homeData || form.autoRefresh !== settings.autoRefresh
}

/* -------------------------------------------------------------------------- */
/* 数据目录校验结果与自动刷新指令                                                 */
/* -------------------------------------------------------------------------- */

const MAX_HOME_DATA = 4096
/** Windows 传统路径上限：目录、一个分隔符、最长的文件名加起来不能超过它（与 Tool 同值）。 */
const WINDOWS_MAX_PATH = 259
/** 最长的文件名：写 dynamic.json 时的临时文件名（与 Tool 同值）。 */
const LONGEST_FILE_NAME = 54

/** ~、~/、~\ 开头，或按该平台判读的绝对路径；~other 与盘符相对路径 C:prompts 不算。 */
function looksAbsolute(value: string, platform: PathPlatform): boolean {
  if (value === '~' || value.startsWith('~/') || value.startsWith('~\\')) return true
  if (value.startsWith('/')) return true
  if (platform !== 'win32') return false
  return value.startsWith('\\') || /^[A-Za-z]:[\\/]/.test(value)
}

function hasControl(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

function hasDotDotSegment(value: string): boolean {
  return value.split(/[\\/]/).includes('..')
}

/**
 * win32 专属规则要检查的段。Tool 检查的是解析后的路径：空段与 `.` 段在解析后不存在，
 * ~ 后面紧跟的分隔符会被 Tool 去掉；~ 后面直接写 UNC 时 Tool 解析到那一处。
 */
function windowsSegments(value: string): string[] {
  const tilde = value === '~' || value.startsWith('~/') || value.startsWith('~\\')
  let body = tilde ? value.slice(2) : value
  const absolute = /^[A-Za-z]:[\\/]/.test(body) || body.startsWith('\\\\') || body.startsWith('//')
  if (tilde && !absolute) body = body.replace(/^[\\/]+/, '')
  return body.split(/[\\/]/).filter((segment) => segment !== '' && segment !== '.')
}

/** 解析后的目录长度（不含结尾的分隔符）：UNC 两个反斜杠、盘符两个字符、其它一个分隔符开头。 */
function windowsLength(value: string, segments: string[]): number {
  const drive = /^[A-Za-z]:$/.test(segments[0] ?? '')
  const unc = !drive && (value.startsWith('\\\\') || value.startsWith('//'))
  const body = segments.reduce(
    (sum, segment, index) => sum + (drive && index === 0 ? 0 : segment.length),
    0,
  )
  return (unc ? 2 : drive ? 2 : 1) + body + Math.max(0, segments.length - 1)
}

/** win32 专属的拒绝原因；返回空串表示没有拒绝。 */
function windowsProblem(value: string): string {
  // ~ 后面的部分是相对主目录的路径，不能以盘符开头（Tool 的 expandHomeData 同样不接受）。
  if (/^~[\\/]+[A-Za-z]:/.test(value)) return copy.settings.errorHomeDataWindowsColon
  const segments = windowsSegments(value)
  for (const [index, segment] of segments.entries()) {
    // 只有第 0 段的盘符（`C:`）可以带冒号。
    if (index === 0 && /^[A-Za-z]:$/.test(segment)) continue
    if (segment.includes(':')) return copy.settings.errorHomeDataWindowsColon
    if (/[<>""|?*]/.test(segment)) return copy.settings.errorHomeDataWindowsChar
    if (/[. ]$/.test(segment)) return copy.settings.errorHomeDataWindowsTail
  }
  // ~ 开头的写法在界面侧不知道主目录，长度交给 Tool 在保存时判断。
  if (value.startsWith('~')) return ''
  if (windowsLength(value, segments) + 1 + LONGEST_FILE_NAME > WINDOWS_MAX_PATH)
    return copy.settings.errorHomeDataWindowsLong
  return ''
}

/**
 * 数据目录的语法校验：顺序与含义和 Tool 的 checkSettings 一致（空、控制字符、.. 段、长度、
 * 绝对路径，win32 再查冒号、非法字符、以 . 或空格结尾的段与路径长度）。返回空串表示通过。
 * 界面不知道主目录，也不碰磁盘；解析与探测以保存后 Tool 返回的 homeDataCheck 为准。
 */
export function checkHomeData(value: string, platform: PathPlatform): string {
  const homeData = value.trim()
  if (!homeData) return copy.settings.homeDataEmpty
  if (hasControl(homeData)) return copy.settings.errorHomeDataControl
  if (hasDotDotSegment(homeData)) return copy.settings.errorHomeDataDotDot
  if (homeData.length > MAX_HOME_DATA) return copy.settings.errorHomeDataLong
  if (!looksAbsolute(homeData, platform)) return copy.settings.errorHomeDataShape
  return platform === 'win32' ? windowsProblem(homeData) : ''
}

export type PathCheckStatus = '' | 'ok' | 'missing' | 'bad'
export type PathCheckIcon = 'none' | 'check' | 'info' | 'cross'

export interface PathCheck {
  status: PathCheckStatus
  icon: PathCheckIcon
  /** 解析后的路径（未编辑时）或输入的原串（编辑中）；没有就空串。 */
  path: string
  text: string
  /** 整行内容：行内放不下时省略，悬停读这句。 */
  title: string
}

function pathCheckOf(
  status: PathCheckStatus,
  icon: PathCheckIcon,
  path: string,
  text: string,
): PathCheck {
  return { status, icon, path, text, title: path ? `${path} · ${text}` : text }
}

/**
 * 设置页「数据目录」输入框下方那一行的内容。
 * 没读到设置：一句中性提示；未编辑：以 Tool 的 homeDataCheck 为准；
 * 编辑中：只做语法校验，合法说「格式正确，保存后检查目录」，不合法直接给原因。
 */
export function pathCheck(settings: SettingsSnapshot | null, draft: string): PathCheck {
  if (!settings) return pathCheckOf('', 'none', '', copy.settings.checkPending)
  if (draft === settings.homeData) {
    const { status, message } = settings.homeDataCheck
    const path = settings.homeDataResolved
    if (status === 'ok') return pathCheckOf('ok', 'check', path, copy.settings.checkOk)
    if (status === 'missing')
      return pathCheckOf('missing', 'info', path, copy.settings.checkMissing)
    return pathCheckOf('bad', 'cross', path, message)
  }
  const problem = checkHomeData(draft, settings.platform)
  if (problem) return pathCheckOf('bad', 'cross', '', problem)
  return pathCheckOf('ok', 'info', draft.trim(), copy.settings.checkSyntaxOk)
}

/** 自动刷新开关保存后放进输入框的指令：打开是建任务，关闭是删任务。纯函数，不碰宿主。 */
export function scheduleQuery(on: boolean): string {
  return on ? copy.schedule.create : copy.schedule.remove
}

export type LeaveKind = 'close' | 'tab' | 'new'

/** 有未保存改动时拒绝离开的理由；空串表示可以离开。 */
export function leaveProblem(
  kind: LeaveKind,
  dirtyEditor: boolean,
  dirtySettings: boolean,
  dirtyQuick = false,
): string {
  if (kind === 'close') return dirtyEditor || dirtySettings || dirtyQuick ? copy.guard.close : ''
  if (dirtyEditor) return copy.guard.editor
  if (dirtyQuick) return copy.guard.quick
  if (kind === 'tab' && dirtySettings) return copy.guard.settings
  return ''
}

/* -------------------------------------------------------------------------- */
/* 信息条、文件表、自动刷新提示                                                 */
/* -------------------------------------------------------------------------- */

export function refreshRequested(pub: PublicSnapshot | null): boolean {
  return Boolean(pub && pub.refresh.requestedAt)
}

export function refreshLabel(pub: PublicSnapshot | null, now?: Date): string {
  return formatTime(pub ? pub.refresh.refreshedAt : '', now)
}

export interface InfoInput {
  notice: Notice | null
  tab: Tab
  mode: Mode
  /** 编辑器正文里识别到的 {{变量}} 个数；只在编辑器视图用。 */
  editorVariables: number
  settings: SettingsSnapshot | null
  mine: MineSnapshot | null
  pub: PublicSnapshot | null
  refreshedLabel: string
}

/** 底栏左侧的提示恒定一行：操作结果优先，其次是当前视图的状态。 */
export function infoLine(input: InfoInput): InfoLine {
  const { notice, tab, mode, editorVariables, settings, mine, pub, refreshedLabel } = input
  if (notice) return { tone: notice.tone, text: notice.text }
  if (mode === 'edit') {
    const variables =
      editorVariables > 0 ? copy.editor.variablesFound(editorVariables) : copy.editor.variablesNone
    return { tone: '', text: `${variables} · ${copy.editor.saveHint}` }
  }
  if (tab === 'settings') {
    if (!settings) return { tone: '', text: copy.info.settingsLoading }
    if (settings.problem) return { tone: 'warn', text: settings.problem }
    return { tone: '', text: copy.info.settingsResolved(settings.homeDataResolved) }
  }
  if (tab === 'mine') {
    if (!mine) return { tone: '', text: copy.info.mineLoading }
    if (mine.problem) return { tone: 'warn', text: mine.problem }
    return { tone: '', text: copy.info.mineReady(mine.prompts.length) }
  }
  if (!pub) return { tone: '', text: copy.info.publicLoading }
  const problem = pub.shared.problem || pub.dynamic.problem || pub.statsProblem
  if (problem) return { tone: 'warn', text: problem }
  return {
    tone: '',
    text: copy.info.publicReady(
      pub.shared.prompts.length,
      pub.dynamic.prompts.length,
      refreshedLabel,
    ),
  }
}

export function fileRows(
  mine: MineSnapshot | null,
  pub: PublicSnapshot | null,
  refreshedLabel: string,
  quick: QuickSnapshot | null = null,
): FileRow[] {
  const row = (
    name: string,
    who: string,
    desc: string,
    file: { path: string; count: number; problem: string } | null,
    status: (count: number) => string,
  ): FileRow => {
    const problem = file ? file.problem : ''
    return {
      name,
      who,
      desc,
      status: !file
        ? copy.settings.statusLoading
        : problem
          ? copy.settings.statusFailed(problem)
          : status(file.count),
      failed: Boolean(file && problem),
      title: file ? problem || file.path : '',
    }
  }
  return [
    row(
      copy.files.mine,
      copy.settings.whoMine,
      copy.settings.fileMine,
      mine && { path: mine.path, count: mine.prompts.length, problem: mine.problem },
      copy.settings.statusCount,
    ),
    row(
      copy.files.shared,
      copy.settings.whoShared,
      copy.settings.fileShared,
      pub && {
        path: pub.shared.path,
        count: pub.shared.prompts.length,
        problem: pub.shared.problem,
      },
      copy.settings.statusCount,
    ),
    row(
      copy.files.dynamic,
      copy.settings.whoDynamic,
      copy.settings.fileDynamic,
      pub && {
        path: pub.dynamic.path,
        count: pub.dynamic.prompts.length,
        problem: pub.dynamic.problem,
      },
      (count) => copy.settings.statusCountRefreshed(count, refreshedLabel),
    ),
    row(
      copy.files.quick,
      copy.settings.whoQuick,
      copy.settings.fileQuick,
      quick && {
        path: quick.path,
        // 文件不存在时面板显示的是内置条目，状态里报内置条数。
        count: quick.missing ? DEFAULT_QUICK.length : quick.quick.length,
        problem: quick.problem,
      },
      (count) =>
        quick?.missing ? copy.settings.statusDefault(count) : copy.settings.statusCount(count),
    ),
  ]
}

export function autoRefreshTip(
  autoRefresh: boolean,
  refreshedLabel: string,
  requested: boolean,
): string {
  return (
    (autoRefresh ? copy.settings.autoOn : copy.settings.autoOff) +
    copy.settings.lastRefreshed(refreshedLabel) +
    (requested ? copy.settings.pendingRequest : '')
  )
}

/* -------------------------------------------------------------------------- */
/* 页面模式的附加项：来源链接、统计、存储路径                                       */
/* -------------------------------------------------------------------------- */

/** 只有 http/https 才当作可打开的链接；其余一律不渲染成链接。 */
export function httpLink(value: string): string {
  if (!value) return ''
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : ''
  } catch {
    return ''
  }
}

/** 页面卡片上的来源链接：只有动态提示词带 url。id → 可打开的链接，没有的条目不在表里。 */
export function cardLinks(pub: PublicSnapshot | null): ReadonlyMap<string, string> {
  const links = new Map<string, string>()
  for (const item of pub ? pub.dynamic.prompts : []) {
    const link = httpLink(item.url)
    if (link) links.set(item.id, link)
  }
  return links
}

/** 按码点计数，避免代理对被算成两个字。 */
export function countCharacters(text: string): number {
  return Array.from(text.trim()).length
}

export const TOP_ROWS = 10

export interface StatRow {
  id: string
  title: string
  copies: number
  inserts: number
  lastUsedAt: string
}

export interface UsageStats {
  problem: string
  totalCopies: number
  totalInserts: number
  usedPrompts: number
  top: StatRow[]
}

/** 列表下方的使用统计：按当前页签里每条提示词的次数现算；统计文件出问题时只显示说明。 */
export function deriveStats(
  items: ReadonlyArray<PromptRow>,
  problem: string,
  usedAt: Readonly<Record<string, string>>,
): UsageStats {
  const base: UsageStats = { problem: '', totalCopies: 0, totalInserts: 0, usedPrompts: 0, top: [] }
  if (problem) return { ...base, problem }
  const used = items.filter((item) => item.copies + item.inserts > 0)
  const top = [...used]
    .sort(
      (left, right) =>
        right.copies + right.inserts - (left.copies + left.inserts) ||
        left.id.localeCompare(right.id),
    )
    .slice(0, TOP_ROWS)
    .map((item) => ({
      id: item.id,
      title: item.title,
      copies: item.copies,
      inserts: item.inserts,
      lastUsedAt: usedAt[item.id] ?? '',
    }))
  return {
    ...base,
    totalCopies: items.reduce((sum, item) => sum + item.copies, 0),
    totalInserts: items.reduce((sum, item) => sum + item.inserts, 0),
    usedPrompts: used.length,
    top,
  }
}

/** 宿主侧存储位置的展示写法（按平台选分隔符）；目录不可用时返回空串。 */
export function storePath(root: string, file: string, platform: PathPlatform = 'posix'): string {
  if (!root) return ''
  // 与 Tool 的 pathOf(platform).join 一致：分隔符按平台选，结尾已有的分隔符不重复加。
  if (platform !== 'win32') return root.endsWith('/') ? `${root}${file}` : `${root}/${file}`
  return /[\\/]$/.test(root) ? `${root.slice(0, -1)}\\${file}` : `${root}\\${file}`
}

/* -------------------------------------------------------------------------- */
/* 几何                                                                        */
/* -------------------------------------------------------------------------- */

export const PANEL_GEOMETRY = {
  maxHeight: 470,
  gap: 10,
  edge: 8,
  minWidth: 280,
  minHeight: 180,
} as const

export const DETAIL_GEOMETRY = {
  width: 320,
  gap: 8,
  edge: 8,
  maxHeight: 360,
  minHeight: 120,
} as const

/** 悬浮详情的出现与消失延迟（毫秒）：停留够久才出，移开稍等一下再收。 */
export const DETAIL_TIMING = { show: 280, hide: 200 } as const

/** 提示浮层：宽 260，贴图标按钮下沿 4px，离面板四边至少 6px。 */
export const TIPS_GEOMETRY = { width: 260, gap: 4, edge: 6 } as const

export interface TipsFrame {
  top: number
  left: number
  width: number
  height: number
}

export interface TipsPlacement {
  left: number
  top: number
  width: number
  maxHeight: number
}

/**
 * 提示浮层按面板内坐标落点：右边与图标按钮对齐，放不下往左收，不越过面板左右边界；
 * 默认在按钮下方展开，下方放不下就向上，两边都放不下就在更宽的一侧限高、内部滚动。
 * natural 是浮层不限高时的自然高度，panel 是面板 padding box（坐标原点在它的左上角）。
 */
export function placeTips(anchor: TipsFrame, panel: TipsFrame, natural: number): TipsPlacement {
  const { width: want, gap, edge } = TIPS_GEOMETRY
  const inset = Math.min(edge, Math.max(0, panel.width / 2))
  const width = Math.max(0, Math.min(want, panel.width - inset * 2))
  const left = Math.max(
    panel.left + inset,
    Math.min(anchor.left + anchor.width - width, panel.left + panel.width - inset - width),
  )
  const bottom = panel.top + panel.height - inset
  const below = Math.max(0, bottom - (anchor.top + anchor.height) - gap)
  const above = Math.max(0, anchor.top - gap - (panel.top + inset))
  // 向下展开时顶边不越过面板内侧下沿（按钮贴着下沿、提示又极短时仍留在面板里）
  const downTop = (height: number): number =>
    Math.min(anchor.top + anchor.height + gap, bottom - height)
  if (natural <= below) return { left, top: downTop(natural), width, maxHeight: natural }
  if (natural <= above) return { left, top: anchor.top - gap - natural, width, maxHeight: natural }
  return below >= above
    ? { left, top: downTop(below), width, maxHeight: below }
    : { left, top: panel.top + inset, width, maxHeight: above }
}

export interface Box {
  top: number
  left: number
  width: number
}

/** 悬浮详情的锚点：卡片盒子，外加量得到的卡片高度与动作组左缘（量不到就省略）。 */
export interface DetailAnchor extends Box {
  height?: number
  actsLeft?: number
}

/** 窄窗口上下落点时详情收窄的下限：再窄就退回全宽，免得只剩一列字。 */
export const DETAIL_STACK_MIN_WIDTH = 160

export interface Placement {
  left: number
  top: number
  width: number
  height: number
}

export interface DetailPlacement {
  left: number
  top: number
  width: number
  maxHeight: number
}

/**
 * 宽卡片布局：左右与锚点盒子对齐，贴着锚点上沿向上展开；
 * 高度约占窗口六成，放不下时缩到可用高度，再不够就贴顶。
 * 锚点盒子由调用方给：顶边是整个输入区的上沿，左右是输入框露出来的范围。
 */
export function placePanel(box: Box, viewport: { width: number; height: number }): Placement {
  const { maxHeight, gap, edge, minWidth, minHeight } = PANEL_GEOMETRY
  const above = Math.max(0, box.top - gap - edge)
  const want = Math.min(maxHeight, Math.round(viewport.height * 0.62))
  const height = Math.max(Math.min(minHeight, above), Math.min(want, above))
  const room = Math.max(0, viewport.width - edge * 2)
  const width = Math.max(Math.min(minWidth, room), Math.min(box.width, room))
  const left = Math.max(edge, Math.min(box.left, viewport.width - width - edge))
  const top = Math.max(edge, box.top - gap - height)
  return { left, top, width, height }
}

/**
 * 上下落点时详情只占动作组左缘以左的宽度：下一行卡片右上角的动作按钮不被盖住。
 * 动作组左缘量不到、或左边窄得没法读时退回全宽。
 */
function stackedWidth(card: DetailAnchor, base: number): number {
  if (typeof card.actsLeft !== 'number') return base
  const under = Math.max(0, card.actsLeft - card.left - DETAIL_GEOMETRY.gap)
  return under >= DETAIL_STACK_MIN_WIDTH ? Math.min(base, under) : base
}

/**
 * 悬浮详情贴在卡片侧面：右边放得下放右边，放不下放左边；
 * 顶部与卡片对齐，离下边界太近时往上收，内容太长在浮层里滚动。
 * 下边界默认是窗口底边；面板传面板底边，浮层就不压到输入区里停靠的卡片。
 *
 * 窄窗口里两侧都放不下：量到了卡片高度就改到卡片下方（下方不够放最小高度时放上方），
 * 详情不再盖住卡片右上角的动作按钮，按钮第一次点击就生效；量不到高度时退回侧面落点。
 */
export function placeDetail(
  card: DetailAnchor,
  viewport: { width: number; height: number },
  floor: number = viewport.height - DETAIL_GEOMETRY.edge,
): DetailPlacement {
  const { width: want, gap, edge, maxHeight, minHeight } = DETAIL_GEOMETRY
  const room = Math.max(0, viewport.width - edge * 2)
  const width = Math.min(want, room)
  const right = card.left + card.width + gap
  const fitsRight = right + width <= viewport.width - edge
  const fitsLeft = card.left - gap - width >= edge
  const bottom = Math.min(floor, viewport.height - edge)
  if (!fitsRight && !fitsLeft && typeof card.height === 'number') {
    const stacked = stackedWidth(card, width)
    const left = Math.max(edge, Math.min(card.left, viewport.width - stacked - edge))
    const below = Math.max(0, bottom - (card.top + card.height + gap))
    const above = Math.max(0, card.top - gap - edge)
    if (below >= minHeight)
      return {
        left,
        top: card.top + card.height + gap,
        width: stacked,
        maxHeight: Math.min(maxHeight, below),
      }
    if (above >= minHeight) {
      const height = Math.min(maxHeight, above)
      return { left, top: card.top - gap - height, width: stacked, maxHeight: height }
    }
    return below >= above
      ? { left, top: card.top + card.height + gap, width: stacked, maxHeight: below }
      : { left, top: edge, width: stacked, maxHeight: above }
  }
  const left =
    fitsRight || !fitsLeft
      ? Math.max(edge, Math.min(right, viewport.width - width - edge))
      : card.left - gap - width
  const top = Math.max(edge, Math.min(card.top, bottom - minHeight))
  const height = Math.max(0, Math.min(maxHeight, bottom - top))
  return { left, top, width, maxHeight: height }
}

/* -------------------------------------------------------------------------- */
/* 失败说明                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * 面向用户的错误文案：优先业务错误的 details.message（生成错误类直接带它，
 * 包一层信封时在 details.details.message），其次是异常的 message。
 */
export function describeFailure(failure: unknown): string {
  const outer = isRecord(failure) && isRecord(failure.details) ? failure.details : null
  const inner = outer && isRecord(outer.details) ? outer.details : null
  if (inner && typeof inner.message === 'string' && inner.message) return inner.message
  if (outer && typeof outer.message === 'string' && outer.message) return outer.message
  if (isRecord(failure) && typeof failure.message === 'string' && failure.message)
    return failure.message
  return copy.failureUnknown
}
