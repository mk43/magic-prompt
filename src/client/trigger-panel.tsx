/**
 * magic 面板：与宿主无关的主体（页签、卡片、提示浮层、悬浮详情、编辑器、设置、复制、
 * 添加到我的、请求刷新，以及键盘与点外面关闭），加上 DSH 贴输入框的外壳（文末的 PromptPanel）。
 *
 * 外壳负责遮罩、浮层定位和「把文字放进输入框」，把宿主能力映射成 PanelHost 交给共用面板。
 * 宿主的差别全部收在 PanelHost 里：没有 insert 就不显示「键入」；没有 requestClose 就不显示 X、
 * 也不监听点外面；没有 send 就不显示快捷输入行；
 * embedded 打开页面附加项（复制前的变量填空、使用统计、更详细的卡片与设置信息）；DSH 浮层恒为 false。
 * 页签与表头动作两边相同：我的 / 公共 / 设置三个页签，新建、请求刷新、撤销与保存。
 * 数据层只经 props.tools 调本插件的宿主动作。
 * 外框在四个视图里是同一套：表头（图标 + magic + 页签 + 当前视图的动作 + X）、
 * 快捷输入行（只在宿主能提交时）、筛选行（只在列表视图）、主体、底栏（只有统一的提示区）。
 * 快捷输入行：点文字只键入，点右侧图标键入并立即提交；铅笔进编辑态，编辑态下这一行是预览。
 * 能用图标表达的按钮不写文字，只留 aria-label / title。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { MutableRefObject, RefObject } from 'react'
import type { PanelTools } from '../shared/panel.ts'
import { copy, pageCopy } from './trigger-copy.ts'
import { composerSeat, draftText, findComposer, findPanelAnchor, insideComposer } from './trigger-dom.ts'
import {
  AddIcon,
  CheckCircleIcon,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  CrossIcon,
  DownIcon,
  InsertIcon,
  LockIcon,
  PencilIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  SendIcon,
  SparkleIcon,
  TipsIcon,
  TrashIcon,
  UndoIcon,
  UpIcon,
} from './trigger-icon.tsx'
import {
  DETAIL_TIMING,
  QUICK_LIMIT,
  TABS,
  addedCardIds,
  autoRefreshTip,
  cardLinks,
  cardsOf,
  checkDraft,
  clampIndex,
  columnCount,
  countCharacters,
  deriveStats,
  describeFailure,
  draftFrom,
  draftWith,
  fileRows,
  filterCards,
  formOf,
  formatTime,
  formWith,
  infoLine,
  insertInto,
  leaveProblem,
  normalizeQuickTexts,
  parseLoadDefault,
  parseMine,
  parsePublic,
  parseQuick,
  parseQuickWrite,
  parseSettings,
  parseUsage,
  parseWrite,
  pathCheck,
  placeDetail,
  placePanel,
  placeTips,
  quickEntries,
  refreshLabel,
  refreshRequested,
  requestedAtOf,
  scheduleQuery,
  searchNeedle,
  sendInto,
  settingsDirty,
  storePath,
  stepIndex,
  tagCounts,
  variablesOf,
} from './trigger-model.ts'
import type {
  DetailAnchor,
  EditorDraft,
  EditorField,
  FocusTarget,
  HostBridge,
  LoadDefaultResult,
  MineSnapshot,
  Mode,
  Notice,
  PromptCard,
  PromptRow,
  PublicSnapshot,
  QuickSnapshot,
  QuickWriteResult,
  SettingsForm,
  SettingsSnapshot,
  Tab,
  TipsPlacement,
  Usage,
  UsageResult,
  WriteResult,
} from './trigger-model.ts'

type Tools = PanelTools

/** 指令放进输入框后，先让用户看到提示，再过这么久收起面板（毫秒）。 */
const SCHEDULE_CLOSE_DELAY = 1200

/** 面板落在哪种宿主里：两种外壳各自把宿主能力映射成这一份约定。 */
export interface PanelHost {
  /** 会话标识：变了就整体重读并重置界面；嵌在页面里时传固定值。 */
  sessionId: string
  /** 把文字放进会话输入框（DSH 浮层）；没有就不显示「键入」，回车也不键入，保存设置后只保存。 */
  insert: ((text: string) => InsertOutcomeLike) | null
  /** 把文字键入输入框并立即提交（DSH 浮层）；没有就不显示快捷输入行。 */
  send: ((text: string) => InsertOutcomeLike) | null
  /** 请求关闭（X、Esc、点面板外面）；没有就不显示 X，Esc 只收浮层，也不监听点外面。 */
  requestClose: (() => void) | null
  /** 键入成功、或定时任务指令放进输入框之后的收尾：浮层收起并把焦点交还输入框。 */
  settle: (() => void) | null
  /** 入口在关闭前问一次：有未保存改动就拒绝；页面没有关闭这回事，传 null。 */
  guardRef: MutableRefObject<(() => boolean) | null> | null
  /** 点在这些目标上不算点外面（DSH：触发按钮与输入框）。 */
  exempt: ((target: Node) => boolean) | null
  /** 嵌在页面里：带变量填空、统计与更详细的卡片和设置信息；键盘只在焦点落进面板时响应。 */
  embedded: boolean
  /** 重读信号：变了就只重读四个文件，不动界面状态（窗口回到前台、别的窗口保存了设置时用）。 */
  reloadKey?: number
  /** 设置保存成功后通知（页面用它广播设置变更信号）。 */
  onSettingsSaved?: () => void
}

/** insert 的返回形状；与 trigger-model 的 InsertOutcome 同构，这里只为了不让宿主类型漏进组件签名。 */
export type InsertOutcomeLike = { ok: true } | { ok: false; reason: string; failure?: unknown }

export interface MagicPanelProps {
  tools: Tools
  host: PanelHost
  /** 面板元素：外壳定位时要量它、改它的内联样式；提示浮层的落点也按它的 padding box 算。 */
  panelRef: RefObject<HTMLElement | null>
  /** 悬浮详情不越过的底边（浮层传面板底边）；不传按视口底边。 */
  floor?: number
}

type Settled<T> = { ok: true; value: T } | { ok: false; failure: unknown }

function settled<T>(promise: Promise<T>): Promise<Settled<T>> {
  return promise.then(
    (value) => ({ ok: true as const, value }),
    (failure: unknown) => ({ ok: false as const, failure }),
  )
}

function callOptions(signal?: AbortSignal): { signal?: AbortSignal } | undefined {
  return signal ? { signal } : undefined
}

/** 正文片段：普通文本，或一个 {{变量}}。 */
interface TextSegment {
  kind: 'text' | 'variable'
  /** 变量的名字（去掉花括号与首尾空白）；普通文本段是文本本身。 */
  value: string
  /** 原文里的写法，变量段原样保留 {{…}}。 */
  raw: string
}

/*
 * 页面模式的变量填空与正文高亮：识别比 trigger-model 的 variablesOf 严（不认跨行或带花括号的写法）。
 * variablesOf 是编辑器里「{{变量}} N 个」的口径（#W38 基线），两处各自保留。
 * 这几个函数只在嵌进页面时用到，留在本文件里，不进 DSH 浮层那一侧的纯逻辑模块。
 */
const FILL_PATTERN = /\{\{\s*([^{}\n]+?)\s*\}\}/g

/** 正文里的变量名，按出现顺序去重：重名变量只列一次。 */
function fillNames(text: string): string[] {
  const names: string[] = []
  for (const match of text.matchAll(FILL_PATTERN)) {
    const name = match[1]
    if (!names.includes(name)) names.push(name)
  }
  return names
}

/** 还没填的变量个数；只填了空白的算没填。 */
function unfilledCount(text: string, values: Readonly<Record<string, string>>): number {
  return fillNames(text).filter((name) => (values[name] ?? '').trim() === '').length
}

/** 用填好的值替换变量；没填的保留原文写法。 */
function fillVariables(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(FILL_PATTERN, (raw: string, name: string) => {
    const value = values[name] ?? ''
    return value.trim() === '' ? raw : value
  })
}

/** 把正文切成普通文本与变量两类片段，交给界面高亮。 */
function fillSegments(text: string): TextSegment[] {
  const segments: TextSegment[] = []
  let cursor = 0
  for (const match of text.matchAll(FILL_PATTERN)) {
    const index = match.index ?? cursor
    if (index > cursor)
      segments.push({
        kind: 'text',
        value: text.slice(cursor, index),
        raw: text.slice(cursor, index),
      })
    segments.push({ kind: 'variable', value: match[1], raw: match[0] })
    cursor = index + match[0].length
  }
  if (cursor < text.length)
    segments.push({ kind: 'text', value: text.slice(cursor), raw: text.slice(cursor) })
  return segments
}

/** 已保存的设置在磁盘上的样子：format 1 加两个字段。 */
function settingsPreview(form: SettingsForm): string {
  return JSON.stringify(
    { format: 1, homeData: form.homeData, autoRefresh: form.autoRefresh },
    null,
    2,
  )
}

/** 变量填空对话框的状态：哪张卡片 + 各变量填好的值。 */
interface FillState {
  item: PromptCard
  values: Record<string, string>
}

/** 页面里列表下方的使用统计：三项总数加前几名。 */
function StatsSection({ stats }: { stats: ReturnType<typeof deriveStats> }) {
  return (
    <aside
      className="mpc-stats"
      role="listitem"
      aria-label={pageCopy.stats.title}
      data-mpc-stats="true"
    >
      <h5 className="mpc-stats-title">{pageCopy.stats.title}</h5>
      <p className="mpc-stats-note">{pageCopy.stats.note}</p>
      {stats.problem ? (
        <p className="mpc-stats-problem" role="alert">
          {stats.problem}
        </p>
      ) : null}
      <dl className="mpc-facts">
        <div>
          <dt>{pageCopy.stats.copies}</dt>
          <dd>{String(stats.totalCopies)}</dd>
        </div>
        <div>
          <dt>{pageCopy.stats.inserts}</dt>
          <dd>{String(stats.totalInserts)}</dd>
        </div>
        <div>
          <dt>{pageCopy.stats.used}</dt>
          <dd>{String(stats.usedPrompts)}</dd>
        </div>
      </dl>
      {stats.top.length > 0 ? (
        <ol className="mpc-rank">
          {stats.top.map((row) => (
            <li className="mpc-rank-row" key={row.id} data-mpc-rank={row.id}>
              <span className="mpc-rank-title">{row.title || row.id}</span>
              <span className="mpc-rank-counts">
                {pageCopy.stats.count(row.copies, row.inserts)}
              </span>
              {row.lastUsedAt ? (
                <span className="mpc-rank-time">{pageCopy.stats.lastUsed(row.lastUsedAt)}</span>
              ) : null}
            </li>
          ))}
        </ol>
      ) : (
        <p className="mpc-stats-empty">{stats.problem ? '' : pageCopy.stats.empty}</p>
      )}
      <p className="mpc-stats-note">{pageCopy.stats.insertNote}</p>
    </aside>
  )
}

export function MagicPanel(props: MagicPanelProps) {
  const { tools, host, panelRef } = props
  const { embedded, insert, send, settle, requestClose } = host
  const floor = props.floor ?? 0
  const detailRef = useRef<HTMLDivElement>(null)
  const tipsRef = useRef<HTMLSpanElement>(null)
  const tipsToggleRef = useRef<HTMLButtonElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const homeRef = useRef<HTMLInputElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  /** 快捷编辑态的第一行输入框：进编辑态时键盘交给它。 */
  const quickFirstRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const loadDialogRef = useRef<HTMLDialogElement>(null)
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const showTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** 指令放进输入框后收起面板的延时；面板关早了用户看不到提示。 */
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** 最近的未保存改动状态：延时的收起只读它，不借用拒绝关闭的提示。 */
  const dirtyRef = useRef(false)
  /** 设置表单有没有没保存的改动：重读时只读它，脏就不动表单。 */
  const formDirtyRef = useRef(false)
  /** 上一次处理过的重读信号：挂载时的那一次不算，读取由会话那一段 effect 负责。 */
  const reloadSeen = useRef(host.reloadKey)
  const navRef = useRef(false)
  const lastFocus = useRef('')
  /** 页面一直挂着：挂载时不抢焦点，之后的切页签、进编辑器照常把键盘交给第一个输入框。 */
  const skipFocus = useRef(embedded)

  const [tab, setTab] = useState<Tab>('mine')
  const [mode, setMode] = useState<Mode>('list')
  const [query, setQuery] = useState('')
  const [needle, setNeedle] = useState('')
  const [tag, setTag] = useState('')
  const [active, setActive] = useState(0)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [busy, setBusy] = useState(false)
  const [settings, setSettings] = useState<SettingsSnapshot | null>(null)
  const [mine, setMine] = useState<MineSnapshot | null>(null)
  const [pub, setPub] = useState<PublicSnapshot | null>(null)
  /** 写待办成功后本地记下的请求；下一次 list-public 成功就由它的状态接管。 */
  const [written, setWritten] = useState<{ at: string } | null>(null)
  const [form, setForm] = useState<SettingsForm | null>(null)
  const [usage, setUsage] = useState<Record<string, Usage>>({})
  /** 本次会话里记过使用时间的提示词 id → 时间；列表接口不带最后使用时间，只有这里记。 */
  const [usedAt, setUsedAt] = useState<Record<string, string>>({})
  const [copied, setCopied] = useState('')
  const [armed, setArmed] = useState('')
  const [editor, setEditor] = useState<EditorDraft | null>(null)
  const [focusId, setFocusId] = useState('')
  /** 悬浮详情：哪张卡片 + 卡片当时的位置；位置只在这里记，渲染时再算落点。 */
  const [detail, setDetail] = useState<{ item: PromptCard; box: DetailAnchor } | null>(null)
  /** 写入成功、但「我的」还没重读成功的公共卡片 id：按钮先按已添加显示，避免重复写入。 */
  const [added, setAdded] = useState<Set<string>>(() => new Set())
  /** 正在添加到「我的」的公共卡片 id；空串是没有在写。 */
  const [adding, setAdding] = useState('')
  /** 提示浮层开着哪张卡片；空串是没开。 */
  const [tipsFor, setTipsFor] = useState('')
  /** 提示浮层的落点（视口坐标）；null 是还没量过，量完之前浮层不显示。 */
  const [tipsBox, setTipsBox] = useState<TipsPlacement | null>(null)
  /** 只有键盘移动过才高亮当前卡片；鼠标操作不显示高亮。 */
  const [naved, setNaved] = useState(false)
  /** 变量填空对话框开着哪张卡片；null 是没开（只在页面里）。 */
  const [fill, setFill] = useState<FillState | null>(null)
  /** 「载入默认」在调用工具；独立于 busy，表头的「保存」不会因此变成「保存中…」。 */
  const [loadingDefault, setLoadingDefault] = useState(false)
  /** 覆盖确认对话框里的数字：shared.json 现有条数与默认条数；null 是没开。 */
  const [confirmLoad, setConfirmLoad] = useState<{ existing: number; total: number } | null>(null)

  /** quick.json 的快照；null 是还没读到。 */
  const [quick, setQuick] = useState<QuickSnapshot | null>(null)
  /** 快捷编辑态的草稿（按行）；null 是没在编辑。 */
  const [quickDraft, setQuickDraft] = useState<string[] | null>(null)
  /** 快捷「完成」在写盘；独立于 busy，表头的保存类按钮不跟着变。 */
  const [quickSaving, setQuickSaving] = useState(false)

  const warn = useCallback((text: string, ms?: number) => {
    setNotice(ms ? { tone: 'warn', text, ms } : { tone: 'warn', text, sticky: true })
  }, [])
  const good = useCallback((text: string, ms = 2600) => {
    setNotice({ tone: 'good', text, ms })
  }, [])
  /** 收提示浮层：卡片与落点一起清掉，下一次打开重新量。 */
  const closeTips = useCallback(() => {
    setTipsFor('')
    setTipsBox(null)
  }, [])

  const dirtySettings = useMemo(() => settingsDirty(settings, form), [settings, form])
  const dirtyEditor = Boolean(editor && editor.dirty)
  /** 快捷输入：面板上显示的条目（文件不存在或读不出来时用内置的）与编辑态草稿。 */
  const quickSaved = useMemo(() => quickEntries(quick), [quick])
  const quickEditing = quickDraft !== null
  const dirtyQuick = useMemo(() => {
    if (quickDraft === null) return false
    const { texts } = normalizeQuickTexts(quickDraft)
    return (
      texts.length !== quickSaved.length || texts.some((text, index) => text !== quickSaved[index])
    )
  }, [quickDraft, quickSaved])
  const dirty = dirtySettings || dirtyEditor || dirtyQuick

  /* ---------------- 工具调用 ---------------- */

  const toolsRef = useRef(tools)
  useEffect(() => {
    toolsRef.current = tools
  })

  /** 每次调用都经 toolsRef 取最新的依赖，再按合同校验返回值。 */
  const api = useMemo(
    () => ({
      readSettings: async (signal?: AbortSignal): Promise<SettingsSnapshot> =>
        parseSettings(await toolsRef.current.prompts['read-settings']({}, callOptions(signal))),
      saveSettings: async (input: {
        homeData: string
        autoRefresh: boolean
      }): Promise<SettingsSnapshot> =>
        parseSettings(await toolsRef.current.prompts['save-settings'](input)),
      listMine: async (signal?: AbortSignal): Promise<MineSnapshot> =>
        parseMine(await toolsRef.current.prompts['list-mine']({}, callOptions(signal))),
      createPrompt: async (input: {
        title: string
        text: string
        tips: string
        tags: string[]
      }): Promise<WriteResult> =>
        parseWrite(await toolsRef.current.prompts['create-prompt'](input), 'create-prompt'),
      updatePrompt: async (input: {
        id: string
        title: string
        text: string
        tips: string
        tags: string[]
      }): Promise<WriteResult> =>
        parseWrite(await toolsRef.current.prompts['update-prompt'](input), 'update-prompt'),
      deletePrompt: async (id: string): Promise<WriteResult> =>
        parseWrite(await toolsRef.current.prompts['delete-prompt']({ id }), 'delete-prompt'),
      listPublic: async (signal?: AbortSignal): Promise<PublicSnapshot> =>
        parsePublic(await toolsRef.current.prompts['list-public']({}, callOptions(signal))),
      readQuick: async (signal?: AbortSignal): Promise<QuickSnapshot> =>
        parseQuick(await toolsRef.current.prompts['read-quick']({}, callOptions(signal))),
      /** 整表替换 quick.json；写成功与否只看工具有没有抛错。 */
      writeQuick: async (input: { quick: { text: string }[] }): Promise<QuickWriteResult> =>
        parseQuickWrite(await toolsRef.current.prompts['write-quick'](input)),
      recordEvent: async (id: string, kind: 'copy' | 'insert'): Promise<UsageResult> =>
        parseUsage(await toolsRef.current.state['record-event']({ id, kind })),
      /** 只有面板能触发：不带 confirm 时文件已存在就只回数字，由界面弹确认。 */
      loadDefault: async (input: { confirm?: boolean }): Promise<LoadDefaultResult> =>
        parseLoadDefault(await toolsRef.current.prompts['load-default-shared'](input)),
      /** 写成功与否只看工具有没有抛错；返回值只用来取请求时间。 */
      requestRefresh: async (): Promise<string> =>
        requestedAtOf(await toolsRef.current.state['request-refresh']({})),
    }),
    [],
  )

  /* ---------------- 读取 ---------------- */

  const seedUsage = useCallback((prompts: PromptRow[]) => {
    setUsage((prev) => {
      const next: Record<string, Usage> = { ...prev }
      for (const item of prompts) next[item.id] = { copies: item.copies, inserts: item.inserts }
      return next
    })
  }, [])

  const applySettings = useCallback((value: SettingsSnapshot) => {
    setSettings(value)
    setForm(formOf(value))
  }, [])
  const applyMine = useCallback(
    (value: MineSnapshot) => {
      setMine(value)
      seedUsage(value.prompts)
    },
    [seedUsage],
  )
  const applyPublic = useCallback(
    (value: PublicSnapshot) => {
      setPub(value)
      // 列表重读成功：按钮回到只跟 list-public 的状态走
      setWritten(null)
      seedUsage([...value.shared.prompts, ...value.dynamic.prompts])
    },
    [seedUsage],
  )

  /** 打开、保存设置与重读之后：四个文件一起重读。keepForm 时设置表单有没保存的改动就不动它。 */
  const loadAll = useCallback(
    async (signal: AbortSignal, keepForm = false) => {
      const [s, q, m, p] = await Promise.all([
        settled(api.readSettings(signal)),
        settled(api.readQuick(signal)),
        settled(api.listMine(signal)),
        settled(api.listPublic(signal)),
      ])
      if (signal.aborted) return
      if (s.ok) {
        // 重读不动没保存的设置：只更新快照，表单留给用户
        if (keepForm && formDirtyRef.current) setSettings(s.value)
        else applySettings(s.value)
      } else
        setNotice({
          tone: 'warn',
          text: copy.info.readSettingsFailed(describeFailure(s.failure)),
          sticky: true,
        })
      if (q.ok) setQuick(q.value)
      else
        setNotice({
          tone: 'warn',
          text: copy.quick.readFailed(describeFailure(q.failure)),
          sticky: true,
        })
      if (m.ok) applyMine(m.value)
      else
        setNotice({
          tone: 'warn',
          text: copy.info.readMineFailed(describeFailure(m.failure)),
          sticky: true,
        })
      if (p.ok) applyPublic(p.value)
      else
        setNotice({
          tone: 'warn',
          text: copy.info.readPublicFailed(describeFailure(p.failure)),
          sticky: true,
        })
    },
    [api, applySettings, applyMine, applyPublic],
  )

  useEffect(() => {
    const controller = new AbortController()
    setNotice(null)
    setQuery('')
    setNeedle('')
    setTag('')
    setActive(0)
    setCopied('')
    setArmed('')
    setMode('list')
    setEditor(null)
    setQuick(null)
    setQuickDraft(null)
    setFocusId('')
    setUsage({})
    setWritten(null)
    setDetail(null)
    setAdded(new Set())
    setAdding('')
    closeTips()
    setNaved(false)
    void loadAll(controller.signal)
    return () => controller.abort()
  }, [host.sessionId, loadAll, closeTips])

  /* 页面一直挂着：重读信号来了只重读四个文件，界面状态一概不动 */
  const reloadKey = host.reloadKey
  useEffect(() => {
    if (reloadKey === undefined || reloadKey === reloadSeen.current) return
    reloadSeen.current = reloadKey
    if (busy) return
    const controller = new AbortController()
    void loadAll(controller.signal, true)
    return () => controller.abort()
  }, [reloadKey, busy, loadAll])

  /* 搜索防抖 120ms，与原型一致 */
  useEffect(() => {
    const timer = setTimeout(() => setNeedle(searchNeedle(query)), 120)
    return () => clearTimeout(timer)
  }, [query])

  /* 定时提示到期清掉；sticky 的留到下一次操作 */
  useEffect(() => {
    if (!notice || notice.sticky) return undefined
    const timer = setTimeout(() => setNotice(null), notice.ms || 2600)
    return () => clearTimeout(timer)
  }, [notice])

  /* 有未保存改动时拒绝关闭 */
  useEffect(() => {
    dirtyRef.current = dirty
    formDirtyRef.current = dirtySettings
    const guard = host.guardRef
    if (!guard) return undefined
    guard.current = dirty
      ? () => {
          setNotice({ tone: 'warn', text: copy.guard.close, sticky: true })
          return false
        }
      : null
    return () => {
      guard.current = null
    }
  }, [dirty, dirtySettings, host.guardRef])

  /* 打开、切 tab、进/出编辑器时把键盘交给当前视图的第一个输入框 */
  const focusKey = `o:${tab}:${mode}:${quickEditing ? 'quick' : 'plain'}`
  useEffect(() => {
    if (lastFocus.current === focusKey) return
    lastFocus.current = focusKey
    if (skipFocus.current) {
      skipFocus.current = false
      return
    }
    const fine =
      typeof window.matchMedia !== 'function' || window.matchMedia('(pointer: fine)').matches
    if (!fine) return
    const target = quickEditing
      ? quickFirstRef.current
      : mode === 'edit'
        ? titleRef.current
        : tab === 'settings'
          ? homeRef.current
          : searchRef.current
    target?.focus()
  }, [tab, mode, focusKey, quickEditing])

  /* ---------------- 当前 tab 的提示词 ---------------- */

  const platform = settings ? settings.platform : 'posix'
  const items = useMemo(() => cardsOf(tab, mine, pub, platform), [tab, mine, pub, platform])
  const tags = useMemo(() => tagCounts(items), [items])
  /** 页面卡片上的来源链接：id → 可打开的链接，只有动态提示词带 url。 */
  const links = useMemo(() => (embedded ? cardLinks(pub) : null), [embedded, pub])

  /** 列表渲染用防抖后的搜索词；键盘操作用 visibleNow() 立即算。 */
  const visible = useMemo(() => filterCards(items, tag, needle), [items, tag, needle])
  const visibleNow = useCallback(
    () => filterCards(items, tag, searchNeedle(query)),
    [items, tag, query],
  )
  const activeIndex = clampIndex(active, visible.length)

  /** 已经在我这里的公共卡片：「我的」里同标题同正文的 + 写成功还没重读成功的。 */
  const addedIds = useMemo(() => {
    const ids = addedCardIds(items, mine)
    for (const id of added) ids.add(id)
    return ids
  }, [items, mine, added])

  /* ---------------- 悬浮详情 ---------------- */

  const clearDetailTimers = useCallback(() => {
    if (showTimer.current) clearTimeout(showTimer.current)
    if (hideTimer.current) clearTimeout(hideTimer.current)
    showTimer.current = null
    hideTimer.current = null
  }, [])

  /** 立刻收起：列表滚动、换 tab、进编辑器。 */
  const hideDetail = useCallback(() => {
    clearDetailTimers()
    setDetail(null)
  }, [clearDetailTimers])

  /** 列表滚动：悬浮详情与提示浮层都立刻收（浮层不跟列表一起滚）。 */
  const onListScroll = useCallback(() => {
    hideDetail()
    closeTips()
  }, [hideDetail, closeTips])

  /** 指针停够 DETAIL_TIMING.show 才出；键盘焦点落在卡片里立刻出；提示浮层开着时不弹。 */
  const showDetail = useCallback(
    (item: PromptCard, el: HTMLElement, delay: number) => {
      if (tipsFor) return
      clearDetailTimers()
      const open = () => {
        const rect = el.getBoundingClientRect()
        // 窄窗口里两侧都放不下时详情改到卡片上下方：落点要量卡片高度与动作组左缘；量不到就省略，退回侧面落点
        const acts = el.querySelector('.mpc-acts')
        setDetail({
          item,
          box: {
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
            actsLeft: acts ? acts.getBoundingClientRect().left : undefined,
          },
        })
      }
      if (delay <= 0) open()
      else showTimer.current = setTimeout(open, delay)
    },
    [clearDetailTimers, tipsFor],
  )

  /** 移开稍等一下再收，好让指针能走到浮层里滚动全文。 */
  const deferHide = useCallback(() => {
    if (showTimer.current) clearTimeout(showTimer.current)
    if (hideTimer.current) clearTimeout(hideTimer.current)
    showTimer.current = null
    hideTimer.current = setTimeout(() => setDetail(null), DETAIL_TIMING.hide)
  }, [])

  /* 卡片被筛掉、删除或换页后，浮层跟着收 */
  useEffect(() => {
    if (detail && !visible.some((item) => item.id === detail.item.id)) setDetail(null)
  }, [detail, visible])

  /* ---------------- 卡片上的提示浮层 ---------------- */

  /** 点提示图标：同一张卡片再点一次收起；打开时先收掉悬浮详情。 */
  const toggleTips = (item: PromptCard) => {
    if (tipsFor === item.id) {
      closeTips()
      return
    }
    hideDetail()
    setTipsBox(null)
    setTipsFor(item.id)
  }

  /* 打开提示的卡片被筛掉、删除，或重读后提示没了：浮层跟着收 */
  useEffect(() => {
    if (tipsFor && !visible.some((item) => item.id === tipsFor && item.tips)) closeTips()
  }, [tipsFor, visible, closeTips])

  /*
   * 浮层落点：先量不限高时的自然高度，再按面板内坐标算落点，最后换算成视口坐标交给
   * position: fixed（和面板自己的落点同一套坐标）。固定定位的浮层不被列表的 overflow 裁到；
   * 量完之前浮层不可见，也不播入场动画。
   */
  useLayoutEffect(() => {
    if (!tipsFor) return
    const pop = tipsRef.current
    const anchor = tipsToggleRef.current
    const panel = panelRef.current
    if (!pop || !anchor || !panel) return
    const frame = panel.getBoundingClientRect()
    const originLeft = frame.left + panel.clientLeft
    const originTop = frame.top + panel.clientTop
    const rect = anchor.getBoundingClientRect()
    const placed = placeTips(
      {
        top: rect.top - originTop,
        left: rect.left - originLeft,
        width: rect.width,
        height: rect.height,
      },
      { top: 0, left: 0, width: panel.clientWidth, height: panel.clientHeight },
      pop.offsetHeight,
    )
    const box = {
      left: originLeft + placed.left,
      top: originTop + placed.top,
      width: placed.width,
      maxHeight: placed.maxHeight,
    }
    setTipsBox((prev) =>
      prev &&
      prev.left === box.left &&
      prev.top === box.top &&
      prev.width === box.width &&
      prev.maxHeight === box.maxHeight
        ? prev
        : box,
    )
  }, [tipsFor, items, panelRef])

  /* 窗口尺寸变了：面板落点重算，浮层不再贴着卡片，直接收掉 */
  useEffect(() => {
    if (!tipsFor) return undefined
    window.addEventListener('resize', closeTips)
    return () => window.removeEventListener('resize', closeTips)
  }, [tipsFor, closeTips])

  /* 卸载时清掉所有定时器 */
  useEffect(
    () => () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current)
      if (closeTimer.current) clearTimeout(closeTimer.current)
      clearDetailTimers()
    },
    [clearDetailTimers],
  )

  /* 键盘移动后把当前卡片滚进视野 */
  useEffect(() => {
    if (!navRef.current) return
    navRef.current = false
    const el = listRef.current ? listRef.current.querySelector('[data-active="true"]') : null
    el?.scrollIntoView({ block: 'nearest' })
  }, [active])

  /* 保存后把刚写入的那张卡片设为当前项并滚进视野 */
  useEffect(() => {
    if (!focusId) return
    const list = listRef.current
    const el = list ? list.querySelector(`[data-mpc-card="${focusId}"]`) : null
    const index = visible.findIndex((item) => item.id === focusId)
    if (index >= 0) setActive(index)
    el?.scrollIntoView({ block: 'nearest' })
    setFocusId('')
  }, [focusId, visible, mode])

  /* ---------------- 使用记录、复制、键入 ---------------- */

  const record = useCallback(
    (id: string, kind: 'copy' | 'insert') => {
      api
        .recordEvent(id, kind)
        .then((value) => {
          setUsage((prev) => {
            const next: Record<string, Usage> = { ...prev }
            next[id] = { copies: value.copies, inserts: value.inserts }
            return next
          })
          if (value.lastUsedAt)
            setUsedAt((prev) =>
              prev[id] === value.lastUsedAt ? prev : { ...prev, [id]: value.lastUsedAt },
            )
        })
        .catch((error: unknown) => {
          console.warn('[magic-prompt] record-event 失败', error)
        })
    },
    [api],
  )

  /** 写剪贴板、记一次复制、按钮上亮 900ms 对勾；页面里再在底栏说一声（带没填的变量个数）。 */
  const writeClipboard = useCallback(
    async (item: PromptCard, text: string, unfilled: number) => {
      try {
        if (!navigator.clipboard || !navigator.clipboard.writeText) {
          warn(copy.clipboard.unsupported, 2600)
          return
        }
        await navigator.clipboard.writeText(text)
      } catch {
        warn(copy.clipboard.rejected, 2600)
        return
      }
      record(item.id, 'copy')
      setCopied(item.id)
      if (copiedTimer.current) clearTimeout(copiedTimer.current)
      copiedTimer.current = setTimeout(() => setCopied(''), 900)
      if (embedded)
        good(
          unfilled > 0
            ? pageCopy.page.copiedWithUnfilled(item.title, unfilled)
            : pageCopy.page.copied(item.title),
        )
    },
    [record, warn, good, embedded],
  )

  /** 点「复制」：浮层里正文原样复制；页面里正文带 {{变量}} 时先弹填空对话框，没填的保留原样。 */
  const copyCard = useCallback(
    (item: PromptCard) => {
      if (embedded && fillNames(item.text).length > 0) {
        hideDetail()
        closeTips()
        setFill({ item, values: {} })
        return
      }
      return writeClipboard(item, item.text, 0)
    },
    [embedded, hideDetail, closeTips, writeClipboard],
  )

  /** 收起填空对话框：已经收起（cancel 事件先到）就不再调 close，免得来回触发。 */
  const closeFill = useCallback(() => {
    const node = dialogRef.current
    if (node && node.open && typeof node.close === 'function') node.close()
    setFill(null)
  }, [])

  /* 对话框挂上后用 showModal 打开：模态挡住页面其余部分，Esc 由 cancel 事件收回这里 */
  useEffect(() => {
    const node = fill ? dialogRef.current : null
    if (node && !node.open && typeof node.showModal === 'function') node.showModal()
  }, [fill])

  const confirmFill = () => {
    if (!fill) return
    const left = unfilledCount(fill.item.text, fill.values)
    const text = fillVariables(fill.item.text, fill.values)
    const item = fill.item
    closeFill()
    void writeClipboard(item, text, left)
  }

  /** 点「键入」：正文原样写进输入框（`{{变量}}` 也原样），成功就收起面板，中间不弹任何编辑框。 */
  const commitInsert = useCallback(
    (item: PromptCard) => {
      if (!insert) return
      const outcome = insert(item.text)
      if (!outcome.ok) {
        if (outcome.reason === 'threw')
          console.error(
            '[magic-prompt] 插入失败',
            'failure' in outcome ? outcome.failure : undefined,
          )
        warn(
          outcome.reason === 'unavailable' ? copy.insert.unavailable : copy.insert.rejected,
          2600,
        )
        return
      }
      record(item.id, 'insert')
      settle?.()
    },
    [insert, settle, record, warn],
  )

  /* ---------------- 快捷输入：键入、发送、编辑 ---------------- */

  /** 点快捷条目的文字：只键入输入框，成功后面板收起。 */
  const quickType = useCallback(
    (text: string) => {
      if (!insert) return
      const outcome = insert(text)
      if (!outcome.ok) {
        warn(
          outcome.reason === 'unavailable' ? copy.insert.unavailable : copy.insert.rejected,
          2600,
        )
        return
      }
      settle?.()
    },
    [insert, settle, warn],
  )

  /** 点快捷条目右侧的图标：键入并立即提交（等同键入后回车），成功后面板收起，不报「已发送」。 */
  const quickSend = useCallback(
    (text: string) => {
      if (!send) return
      const outcome = send(text)
      if (!outcome.ok) {
        if (outcome.reason === 'threw')
          console.error(
            '[magic-prompt] 发送失败',
            'failure' in outcome ? outcome.failure : undefined,
          )
        warn(
          outcome.reason === 'unavailable' ? copy.quick.sendUnavailable : copy.insert.rejected,
          2600,
        )
        return
      }
      settle?.()
    },
    [send, settle, warn],
  )

  const openQuick = () => {
    hideDetail()
    closeTips()
    setQuickDraft(quickSaved)
    setNotice(null)
  }

  const cancelQuick = () => {
    setQuickDraft(null)
    setNotice(null)
  }

  const changeQuick = (index: number, value: string) => {
    setQuickDraft((prev) => (prev ? prev.map((text, at) => (at === index ? value : text)) : prev))
  }

  const moveQuick = (index: number, delta: number) => {
    setQuickDraft((prev) => {
      if (!prev) return prev
      const target = index + delta
      if (target < 0 || target >= prev.length) return prev
      const next = [...prev]
      const [moved] = next.splice(index, 1)
      next.splice(target, 0, moved)
      return next
    })
  }

  const removeQuick = (index: number) => {
    setQuickDraft((prev) => (prev ? prev.filter((_, at) => at !== index) : prev))
  }

  const addQuick = () => {
    setQuickDraft((prev) => (prev && prev.length < QUICK_LIMIT ? [...prev, ''] : prev))
  }

  /** 「完成」：整理后整表写回 quick.json；现有文件读不了时不覆盖，只说清原因。 */
  const saveQuick = useCallback(async () => {
    if (quickDraft === null || quickSaving) return
    if (quick && quick.problem) {
      warn(copy.quick.broken(quick.problem))
      return
    }
    const { texts, dropped } = normalizeQuickTexts(quickDraft)
    setQuickSaving(true)
    try {
      const value = await api.writeQuick({ quick: texts.map((text) => ({ text })) })
      const re = await settled(api.readQuick())
      if (re.ok) setQuick(re.value)
      setQuickDraft(null)
      good(copy.quick.saved(value.total, dropped))
    } catch (error) {
      warn(copy.quick.saveFailed(describeFailure(error)))
    } finally {
      setQuickSaving(false)
    }
  }, [quickDraft, quickSaving, quick, api, warn, good])

  /* ---------------- 新建 / 编辑 / 删除 ---------------- */

  const openEditor = useCallback(
    (item: PromptCard | null) => {
      hideDetail()
      closeTips()
      setEditor(draftFrom(item))
      setMode('edit')
      setArmed('')
      setNotice(null)
    },
    [hideDetail, closeTips],
  )

  const openNew = () => {
    const problem = leaveProblem('new', dirtyEditor, dirtySettings, dirtyQuick)
    if (problem) {
      warn(problem)
      return
    }
    openEditor(null)
  }

  const changeEditor = (field: EditorField, value: string) => {
    setEditor((prev) => (prev ? draftWith(prev, field, value) : prev))
  }

  const cancelEditor = () => {
    setEditor(null)
    setMode('list')
    setNotice(null)
  }

  const saveEditor = useCallback(async () => {
    const current = editor
    if (!current || busy) return
    // 不静默截断：去重后全部提交，超限先说清楚原因，工具仍然是最后一道校验。
    const check = checkDraft(current)
    if (!check.ok) {
      warn(check.problem, 2600)
      return
    }
    const id = current.id
    setBusy(true)
    try {
      const value =
        id === null
          ? await api.createPrompt({
              title: check.title,
              text: check.text,
              tips: check.tips,
              tags: check.tags,
            })
          : await api.updatePrompt({
              id,
              title: check.title,
              text: check.text,
              tips: check.tips,
              tags: check.tags,
            })
      const re = await settled(api.listMine())
      setEditor(null)
      setMode('list')
      setArmed('')
      if (re.ok) applyMine(re.value)
      const done =
        id === null
          ? copy.editor.created(check.title)
          : copy.editor.updated(check.title, value.id !== id)
      if (re.ok) good(done)
      else warn(copy.rereadFailed(done, describeFailure(re.failure)))
      setFocusId(value.id)
    } catch (error) {
      warn(describeFailure(error))
    } finally {
      setBusy(false)
    }
  }, [editor, busy, api, applyMine, warn, good])

  const remove = useCallback(
    async (item: PromptCard) => {
      if (armed !== item.id) {
        setArmed(item.id)
        return
      }
      setBusy(true)
      try {
        await api.deletePrompt(item.id)
        setArmed('')
        const re = await settled(api.listMine())
        if (re.ok) applyMine(re.value)
        const done = copy.editor.removed(item.title)
        if (re.ok) good(done)
        else warn(copy.rereadFailed(done, describeFailure(re.failure)))
      } catch (error) {
        setArmed('')
        warn(describeFailure(error))
      } finally {
        setBusy(false)
      }
    },
    [armed, api, applyMine, warn, good],
  )

  /** 「添加到我的」：把公共条目原样追加到 prompts.json，写成功就重读「我的」，不切 tab。 */
  const addToMine = useCallback(
    async (item: PromptCard) => {
      if (busy || adding) return
      setAdding(item.id)
      try {
        await api.createPrompt({
          title: item.title,
          text: item.text,
          tips: item.tips,
          tags: [...item.tags],
        })
        // 写成功就生效：按钮立刻变对勾并禁用，不等重读；重读失败也不退回可点
        setAdded((prev) => new Set(prev).add(item.id))
        const re = await settled(api.listMine())
        if (re.ok) {
          applyMine(re.value)
          // 重读成功：以「我的」为准，本地记号清掉（在「我的」里删掉后按钮会回到可点）
          setAdded(new Set())
        }
        const done = copy.card.addDone(item.title)
        if (re.ok) good(done)
        else warn(copy.rereadFailed(done, describeFailure(re.failure)))
      } catch (error) {
        warn(describeFailure(error))
      } finally {
        setAdding('')
      }
    },
    [busy, adding, api, applyMine, warn, good],
  )

  /* ---------------- 设置与刷新 ---------------- */

  const saveSettings = useCallback(async () => {
    if (busy || !form) return
    const homeData = form.homeData.trim()
    if (!homeData) {
      warn(copy.settings.homeDataEmpty, 2600)
      return
    }
    /** 保存前的开关值：只有它和保存后的值不同，才往输入框放指令。 */
    const before = settings ? settings.autoRefresh : form.autoRefresh
    setBusy(true)
    try {
      const value = await api.saveSettings({ homeData, autoRefresh: form.autoRefresh })
      applySettings(value)
      host.onSettingsSaved?.()
      const [m, p, q] = await Promise.all([
        settled(api.listMine()),
        settled(api.listPublic()),
        settled(api.readQuick()),
      ])
      if (m.ok) applyMine(m.value)
      if (p.ok) applyPublic(p.value)
      // 数据目录可能刚换了：快捷输入要换成新目录里的 quick.json
      if (q.ok) setQuick(q.value)
      const failure = !m.ok ? m.failure : !p.ok ? p.failure : !q.ok ? q.failure : null
      // 开关变了、而且这里能把文字放进输入框：把建任务或删任务的指令放进去，用户发送后生效。
      // 没有输入框（页面）时开关变了也只算保存：下面按普通保存报结果。
      if (value.autoRefresh === before || !insert) {
        if (failure === null) good(copy.settings.saved)
        else warn(copy.rereadFailed(copy.settings.saved, describeFailure(failure)))
        return
      }
      const outcome = insert(scheduleQuery(value.autoRefresh))
      if (failure !== null) console.warn('[magic-prompt] 保存后重读失败', failure)
      if (!outcome.ok) {
        if (outcome.reason === 'threw')
          console.error(
            '[magic-prompt] 放入定时任务指令失败',
            'failure' in outcome ? outcome.failure : undefined,
          )
        const reason =
          outcome.reason === 'unavailable'
            ? copy.insert.unavailable
            : outcome.reason === 'rejected'
              ? copy.insert.rejected
              : describeFailure('failure' in outcome ? outcome.failure : outcome)
        warn(copy.settings.scheduleFailed(reason))
        return
      }
      good(copy.settings.scheduleQueued, SCHEDULE_CLOSE_DELAY)
      if (closeTimer.current) clearTimeout(closeTimer.current)
      closeTimer.current = setTimeout(() => {
        closeTimer.current = null
        // 等待期间用户又改了设置或进了编辑器：留着面板，不收起，也不补一句拒绝关闭的提示。
        if (dirtyRef.current) return
        settle?.()
      }, SCHEDULE_CLOSE_DELAY)
    } catch (error) {
      warn(describeFailure(error))
    } finally {
      setBusy(false)
    }
  }, [
    busy,
    form,
    settings,
    api,
    applySettings,
    applyMine,
    applyPublic,
    warn,
    good,
    insert,
    settle,
    host,
  ])

  const discardSettings = () => {
    if (!settings) return
    setForm(formOf(settings))
    good(copy.settings.discarded, 2000)
  }

  /* ---------------- 载入默认 shared.json ---------------- */

  /** 收起覆盖确认对话框：已经收起（cancel 事件先到）就不再调 close，免得来回触发。 */
  const closeLoad = useCallback(() => {
    const node = loadDialogRef.current
    if (node && node.open && typeof node.close === 'function') node.close()
    setConfirmLoad(null)
  }, [])

  /* 对话框挂上后用 showModal 打开：模态挡住面板其余部分，Esc 由 cancel 事件收回这里 */
  useEffect(() => {
    const node = confirmLoad ? loadDialogRef.current : null
    if (node && !node.open && typeof node.showModal === 'function') node.showModal()
  }, [confirmLoad])

  /**
   * 点「载入默认」：先不带 confirm 调一次。文件不存在时工具直接写入；已存在时工具一个字节都不改，
   * 只回现有条数，由这里弹确认；用户点「覆盖（先自动备份）」才带 confirm 再调一次。
   * 写成功后重读公共列表；失败不加前缀，原样显示工具给的原因。
   */
  const loadDefault = useCallback(
    async (confirm: boolean) => {
      if (loadingDefault) return
      setLoadingDefault(true)
      try {
        const result = await api.loadDefault(confirm ? { confirm: true } : {})
        if (result.status === 'confirm') {
          setConfirmLoad({ existing: result.existing, total: result.total })
          return
        }
        closeLoad()
        const re = await settled(api.listPublic())
        if (re.ok) applyPublic(re.value)
        const done =
          result.status === 'written'
            ? copy.settings.loadDefault.written(result.total)
            : copy.settings.loadDefault.overwritten(result.backup)
        if (re.ok) good(done)
        else warn(copy.rereadFailed(done, describeFailure(re.failure)))
      } catch (error) {
        closeLoad()
        warn(describeFailure(error))
      } finally {
        setLoadingDefault(false)
      }
    },
    [loadingDefault, api, applyPublic, closeLoad, warn, good],
  )

  const requestRefresh = useCallback(async () => {
    if (busy) return
    setBusy(true)
    try {
      const at = await api.requestRefresh()
      // 待办写成功就生效：按钮立刻变「已请求」并禁用，不等重读，重读失败也不退回可点
      setWritten({ at })
      const re = await settled(api.listPublic())
      if (!re.ok) {
        warn(copy.refresh.rereadFailed(describeFailure(re.failure)))
        return
      }
      applyPublic(re.value)
      if (re.value.refresh.requestedAt) good(copy.refresh.done, 3200)
      else warn(copy.refresh.notRecorded, 2600)
    } catch (error) {
      warn(copy.refresh.failed(describeFailure(error)))
    } finally {
      setBusy(false)
    }
  }, [busy, api, applyPublic, warn, good])

  const switchTab = (next: Tab) => {
    if (next === tab) return
    const problem = leaveProblem('tab', dirtyEditor, dirtySettings, dirtyQuick)
    if (problem) {
      warn(problem)
      return
    }
    setQuickDraft(null)
    setTab(next)
    setMode('list')
    setQuery('')
    setNeedle('')
    setTag('')
    setActive(0)
    setNaved(false)
    setArmed('')
    setNotice(null)
    hideDetail()
    closeTips()
  }

  /* ---------------- 键盘与外部点击 ---------------- */

  const keyHandler = useRef<(event: KeyboardEvent) => void>(() => {})
  keyHandler.current = (event: KeyboardEvent) => {
    if (embedded) {
      // 页面一直挂着：只管落在面板里的按键，不劫持工作台其它输入
      const panel = panelRef.current
      const target = event.target
      if (!panel || !(target instanceof Node) || !panel.contains(target)) return
    }
    if (event.key === 'Escape') {
      // 提示浮层或对话框开着时，Esc 只收它，面板留着
      if (tipsFor) {
        event.preventDefault()
        closeTips()
        return
      }
      if (fill) {
        event.preventDefault()
        closeFill()
        return
      }
      if (confirmLoad) {
        event.preventDefault()
        closeLoad()
        return
      }
      // 页面里没有可关的：按键交还给浏览器（例如清空搜索框）
      if (!requestClose) return
      event.preventDefault()
      requestClose()
      return
    }
    if (fill || confirmLoad) return
    if (quickEditing) {
      if (event.key === 'Enter' && ctrlKey(event)) {
        event.preventDefault()
        void saveQuick()
      }
      return
    }
    if (mode === 'edit') {
      if (event.key === 'Enter' && (event.metaKey || ctrlKey(event))) {
        event.preventDefault()
        void saveEditor()
      }
      return
    }
    if (tab === 'settings') return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const list = visibleNow()
      if (!list.length) return
      event.preventDefault()
      navRef.current = true
      setNaved(true)
      // 网格里 ↑↓ 走一整行：列数从计算样式读，读不到按一列；首尾循环，与 v5 原型一致
      const grid = listRef.current
      const columns =
        grid && typeof window.getComputedStyle === 'function'
          ? columnCount(window.getComputedStyle(grid).gridTemplateColumns)
          : 1
      setActive(stepIndex(active, list.length, event.key === 'ArrowDown' ? columns : -columns))
      return
    }
    if (
      event.key === 'Enter' &&
      !event.isComposing &&
      document.activeElement === searchRef.current
    ) {
      if (!insert) return
      const list = visibleNow()
      const item = list[clampIndex(active, list.length)]
      if (!item) return
      event.preventDefault()
      commitInsert(item)
    }
  }

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      // 提示浮层开着时，点在浮层与它的图标之外先收浮层；面板去留照下面的规则
      const tipsEl = tipsRef.current
      if (tipsEl && target instanceof Node) {
        const toggle = tipsToggleRef.current
        if (!tipsEl.contains(target) && !(toggle && toggle.contains(target))) closeTips()
      }
      // 页面没有「关闭」：收完浮层就完
      if (!requestClose) return
      const panel = panelRef.current
      const detailEl = detailRef.current
      if (target instanceof Node) {
        if (panel && panel.contains(target)) return
        if (detailEl && detailEl.contains(target)) return
        // 点在触发按钮或输入框上不关（DSH）：可以边看提示词边改草稿
        if (host.exempt && host.exempt(target)) return
      }
      requestClose()
    }
    const onKeyDown = (event: KeyboardEvent) => keyHandler.current(event)
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [requestClose, host.exempt, panelRef, closeTips])

  /* ---------------- 渲染 ---------------- */

  const requested = written !== null || refreshRequested(pub)
  // 时间只在本地记着这次请求时显示：重读成功后按钮与现在一样，不带悬停时间
  const requestedTip =
    written && written.at ? copy.refresh.requestedAt(formatTime(written.at)) : undefined
  const refreshedLabel = refreshLabel(pub)
  const editorVariables = editor ? variablesOf(editor.text).length : 0
  const info = useMemo(
    () => infoLine({ notice, tab, mode, editorVariables, settings, mine, pub, refreshedLabel }),
    [notice, tab, mode, editorVariables, settings, mine, pub, refreshedLabel],
  )
  const rows = fileRows(mine, pub, refreshedLabel, quick)
  const autoOn = Boolean(form && form.autoRefresh)
  const autoTip = autoRefreshTip(autoOn, refreshedLabel, requested)
  const pathRow = pathCheck(settings, form ? form.homeData : settings ? settings.homeData : '')
  const editing = mode === 'edit' && editor !== null
  /* 页面里的使用统计：按当前页签里的条目现算，次数取本次会话里最新的 */
  const stats = useMemo(() => {
    if (!embedded || tab === 'settings') return null
    const source: PromptRow[] =
      tab === 'mine'
        ? mine
          ? mine.prompts
          : []
        : pub
          ? [...pub.shared.prompts, ...pub.dynamic.prompts]
          : []
    const rowsNow = source.map((item) => ({ ...item, ...(usage[item.id] ?? {}) }))
    const problem = (mine ? mine.statsProblem : '') || (pub ? pub.statsProblem : '')
    return deriveStats(rowsNow, problem, usedAt)
  }, [embedded, tab, mine, pub, usage, usedAt])

  /* 表头：四个视图同一套——图标、名字、页签、当前视图的动作、关闭（X）；页签是宿主同款的分段控件 */
  const tabs = TABS
  const tabIndex = Math.max(
    0,
    tabs.findIndex((item) => item.id === tab),
  )
  const refreshText = requested
    ? copy.refresh.requested
    : busy
      ? copy.refresh.busy
      : copy.refresh.idle
  /* 动作一律在表头右侧、X 的左边；保存类按钮在表单外，用 form 属性关联 */
  const headActs = quickEditing ? (
    <>
      <button
        type="button"
        className="mpc-icon"
        data-mpc-act="quick-cancel"
        aria-label={copy.quick.cancel}
        title={copy.quick.cancel}
        disabled={quickSaving}
        onClick={cancelQuick}
      >
        <UndoIcon />
      </button>
      <button
        type="submit"
        form="mpc-quick-form"
        className="mpc-btn mpc-btn-primary"
        data-mpc-act="quick-save"
        disabled={quickSaving}
      >
        <CheckIcon />
        {quickSaving ? copy.quick.saving : copy.quick.done}
      </button>
    </>
  ) : editing ? (
    <>
      <button
        type="button"
        className="mpc-icon"
        data-mpc-act="editor-cancel"
        aria-label={copy.editor.cancel}
        title={copy.editor.cancel}
        disabled={busy}
        onClick={cancelEditor}
      >
        <UndoIcon />
      </button>
      <button
        type="submit"
        form="mpc-editor-form"
        className="mpc-btn mpc-btn-primary"
        data-mpc-act="editor-save"
        disabled={busy}
      >
        <CheckIcon />
        {busy ? copy.editor.saving : copy.editor.save}
      </button>
    </>
  ) : tab === 'settings' ? (
    <>
      <button
        type="button"
        className="mpc-icon"
        data-mpc-act="discard"
        aria-label={copy.settings.discard}
        title={copy.settings.discard}
        disabled={busy || !dirtySettings}
        onClick={discardSettings}
      >
        <UndoIcon />
      </button>
      <button
        type="submit"
        form="mpc-settings-form"
        className="mpc-btn mpc-btn-primary"
        data-mpc-act="save"
        disabled={busy || !form || !dirtySettings}
      >
        <CheckIcon />
        {busy ? copy.settings.saving : copy.settings.save}
      </button>
    </>
  ) : tab === 'public' ? (
    <>
      <button
        type="button"
        className="mpc-icon"
        data-mpc-act="refresh"
        aria-label={refreshText}
        title={requestedTip ?? refreshText}
        disabled={busy || requested}
        onClick={() => void requestRefresh()}
      >
        {requested ? <CheckIcon /> : <RefreshIcon />}
      </button>
    </>
  ) : (
    <>
      <button
        type="button"
        className="mpc-icon mpc-icon-primary"
        data-mpc-act="new"
        aria-label={copy.newPrompt}
        title={copy.newPrompt}
        onClick={openNew}
      >
        <PlusIcon />
      </button>
    </>
  )
  const head = (
    <div className="mpc-head">
      <SparkleIcon />
      <span className="mpc-pop-title">{copy.panelLabel}</span>
      <div className="mpc-tabs" role="tablist">
        <span
          className="mpc-tabs-ind"
          aria-hidden="true"
          style={{
            width: `calc((100% - 4px) / ${String(tabs.length)})`,
            transform: `translateX(${String(tabIndex * 100)}%)`,
          }}
        />
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            className="mpc-tab"
            aria-selected={tab === item.id ? 'true' : 'false'}
            data-mpc-tab={item.id}
            onClick={() => switchTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="mpc-head-acts">{headActs}</div>
      {requestClose ? (
        <>
          <span className="mpc-head-sep" aria-hidden="true" />
          <button
            type="button"
            className="mpc-x"
            aria-label={copy.closeLabel}
            title={copy.closeTip}
            onClick={() => requestClose()}
          >
            <CloseIcon />
          </button>
        </>
      ) : null}
    </div>
  )

  /* 使用统计：详情里是图标加数字一行；卡片上只留图标右上角的角标 */
  const countsOf = (item: PromptCard) => {
    const row = usage[item.id]
    return { inserts: row ? row.inserts : 0, copies: row ? row.copies : 0 }
  }
  const usesOf = (item: PromptCard) => {
    const { inserts, copies } = countsOf(item)
    const text = copy.card.uses(inserts, copies)
    return (
      <span className="mpc-uses" role="group" aria-label={text} title={text}>
        <span className="mpc-use">
          <InsertIcon />
          {String(inserts)}
        </span>
        <span className="mpc-use">
          <CopyIcon />
          {String(copies)}
        </span>
      </span>
    )
  }
  /** 角标：0 不显示；绝对定位在图标右上角，不占按钮布局、不挤图标。 */
  const badge = (count: number) =>
    count > 0 ? (
      <span className="mpc-badge" aria-hidden="true">
        {String(count)}
      </span>
    ) : null
  const chip = (name: string, label: string, n: number) => (
    <button
      key={name || '__all__'}
      type="button"
      className="mpc-chip"
      aria-pressed={tag === name ? 'true' : 'false'}
      data-mpc-chip={name || '__all__'}
      onClick={() => {
        setTag((prev) => (prev === name ? '' : name))
        setActive(0)
        setArmed('')
      }}
    >
      {label}
      <span className="mpc-n">{String(n)}</span>
    </button>
  )

  /* 第三行：搜索框 + 标签胶囊 + 筛选后的条数；只在列表视图出现，设置页与编辑器不占这一行 */
  const filtering = tag !== '' || needle !== ''
  const filtersRow =
    mode === 'list' && !quickEditing && tab !== 'settings' ? (
      <div className="mpc-filters">
        <div className="mpc-search">
          <SearchIcon />
          <input
            ref={searchRef}
            className="mpc-search-input"
            type="search"
            placeholder={copy.searchPlaceholder}
            aria-label={copy.searchLabel}
            data-mpc-search="true"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setActive(0)
              setArmed('')
            }}
          />
        </div>
        <div className="mpc-chips">
          {chip('', copy.allTags, items.length)}
          {tags.map((item) => chip(item.name, item.name, item.count))}
        </div>
        {filtering ? <span className="mpc-count">{copy.filtered(visible.length)}</span> : null}
      </div>
    ) : null

  /* 快捷输入行：表头与筛选行之间。编辑态下这一行是预览（草稿原样），条目按钮不可点。 */
  const quickTexts = quickDraft ?? quickSaved
  const quickRow =
    send && mode !== 'edit' ? (
      <div className="mpc-quick" data-mpc-quick="true">
        <span className="mpc-quick-label">{copy.quick.label}</span>
        <div className="mpc-quick-list">
          {quickTexts.map((text, index) => {
            const shown = text.trim() === '' ? copy.quick.empty : text
            const off = quickEditing || text.trim() === ''
            return (
              <span className="mpc-q" key={index} data-mpc-q={String(index)}>
                <button
                  type="button"
                  className="mpc-q-text"
                  aria-label={copy.quick.type(shown)}
                  title={copy.quick.type(shown)}
                  disabled={off}
                  onClick={() => quickType(text)}
                >
                  {shown}
                </button>
                <button
                  type="button"
                  className="mpc-q-send"
                  aria-label={copy.quick.send(shown)}
                  title={copy.quick.send(shown)}
                  disabled={off}
                  onClick={() => quickSend(text)}
                >
                  <SendIcon />
                </button>
              </span>
            )
          })}
        </div>
        <button
          type="button"
          className="mpc-icon mpc-quick-edit"
          data-on={quickEditing ? 'true' : 'false'}
          aria-label={copy.quick.edit}
          title={copy.quick.edit}
          disabled={quickEditing}
          onClick={openQuick}
        >
          <PencilIcon />
        </button>
      </div>
    ) : null

  /* 快捷编辑态：每行一个输入框 + 上移 / 下移 / 删除；回车或 ⌘/Ctrl+回车完成。 */
  const quickForm = quickDraft ? (
    <form
      id="mpc-quick-form"
      className="mpc-form mpc-qedit"
      data-mpc-qedit="true"
      onSubmit={(event) => {
        event.preventDefault()
        void saveQuick()
      }}
    >
      {quickDraft.map((text, index) => (
        <div className="mpc-qedit-row" key={index} data-mpc-qrow={String(index)}>
          <input
            ref={index === 0 ? quickFirstRef : null}
            className="mpc-input"
            type="text"
            aria-label={copy.quick.rowLabel(index + 1)}
            placeholder={copy.quick.placeholder}
            data-mpc-qfield={String(index)}
            value={text}
            onChange={(event) => changeQuick(index, event.target.value)}
          />
          <button
            type="button"
            className="mpc-icon"
            aria-label={copy.quick.up}
            title={copy.quick.up}
            disabled={index === 0}
            onClick={() => moveQuick(index, -1)}
          >
            <UpIcon />
          </button>
          <button
            type="button"
            className="mpc-icon"
            aria-label={copy.quick.down}
            title={copy.quick.down}
            disabled={index === quickDraft.length - 1}
            onClick={() => moveQuick(index, 1)}
          >
            <DownIcon />
          </button>
          <button
            type="button"
            className="mpc-icon"
            data-mpc-act="delete"
            aria-label={copy.quick.remove}
            title={copy.quick.remove}
            onClick={() => removeQuick(index)}
          >
            <TrashIcon />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="mpc-btn mpc-qedit-add"
        data-mpc-act="add"
        disabled={quickDraft.length >= QUICK_LIMIT}
        onClick={addQuick}
      >
        <PlusIcon />
        {copy.quick.add}
      </button>
      <p className="mpc-qedit-note">
        {quick && quick.problem ? copy.quick.broken(quick.problem) : copy.quick.note}
      </p>
    </form>
  ) : null

  /** 正文：浮层里原样一段文字；页面里把 {{变量}} 高亮出来。 */
  const cardText = (item: PromptCard) =>
    embedded ? (
      <p>
        {fillSegments(item.text).map((segment, index) =>
          segment.kind === 'variable' ? (
            <mark className="mpc-var" key={index}>
              {segment.raw}
            </mark>
          ) : (
            <span key={index}>{segment.value}</span>
          ),
        )}
      </p>
    ) : (
      <p>{item.text}</p>
    )

  const list =
    visible.length === 0 ? (
      <p className="mpc-empty">{items.length === 0 ? copy.empty : copy.noMatch}</p>
    ) : (
      visible.map((item, index) => {
        const isArmed = armed === item.id
        const counts = countsOf(item)
        const tipsOpen = tipsFor === item.id && item.tips !== ''
        const isAdded = addedIds.has(item.id)
        /* 页面里动态提示词的来源可以点开（只认 http/https）；其余来源仍是文字 */
        const link = links ? (links.get(item.id) ?? '') : ''
        return (
          <article
            key={item.id}
            className="mpc-card"
            role="listitem"
            data-mpc-card={item.id}
            data-active={naved && index === activeIndex ? 'true' : 'false'}
            onPointerEnter={(event) => showDetail(item, event.currentTarget, DETAIL_TIMING.show)}
            onPointerLeave={deferHide}
            onFocus={(event) => showDetail(item, event.currentTarget, 0)}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) deferHide()
            }}
          >
            <div className="mpc-card-head">
              <h4>{item.title}</h4>
              <span className="mpc-acts">
                {item.editable ? null : (
                  <button
                    type="button"
                    className="mpc-icon"
                    data-mpc-act="add"
                    data-added={isAdded ? 'true' : 'false'}
                    aria-label={isAdded ? copy.card.added : copy.card.add}
                    title={isAdded ? copy.card.added : copy.card.add}
                    disabled={isAdded || busy || adding === item.id}
                    onClick={() => void addToMine(item)}
                  >
                    {isAdded ? <CheckIcon /> : <AddIcon />}
                  </button>
                )}
                {item.editable ? (
                  <button
                    type="button"
                    className="mpc-icon"
                    data-mpc-act="edit"
                    aria-label={copy.card.edit}
                    title={copy.card.edit}
                    disabled={busy}
                    onClick={() => openEditor(item)}
                  >
                    <PencilIcon />
                  </button>
                ) : null}
                {item.editable ? (
                  <button
                    type="button"
                    className="mpc-icon"
                    data-mpc-act="delete"
                    data-armed={isArmed ? 'true' : 'false'}
                    aria-label={isArmed ? copy.card.confirmDelete : copy.card.delete}
                    title={isArmed ? copy.card.confirmDelete : copy.card.delete}
                    disabled={busy}
                    onClick={() => void remove(item)}
                  >
                    <TrashIcon />
                  </button>
                ) : null}
                {item.tips ? (
                  <button
                    type="button"
                    className="mpc-icon"
                    data-mpc-act="tips"
                    data-open={tipsOpen ? 'true' : 'false'}
                    ref={tipsOpen ? tipsToggleRef : undefined}
                    aria-label={copy.card.tips}
                    title={copy.card.tips}
                    aria-expanded={tipsOpen}
                    onClick={() => toggleTips(item)}
                  >
                    <TipsIcon />
                  </button>
                ) : null}
                <button
                  type="button"
                  className="mpc-icon"
                  data-mpc-act="copy"
                  aria-label={copied === item.id ? copy.card.copied : copy.card.copy}
                  title={copied === item.id ? copy.card.copied : copy.card.copy}
                  onClick={() => void copyCard(item)}
                >
                  {copied === item.id ? <CheckIcon /> : <CopyIcon />}
                  {badge(counts.copies)}
                </button>
                {insert ? (
                  <button
                    type="button"
                    className="mpc-icon mpc-icon-primary"
                    data-mpc-act="insert"
                    aria-label={copy.card.insert}
                    title={copy.card.insert}
                    onClick={() => commitInsert(item)}
                  >
                    <InsertIcon />
                    {badge(counts.inserts)}
                  </button>
                ) : null}
                {tipsOpen ? (
                  <span
                    ref={tipsRef}
                    className="mpc-tips"
                    role="note"
                    aria-label={copy.card.tips}
                    data-mpc-tips="true"
                    style={
                      tipsBox
                        ? {
                            left: `${tipsBox.left}px`,
                            top: `${tipsBox.top}px`,
                            width: `${tipsBox.width}px`,
                            maxHeight: `${tipsBox.maxHeight}px`,
                          }
                        : { visibility: 'hidden', animation: 'none' }
                    }
                  >
                    <span className="mpc-tips-text">{item.tips}</span>
                  </span>
                ) : null}
              </span>
            </div>
            {cardText(item)}
            {embedded ? (
              /* 页面里卡片多一行：id 与字数，一眼能对上文件里的条目 */
              <p className="mpc-card-line" data-mpc-card-line="true">
                <code className="mpc-id" title={pageCopy.page.idLabel}>
                  {item.id}
                </code>
                <span>{pageCopy.page.characters(countCharacters(item.text))}</span>
              </p>
            ) : null}
            {item.editable ? (
              item.tags.length ? (
                <div className="mpc-card-tags">
                  {item.tags.map((name) => (
                    <span key={name} className="mpc-tag">
                      {name}
                    </span>
                  ))}
                </div>
              ) : null
            ) : (
              /* 公共卡片同一套版式：最下面一行是来源指示（shared 是锁形图标，文字只在悬停与无障碍标签里）加标签 */
              <div className="mpc-card-foot">
                {item.locked ? (
                  <span
                    className="mpc-lock"
                    role="img"
                    aria-label={item.origin}
                    title={item.origin}
                  >
                    <LockIcon />
                  </span>
                ) : link ? (
                  <a
                    className="mpc-src mpc-link"
                    href={link}
                    target="_blank"
                    rel="noreferrer noopener"
                    aria-label={pageCopy.page.openSource(item.origin)}
                    title={pageCopy.page.openSource(item.origin)}
                  >
                    {item.origin}
                  </a>
                ) : (
                  <span className="mpc-src" title={item.originTitle}>
                    {item.origin}
                  </span>
                )}
                {item.tags.length ? (
                  <div className="mpc-card-tags">
                    {item.tags.map((name) => (
                      <span key={name} className="mpc-tag">
                        {name}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            )}
          </article>
        )
      })
    )

  /* 页面里设置页多出来的两块：设置文件（settings.json、state.json）与数据目录里的四个文件 */
  const fileSections =
    embedded && settings ? (
      <>
        <section className="mpc-sec" data-mpc-page="settings-files">
          <h5 className="mpc-sec-title">{pageCopy.page.savedTitle}</h5>
          <p className="mpc-sec-sub">{pageCopy.page.savedSub}</p>
          <ul className="mpc-box mpc-files">
            <li className="mpc-file">
              <div className="mpc-file-head">
                <code className="mpc-file-name">settings.json</code>
              </div>
              <p className="mpc-file-desc">{settings.settingsPath}</p>
            </li>
            <li className="mpc-file">
              <div className="mpc-file-head">
                <code className="mpc-file-name">state.json</code>
                <span className="mpc-pill" data-write="true">
                  {pageCopy.page.stateLabel}
                </span>
              </div>
              <p className="mpc-file-desc">
                {storePath(settings.settingsRoot, 'state.json', platform)}
              </p>
            </li>
          </ul>
          <code className="mpc-json">{settingsPreview(formOf(settings))}</code>
        </section>
        <section className="mpc-sec" data-mpc-page="data-files">
          <h5 className="mpc-sec-title">{pageCopy.page.storeTitle}</h5>
          <p className="mpc-sec-sub">{pageCopy.page.storeNote}</p>
          {settings.homeDataResolved ? (
            <ul className="mpc-box mpc-files">
              {[copy.files.mine, copy.files.shared, copy.files.dynamic, copy.files.quick].map(
                (name) => (
                  <li className="mpc-file" key={name}>
                    <div className="mpc-file-head">
                      <code className="mpc-file-name">{name}</code>
                    </div>
                    <p className="mpc-file-desc">
                      {storePath(settings.homeDataResolved, name, platform)}
                    </p>
                  </li>
                ),
              )}
            </ul>
          ) : (
            <p className="mpc-sec-sub">{pageCopy.page.storeUnavailable}</p>
          )}
        </section>
      </>
    ) : null

  /* 设置页：两栏，每栏按「标题 + 副标题 + 卡片」排；窄面板在 CSS 里收成一栏 */
  const settingsForm = (
    <form
      id="mpc-settings-form"
      className="mpc-form mpc-settings"
      data-mpc-form="settings"
      onSubmit={(event) => {
        event.preventDefault()
        void saveSettings()
      }}
    >
      <div className="mpc-col">
        <section className="mpc-sec">
          <h5 className="mpc-sec-title">{copy.settings.homeDataLabel}</h5>
          <p className="mpc-sec-sub">{copy.settings.homeDataSub}</p>
          <div className="mpc-box">
            <input
              id="mpc-home-data"
              ref={homeRef}
              className="mpc-input"
              type="text"
              placeholder={copy.settings.homeDataPlaceholder}
              aria-describedby="mpc-path-check"
              data-mpc-field="homeData"
              value={form ? form.homeData : ''}
              disabled={!form || busy}
              onChange={(event) =>
                setForm((prev) => formWith(prev, { homeData: event.target.value }))
              }
            />
            {/* 校验结果固定一行：图标 + 解析后的路径 + 结论；放不下时省略，悬停读完整内容。 */}
            <p
              className="mpc-check"
              id="mpc-path-check"
              data-mpc-path-check="true"
              data-status={pathRow.status}
              title={pathRow.title}
            >
              {pathRow.icon === 'check' ? <CheckCircleIcon /> : null}
              {pathRow.icon === 'info' ? <TipsIcon /> : null}
              {pathRow.icon === 'cross' ? <CrossIcon /> : null}
              {pathRow.path ? <span className="mpc-check-path">{pathRow.path}</span> : null}
              <span className="mpc-check-text">{pathRow.text}</span>
            </p>
          </div>
        </section>
        <section className="mpc-sec">
          <h5 className="mpc-sec-title">{copy.settings.autoRefreshLabel}</h5>
          <p className="mpc-sec-sub">
            {embedded ? pageCopy.page.autoRefreshSub : copy.settings.autoRefreshSub}
          </p>
          <div className="mpc-box mpc-auto">
            <div className="mpc-auto-row">
              <p className="mpc-tip" data-mpc-auto-tip="true" data-on={autoOn ? 'true' : 'false'}>
                {autoTip}
              </p>
              <label className="mpc-switch">
                <input
                  type="checkbox"
                  id="mpc-auto-refresh"
                  data-mpc-field="autoRefresh"
                  aria-label={copy.settings.autoRefreshLabel}
                  checked={autoOn}
                  disabled={!form || busy}
                  onChange={(event) =>
                    setForm((prev) => formWith(prev, { autoRefresh: event.target.checked }))
                  }
                />
                <span />
              </label>
            </div>
            <p className="mpc-task">{copy.settings.taskInfo}</p>
          </div>
        </section>
      </div>
      <section className="mpc-sec">
        <h5 className="mpc-sec-title">{copy.settings.filesTitle}</h5>
        <p className="mpc-sec-sub">{copy.settings.filesSub}</p>
        <p className="mpc-sec-sub">{copy.settings.filesLayers}</p>
        <ul className="mpc-box mpc-files" data-mpc-files="true">
          {rows.map((row) => (
            <li key={row.name} className="mpc-file">
              <div className="mpc-file-head">
                <code className="mpc-file-name">{row.name}</code>
                <span
                  className="mpc-pill"
                  data-write={row.who === copy.settings.whoMine ? 'true' : 'false'}
                >
                  {row.who}
                </span>
                <span
                  className="mpc-file-status"
                  data-failed={row.failed ? 'true' : 'false'}
                  title={row.title}
                >
                  {row.status}
                </span>
                {row.name === copy.files.shared ? (
                  <button
                    type="button"
                    className="mpc-btn mpc-file-load"
                    data-mpc-act="load-default"
                    disabled={loadingDefault}
                    onClick={() => void loadDefault(false)}
                  >
                    {copy.settings.loadDefault.button}
                  </button>
                ) : null}
              </div>
              <p className="mpc-file-desc">{row.desc}</p>
            </li>
          ))}
        </ul>
      </section>
      {fileSections}
    </form>
  )

  const editorField = (field: 'title' | 'tags', label: string, placeholder: string) => (
    <div className="mpc-field" key={field}>
      <input
        id={`mpc-e-${field}`}
        ref={field === 'title' ? titleRef : null}
        className="mpc-input"
        type="text"
        aria-label={label}
        placeholder={placeholder}
        data-mpc-field={field}
        value={editor ? editor[field] : ''}
        onChange={(event) => changeEditor(field, event.target.value)}
      />
    </div>
  )

  const editorForm = editor ? (
    <form
      id="mpc-editor-form"
      className="mpc-form mpc-editor"
      data-mpc-editor="true"
      onSubmit={(event) => {
        event.preventDefault()
        void saveEditor()
      }}
    >
      <div className="mpc-row">
        {editorField('title', copy.editor.titleLabel, copy.editor.titlePlaceholder)}
        {editorField('tags', copy.editor.tagsLabel, copy.editor.tagsPlaceholder)}
      </div>
      <div className="mpc-field mpc-field-text">
        <textarea
          id="mpc-e-text"
          className="mpc-textarea"
          aria-label={copy.editor.textLabel}
          placeholder={copy.editor.textPlaceholder}
          data-mpc-field="text"
          value={editor.text}
          onChange={(event) => changeEditor('text', event.target.value)}
        />
      </div>
      <div className="mpc-field mpc-field-tips">
        <textarea
          id="mpc-e-tips"
          className="mpc-textarea"
          aria-label={copy.editor.tipsLabel}
          placeholder={copy.editor.tipsPlaceholder}
          data-mpc-field="tips"
          rows={3}
          value={editor.tips}
          onChange={(event) => changeEditor('tips', event.target.value)}
        />
      </div>
    </form>
  ) : null

  const body = quickEditing ? (
    <div className="mpc-fit">{quickForm}</div>
  ) : editing ? (
    <div className="mpc-fit">{editorForm}</div>
  ) : tab === 'settings' ? (
    <div className="mpc-scroll">{settingsForm}</div>
  ) : (
    <div
      className="mpc-list"
      role="list"
      data-mpc-list={tab}
      data-count={String(visible.length)}
      ref={listRef}
      onScroll={onListScroll}
    >
      {list}
      {stats ? <StatsSection stats={stats} /> : null}
    </div>
  )

  /* 底栏：只有统一的提示区；动作都在表头右侧 */
  const foot = (
    <div className="mpc-foot">
      <div className="mpc-hint" data-tone={info.tone} data-mpc-info="true">
        <span className="mpc-txt" title={info.text}>
          {info.text}
        </span>
      </div>
    </div>
  )

  /* 变量填空对话框（只在页面里）：模态；取消不做任何动作。 */
  const fillNamesOf = fill ? fillNames(fill.item.text) : []
  const fillLeft = fill ? unfilledCount(fill.item.text, fill.values) : 0
  const fillDialog = fill ? (
    <dialog
      ref={dialogRef}
      className="mpc-dialog"
      aria-labelledby="mpc-fill-title"
      data-mpc-fill="true"
      onCancel={(event) => {
        event.preventDefault()
        closeFill()
      }}
      onClose={closeFill}
    >
      <h5 className="mpc-dialog-title" id="mpc-fill-title">
        {pageCopy.fill.title}
      </h5>
      <p className="mpc-dialog-sub">{pageCopy.fill.intro(fill.item.title, fillNamesOf.length)}</p>
      <div className="mpc-fill-fields">
        {fillNamesOf.map((name, index) => (
          <label className="mpc-field" key={name}>
            <span className="mpc-field-label">{pageCopy.fill.label(name)}</span>
            <input
              className="mpc-input"
              type="text"
              value={fill.values[name] ?? ''}
              autoFocus={index === 0}
              data-mpc-fill-field={name}
              onChange={(event) =>
                setFill((prev) =>
                  prev ? { ...prev, values: { ...prev.values, [name]: event.target.value } } : prev,
                )
              }
            />
          </label>
        ))}
      </div>
      <p className="mpc-field-label">{pageCopy.fill.preview}</p>
      <div className="mpc-preview">{fillVariables(fill.item.text, fill.values)}</div>
      <p className="mpc-fill-status" role="status" aria-live="polite">
        {fillLeft > 0 ? pageCopy.fill.pending(fillLeft) : pageCopy.fill.done}
      </p>
      <div className="mpc-dialog-acts">
        <button type="button" className="mpc-btn" onClick={closeFill}>
          {pageCopy.fill.cancel}
        </button>
        <button type="button" className="mpc-btn mpc-btn-primary" onClick={confirmFill}>
          {pageCopy.fill.confirm}
        </button>
      </div>
    </dialog>
  ) : null

  /* 覆盖确认对话框：shared.json 已存在时由工具给的数字填进来；取消不做任何动作。 */
  const loadDialog = confirmLoad ? (
    <dialog
      ref={loadDialogRef}
      className="mpc-dialog"
      aria-labelledby="mpc-load-text"
      data-mpc-load="true"
      onCancel={(event) => {
        event.preventDefault()
        closeLoad()
      }}
      onClose={closeLoad}
    >
      <p className="mpc-dialog-sub" id="mpc-load-text">
        {copy.settings.loadDefault.confirm(confirmLoad.existing, confirmLoad.total)}
      </p>
      <div className="mpc-dialog-acts">
        <button type="button" className="mpc-btn" onClick={closeLoad}>
          {copy.settings.loadDefault.cancel}
        </button>
        <button
          type="button"
          className="mpc-btn mpc-btn-primary"
          disabled={loadingDefault}
          onClick={() => void loadDefault(true)}
        >
          {copy.settings.loadDefault.confirmButton}
        </button>
      </div>
    </dialog>
  ) : null

  /* 悬浮详情：贴着卡片侧面，可滚动；底边不越过面板底边（浮层）或视口底边（页面） */
  const detailView = (() => {
    if (!detail) return null
    const placed = placeDetail(
      detail.box,
      { width: window.innerWidth, height: window.innerHeight },
      floor,
    )
    return (
      <div
        key={detail.item.id}
        ref={detailRef}
        className="mpc-root mpc-detail"
        role="tooltip"
        data-mpc-detail="true"
        style={{
          left: `${placed.left}px`,
          top: `${placed.top}px`,
          width: `${placed.width}px`,
          maxHeight: `${placed.maxHeight}px`,
        }}
        onPointerEnter={clearDetailTimers}
        onPointerLeave={deferHide}
      >
        <h5>{detail.item.title}</h5>
        {detail.item.tags.length ? (
          <div className="mpc-detail-tags">
            {detail.item.tags.map((name) => (
              <span key={name} className="mpc-tag">
                {name}
              </span>
            ))}
          </div>
        ) : null}
        <p>{detail.item.text}</p>
        <div className="mpc-detail-foot">
          <span className="mpc-src" title={detail.item.originTitle}>
            {detail.item.origin}
          </span>
          {usesOf(detail.item)}
        </div>
      </div>
    )
  })()

  /* 四段外框：浮层与页面只差根元素的类名与角色；类名写成两个字面量，样式守卫按字面量核对 */
  const frame = (
    <>
      {head}
      {quickRow}
      {filtersRow}
      <div className="mpc-body">{body}</div>
      {foot}
      {fillDialog}
      {loadDialog}
    </>
  )

  return (
    <>
      {embedded ? (
        <section
          ref={panelRef}
          className="mpc-root mpc-page"
          role="region"
          aria-label={copy.panelLabel}
          data-mpc-panel="true"
          data-open="1"
          data-embedded="true"
          data-tab={tab}
          data-mode={quickEditing ? 'quick-edit' : mode}
        >
          {frame}
        </section>
      ) : (
        <section
          ref={panelRef}
          className="mpc-root mpc-pop"
          role="dialog"
          aria-label={copy.panelLabel}
          data-mpc-panel="true"
          data-open="1"
          data-embedded="false"
          data-tab={tab}
          data-mode={quickEditing ? 'quick-edit' : mode}
        >
          {frame}
        </section>
      )}
      {detailView}
    </>
  )
}

/** 编辑器里的保存快捷键：⌘ 或 Ctrl 都认。 */
function ctrlKey(event: KeyboardEvent): boolean {
  return event.metaKey || event.ctrlKey
}

export interface PromptPanelProps {
  tools: Tools
  /** 会话换了就重读；入口从槽位属性 sessionId 传来。 */
  sessionId: string
  hostRef: MutableRefObject<HostBridge>
  triggerRef: RefObject<HTMLButtonElement | null>
  /** 入口在关闭前问一次：有未保存改动就拒绝。 */
  guardRef: MutableRefObject<(() => boolean) | null>
  onClose(target: FocusTarget): void
  onRequestClose(): void
}

/**
 * DSH 外壳：贴输入框的浮层部分。只在打开时挂载（入口 src/client/trigger.tsx 负责），所以关闭即重置。
 * 遮罩从顶铺到输入区上沿，浮层跟着输入框定位；宿主能力映射成 PanelHost 交给共用面板。
 */
export function PromptPanel(props: PromptPanelProps) {
  const { tools, sessionId, hostRef, triggerRef, guardRef, onClose, onRequestClose } = props
  const panelRef = useRef<HTMLElement>(null)
  const scrimRef = useRef<HTMLDivElement>(null)
  /** 面板底边的 y：悬浮详情不越过它，也就不压到输入区里的停靠卡片。 */
  const [floor, setFloor] = useState(0)

  /** 宿主给了提交入口才有快捷输入行；缺它时面板行为与从前一样。 */
  const canSend = typeof hostRef.current.inputActions?.submit === 'function'

  const host = useMemo<PanelHost>(
    () => ({
      sessionId,
      insert: (text) => insertInto(hostRef.current.inputActions, text),
      send: canSend
        ? (text) => sendInto(hostRef.current.inputActions, text, draftText(triggerRef.current))
        : null,
      requestClose: onRequestClose,
      settle: () => onClose('composer'),
      guardRef,
      exempt: (target) => {
        const trigger = triggerRef.current
        return Boolean(trigger && trigger.contains(target)) || insideComposer(trigger, target)
      },
      embedded: false,
    }),
    [sessionId, hostRef, triggerRef, guardRef, onClose, onRequestClose, canSend],
  )

  /* 定位：打开时、视口变化时、输入区高度变化时（停靠卡片展开或收起）。遮罩从顶铺到输入区上沿。 */
  useLayoutEffect(() => {
    const apply = () => {
      const panel = panelRef.current
      const scrim = scrimRef.current
      const box = findPanelAnchor(triggerRef.current)
      if (!panel || !box) return
      const viewport = { width: window.innerWidth, height: window.innerHeight }
      const placement = placePanel(box, viewport)
      panel.style.left = `${placement.left}px`
      panel.style.top = `${placement.top}px`
      panel.style.width = `${placement.width}px`
      panel.style.height = `${placement.height}px`
      if (scrim) scrim.style.height = `${Math.max(0, Math.min(box.top, viewport.height))}px`
      setFloor(placement.top + placement.height)
    }
    apply()
    window.addEventListener('resize', apply)
    window.addEventListener('scroll', apply, true)
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(apply) : null
    for (const node of [composerSeat(triggerRef.current), findComposer(triggerRef.current)]) {
      if (node) observer?.observe(node)
    }
    return () => {
      window.removeEventListener('resize', apply)
      window.removeEventListener('scroll', apply, true)
      observer?.disconnect()
    }
  }, [triggerRef])

  return (
    <>
      {/* 遮罩：全透明，只负责接住面板上方的点击（点在上面等于点外面，面板关闭） */}
      <div ref={scrimRef} className="mpc-root mpc-scrim" data-mpc-scrim="true" aria-hidden="true" />
      <MagicPanel tools={tools} host={host} panelRef={panelRef} floor={floor} />
    </>
  )
}
