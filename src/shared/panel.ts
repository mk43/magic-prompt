/**
 * 面板调用宿主动作的入口类型。
 *
 * 面板只认这一张表：提示词服务的十个动作与使用统计服务的两个动作，
 * 每个动作的入参、出参与 src/shared/{prompts,state}.ts 一致，options 可省略。
 */
import type {
  CallOptions,
  CreatePromptInput,
  CreatePromptOutput,
  DeletePromptInput,
  DeletePromptOutput,
  ListMineInput,
  ListMineOutput,
  ListPublicInput,
  ListPublicOutput,
  LoadDefaultSharedInput,
  LoadDefaultSharedOutput,
  ReadQuickInput,
  ReadQuickOutput,
  ReadSettingsInput,
  ReadSettingsOutput,
  SaveSettingsInput,
  SaveSettingsOutput,
  UpdatePromptInput,
  UpdatePromptOutput,
  WriteQuickInput,
  WriteQuickOutput,
} from './prompts.ts'
import type {
  RecordEventInput,
  RecordEventOutput,
  RequestRefreshInput,
  RequestRefreshOutput,
} from './state.ts'

export type {
  CallOptions,
  CreatePromptInput,
  CreatePromptOutput,
  DeletePromptInput,
  DeletePromptOutput,
  ListMineInput,
  ListMineOutput,
  ListPublicInput,
  ListPublicOutput,
  LoadDefaultSharedInput,
  LoadDefaultSharedOutput,
  ReadQuickInput,
  ReadQuickOutput,
  ReadSettingsInput,
  ReadSettingsOutput,
  RecordEventInput,
  RecordEventOutput,
  RequestRefreshInput,
  RequestRefreshOutput,
  SaveSettingsInput,
  SaveSettingsOutput,
  UpdatePromptInput,
  UpdatePromptOutput,
  WriteQuickInput,
  WriteQuickOutput,
}

/** 面板拿到的工具表：宿主实现与测试假件都满足这一份。 */
export interface PanelTools {
  prompts: {
    'read-settings'(input: ReadSettingsInput, options?: CallOptions): Promise<ReadSettingsOutput>
    'save-settings'(input: SaveSettingsInput, options?: CallOptions): Promise<SaveSettingsOutput>
    'list-mine'(input: ListMineInput, options?: CallOptions): Promise<ListMineOutput>
    'create-prompt'(input: CreatePromptInput, options?: CallOptions): Promise<CreatePromptOutput>
    'update-prompt'(input: UpdatePromptInput, options?: CallOptions): Promise<UpdatePromptOutput>
    'delete-prompt'(input: DeletePromptInput, options?: CallOptions): Promise<DeletePromptOutput>
    'list-public'(input: ListPublicInput, options?: CallOptions): Promise<ListPublicOutput>
    'load-default-shared'(
      input: LoadDefaultSharedInput,
      options?: CallOptions,
    ): Promise<LoadDefaultSharedOutput>
    'read-quick'(input: ReadQuickInput, options?: CallOptions): Promise<ReadQuickOutput>
    'write-quick'(input: WriteQuickInput, options?: CallOptions): Promise<WriteQuickOutput>
  }
  state: {
    'record-event'(input: RecordEventInput, options?: CallOptions): Promise<RecordEventOutput>
    'request-refresh'(input: RequestRefreshInput, options?: CallOptions): Promise<RequestRefreshOutput>
  }
}
