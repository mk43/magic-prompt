/**
 * 宿主入口：把提示词、使用统计与 Agent 三个服务接到 DSH 上。
 *
 * - 面板通道：一条 POST 路由，浏览器发来 { service, action, input }，这里按动作分派；
 * - Agent 通道：四个只给 Agent 的工具，定义逐字取自 agent-schemas.json。
 *
 * 不导入任何 DSH 包：宿主上下文、路由与工具都按用到的部分声明。
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { InvalidInputError, PromptInvalidError } from '../shared/agent.ts'
import type { ExecutionOptions } from '../shared/prompts.ts'
import { createAgentService } from './agent-service.ts'
import agentSchemas from './agent-schemas.json' with { type: 'json' }
import { resolvePaths } from './environment.ts'
import { PANEL_INPUT_SCHEMAS } from './panel-schemas.ts'
import { checkInput, isRecord } from './schema-check.ts'
import type { InputSchema } from './schema-check.ts'
import { createPromptsService } from './service.ts'
import { createStateService } from './state-service.ts'

/** 面板通道的路由。 */
const ROUTE = '/magic-prompt/call'

/** 面板请求体的上限；面板发来的最大请求是整表快捷输入，远小于这个数。 */
const MAX_BODY_BYTES = 256 * 1024

/**
 * 动作的统一调用签名；具体入参类型在各自的服务合同里。
 * 入参一律在调用前按该动作的入参结构校验过，所以入参位收成 never。
 */
type ActionCall = (input: never, options: ExecutionOptions) => Promise<unknown>

/** 面板通道能调到的动作。 */
export interface PanelServices {
  prompts: Record<string, ActionCall>
  state: Record<string, ActionCall>
}

/** 部署配置：cordis.patch.yml 的 config 段；settingsRoot 省略时用 ~/.config/magic-prompt。 */
export interface PluginConfig {
  settingsRoot?: string
}

interface AgentAction {
  description: string
  parameters: InputSchema
  output: InputSchema
}

interface AgentTool {
  name: string
  description: string
  parameters: InputSchema
  output: {
    schema: InputSchema
    render(args: unknown, value: unknown): { type: 'text'; text: string }[]
  }
  execute(args: unknown, execution: { signal: AbortSignal }): Promise<unknown>
}

interface WebRoute {
  kind: 'exact'
  path: string
  handler(request: IncomingMessage, response: ServerResponse): Promise<void>
}

interface HostContext {
  webServer: { register(route: WebRoute): () => void }
  tools: { register(tool: AgentTool): () => void }
  effect<T>(execute: () => T, label?: string): T
  logger?: { warn?(error: unknown): void }
}

/** 服务声明过的业务错误：带数字 code、codeName 和说明具体原因的 details。 */
interface BusinessFailure {
  name: string
  code: number
  codeName: string
  message: string
  details: { message: string }
}

function isBusinessFailure(error: unknown): error is Error & BusinessFailure {
  if (!(error instanceof Error)) return false
  const candidate: Partial<BusinessFailure> = error
  return (
    typeof candidate.code === 'number' &&
    typeof candidate.codeName === 'string' &&
    typeof candidate.details === 'object' &&
    candidate.details !== null
  )
}

/** 请求本身有问题、还没到服务那一步时抛的错，带要回给浏览器的状态码。 */
class RequestError extends Error {
  readonly status: number

  constructor(status: number, name: string, message: string) {
    super(message)
    this.name = name
    this.status = status
  }
}

/** 请求体没读完连接就断了。 */
class RequestAborted extends Error {}

/** 给模型看的失败：业务错误的保证加上具体原因（模型只看得到错误消息）。 */
class ReportedFailure extends Error {
  constructor(failure: Error & BusinessFailure) {
    super(`${failure.message}：${failure.details.message}`, { cause: failure })
    this.name = failure.name
  }
}

/**
 * 读完整请求体；超过上限抛 413，之后的数据块照常读掉但不再累积。
 * @param request - 面板请求。
 * @param limit - 请求体字节上限。
 * @returns 请求体文本。
 */
function readBody(request: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    let settled = false
    const settle = (finish: () => void) => {
      if (settled) return
      settled = true
      finish()
    }
    request.on('data', (chunk: Buffer) => {
      if (settled) return
      size += chunk.length
      if (size > limit) {
        settle(() =>
          reject(new RequestError(413, 'PayloadTooLarge', `请求体超过 ${limit / 1024} KiB 上限`)),
        )
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => settle(() => resolve(Buffer.concat(chunks).toString('utf8'))))
    request.on('error', (error) => settle(() => reject(error)))
    request.on('close', () => settle(() => reject(new RequestAborted())))
  })
}

/** 浏览器发来的跨源请求一律拒绝：带 Origin 时，它的主机必须与请求的 Host 一致。 */
function sameOrigin(request: IncomingMessage): boolean {
  const origin = request.headers.origin
  if (typeof origin !== 'string') return true
  const host = request.headers.host
  if (typeof host !== 'string') return false
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

function respond(
  response: ServerResponse,
  status: number,
  payload: unknown,
  headers: Record<string, string> = {},
): void {
  if (response.writableEnded || response.headersSent || response.destroyed) return
  const body = JSON.stringify(payload)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
    ...headers,
  })
  response.end(body)
}

/** 把请求体解析成一个动作调用：service 与 action 必须在表里，input 必须符合该动作的入参结构。 */
function resolveCall(
  services: PanelServices,
  body: string,
): { service: 'prompts' | 'state'; action: string; input: unknown } {
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    throw new RequestError(400, 'BadRequest', '请求体不是合法的 JSON')
  }
  if (!isRecord(parsed)) throw new RequestError(400, 'BadRequest', '请求体必须是 { service, action, input } 对象')
  const { service, action } = parsed
  if (service !== 'prompts' && service !== 'state') {
    throw new RequestError(400, 'BadRequest', `未知的 service：${String(service)}`)
  }
  if (typeof action !== 'string' || !Object.hasOwn(services[service], action)) {
    throw new RequestError(400, 'BadRequest', `未知的动作：${service}.${String(action)}`)
  }
  const input = parsed.input === undefined ? {} : parsed.input
  if (!isRecord(input)) throw new RequestError(400, 'BadRequest', 'input 必须是对象')
  const schemas: Record<string, InputSchema> = PANEL_INPUT_SCHEMAS[service]
  const problems = checkInput(schemas[action], input)
  if (problems.length > 0) throw new RequestError(400, 'BadRequest', problems.join('；'))
  return { service, action, input }
}

/**
 * 面板通道的请求处理：校验请求与入参结构，分派到动作，把结果或错误写回浏览器。
 * 业务失败按 200 + { ok: false, error } 返回，入参不合规按 400，意外错误记日志后按 500。
 * @param services - 面板能调到的动作。
 * @param logger - 宿主日志，意外错误写一条。
 * @returns 路由处理函数。
 */
export function createPanelHandler(
  services: PanelServices,
  logger?: HostContext['logger'],
): (request: IncomingMessage, response: ServerResponse) => Promise<void> {
  return async function handle(request, response) {
    if (request.method !== 'POST') {
      respond(response, 405, { ok: false, error: { name: 'MethodNotAllowed', message: '只接受 POST 请求' } }, { allow: 'POST' })
      return
    }
    if (!sameOrigin(request)) {
      respond(response, 403, { ok: false, error: { name: 'Forbidden', message: '拒绝跨源请求' } })
      return
    }

    const controller = new AbortController()
    response.on('close', () => {
      if (!response.writableFinished) controller.abort()
    })

    try {
      const { service, action, input } = resolveCall(services, await readBody(request, MAX_BODY_BYTES))
      const value = await services[service][action](input as never, { signal: controller.signal })
      if (controller.signal.aborted) return
      respond(response, 200, { ok: true, value })
    } catch (error) {
      if (controller.signal.aborted || response.destroyed || error instanceof RequestAborted) return
      if (error instanceof RequestError) {
        respond(response, error.status, { ok: false, error: { name: error.name, message: error.message } })
      } else if (isBusinessFailure(error)) {
        respond(response, 200, {
          ok: false,
          error: {
            name: error.name,
            code: error.code,
            codeName: error.codeName,
            message: error.message,
            details: error.details,
          },
        })
      } else {
        logger?.warn?.(new Error('magic-prompt 面板调用失败', { cause: error }))
        respond(response, 500, { ok: false, error: { name: 'InternalError', message: '宿主内部错误，请查看宿主日志' } })
      }
    }
  }
}

const AGENT_ACTIONS: Record<string, AgentAction> = agentSchemas

/** 入参结构不对时按动作抛它自己声明过的输入错误；没列在这里的只读动作不看模型传来的参数。 */
const INPUT_ERRORS: Record<string, new (details: { message: string }) => Error & BusinessFailure> = {
  'write-dynamic': InvalidInputError,
  'append-prompt': PromptInvalidError,
}

/** 一个 Agent 工具：名字与描述来自 agent-schemas.json，执行时转到对应的动作。 */
function createAgentTool(action: string, schema: AgentAction, calls: Record<string, ActionCall>): AgentTool {
  const InputError = INPUT_ERRORS[action]
  return {
    name: `magic_prompt_${action.replaceAll('-', '_')}`,
    description: schema.description,
    parameters: schema.parameters,
    output: {
      schema: schema.output,
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    async execute(args, execution) {
      const problems = InputError === undefined ? [] : checkInput(schema.parameters, args)
      if (problems.length > 0) {
        throw new ReportedFailure(new InputError({ message: `入参结构不合规：${problems.join('；')}` }))
      }
      try {
        return await calls[action](args as never, { signal: execution.signal })
      } catch (error) {
        if (!isBusinessFailure(error)) throw error
        throw new ReportedFailure(error)
      }
    },
  }
}

export const inject = ['webServer', 'tools']

/**
 * 启动插件：建三个服务，注册面板路由与四个 Agent 工具。
 * @param ctx - 宿主上下文。
 * @param config - 部署配置，可省略。
 */
export function apply(ctx: HostContext, config?: PluginConfig): void {
  const paths = resolvePaths({
    settingsRoot: typeof config?.settingsRoot === 'string' ? config.settingsRoot : undefined,
  })
  const environment = { ...paths, now: () => Date.now() }
  const services: PanelServices = {
    prompts: createPromptsService(environment).api,
    state: createStateService(environment).api,
  }
  const agent = createAgentService(environment).api

  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'exact',
        path: ROUTE,
        handler: createPanelHandler(services, ctx.logger),
      }),
    'magic-prompt panel route',
  )
  for (const [action, schema] of Object.entries(AGENT_ACTIONS)) {
    ctx.effect(
      () => ctx.tools.register(createAgentTool(action, schema, agent)),
      `magic-prompt agent tool ${action}`,
    )
  }
}
