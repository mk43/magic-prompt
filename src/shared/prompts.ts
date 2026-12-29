/**
 * 提示词服务的合同：宿主实现、面板调用与测试共用的类型、错误类与实例接口。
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

/** 路径按哪个平台的实现判读。 */
export type PathPlatform = 'win32' | 'posix'

/** 数据目录探测的结论；message 由宿主给出。 */
export interface HomeDataCheck {
  status: 'ok' | 'missing' | 'not-directory' | 'unwritable' | 'invalid'
  message: string
}

/** 设置的完整视图：读取与保存返回同一组字段。 */
export interface SettingsView {
  settingsRoot: string
  settingsPath: string
  homeData: string
  autoRefresh: boolean
  homeDataResolved: string
  problem: string
  homeDataCheck: HomeDataCheck
  platform: PathPlatform
}

/** 面板列表里的一条提示词：三层来源共用，带使用次数。 */
export interface PromptRow {
  id: string
  title: string
  text: string
  tips: string
  tags: string[]
  source: string
  url: string
  fetchedAt: string
  copies: number
  inserts: number
}

/** 一层提示词文件的读取结果；读不到时 prompts 为空、problem 写原因。 */
export interface PromptLayer {
  path: string
  prompts: PromptRow[]
  problem: string
}

/** 动态层的读取结果：多一个文件更新时间。 */
export interface DynamicLayer extends PromptLayer {
  updatedAt: string
}

/** 最近一次刷新的结果；没有记录时 present 为假。 */
export interface RefreshResult {
  present: boolean
  ok: boolean
  at: string
  message: string
}

/** 刷新状态：最近一次请求时间、最近一次完成时间与结果。 */
export interface RefreshStatus {
  requestedAt: string
  refreshedAt: string
  lastResult: RefreshResult
}

/** 快捷输入的一条：只有正文。 */
export interface QuickEntry {
  text: string
}

/** 新建或更新提示词时的正文输入。 */
export interface PromptDraft {
  title: string
  text: string
  tips?: string
  tags?: string[]
}

/** 没有入参的动作。 */
export type NoInput = Record<string, never>

export type ReadSettingsInput = NoInput
export type ReadSettingsOutput = SettingsView
export type SaveSettingsInput = { homeData: string; autoRefresh: boolean }
export type SaveSettingsOutput = SettingsView
export type ListMineInput = NoInput
export type ListMineOutput = {
  homeDataResolved: string
  path: string
  prompts: PromptRow[]
  problem: string
  statsProblem: string
}
export type CreatePromptInput = PromptDraft
export type CreatePromptOutput = { id: string; path: string; total: number }
export type UpdatePromptInput = PromptDraft & { id: string }
export type UpdatePromptOutput = { id: string; path: string; total: number }
export type DeletePromptInput = { id: string }
export type DeletePromptOutput = { id: string; path: string; total: number }
export type ListPublicInput = NoInput
export type ListPublicOutput = {
  homeDataResolved: string
  shared: PromptLayer
  dynamic: DynamicLayer
  refresh: RefreshStatus
  statsProblem: string
}
export type LoadDefaultSharedInput = { confirm?: boolean }
export type LoadDefaultSharedOutput = {
  status: 'written' | 'confirm' | 'overwritten'
  path: string
  existing: number
  total: number
  backup: string
}
export type ReadQuickInput = NoInput
export type ReadQuickOutput = {
  homeDataResolved: string
  path: string
  quick: QuickEntry[]
  missing: boolean
  problem: string
}
export type WriteQuickInput = { quick: QuickEntry[] }
export type WriteQuickOutput = { path: string; total: number }

export class InvalidSettingsError extends Error {
  readonly code = 1
  readonly codeName = 'INVALID_SETTINGS'
  readonly details: { message: string }
  constructor(details: { message: string }) {
    super('设置未通过校验，已有设置文件保持不变')
    this.name = 'InvalidSettingsError'
    this.details = details
  }
}

export class SettingsWriteFailedError extends Error {
  readonly code = 2
  readonly codeName = 'SETTINGS_WRITE_FAILED'
  readonly details: { message: string }
  constructor(details: { message: string }) {
    super('设置文件写入失败，已有设置文件保持不变')
    this.name = 'SettingsWriteFailedError'
    this.details = details
  }
}

export class PromptInvalidError extends Error {
  readonly code = 3
  readonly codeName = 'PROMPT_INVALID'
  readonly details: { message: string }
  constructor(details: { message: string }) {
    super('提示词未通过校验，prompts.json 保持不变')
    this.name = 'PromptInvalidError'
    this.details = details
  }
}

export class PromptsFileBrokenError extends Error {
  readonly code = 4
  readonly codeName = 'PROMPTS_FILE_BROKEN'
  readonly details: { message: string }
  constructor(details: { message: string }) {
    super('现有 prompts.json 读不到或格式错，为避免覆盖已有内容，没有写入')
    this.name = 'PromptsFileBrokenError'
    this.details = details
  }
}

export class PromptsFileTooLargeError extends Error {
  readonly code = 5
  readonly codeName = 'PROMPTS_FILE_TOO_LARGE'
  readonly details: { bytes: number; limit: number; message: string }
  constructor(details: { bytes: number; limit: number; message: string }) {
    super('写入后 prompts.json 会超过 1 MiB 上限，没有写入')
    this.name = 'PromptsFileTooLargeError'
    this.details = details
  }
}

export class PromptsWriteFailedError extends Error {
  readonly code = 6
  readonly codeName = 'PROMPTS_WRITE_FAILED'
  readonly details: { message: string }
  constructor(details: { message: string }) {
    super('prompts.json 写入失败，已有内容保持不变')
    this.name = 'PromptsWriteFailedError'
    this.details = details
  }
}

export class PromptNotFoundError extends Error {
  readonly code = 7
  readonly codeName = 'PROMPT_NOT_FOUND'
  readonly details: { id: string; message: string }
  constructor(details: { id: string; message: string }) {
    super('prompts.json 里没有这个 id 的提示词，文件保持不变')
    this.name = 'PromptNotFoundError'
    this.details = details
  }
}

export class SharedFileBrokenError extends Error {
  readonly code = 8
  readonly codeName = 'SHARED_FILE_BROKEN'
  readonly details: { message: string }
  constructor(details: { message: string }) {
    super('现有 shared.json 读不到或格式错，没有改动')
    this.name = 'SharedFileBrokenError'
    this.details = details
  }
}

export class SharedWriteFailedError extends Error {
  readonly code = 9
  readonly codeName = 'SHARED_WRITE_FAILED'
  readonly details: { message: string }
  constructor(details: { message: string }) {
    super('shared.json 写入失败，已有内容保持不变')
    this.name = 'SharedWriteFailedError'
    this.details = details
  }
}

export class SharedVerifyFailedError extends Error {
  readonly code = 10
  readonly codeName = 'SHARED_VERIFY_FAILED'
  readonly details: { message: string }
  constructor(details: { message: string }) {
    super(
      '写入后回读校验不一致：覆盖时已把备份改回 shared.json；文件原本不存在时已删除刚写入的 shared.json，目录恢复为没有该文件，没能删除时目录里可能留有内容',
    )
    this.name = 'SharedVerifyFailedError'
    this.details = details
  }
}

export class QuickInvalidError extends Error {
  readonly code = 11
  readonly codeName = 'QUICK_INVALID'
  readonly details: { message: string }
  constructor(details: { message: string }) {
    super('整表校验不通过（正文为空、超过 8 KiB、重复或超过 12 条），quick.json 保持不变')
    this.name = 'QuickInvalidError'
    this.details = details
  }
}

export class QuickFileBrokenError extends Error {
  readonly code = 12
  readonly codeName = 'QUICK_FILE_BROKEN'
  readonly details: { message: string }
  constructor(details: { message: string }) {
    super('现有 quick.json 读不到或格式错，为避免覆盖已有内容，没有写入')
    this.name = 'QuickFileBrokenError'
    this.details = details
  }
}

export class QuickWriteFailedError extends Error {
  readonly code = 13
  readonly codeName = 'QUICK_WRITE_FAILED'
  readonly details: { message: string }
  constructor(details: { message: string }) {
    super('quick.json 写入失败，已有内容保持不变')
    this.name = 'QuickWriteFailedError'
    this.details = details
  }
}

/** 本服务不依赖别的工具。 */
export type Dependencies = Record<string, never>

/** 宿主运行目录的可选覆盖；省略时用 ~/.config/magic-prompt。 */
export type Setup = { settingsRoot?: string }

export interface ToolInstance {
  api: {
    'read-settings'(input: ReadSettingsInput, options: ExecutionOptions): Promise<ReadSettingsOutput>
    'save-settings'(input: SaveSettingsInput, options: ExecutionOptions): Promise<SaveSettingsOutput>
    'list-mine'(input: ListMineInput, options: ExecutionOptions): Promise<ListMineOutput>
    'create-prompt'(input: CreatePromptInput, options: ExecutionOptions): Promise<CreatePromptOutput>
    'update-prompt'(input: UpdatePromptInput, options: ExecutionOptions): Promise<UpdatePromptOutput>
    'delete-prompt'(input: DeletePromptInput, options: ExecutionOptions): Promise<DeletePromptOutput>
    'list-public'(input: ListPublicInput, options: ExecutionOptions): Promise<ListPublicOutput>
    'load-default-shared'(
      input: LoadDefaultSharedInput,
      options: ExecutionOptions,
    ): Promise<LoadDefaultSharedOutput>
    'read-quick'(input: ReadQuickInput, options: ExecutionOptions): Promise<ReadQuickOutput>
    'write-quick'(input: WriteQuickInput, options: ExecutionOptions): Promise<WriteQuickOutput>
  }
  dispose?(): void | Promise<void>
}

export type Factory = (
  dependencies: Dependencies,
  setup: Setup,
) => ToolInstance | Promise<ToolInstance>
