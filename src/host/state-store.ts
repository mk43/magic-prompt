import type { PathPlatform } from './environment.ts'
import { pathOf } from './environment.ts'
import { FileWriteError, readJsonFile, unusableDirectory, writeJsonFile } from './json-file.ts'
import { messages } from './messages.ts'
import { enqueueWrite } from './text-file.ts'
import { isIsoTime } from './time.ts'

/** 宿主侧状态文件名：使用统计与刷新状态合并在这一个文件里。 */
export const STATE_FILE = 'state.json'
export const MAX_STATE_BYTES = 4 * 1024 * 1024
export const MAX_STATE_ENTRIES = 2000

const PROMPT_ID = /^(?:mine|shared|dynamic)-[0-9a-f]{16}$/

/** 一条统计：只有提示词 id 与次数，不含正文。 */
export interface StatsEntry {
  id: string
  copies: number
  inserts: number
  lastUsedAt: string
}

export type StatsKind = 'copy' | 'insert'

/** 最近一次刷新结果；从未记录过时 present 为 false。 */
export interface LastResult {
  present: boolean
  ok: boolean
  at: string
  message: string
}

/** 刷新状态；没有时间的字段用空串表示。 */
export interface RefreshState {
  requestedAt: string
  refreshedAt: string
  lastResult: LastResult
}

/** 读取结果；state.json 不可用时不抛错，由调用方决定怎么呈现或拒绝写入。 */
export interface StateRead {
  ok: boolean
  problem: string
  entries: StatsEntry[]
  refresh: RefreshState
  updatedAt: string
}

export type StateFailure =
  { kind: 'broken'; message: string } | { kind: 'write-failed'; message: string }

/** 写入失败的具体原因；由 Action 层翻译成声明的业务错误。 */
export class StateStoreFailure extends Error {
  readonly failure: StateFailure

  constructor(failure: StateFailure) {
    super(failure.kind)
    this.name = 'StateStoreFailure'
    this.failure = failure
  }
}

/** 一次刷新动作对 state.json 的影响；由 agent 在写完 dynamic.json 之后给出。 */
export interface RefreshOutcome {
  /** 这次是否写入了 dynamic.json；只有写入时才更新 refreshedAt。 */
  written: boolean
  ok: boolean
  message: string
}

export interface StateStore {
  /** state.json 的绝对路径；存储目录不可用时为空串。 */
  readonly path: string
  read(signal: AbortSignal): Promise<StateRead>
  record(id: string, kind: StatsKind, signal: AbortSignal): Promise<StatsEntry>
  requestRefresh(signal: AbortSignal): Promise<RefreshState>
  /**
   * 在同一个串行队列里完成一次刷新记账：update 抛出时不写 state.json。
   * 无论是否写入数据，都清掉待处理的刷新请求并记录 lastResult。
   */
  applyRefresh(
    update: (current: RefreshState) => Promise<RefreshOutcome>,
    signal: AbortSignal,
  ): Promise<RefreshState>
}

export function emptyRefresh(): RefreshState {
  return {
    requestedAt: '',
    refreshedAt: '',
    lastResult: { present: false, ok: false, at: '', message: '' },
  }
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** null 或缺省表示没有；合法的 ISO 时间原样保留；其它写法无效。 */
function parseTime(value: unknown): string | undefined {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string' && isIsoTime(value)) return value
  return undefined
}

function parseRefresh(value: unknown): RefreshState | undefined {
  if (!isRecord(value)) return undefined
  const requestedAt = parseTime(value.requestedAt)
  const refreshedAt = parseTime(value.refreshedAt)
  if (requestedAt === undefined || refreshedAt === undefined) return undefined
  const stored = value.lastResult
  if (stored === null || stored === undefined)
    return { requestedAt, refreshedAt, lastResult: emptyRefresh().lastResult }
  if (!isRecord(stored)) return undefined
  const { ok, at, message } = stored
  if (typeof ok !== 'boolean' || typeof at !== 'string' || !isIsoTime(at)) return undefined
  if (message !== undefined && typeof message !== 'string') return undefined
  return { requestedAt, refreshedAt, lastResult: { present: true, ok, at, message: message ?? '' } }
}

type StoredParse =
  | { ok: true; entries: StatsEntry[]; refresh: RefreshState; updatedAt: string }
  | { ok: false; problem: string }

function parseStored(value: unknown): StoredParse {
  const bad = (problem: string): StoredParse => ({ ok: false, problem })
  if (!isRecord(value)) return bad(messages.stateShape)
  if (value.format !== 1) return bad(messages.stateFormat)
  if (typeof value.updatedAt !== 'string' || !isIsoTime(value.updatedAt))
    return bad(messages.stateShape)
  if (!isRecord(value.stats) || !Array.isArray(value.stats.entries)) return bad(messages.stateShape)
  const refresh = parseRefresh(value.refresh)
  if (!refresh) return bad(messages.stateShape)
  const entries: StatsEntry[] = []
  for (const item of value.stats.entries) {
    if (!isRecord(item)) return bad(messages.stateShape)
    const { id, copies, inserts, lastUsedAt } = item
    if (
      typeof id !== 'string' ||
      !PROMPT_ID.test(id) ||
      !isCount(copies) ||
      !isCount(inserts) ||
      typeof lastUsedAt !== 'string' ||
      !isIsoTime(lastUsedAt)
    )
      return bad(messages.stateShape)
    entries.push({ id, copies, inserts, lastUsedAt })
  }
  return { ok: true, entries, refresh, updatedAt: value.updatedAt }
}

/** 最久没用的排前面；时间相同看次数，再相同按 id 排。 */
function compareRecency(left: StatsEntry, right: StatsEntry): number {
  const byTime = left.lastUsedAt.localeCompare(right.lastUsedAt)
  if (byTime !== 0) return byTime
  const byTotal = left.copies + left.inserts - (right.copies + right.inserts)
  if (byTotal !== 0) return byTotal
  return left.id.localeCompare(right.id)
}

/**
 * 宿主侧状态：<settingsRoot>/state.json 里放使用统计（只存 id 与次数，不存正文）
 * 与刷新状态。满上限后新记一条会淘汰最久没用的那条。读—改—写都在按路径串行化的队列里。
 */
export function createStateStore(
  directory: string,
  now: () => Date,
  platform: PathPlatform,
): StateStore {
  const unusable = unusableDirectory(directory, platform)
  const path = unusable ? '' : pathOf(platform).join(directory, STATE_FILE)
  const broken = (message: string): StateStoreFailure =>
    new StateStoreFailure({ kind: 'broken', message })

  async function read(signal: AbortSignal): Promise<StateRead> {
    const empty: StateRead = {
      ok: false,
      problem: '',
      entries: [],
      refresh: emptyRefresh(),
      updatedAt: '',
    }
    if (unusable) return { ...empty, problem: unusable }
    const stored = await readJsonFile(path, MAX_STATE_BYTES, signal)
    if (stored.status === 'missing') return { ...empty, ok: true }
    if (stored.status === 'too-large')
      return { ...empty, problem: messages.stateTooLarge(MAX_STATE_BYTES) }
    if (stored.status === 'unreadable')
      return { ...empty, problem: messages.stateUnreadable(stored.code) }
    if (stored.status === 'invalid') return { ...empty, problem: messages.stateNotJson }
    const parsed = parseStored(stored.value)
    if (!parsed.ok) return { ...empty, problem: parsed.problem }
    return {
      ok: true,
      problem: '',
      entries: parsed.entries,
      refresh: parsed.refresh,
      updatedAt: parsed.updatedAt,
    }
  }

  async function load(signal: AbortSignal): Promise<StateRead> {
    const current = await read(signal)
    if (!current.ok) throw broken(current.problem)
    return current
  }

  async function commit(entries: StatsEntry[], refresh: RefreshState, at: string): Promise<void> {
    const lastResult = refresh.lastResult
    try {
      await writeJsonFile(directory, STATE_FILE, {
        format: 1,
        updatedAt: at,
        stats: { entries },
        refresh: {
          requestedAt: refresh.requestedAt || null,
          refreshedAt: refresh.refreshedAt || null,
          lastResult: lastResult.present
            ? { ok: lastResult.ok, at: lastResult.at, message: lastResult.message }
            : null,
        },
      })
    } catch (error) {
      throw new StateStoreFailure({
        kind: 'write-failed',
        message: messages.stateWriteFailed(error instanceof FileWriteError ? error.code : ''),
      })
    }
  }

  return {
    path,
    read,

    record(id: string, kind: StatsKind, signal: AbortSignal): Promise<StatsEntry> {
      return enqueueWrite(path, async () => {
        // 不合规的 id 写进去会让下一次读取整体失败，所以宁可不写。
        if (!PROMPT_ID.test(id))
          throw new StateStoreFailure({ kind: 'write-failed', message: messages.stateIdInvalid })
        const current = await load(signal)
        const entries = [...current.entries]
        const at = now().toISOString()
        const index = entries.findIndex((entry) => entry.id === id)
        let recorded: StatsEntry
        if (index >= 0) {
          const existing = entries[index]
          recorded = {
            id,
            copies: existing.copies + (kind === 'copy' ? 1 : 0),
            inserts: existing.inserts + (kind === 'insert' ? 1 : 0),
            lastUsedAt: at,
          }
          entries[index] = recorded
        } else {
          if (entries.length >= MAX_STATE_ENTRIES) {
            const oldest = entries.reduce((left, right) =>
              compareRecency(left, right) <= 0 ? left : right,
            )
            entries.splice(entries.indexOf(oldest), 1)
          }
          recorded = {
            id,
            copies: kind === 'copy' ? 1 : 0,
            inserts: kind === 'insert' ? 1 : 0,
            lastUsedAt: at,
          }
          entries.push(recorded)
        }
        await commit(entries, current.refresh, at)
        return recorded
      })
    },

    requestRefresh(signal: AbortSignal): Promise<RefreshState> {
      return enqueueWrite(path, async () => {
        const current = await load(signal)
        const at = now().toISOString()
        // 已有未处理的请求时保持原时间不变，重复调用是幂等的。
        const refresh = { ...current.refresh, requestedAt: current.refresh.requestedAt || at }
        await commit(current.entries, refresh, at)
        return refresh
      })
    },

    applyRefresh(
      update: (current: RefreshState) => Promise<RefreshOutcome>,
      signal: AbortSignal,
    ): Promise<RefreshState> {
      return enqueueWrite(path, async () => {
        const current = await load(signal)
        const outcome = await update(current.refresh)
        const at = now().toISOString()
        const refresh: RefreshState = {
          requestedAt: '',
          refreshedAt: outcome.written ? at : current.refresh.refreshedAt,
          lastResult: { present: true, ok: outcome.ok, at, message: outcome.message },
        }
        await commit(current.entries, refresh, at)
        return refresh
      })
    },
  }
}
