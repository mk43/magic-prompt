/**
 * 宿主入口（src/host/index.ts）：登记、Agent 工具与面板通道。
 *
 * 面板通道用真实的 node:http 服务来测：请求从 socket 进来，走完入口自己的校验与分派。
 * 服务分两种：假服务精确造出每一种失败；真实服务（临时目录里的设置与数据）确认入口
 * 与三个服务的合同对得上。
 */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { Agent, createServer, request as httpRequest } from 'node:http'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import agentSchemas from '../src/host/agent-schemas.json' with { type: 'json' }
import { apply, createPanelHandler, inject } from '../src/host/index.ts'
import { InvalidInputError, PromptInvalidError } from '../src/shared/agent.ts'
import { PromptNotFoundError } from '../src/shared/prompts.ts'
import { withTempDir } from './support/temp.mjs'

const ROUTE = '/magic-prompt/call'
const MAX_BODY_BYTES = 256 * 1024
const AGENT_TOOLS = [
  'magic_prompt_read_refresh_context',
  'magic_prompt_read_dynamic',
  'magic_prompt_write_dynamic',
  'magic_prompt_append_prompt',
]

/**
 * 宿主注册工具时会校验 JSON Schema 子集：这份定义必须只用宿主支持的形状。
 * 这里不走宿主导出的包，只看本插件两份描述实际用到的那几个关键字。
 */
function assertSupportedJsonSchema(schema) {
  const allowed = new Set([
    'type',
    'description',
    'properties',
    'required',
    'additionalProperties',
    'items',
    'enum',
  ])
  const types = new Set(['object', 'array', 'string', 'boolean', 'integer', 'number'])
  const walk = (node, where) => {
    assert.ok(node && typeof node === 'object' && !Array.isArray(node), `${where} 必须是 schema 对象`)
    for (const key of Object.keys(node)) {
      assert.ok(allowed.has(key), `${where} 用了宿主不支持的 schema 关键字 ${key}`)
    }
    if (node.type !== undefined) {
      assert.ok(types.has(node.type), `${where} 的 type 不在宿主支持的类型里：${node.type}`)
    }
    if (node.description !== undefined) {
      assert.equal(typeof node.description, 'string', `${where} 的 description 必须是字符串`)
    }
    if (node.properties !== undefined) {
      assert.equal(node.type, 'object', `${where} 只有 object 才能写 properties`)
      for (const [key, child] of Object.entries(node.properties)) {
        walk(child, `${where}.${key}`)
      }
    }
    if (node.required !== undefined) {
      assert.equal(node.type, 'object', `${where} 只有 object 才能写 required`)
      assert.ok(Array.isArray(node.required), `${where} 的 required 必须是数组`)
      for (const key of node.required) {
        assert.ok(
          node.properties && Object.hasOwn(node.properties, key),
          `${where} 的 required 列了未声明的字段 ${key}`,
        )
      }
    }
    if (node.additionalProperties !== undefined) {
      assert.equal(node.type, 'object', `${where} 只有 object 才能写 additionalProperties`)
      assert.equal(typeof node.additionalProperties, 'boolean', `${where} 的 additionalProperties 必须是布尔值`)
    }
    if (node.items !== undefined) {
      assert.equal(node.type, 'array', `${where} 只有 array 才能写 items`)
      walk(node.items, `${where}[]`)
    }
    if (node.enum !== undefined) {
      assert.ok(Array.isArray(node.enum) && node.enum.length > 0, `${where} 的 enum 必须是非空数组`)
      for (const value of node.enum) {
        assert.ok(
          ['string', 'number', 'boolean'].includes(typeof value) || value === null,
          `${where} 的 enum 只放标量`,
        )
      }
    }
  }
  walk(schema, 'schema')
}

/* -------------------------------------------------------------------------- */
/* 夹具                                                                        */
/* -------------------------------------------------------------------------- */

/** 假宿主上下文：记下登记的路由、工具与 effect，登记本身不做任何事。 */
function createContext() {
  const routes = []
  const tools = []
  const effects = []
  const warnings = []
  const context = {
    webServer: {
      register(route) {
        routes.push(route)
        return () => {}
      },
    },
    tools: {
      register(tool) {
        tools.push(tool)
        return () => {}
      },
    },
    effect(execute, label) {
      const release = execute()
      effects.push({ label, release })
      return release
    },
    logger: {
      warn(error) {
        warnings.push(error)
      },
    },
  }
  return { context, routes, tools, effects, warnings }
}

/** 假服务：每个动作记下收到的入参、信号与调用时的 this；行为可按 `service.action` 覆盖。 */
function createServices(handlers = {}) {
  const calls = []
  const make = (service, action) =>
    async function fakeAction(input, options) {
      calls.push({ service, action, input, signal: options.signal, self: this })
      const handler = handlers[`${service}.${action}`]
      return handler ? handler(input, options) : { echoed: input }
    }
  const table = (service, names) => Object.fromEntries(names.map((name) => [name, make(service, name)]))
  const services = {
    prompts: table('prompts', [
      'read-settings',
      'save-settings',
      'list-mine',
      'create-prompt',
      'update-prompt',
      'delete-prompt',
      'list-public',
      'load-default-shared',
      'read-quick',
      'write-quick',
    ]),
    state: table('state', ['record-event', 'request-refresh']),
  }
  return { services, calls }
}

/** 起一个只装一条路由的真实 HTTP 服务；每个连接用完即关，处理函数自己抛出的错记进 crashes。 */
async function serve(handler) {
  const agent = new Agent({ keepAlive: false })
  const crashes = []
  const running = new Set()
  const server = createServer((request, response) => {
    const done = handler(request, response)
      .catch((error) => {
        crashes.push(error)
        response.destroy()
      })
      .finally(() => running.delete(done))
    running.add(done)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return {
    url: `http://127.0.0.1:${port}${ROUTE}`,
    origin: `http://127.0.0.1:${port}`,
    crashes,
    /** 等所有还在处理中的请求结束（含被断开的那些）。 */
    async idle() {
      while (running.size > 0) await Promise.allSettled([...running])
    },
    async close() {
      await new Promise((resolve) => server.close(resolve))
      agent.destroy()
    },
  }
}

/** 发一个请求并收完响应。 */
function send(url, { method = 'POST', body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const target = new URL(url)
    const outgoing = { ...headers }
    if (body !== undefined) outgoing['content-length'] = Buffer.byteLength(body)
    let settled = false
    const finish = (settle, value) => {
      if (settled) return
      settled = true
      settle(value)
    }
    const request = httpRequest(
      {
        hostname: target.hostname,
        port: target.port,
        path: target.pathname,
        method,
        headers: outgoing,
        agent: new Agent({ keepAlive: false }),
      },
      (response) => {
        const chunks = []
        response.on('data', (chunk) => chunks.push(chunk))
        response.on('end', () =>
          finish(resolve, {
            status: response.statusCode,
            headers: response.headers,
            text: Buffer.concat(chunks).toString('utf8'),
          }),
        )
        response.on('error', (error) => finish(reject, error))
      },
    )
    request.on('error', (error) => finish(reject, error))
    if (body === undefined) request.end()
    else request.end(body)
  })
}

/** 发一个 JSON 请求，返回状态码、响应头与解析后的响应体。 */
async function call(url, body, headers) {
  const response = await send(url, { body: JSON.stringify(body), headers })
  return { status: response.status, headers: response.headers, payload: JSON.parse(response.text) }
}

/** 发一个请求但不收响应，留着请求对象用来中途断开；断开后的 socket 错误不算失败。 */
function open(url, body) {
  const request = httpRequest(new URL(url), { method: 'POST', agent: new Agent({ keepAlive: false }) })
  request.on('error', () => {})
  if (body !== undefined) request.end(body)
  return request
}

function deferred() {
  let resolve
  const promise = new Promise((done) => {
    resolve = done
  })
  return { promise, resolve }
}

/** 用尾部空白把一段 JSON 补到指定字节数。 */
function padded(body, bytes) {
  const size = Buffer.byteLength(body)
  assert.ok(size <= bytes, '正文本身不能超过目标字节数')
  return body + ' '.repeat(bytes - size)
}

/** 用假服务起一条面板通道，测试体拿到地址与调用记录。 */
async function withPanel(handlers, run, { logger = true } = {}) {
  const { services, calls } = createServices(handlers)
  const warnings = []
  const server = await serve(
    createPanelHandler(services, logger ? { warn: (error) => warnings.push(error) } : undefined),
  )
  try {
    await run({ ...server, services, calls, warnings })
  } finally {
    await server.close()
  }
}

/** 请求被拒（4xx）时的共同判据：状态码、错误信封里的消息，服务没有被调用。 */
function assertRejected(response, status, message, calls) {
  assert.equal(response.status, status)
  assert.equal(response.payload.ok, false)
  assert.equal(response.payload.error.message, message)
  assert.equal(calls.length, 0, '请求被拒时不能调服务')
}

/* -------------------------------------------------------------------------- */
/* 登记                                                                        */
/* -------------------------------------------------------------------------- */

describe('登记', () => {
  test('inject 声明宿主必须提供 webServer 与 tools', () => {
    assert.deepEqual(inject, ['webServer', 'tools'])
  })

  test('apply 登记一条面板路由和四个 Agent 工具，定义逐字取自 agent-schemas.json', () => {
    const { context, routes, tools, effects } = createContext()
    apply(context, { settingsRoot: join('/nonexistent', 'magic-prompt') })

    assert.equal(routes.length, 1)
    assert.equal(routes[0].kind, 'exact')
    assert.equal(routes[0].path, ROUTE)
    assert.equal(typeof routes[0].handler, 'function')

    const actions = Object.keys(agentSchemas)
    assert.equal(actions.length, AGENT_TOOLS.length, '工具数与 agent-schemas.json 的动作数一致')
    assert.deepEqual(
      tools.map((tool) => tool.name),
      AGENT_TOOLS,
    )
    tools.forEach((tool, index) => {
      const schema = agentSchemas[actions[index]]
      assert.equal(tool.description, schema.description)
      assert.deepEqual(tool.parameters, schema.parameters)
      assert.deepEqual(tool.output.schema, schema.output)
      // 宿主注册工具时会校验 JSON Schema 子集：这份定义必须过得了真实校验器。
      assert.doesNotThrow(() => assertSupportedJsonSchema(tool.parameters))
      assert.doesNotThrow(() => assertSupportedJsonSchema(tool.output.schema))
      assert.deepEqual(tool.output.render({}, { a: 1 }), [{ type: 'text', text: '{"a":1}' }])
    })

    assert.deepEqual(
      effects.map((entry) => entry.label),
      ['magic-prompt panel route', ...actions.map((action) => `magic-prompt agent tool ${action}`)],
    )
    assert.ok(
      effects.every((entry) => typeof entry.release === 'function'),
      '每个资源都返回清理函数',
    )
  })
})

/* -------------------------------------------------------------------------- */
/* 面板通道：请求校验                                                          */
/* -------------------------------------------------------------------------- */

describe('面板通道：请求校验', () => {
  test('成功：200 + { ok: true, value }，动作收到入参、未取消的信号，this 是服务表', async () => {
    await withPanel({ 'prompts.list-mine': () => ({ prompts: [] }) }, async (panel) => {
      const response = await call(panel.url, { service: 'prompts', action: 'list-mine', input: {} })
      assert.equal(response.status, 200)
      assert.deepEqual(response.payload, { ok: true, value: { prompts: [] } })
      assert.equal(response.headers['content-type'], 'application/json; charset=utf-8')
      assert.equal(response.headers['cache-control'], 'no-store')
      assert.equal(
        Number(response.headers['content-length']),
        Buffer.byteLength(JSON.stringify(response.payload)),
      )

      assert.equal(panel.calls.length, 1)
      assert.deepEqual(panel.calls[0].input, {})
      assert.ok(panel.calls[0].signal instanceof AbortSignal)
      assert.equal(panel.calls[0].signal.aborted, false)
      assert.equal(panel.calls[0].self, panel.services.prompts, '动作以服务表为接收者调用')
      assert.deepEqual(panel.warnings, [])
    })
  })

  test('省略 input 时按空对象处理', async () => {
    await withPanel({}, async ({ url, calls }) => {
      const response = await call(url, { service: 'state', action: 'request-refresh' })
      assert.equal(response.status, 200)
      assert.equal(calls.length, 1)
      assert.deepEqual(calls[0].input, {})
    })
  })

  test('只接受 POST：其它方法回 405 并带 allow: POST', async () => {
    await withPanel({}, async ({ url, calls }) => {
      for (const method of ['GET', 'PUT', 'DELETE']) {
        const response = await send(url, { method })
        assert.equal(response.status, 405)
        assert.equal(response.headers.allow, 'POST')
        assert.deepEqual(JSON.parse(response.text), {
          ok: false,
          error: { name: 'MethodNotAllowed', message: '只接受 POST 请求' },
        })
      }
      assert.equal(calls.length, 0)
    })
  })

  test('跨源请求回 403：Origin 的主机与端口都必须和 Host 一致，null 也拒绝', async () => {
    await withPanel({}, async ({ url, origin, calls }) => {
      const same = await call(url, { service: 'state', action: 'request-refresh', input: {} }, { origin })
      assert.equal(same.status, 200)

      for (const hostile of ['http://evil.example', 'https://127.0.0.1', 'null', 'not a url']) {
        const response = await call(
          url,
          { service: 'state', action: 'request-refresh', input: {} },
          { origin: hostile },
        )
        assert.equal(response.status, 403, hostile)
        assert.deepEqual(response.payload, {
          ok: false,
          error: { name: 'Forbidden', message: '拒绝跨源请求' },
        })
      }
      assert.equal(calls.length, 1, '只有同源那一次调到了服务')
    })
  })

  test('请求体不是合法 JSON 或不是对象时回 400', async () => {
    await withPanel({}, async ({ url, calls }) => {
      for (const body of ['', '{', 'null', '[]', '"x"', '5']) {
        const response = await send(url, { body })
        assertRejected(
          { status: response.status, payload: JSON.parse(response.text) },
          400,
          body === '' || body === '{' ? '请求体不是合法的 JSON' : '请求体必须是 { service, action, input } 对象',
          calls,
        )
      }
    })
  })

  test('未知的 service 或动作回 400', async () => {
    await withPanel({}, async ({ url, calls }) => {
      const cases = [
        [{ service: 'agent', action: 'read-dynamic', input: {} }, '未知的 service：agent'],
        [{ service: 'prompts', action: 'read-dynamic', input: {} }, '未知的动作：prompts.read-dynamic'],
        [{ service: 'prompts', input: {} }, '未知的动作：prompts.undefined'],
        [{ action: 'read-settings', input: {} }, '未知的 service：undefined'],
      ]
      for (const [body, message] of cases) {
        assertRejected(await call(url, body), 400, message, calls)
      }
    })
  })

  test('服务表里没有的动作回 400，即使入参表里有它', async () => {
    const server = await serve(createPanelHandler({ prompts: {}, state: {} }))
    try {
      const response = await call(server.url, {
        service: 'prompts',
        action: 'read-settings',
        input: {},
      })
      assert.equal(response.status, 400)
      assert.equal(response.payload.error.message, '未知的动作：prompts.read-settings')
    } finally {
      await server.close()
    }
  })

  test('input 不是对象时回 400', async () => {
    await withPanel({}, async ({ url, calls }) => {
      for (const input of [[], null, 'x', 5, true]) {
        assertRejected(
          await call(url, { service: 'state', action: 'request-refresh', input }),
          400,
          'input 必须是对象',
          calls,
        )
      }
    })
  })

  test('入参结构不合规时回 400，全部问题用「；」连成一条', async () => {
    await withPanel({}, async ({ url, calls }) => {
      const cases = [
        [
          { service: 'prompts', action: 'save-settings', input: { autoRefresh: 'yes', extra: 1 } },
          'input.homeData 必填；input.autoRefresh 必须是布尔值；input.extra 不是已知的字段',
        ],
        [
          { service: 'prompts', action: 'create-prompt', input: { title: '标题' } },
          'input.text 必填',
        ],
        [
          { service: 'prompts', action: 'create-prompt', input: { title: '标题', text: '正文', tags: 'x' } },
          'input.tags 必须是数组',
        ],
        [
          { service: 'prompts', action: 'write-quick', input: { quick: [{ text: '继续' }, { text: 1 }] } },
          'input.quick[1].text 必须是字符串',
        ],
        [
          { service: 'prompts', action: 'write-quick', input: { quick: [{ text: '继续', label: 'x' }] } },
          'input.quick[0].label 不是已知的字段',
        ],
        [
          { service: 'state', action: 'record-event', input: { id: 'x', kind: 'delete' } },
          'input.kind 只能是 copy、insert',
        ],
        [
          { service: 'prompts', action: 'list-mine', input: { id: 'x' } },
          'input.id 不是已知的字段',
        ],
      ]
      for (const [body, message] of cases) {
        assertRejected(await call(url, body), 400, message, calls)
      }
    })
  })

  test('请求体上限：恰好 256 KiB 通过，多 1 字节回 413 且不调服务', async () => {
    await withPanel({ 'state.request-refresh': () => ({ done: true }) }, async ({ url, calls, warnings }) => {
      const base = JSON.stringify({ service: 'state', action: 'request-refresh', input: {} })
      const atLimit = padded(base, MAX_BODY_BYTES)
      const passed = await send(url, { body: atLimit })
      assert.equal(passed.status, 200)
      assert.deepEqual(JSON.parse(passed.text), { ok: true, value: { done: true } })
      assert.equal(calls.length, 1)

      const rejected = await send(url, { body: atLimit + ' ' })
      assert.equal(rejected.status, 413)
      assert.deepEqual(JSON.parse(rejected.text), {
        ok: false,
        error: { name: 'PayloadTooLarge', message: '请求体超过 256 KiB 上限' },
      })
      assert.equal(calls.length, 1, '超限的请求不能调服务')
      assert.deepEqual(warnings, [], '超限是请求问题，不记宿主日志')
    })
  })
})

/* -------------------------------------------------------------------------- */
/* 面板通道：结果与失败                                                        */
/* -------------------------------------------------------------------------- */

describe('面板通道：结果与失败', () => {
  test('业务失败按 200 + { ok: false, error } 返回，错误名、码与具体原因都带上', async () => {
    const failure = new PromptNotFoundError({ id: 'mine-0001', message: '条目不存在' })
    await withPanel({ 'prompts.delete-prompt': () => Promise.reject(failure) }, async (panel) => {
      const response = await call(panel.url, {
        service: 'prompts',
        action: 'delete-prompt',
        input: { id: 'mine-0001' },
      })
      assert.equal(response.status, 200)
      assert.deepEqual(response.payload, {
        ok: false,
        error: {
          name: 'PromptNotFoundError',
          code: 7,
          codeName: 'PROMPT_NOT_FOUND',
          message: failure.message,
          details: { id: 'mine-0001', message: '条目不存在' },
        },
      })
      assert.deepEqual(panel.warnings, [], '业务失败不记宿主日志')
    })
  })

  test('意外错误回 500，只给一句通用说明，并记一条带原因的宿主日志', async () => {
    const boom = new TypeError('磁盘炸了')
    await withPanel({ 'state.record-event': () => Promise.reject(boom) }, async (panel) => {
      const response = await call(panel.url, {
        service: 'state',
        action: 'record-event',
        input: { id: 'x', kind: 'copy' },
      })
      assert.equal(response.status, 500)
      assert.deepEqual(response.payload, {
        ok: false,
        error: { name: 'InternalError', message: '宿主内部错误，请查看宿主日志' },
      })
      assert.ok(!JSON.stringify(response.payload).includes('磁盘炸了'), '内部消息不能漏给浏览器')

      assert.equal(panel.warnings.length, 1)
      assert.ok(panel.warnings[0] instanceof Error)
      assert.equal(panel.warnings[0].message, 'magic-prompt 面板调用失败')
      assert.equal(panel.warnings[0].cause, boom)
    })
  })

  test('没有宿主日志时意外错误照样回 500', async () => {
    await withPanel(
      { 'state.record-event': () => Promise.reject(new RangeError('x')) },
      async ({ url }) => {
        const response = await call(url, { service: 'state', action: 'record-event', input: { id: 'x', kind: 'copy' } })
        assert.equal(response.status, 500)
        assert.equal(response.payload.error.name, 'InternalError')
      },
      { logger: false },
    )
  })
})

/* -------------------------------------------------------------------------- */
/* 面板通道：浏览器中途断开                                                    */
/* -------------------------------------------------------------------------- */

describe('面板通道：浏览器中途断开', () => {
  test('动作执行中断开：取消信号被触发，不写回，通道继续可用', async () => {
    const started = deferred()
    const aborted = deferred()
    let first = true
    await withPanel(
      {
        'state.request-refresh': (_input, options) => {
          if (!first) return { requestedAt: '第二次', refreshedAt: '', lastResult: null }
          first = false
          started.resolve()
          return new Promise((resolve) => {
            options.signal.addEventListener('abort', () => {
              aborted.resolve()
              resolve({ requestedAt: '第一次' })
            })
          })
        },
      },
      async (panel) => {
        const request = open(panel.url, JSON.stringify({ service: 'state', action: 'request-refresh', input: {} }))
        await started.promise
        request.destroy()
        await aborted.promise
        await panel.idle()

        const next = await call(panel.url, { service: 'state', action: 'request-refresh', input: {} })
        assert.equal(next.status, 200)
        assert.deepEqual(next.payload, { ok: true, value: { requestedAt: '第二次', refreshedAt: '', lastResult: null } })
        assert.equal(panel.calls.length, 2)
        assert.equal(panel.calls[0].signal.aborted, true)
        assert.equal(panel.calls[1].signal.aborted, false)
        assert.deepEqual(panel.crashes, [])
      },
    )
  })

  test('请求体没发完就断开：不调服务，通道继续可用', async () => {
    await withPanel({}, async (panel) => {
      const request = open(panel.url)
      request.on('socket', (socket) =>
        socket.once('connect', () => {
          request.write('{"service":"prompts","action":"list-mine"')
          request.destroy()
        }),
      )
      await panel.idle()

      const next = await call(panel.url, { service: 'prompts', action: 'list-mine', input: {} })
      assert.equal(next.status, 200)
      assert.equal(panel.calls.length, 1, '断开的请求没有进到服务')
      assert.deepEqual(panel.crashes, [])
    })
  })
})

/* -------------------------------------------------------------------------- */
/* 真实服务                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * 在临时目录里部署真实服务：HOME 也指到临时目录，~ 展开后落在隔离目录里。
 * 面板通道走 HTTP，四个 Agent 工具直接调用。
 */
async function deployReal(root) {
  const previousHome = process.env.HOME
  process.env.HOME = root
  let deployed
  try {
    deployed = createContext()
    apply(deployed.context, { settingsRoot: join(root, 'config') })
  } finally {
    if (previousHome === undefined) delete process.env.HOME
    else process.env.HOME = previousHome
  }
  const server = await serve(deployed.routes[0].handler)
  const panel = async (service, action, input) =>
    (await call(server.url, { service, action, input })).payload
  const tool = (name) => {
    const found = deployed.tools.find((entry) => entry.name === name)
    assert.ok(found, `没有登记工具 ${name}`)
    return found
  }
  const execute = (name, args = {}) => tool(name).execute(args, { signal: AbortSignal.timeout(10_000) })
  return { server, panel, tool, execute, warnings: deployed.warnings, home: join(root, '.magic-prompt') }
}

describe('真实服务', () => {
  test('面板通道往返：设置、提示词、统计与快捷输入都落在隔离目录里', async () => {
    await withTempDir('entry-panel', async (root) => {
      const { server, panel, warnings, home } = await deployReal(root)
      try {
        const saved = await panel('prompts', 'save-settings', { homeData: '~/.magic-prompt', autoRefresh: true })
        assert.equal(saved.ok, true)
        assert.equal(saved.value.homeData, '~/.magic-prompt')
        assert.equal(saved.value.homeDataResolved, home)

        const settings = await panel('prompts', 'read-settings', {})
        assert.equal(settings.value.autoRefresh, true)
        assert.equal(settings.value.homeDataResolved, home)
        assert.equal(settings.value.problem, '')

        const created = await panel('prompts', 'create-prompt', {
          title: '标题',
          text: '正文 {{name}}',
          tags: ['标签'],
        })
        assert.equal(created.ok, true)
        assert.equal(created.value.total, 1)
        assert.equal(created.value.path, join(home, 'prompts.json'))

        const mine = await panel('prompts', 'list-mine', {})
        assert.equal(mine.value.prompts.length, 1)
        const [row] = mine.value.prompts
        assert.equal(row.title, '标题')
        assert.equal(row.text, '正文 {{name}}')
        assert.deepEqual(row.tags, ['标签'])
        assert.equal(row.copies, 0)
        assert.equal(row.inserts, 0)

        const recorded = await panel('state', 'record-event', { id: row.id, kind: 'copy' })
        assert.equal(recorded.ok, true)
        assert.equal(recorded.value.copies, 1)
        assert.equal(recorded.value.inserts, 0)

        const refresh = await panel('state', 'request-refresh', {})
        assert.equal(refresh.ok, true)
        assert.notEqual(refresh.value.requestedAt, '')

        const again = await panel('prompts', 'list-mine', {})
        assert.equal(again.value.prompts[0].copies, 1)

        const missing = await panel('prompts', 'delete-prompt', { id: 'mine-000000000000' })
        assert.equal(missing.ok, false)
        assert.equal(missing.error.codeName, 'PROMPT_NOT_FOUND')
        assert.equal(missing.error.details.id, 'mine-000000000000')
        assert.equal(typeof missing.error.details.message, 'string')

        const quickBefore = await panel('prompts', 'read-quick', {})
        assert.equal(quickBefore.value.missing, true)
        const quickWritten = await panel('prompts', 'write-quick', { quick: [{ text: ' 继续 ' }] })
        assert.equal(quickWritten.ok, true)
        assert.equal(quickWritten.value.total, 1)
        const quickAfter = await panel('prompts', 'read-quick', {})
        assert.deepEqual(quickAfter.value.quick, [{ text: '继续' }])

        assert.deepEqual(warnings, [])
        assert.deepEqual(server.crashes, [])
      } finally {
        await server.close()
      }
    })
  })

  test('Agent 工具往返：读上下文、读 dynamic、写 dynamic、追加提示词', async () => {
    await withTempDir('entry-agent', async (root) => {
      const { server, panel, execute, home } = await deployReal(root)
      try {
        const saved = await panel('prompts', 'save-settings', { homeData: '~/.magic-prompt', autoRefresh: true })
        assert.equal(saved.ok, true)

        const context = await execute('magic_prompt_read_refresh_context')
        assert.equal(context.autoRefresh, true)
        assert.equal(context.homeData, '~/.magic-prompt')
        assert.equal(context.homeDataResolved, home)
        assert.equal(context.problem, '')
        assert.equal(context.requestedAt, '')
        assert.equal(context.lastResult.present, false)

        const empty = await execute('magic_prompt_read_dynamic')
        assert.deepEqual(empty.prompts, [])
        assert.notEqual(empty.problem, '', 'dynamic.json 还不存在')

        const written = await execute('magic_prompt_write_dynamic', {
          prompts: [{ title: '标题', text: '正文', source: '测试' }],
        })
        assert.equal(written.written, true)
        assert.equal(written.total, 1)
        assert.equal(written.path, join(home, 'dynamic.json'))

        const read = await execute('magic_prompt_read_dynamic')
        assert.equal(read.problem, '')
        assert.equal(read.prompts.length, 1)
        assert.equal(read.prompts[0].title, '标题')
        assert.equal(read.prompts[0].text, '正文')
        assert.equal(read.prompts[0].source, '测试')

        const failed = await execute('magic_prompt_write_dynamic', { ok: false, message: '检索失败' })
        assert.equal(failed.written, false)
        assert.equal(failed.lastResult.ok, false)
        assert.equal(failed.lastResult.message, '检索失败')

        const after = await execute('magic_prompt_read_refresh_context')
        assert.equal(after.lastResult.present, true)
        assert.equal(after.lastResult.ok, false)
        assert.equal(after.lastResult.message, '检索失败')
        assert.notEqual(after.refreshedAt, '')

        const appended = await execute('magic_prompt_append_prompt', {
          title: '追加',
          text: '追加正文',
          tags: ['标签'],
        })
        assert.equal(appended.appended, true)
        assert.equal(appended.total, 1)
        assert.equal(appended.path, join(home, 'prompts.json'))

        const duplicate = await execute('magic_prompt_append_prompt', { title: '追加', text: '追加正文' })
        assert.equal(duplicate.appended, false)
        assert.equal(duplicate.total, 1)
        assert.equal(duplicate.id, appended.id)

        // 只读动作不看模型传来的参数。
        const ignored = await execute('magic_prompt_read_dynamic', { whatever: 1 })
        assert.equal(ignored.prompts.length, 1)

        assert.deepEqual(server.crashes, [])
      } finally {
        await server.close()
      }
    })
  })

  test('入参结构不合规时抛该动作自己声明的输入错误，且不碰服务', async () => {
    await withTempDir('entry-agent-input', async (root) => {
      const { server, execute } = await deployReal(root)
      try {
        await assert.rejects(execute('magic_prompt_write_dynamic', { prompts: 'x' }), (error) => {
          assert.equal(error.name, 'InvalidInputError')
          assert.ok(error.cause instanceof InvalidInputError)
          assert.equal(error.cause.details.message, '入参结构不合规：input.prompts 必须是数组')
          assert.equal(
            error.message,
            '输入不合规，dynamic.json 与 state.json 都保持不变：入参结构不合规：input.prompts 必须是数组',
          )
          return true
        })
        await assert.rejects(
          execute('magic_prompt_append_prompt', { title: '标题', text: '正文', extra: 1 }),
          (error) => {
            assert.equal(error.name, 'PromptInvalidError')
            assert.ok(error.cause instanceof PromptInvalidError)
            assert.equal(
              error.message,
              '提示词未通过校验，prompts.json 保持不变：入参结构不合规：input.extra 不是已知的字段',
            )
            return true
          },
        )
        assert.equal(existsSync(join(root, '.magic-prompt')), false, '没有动作被调用，数据目录不该出现')
        assert.equal(existsSync(join(root, 'config')), false, '没有动作被调用，设置目录不该出现')
        assert.deepEqual(server.crashes, [])
      } finally {
        await server.close()
      }
    })
  })

  test('业务失败给模型的消息带上具体原因，错误名保持原样，文件不动', async () => {
    await withTempDir('entry-agent-failure', async (root) => {
      const { server, panel, execute, home } = await deployReal(root)
      try {
        await panel('prompts', 'save-settings', { homeData: '~/.magic-prompt', autoRefresh: true })
        const before = await execute('magic_prompt_read_dynamic')

        await assert.rejects(
          execute('magic_prompt_write_dynamic', {
            prompts: [{ title: ' ', text: '正文', source: '测试' }],
          }),
          (error) => {
            assert.equal(error.name, 'InvalidInputError')
            assert.ok(
              error.message.startsWith('输入不合规，dynamic.json 与 state.json 都保持不变：'),
              error.message,
            )
            assert.ok(error.message.length > '输入不合规，dynamic.json 与 state.json 都保持不变：'.length)
            return true
          },
        )
        await assert.rejects(execute('magic_prompt_append_prompt', { title: '标\n题', text: '正文' }), (error) => {
          assert.equal(error.name, 'PromptInvalidError')
          assert.ok(error.message.startsWith('提示词未通过校验，prompts.json 保持不变：'), error.message)
          return true
        })

        const after = await execute('magic_prompt_read_dynamic')
        assert.deepEqual(after, before, '失败的写入没有改动 dynamic.json')
        assert.equal(await panel('prompts', 'list-mine', {}).then((value) => value.value.prompts.length), 0)
        assert.equal(home, join(root, '.magic-prompt'))
        assert.deepEqual(server.crashes, [])
      } finally {
        await server.close()
      }
    })
  })
})
