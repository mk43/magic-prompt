/**
 * 面板通道的浏览器端：把工具表里的每个动作变成一次 POST /magic-prompt/call。
 *
 * 出参原样交给面板（面板按合同再校验一遍）；失败一律抛 PanelCallError，
 * 业务错误的 details 一并带上，面板据此显示具体原因。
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
  PanelTools,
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
} from '../shared/panel.ts'

/** 面板通道的默认地址，与宿主入口登记的路由一致。 */
const DEFAULT_URL = '/magic-prompt/call'

export interface PanelApiOptions {
  /** 面板通道地址，默认 '/magic-prompt/call'。 */
  url?: string
  /** 发请求的实现，默认全局 fetch。 */
  fetchImpl?: typeof fetch
}

/** 宿主通道失败：message 给人看，业务错误的 details.message 说明具体原因。 */
export class PanelCallError extends Error {
  readonly details?: { message: string }

  constructor(message: string, details?: { message: string }) {
    super(message)
    this.name = 'PanelCallError'
    this.details = details
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 把失败信封变成错误；没有信封时只报状态码。 */
function failureOf(response: Response, payload: unknown): PanelCallError {
  const error = isRecord(payload) && isRecord(payload.error) ? payload.error : null
  const message =
    error && typeof error.message === 'string' && error.message
      ? error.message
      : `面板通道返回 HTTP ${response.status}`
  const details =
    error && isRecord(error.details) && typeof error.details.message === 'string'
      ? { message: error.details.message }
      : undefined
  return new PanelCallError(message, details)
}

/**
 * 调一个宿主动作。
 * @param url - 面板通道地址。
 * @param fetchImpl - 发请求的实现。
 * @param service - 服务名：prompts 或 state。
 * @param name - 动作名。
 * @param input - 动作入参。
 * @param options - 调用选项，可带取消信号。
 * @returns 宿主返回的出参。
 */
async function request(
  url: string,
  fetchImpl: typeof fetch,
  service: string,
  name: string,
  input: unknown,
  options?: CallOptions,
): Promise<unknown> {
  const response = await fetchImpl(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ service, action: name, input }),
    signal: options?.signal,
  })
  let payload: unknown
  try {
    payload = JSON.parse(await response.text())
  } catch {
    throw new PanelCallError(`面板通道返回了无法识别的响应（HTTP ${response.status}）`)
  }
  if (!isRecord(payload) || typeof payload.ok !== 'boolean') {
    throw new PanelCallError(`面板通道返回了无法识别的响应（HTTP ${response.status}）`)
  }
  if (!payload.ok || !response.ok) throw failureOf(response, payload)
  return payload.value
}

/**
 * 建一张走宿主通道的工具表。
 * @param options - 通道地址与 fetch 实现，都可省略。
 * @returns 面板用的工具表。
 */
export function createPanelTools(options: PanelApiOptions = {}): PanelTools {
  const url = options.url ?? DEFAULT_URL
  // 全局 fetch 按原样取用会丢 this，浏览器里会报 Illegal invocation，所以包一层。
  const fetchImpl: typeof fetch = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init))
  const action =
    <Input, Output>(service: string, name: string) =>
    (input: Input, callOptions?: CallOptions): Promise<Output> =>
      request(url, fetchImpl, service, name, input, callOptions) as Promise<Output>

  return {
    prompts: {
      'read-settings': action<ReadSettingsInput, ReadSettingsOutput>('prompts', 'read-settings'),
      'save-settings': action<SaveSettingsInput, SaveSettingsOutput>('prompts', 'save-settings'),
      'list-mine': action<ListMineInput, ListMineOutput>('prompts', 'list-mine'),
      'create-prompt': action<CreatePromptInput, CreatePromptOutput>('prompts', 'create-prompt'),
      'update-prompt': action<UpdatePromptInput, UpdatePromptOutput>('prompts', 'update-prompt'),
      'delete-prompt': action<DeletePromptInput, DeletePromptOutput>('prompts', 'delete-prompt'),
      'list-public': action<ListPublicInput, ListPublicOutput>('prompts', 'list-public'),
      'load-default-shared': action<LoadDefaultSharedInput, LoadDefaultSharedOutput>(
        'prompts',
        'load-default-shared',
      ),
      'read-quick': action<ReadQuickInput, ReadQuickOutput>('prompts', 'read-quick'),
      'write-quick': action<WriteQuickInput, WriteQuickOutput>('prompts', 'write-quick'),
    },
    state: {
      'record-event': action<RecordEventInput, RecordEventOutput>('state', 'record-event'),
      'request-refresh': action<RequestRefreshInput, RequestRefreshOutput>('state', 'request-refresh'),
    },
  }
}
