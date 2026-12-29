/**
 * 动态提示词服务的合同：Agent 工具与面板共用的类型、错误类与实例接口。
 *
 * 手写源码。字段、错误码与错误文案是定时任务提示词和测试的判据，改动要同时核对
 * 宿主实现（src/host）、Agent 工具定义与 tests。
 */
import type { HomeDataCheck, NoInput, PromptDraft, RefreshResult } from './prompts.ts'

/** 调用方可省略的取消信号。 */
export interface CallOptions {
  signal?: AbortSignal
}

/** 宿主执行动作时一定带上的取消信号。 */
export interface ExecutionOptions {
  signal: AbortSignal
}

/** dynamic.json 里的一条提示词：没有使用次数（那是 state.json 的事）。 */
export interface DynamicPromptRow {
  id: string
  title: string
  text: string
  tips: string
  source: string
  url: string
  fetchedAt: string
  tags: string[]
}

/** 写入动态层的一条提示词：id 由宿主生成，来源三字段可省略。 */
export interface DynamicPromptDraft {
  title: string
  text: string
  tips?: string
  tags?: string[]
  source: string
  url?: string
  fetchedAt?: string
}

export type ReadRefreshContextInput = NoInput
export type ReadRefreshContextOutput = {
  autoRefresh: boolean
  homeData: string
  homeDataResolved: string
  requestedAt: string
  refreshedAt: string
  lastResult: RefreshResult
  problem: string
  homeDataCheck: HomeDataCheck
}
export type ReadDynamicInput = NoInput
export type ReadDynamicOutput = {
  path: string
  updatedAt: string
  prompts: DynamicPromptRow[]
  problem: string
}
export type WriteDynamicInput = {
  /** 省略时 dynamic.json 不动，只更新刷新结果。 */
  prompts?: DynamicPromptDraft[]
  message?: string
  ok?: boolean
}
export type WriteDynamicOutput = {
  path: string
  written: boolean
  total: number
  updatedAt: string
  refreshedAt: string
  lastResult: RefreshResult
}
export type AppendPromptInput = PromptDraft
export type AppendPromptOutput = { id: string; path: string; appended: boolean; total: number }

export class InvalidInputError extends Error {
  readonly code = 1
  readonly codeName = 'INVALID_INPUT'
  readonly details: { message: string }
  constructor(details: { message: string }) {
    super('输入不合规，dynamic.json 与 state.json 都保持不变')
    this.name = 'InvalidInputError'
    this.details = details
  }
}

export class DynamicWriteFailedError extends Error {
  readonly code = 2
  readonly codeName = 'DYNAMIC_WRITE_FAILED'
  readonly details: { message: string }
  constructor(details: { message: string }) {
    super('dynamic.json 写入失败，已有内容保持不变，state.json 也没有改动')
    this.name = 'DynamicWriteFailedError'
    this.details = details
  }
}

export class StateBrokenError extends Error {
  readonly code = 3
  readonly codeName = 'STATE_BROKEN'
  readonly details: { message: string }
  constructor(details: { message: string }) {
    super('现有 state.json 无法读取或结构无效；为避免覆盖已有内容，这次刷新没有写入任何文件')
    this.name = 'StateBrokenError'
    this.details = details
  }
}

export class StateWriteFailedError extends Error {
  readonly code = 4
  readonly codeName = 'STATE_WRITE_FAILED'
  readonly details: { message: string }
  constructor(details: { message: string }) {
    super('state.json 写入失败，已有内容保持不变；若这次给出了 prompts，dynamic.json 可能已经写入')
    this.name = 'StateWriteFailedError'
    this.details = details
  }
}

export class PromptInvalidError extends Error {
  readonly code = 5
  readonly codeName = 'PROMPT_INVALID'
  readonly details: { message: string }
  constructor(details: { message: string }) {
    super('提示词未通过校验，prompts.json 保持不变')
    this.name = 'PromptInvalidError'
    this.details = details
  }
}

export class PromptsFileBrokenError extends Error {
  readonly code = 6
  readonly codeName = 'PROMPTS_FILE_BROKEN'
  readonly details: { message: string }
  constructor(details: { message: string }) {
    super('现有 prompts.json 读不到或格式错，为避免覆盖已有内容，没有写入')
    this.name = 'PromptsFileBrokenError'
    this.details = details
  }
}

export class PromptsFileTooLargeError extends Error {
  readonly code = 7
  readonly codeName = 'PROMPTS_FILE_TOO_LARGE'
  readonly details: { bytes: number; limit: number; message: string }
  constructor(details: { bytes: number; limit: number; message: string }) {
    super('追加后 prompts.json 会超过 1 MiB 上限，没有写入')
    this.name = 'PromptsFileTooLargeError'
    this.details = details
  }
}

export class PromptsWriteFailedError extends Error {
  readonly code = 8
  readonly codeName = 'PROMPTS_WRITE_FAILED'
  readonly details: { message: string }
  constructor(details: { message: string }) {
    super('prompts.json 写入失败，已有内容保持不变')
    this.name = 'PromptsWriteFailedError'
    this.details = details
  }
}

/** 本服务不依赖别的工具。 */
export type Dependencies = Record<string, never>

/** 宿主运行目录的可选覆盖；省略时用 ~/.config/magic-prompt。 */
export type Setup = { settingsRoot?: string }

export interface ToolInstance {
  api: {
    'read-refresh-context'(
      input: ReadRefreshContextInput,
      options: ExecutionOptions,
    ): Promise<ReadRefreshContextOutput>
    'read-dynamic'(input: ReadDynamicInput, options: ExecutionOptions): Promise<ReadDynamicOutput>
    'write-dynamic'(
      input: WriteDynamicInput,
      options: ExecutionOptions,
    ): Promise<WriteDynamicOutput>
    'append-prompt'(input: AppendPromptInput, options: ExecutionOptions): Promise<AppendPromptOutput>
  }
  dispose?(): void | Promise<void>
}

export type Factory = (
  dependencies: Dependencies,
  setup: Setup,
) => ToolInstance | Promise<ToolInstance>
