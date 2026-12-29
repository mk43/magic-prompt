/**
 * 浏览器入口（src/client/api.ts 与 src/client/index.ts）。
 *
 * api.ts 用假 fetch 精确造出每一种返回；index.ts 用假宿主上下文断言登记了什么、
 * 清理时撤掉什么，以及槽位组件把什么交给了 Trigger。样式在转写后是空模块，
 * 这里只断言样式节点挂上与移除；真实样式文本由产物冒烟测试检查。
 */
import assert from 'node:assert/strict'
import { after, describe, test } from 'node:test'
import { cleanupUi, loadUi } from './support/ui.mjs'

const { createPanelTools, PanelCallError } = await loadUi('api.ts')
const { apply, inject } = await loadUi('index.ts')
const { default: Trigger } = await loadUi('trigger.tsx')

/** 面板工具表里的全部动作；宿主入口的入参表必须与这一份一致（产物冒烟测试会核对）。 */
const ACTIONS = [
  ['prompts', 'read-settings'],
  ['prompts', 'save-settings'],
  ['prompts', 'list-mine'],
  ['prompts', 'create-prompt'],
  ['prompts', 'update-prompt'],
  ['prompts', 'delete-prompt'],
  ['prompts', 'list-public'],
  ['prompts', 'load-default-shared'],
  ['prompts', 'read-quick'],
  ['prompts', 'write-quick'],
  ['state', 'record-event'],
  ['state', 'request-refresh'],
]

const originalFetch = globalThis.fetch

after(async () => {
  globalThis.fetch = originalFetch
  delete globalThis.document
  await cleanupUi()
})

/* -------------------------------------------------------------------------- */
/* 夹具                                                                        */
/* -------------------------------------------------------------------------- */

/** 假 fetch：记下每次调用，按调用序号返回响应。只有 text()，证明源码不依赖 json()。 */
function fakeFetch(responder = () => jsonResponse({ ok: true, value: null })) {
  const calls = []
  const fetchImpl = async (input, init) => {
    calls.push({ input, init })
    return responder(input, init, calls.length)
  }
  return { fetchImpl, calls }
}

function jsonResponse(payload, { status = 200, ok = status >= 200 && status < 300 } = {}) {
  return {
    ok,
    status,
    text: async () => (typeof payload === 'string' ? payload : JSON.stringify(payload)),
  }
}

async function withGlobalFetch(fetchImpl, run) {
  globalThis.fetch = fetchImpl
  try {
    await run()
  } finally {
    globalThis.fetch = originalFetch
  }
}

/** 假宿主上下文：记下注入的槽位、登记的组件与 effect，登记本身不做任何事。 */
function createContext() {
  const injected = []
  const registered = []
  const effects = []
  const ctx = {
    slots: {
      inject(key, callback) {
        const entry = { key, callback, released: false }
        injected.push(entry)
        return () => {
          entry.released = true
        }
      },
      register(options, component) {
        const entry = { options, component, released: false }
        registered.push(entry)
        return () => {
          entry.released = true
        }
      },
    },
    effect(execute, label) {
      const release = execute()
      effects.push({ label, release })
      return release
    },
  }
  return { ctx, injected, registered, effects }
}

/** 假 document：只有入口用到的 createElement 与 head.append。 */
function installDocument() {
  const head = {
    children: [],
    append(node) {
      this.children.push(node)
    },
  }
  globalThis.document = {
    head,
    createElement(tag) {
      return {
        tag,
        textContent: '',
        removed: false,
        remove() {
          this.removed = true
          const index = head.children.indexOf(this)
          if (index >= 0) head.children.splice(index, 1)
        },
      }
    },
  }
  return globalThis.document
}

/** 断言抛出的正是面板通道错误，并核对消息与具体原因。 */
async function assertCallError(promise, message, details) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof Error)
    assert.ok(error instanceof PanelCallError)
    assert.equal(error.name, 'PanelCallError')
    assert.equal(error.message, message)
    assert.deepEqual(error.details, details)
    return true
  })
}

/* -------------------------------------------------------------------------- */
/* api.ts                                                                      */
/* -------------------------------------------------------------------------- */

describe('api.ts：请求', () => {
  test('默认走全局 fetch 发 POST /magic-prompt/call，请求体是 { service, action, input }', async () => {
    const { fetchImpl, calls } = fakeFetch()
    await withGlobalFetch(fetchImpl, async () => {
      const tools = createPanelTools()
      await tools.prompts['read-settings']({ probe: 1 })
    })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].input, '/magic-prompt/call')
    assert.equal(calls[0].init.method, 'POST')
    assert.equal(calls[0].init.credentials, 'same-origin')
    assert.deepEqual(calls[0].init.headers, { 'content-type': 'application/json' })
    assert.deepEqual(JSON.parse(calls[0].init.body), {
      service: 'prompts',
      action: 'read-settings',
      input: { probe: 1 },
    })
    assert.equal(calls[0].init.signal, undefined, '没给取消信号时不带 signal')
  })

  test('十二个动作各自发到对应的 service 与 action', async () => {
    const { fetchImpl, calls } = fakeFetch()
    const tools = createPanelTools({ fetchImpl })
    for (const [service, action] of ACTIONS) {
      await tools[service][action]({ marker: action })
    }
    assert.deepEqual(Object.keys(tools.prompts).sort(), ACTIONS.filter(([s]) => s === 'prompts').map(([, a]) => a).sort())
    assert.deepEqual(Object.keys(tools.state).sort(), ['record-event', 'request-refresh'])
    assert.deepEqual(
      calls.map(({ init }) => JSON.parse(init.body)),
      ACTIONS.map(([service, action]) => ({ service, action, input: { marker: action } })),
    )
  })

  test('可以换通道地址与 fetch 实现；此时不碰全局 fetch', async () => {
    const { fetchImpl, calls } = fakeFetch()
    let globalCalls = 0
    await withGlobalFetch(async () => {
      globalCalls += 1
      return jsonResponse({ ok: true, value: null })
    }, async () => {
      const tools = createPanelTools({ url: 'http://127.0.0.1:9/elsewhere', fetchImpl })
      await tools.state['request-refresh']({})
    })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].input, 'http://127.0.0.1:9/elsewhere')
    assert.equal(globalCalls, 0)
  })

  test('取消信号原样交给 fetch；fetch 因取消而失败时原样抛出', async () => {
    const controller = new AbortController()
    const { fetchImpl, calls } = fakeFetch(() => {
      const error = new Error('aborted')
      error.name = 'AbortError'
      throw error
    })
    const tools = createPanelTools({ fetchImpl })
    await assert.rejects(tools.prompts['list-mine']({}, { signal: controller.signal }), { name: 'AbortError' })
    assert.equal(calls[0].init.signal, controller.signal)
  })
})

describe('api.ts：返回与失败', () => {
  test('成功时把 value 原样交给调用方', async () => {
    const value = { prompts: [{ id: 'mine-1', title: '标题' }], problem: '' }
    const { fetchImpl } = fakeFetch(() => jsonResponse({ ok: true, value }))
    const tools = createPanelTools({ fetchImpl })
    assert.deepEqual(await tools.prompts['list-mine']({}), value)
  })

  test('业务失败抛 PanelCallError：消息取 error.message，details 只留具体原因', async () => {
    const { fetchImpl } = fakeFetch(() =>
      jsonResponse({
        ok: false,
        error: {
          name: 'PromptNotFoundError',
          code: 7,
          codeName: 'PROMPT_NOT_FOUND',
          message: '提示词不存在',
          details: { id: 'mine-1', message: '条目不存在' },
        },
      }),
    )
    const tools = createPanelTools({ fetchImpl })
    await assertCallError(tools.prompts['delete-prompt']({ id: 'mine-1' }), '提示词不存在', {
      message: '条目不存在',
    })
  })

  test('请求被拒（400/403/413）时按信封里的消息报错', async () => {
    const cases = [
      [400, 'input.homeData 必填'],
      [403, '拒绝跨源请求'],
      [413, '请求体超过 256 KiB 上限'],
    ]
    for (const [status, message] of cases) {
      const { fetchImpl } = fakeFetch(() => jsonResponse({ ok: false, error: { name: 'X', message } }, { status }))
      const tools = createPanelTools({ fetchImpl })
      await assertCallError(tools.prompts['save-settings']({}), message, undefined)
    }
  })

  test('具体原因不是字符串时不带 details，消息照常', async () => {
    const { fetchImpl } = fakeFetch(() =>
      jsonResponse({ ok: false, error: { name: 'X', message: '写不进去', details: { message: 7 } } }),
    )
    const tools = createPanelTools({ fetchImpl })
    await assertCallError(tools.prompts['write-quick']({ quick: [] }), '写不进去', undefined)
  })

  test('没有可用消息时只报状态码', async () => {
    const cases = [
      jsonResponse({ ok: false, error: { name: 'X', message: '' } }),
      jsonResponse({ ok: false, error: { name: 'X' } }),
      jsonResponse({ ok: false }),
      jsonResponse({ ok: true, value: 1 }, { status: 500 }),
    ]
    for (const response of cases) {
      const { fetchImpl } = fakeFetch(() => response)
      const tools = createPanelTools({ fetchImpl })
      await assertCallError(tools.state['request-refresh']({}), `面板通道返回 HTTP ${response.status}`, undefined)
    }
  })

  test('响应不是带 ok 的 JSON 对象时报「无法识别的响应」', async () => {
    for (const payload of ['<html>502</html>', '', 'null', '[]', '"x"', '{"value":1}']) {
      const { fetchImpl } = fakeFetch(() => jsonResponse(payload, { status: 502 }))
      const tools = createPanelTools({ fetchImpl })
      await assertCallError(
        tools.prompts['read-quick']({}),
        '面板通道返回了无法识别的响应（HTTP 502）',
        undefined,
      )
    }
  })
})

/* -------------------------------------------------------------------------- */
/* index.ts                                                                    */
/* -------------------------------------------------------------------------- */

describe('index.ts', () => {
  test('inject 声明浏览器宿主必须提供 slots', () => {
    assert.deepEqual(inject, ['slots'])
  })

  test('apply 往输入框左侧槽位登记 magic 入口，并挂上样式', () => {
    installDocument()
    const { ctx, injected, registered, effects } = createContext()
    apply(ctx)

    assert.equal(injected.length, 1)
    assert.equal(injected[0].key, 'conversation.input.left')
    assert.equal(registered.length, 0, '登记要等槽位回调被调用')

    const release = injected[0].callback()
    assert.equal(typeof release, 'function')
    assert.equal(registered.length, 1)
    assert.deepEqual(registered[0].options, {
      name: 'conversation.input.left',
      id: 'magic-prompt-trigger',
      label: 'magic',
      order: 30,
    })
    assert.equal(typeof registered[0].component, 'function')
    assert.equal(registered[0].component.name, 'Slot')

    assert.deepEqual(
      effects.map((entry) => entry.label),
      ['magic-prompt trigger slot', 'magic-prompt styles'],
    )
    const style = globalThis.document.head.children
    assert.equal(style.length, 1)
    assert.equal(style[0].tag, 'style')
    assert.equal(typeof style[0].textContent, 'string')
  })

  test('清理时移除样式，槽位与登记的清理函数都能调用', () => {
    const document = installDocument()
    const { ctx, injected, registered, effects } = createContext()
    apply(ctx)
    const releaseRegistration = injected[0].callback()

    const [style] = document.head.children
    for (const entry of effects) {
      assert.equal(typeof entry.release, 'function', entry.label)
      entry.release()
    }
    assert.equal(style.removed, true)
    assert.equal(document.head.children.length, 0)
    assert.equal(injected[0].released, true, 'effect 的清理撤掉的是注入本身')
    assert.equal(registered[0].released, false, '登记的清理函数交给宿主，由宿主调用')
    releaseRegistration()
    assert.equal(registered[0].released, true)
  })

  test('槽位组件把宿主属性原样转给 Trigger，并多带一张工具表', () => {
    installDocument()
    const { ctx, injected, registered } = createContext()
    apply(ctx)
    injected[0].callback()
    const Slot = registered[0].component

    const inputActions = { submit: () => true }
    const first = Slot({ inputActions, sessionId: 'session-1' })
    assert.equal(first.type, Trigger)
    assert.deepEqual(Object.keys(first.props).sort(), ['inputActions', 'sessionId', 'tools'])
    assert.equal(first.props.inputActions, inputActions)
    assert.equal(first.props.sessionId, 'session-1')

    const second = Slot({})
    assert.equal(second.type, Trigger)
    assert.deepEqual(Object.keys(second.props), ['tools'], '宿主没给的属性不补成 undefined')
    assert.equal(second.props.tools, first.props.tools, '工具表建一次，所有渲染共用')
    for (const [service, action] of ACTIONS) {
      assert.equal(typeof second.props.tools[service][action], 'function', `${service}.${action}`)
    }
  })

  test('入口建出的工具表走默认通道地址与全局 fetch', async () => {
    installDocument()
    const { ctx, injected, registered } = createContext()
    apply(ctx)
    injected[0].callback()

    const { fetchImpl, calls } = fakeFetch(() => jsonResponse({ ok: true, value: { quick: [] } }))
    await withGlobalFetch(fetchImpl, async () => {
      const element = registered[0].component({})
      const value = await element.props.tools.prompts['read-quick']({})
      assert.deepEqual(value, { quick: [] })
    })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].input, '/magic-prompt/call')
    assert.deepEqual(JSON.parse(calls[0].init.body), {
      service: 'prompts',
      action: 'read-quick',
      input: {},
    })
  })
})
