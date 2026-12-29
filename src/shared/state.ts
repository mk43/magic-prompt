/**
 * 使用统计服务的合同：面板记一次复制或插入、请求一次刷新时用到的类型、错误类与实例接口。
 *
 * 手写源码。字段、错误码与错误文案是面板文案和测试的判据，改动要同时核对
 * 宿主实现（src/host）、面板（src/client）与 tests。
 */

/** 调用方可省略的取消信号。 */
export interface CallOptions {
  signal?: AbortSignal
}

/** 宿主执行动作时一定带上的取消信号。 */
export interface ExecutionOptions {
  signal: AbortSignal
}

/** 没有入参的动作。 */
export type NoInput = Record<string, never>

/** 最近一次刷新的结果；没有记录时 present 为假。 */
export interface RefreshResult {
  present: boolean
  ok: boolean
  at: string
  message: string
}

export type RecordEventInput = { id: string; kind: 'copy' | 'insert' }
export type RecordEventOutput = { id: string; copies: number; inserts: number; lastUsedAt: string }
export type RequestRefreshInput = NoInput
export type RequestRefreshOutput = {
  requestedAt: string
  refreshedAt: string
  lastResult: RefreshResult
}

export class StateBrokenError extends Error {
  readonly code = 1
  readonly codeName = 'STATE_BROKEN'
  readonly details: { message: string }
  constructor(details: { message: string }) {
    super('现有 state.json 无法读取或结构无效；为避免覆盖已有内容，本次调用没有写入任何内容')
    this.name = 'StateBrokenError'
    this.details = details
  }
}

export class StateWriteFailedError extends Error {
  readonly code = 2
  readonly codeName = 'STATE_WRITE_FAILED'
  readonly details: { message: string }
  constructor(details: { message: string }) {
    super('state.json 写入失败，已有内容保持不变')
    this.name = 'StateWriteFailedError'
    this.details = details
  }
}

/** 本服务不依赖别的工具。 */
export type Dependencies = Record<string, never>

/** 宿主运行目录的可选覆盖；省略时用 ~/.config/magic-prompt。 */
export type Setup = { settingsRoot?: string }

export interface ToolInstance {
  api: {
    'record-event'(input: RecordEventInput, options: ExecutionOptions): Promise<RecordEventOutput>
    'request-refresh'(
      input: RequestRefreshInput,
      options: ExecutionOptions,
    ): Promise<RequestRefreshOutput>
  }
  dispose?(): void | Promise<void>
}

export type Factory = (
  dependencies: Dependencies,
  setup: Setup,
) => ToolInstance | Promise<ToolInstance>
