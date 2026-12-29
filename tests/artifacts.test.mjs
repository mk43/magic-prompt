/**
 * 仓库里提交的产物与元数据：两个运行时文件、包清单、locale、图标和市场索引。
 *
 * 源码层的合同由各自的测试覆盖；这里只检查「别人拿到仓库或按提交安装时拿到的东西」：
 * 两个运行时文件就是当前源码的构建结果、装进假宿主后能登记与往返、清单与文件对得上。
 * 真实宿主里的加载不在这里验证。
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile, readdir } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { runInNewContext } from 'node:vm'
import { describe, test } from 'node:test'
import { PANEL_INPUT_SCHEMAS } from '../src/host/panel-schemas.ts'
import { withTempDir } from './support/temp.mjs'

const run = promisify(execFile)
const root = dirname(dirname(fileURLToPath(import.meta.url)))
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const ROUTE = '/magic-prompt/call'
const REPOSITORY_URL = 'https://github.com/mk43/magic-prompt'
const AGENT_TOOLS = [
  'magic_prompt_append_prompt',
  'magic_prompt_read_dynamic',
  'magic_prompt_read_refresh_context',
  'magic_prompt_write_dynamic',
]

/**
 * 把 files 或 exports 里带 * 的条目展开成仓库里的相对路径；不带 * 的原样返回。
 * @param entry - 包清单里的路径条目。
 * @returns 展开后的相对路径，至少一项。
 */
async function expand(entry) {
  if (!entry.includes('*')) return [entry]
  const [prefix, suffix] = entry.split('*')
  const slash = prefix.lastIndexOf('/')
  const directory = slash === -1 ? '.' : prefix.slice(0, slash)
  const leading = prefix.slice(slash + 1)
  const names = await readdir(join(root, directory))
  const matched = names
    .filter((name) => name.startsWith(leading) && name.endsWith(suffix))
    .map((name) => `${prefix}${name}`)
  assert.ok(matched.length > 0, `${entry} 没有匹配到任何文件`)
  return matched
}

/* -------------------------------------------------------------------------- */
/* 运行时产物                                                                  */
/* -------------------------------------------------------------------------- */

describe('运行时产物', () => {
  test('仓库里的 index.js 与 client.js 就是当前源码的构建结果', async () => {
    await withTempDir('artifacts-build', async (out) => {
      await run(process.execPath, [join(root, 'scripts/build.mjs'), '--out', out])
      for (const name of ['index.js', 'client.js']) {
        const fresh = await readFile(join(out, name))
        const committed = await readFile(join(root, name))
        assert.ok(fresh.equals(committed), `${name} 与源码不一致：先跑 npm run build`)
      }
    })
  })

  test('index.js 只 import Node 内置模块，client.js 只向宿主要 React 三件套', async () => {
    const host = await readFile(join(root, 'index.js'), 'utf8')
    const client = await readFile(join(root, 'client.js'), 'utf8')
    const imports = [...host.matchAll(/^import\s+(?:[^'"]*?from\s*)?["']([^"']+)["']/gm)].map(([, name]) => name)
    assert.ok(imports.length > 0, 'index.js 里没有 import 语句')
    for (const name of imports) assert.ok(name.startsWith('node:'), `index.js 引入了 ${name}`)
    const requests = [...client.matchAll(/require\("([^"]+)"\)/g)].map(([, name]) => name)
    assert.deepEqual([...new Set(requests)].sort(), ['react', 'react-dom', 'react/jsx-runtime'])
    for (const [name, text] of [['index.js', host], ['client.js', client]]) {
      assert.doesNotMatch(text, /@deepseek-ai\//, `${name} 里出现了 DSH 包名`)
      assert.doesNotMatch(text, /\/Users\/|\/home\//, `${name} 里有本机绝对路径`)
    }
  })

  test('index.js 装进假宿主：登记面板路由与四个 Agent 工具，通道往返落在隔离目录', async () => {
    const host = await import(pathToFileURL(join(root, 'index.js')).href)
    assert.deepEqual(host.inject, ['webServer', 'tools'])

    await withTempDir('artifacts-host', async (directory) => {
      const routes = []
      const tools = []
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
        effect: (execute) => execute(),
        logger: {
          warn(error) {
            warnings.push(error)
          },
        },
      }
      const previousHome = process.env.HOME
      process.env.HOME = directory
      try {
        host.apply(context, { settingsRoot: join(directory, 'config') })
      } finally {
        if (previousHome === undefined) delete process.env.HOME
        else process.env.HOME = previousHome
      }

      assert.deepEqual(
        routes.map((route) => [route.kind, route.path]),
        [['exact', ROUTE]],
      )
      assert.deepEqual(tools.map((tool) => tool.name).sort(), AGENT_TOOLS)
      for (const tool of tools) {
        assert.ok(tool.description.length > 0, `${tool.name} 没有描述`)
        assert.equal(typeof tool.execute, 'function')
        assert.equal(typeof tool.output.render, 'function')
      }

      const server = createServer((request, response) => {
        routes[0].handler(request, response).catch(() => response.destroy())
      })
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
      try {
        const { port } = server.address()
        const response = await fetch(`http://127.0.0.1:${port}${ROUTE}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ service: 'prompts', action: 'read-settings' }),
        })
        assert.equal(response.status, 200)
        const payload = await response.json()
        assert.equal(payload.ok, true)
        assert.equal(payload.value.homeData, '~/.magic-prompt')
        assert.equal(payload.value.homeDataResolved, join(directory, '.magic-prompt'))
        assert.equal(payload.value.autoRefresh, false)
      } finally {
        await new Promise((resolve) => server.close(resolve))
      }

      const readDynamic = tools.find((tool) => tool.name === 'magic_prompt_read_dynamic')
      const dynamic = await readDynamic.execute({}, { signal: AbortSignal.timeout(10_000) })
      assert.deepEqual(dynamic.prompts, [])
      assert.deepEqual(warnings, [])
      assert.deepEqual(await readdir(directory), [], '只读动作没有在隔离目录里留下文件')
    })
  })

  test('client.js 在假模块加载器里登记 magic 入口，样式带快捷行间距，工具表与宿主入参表一致', async () => {
    const source = await readFile(join(root, 'client.js'), 'utf8')
    const nodeRequire = createRequire(import.meta.url)
    const modules = {
      react: nodeRequire('react'),
      'react-dom': nodeRequire('react-dom'),
      'react/jsx-runtime': nodeRequire('react/jsx-runtime'),
    }
    const loaded = []
    const head = {
      children: [],
      append(node) {
        this.children.push(node)
      },
    }
    const sandbox = {
      window: {
        __ModuleLoader__: {
          load(entry) {
            loaded.push(entry)
          },
        },
      },
      document: {
        head,
        createElement: (tag) => ({
          tag,
          textContent: '',
          remove() {
            head.children = head.children.filter((node) => node !== this)
          },
        }),
      },
    }
    runInNewContext(source, sandbox, { filename: 'client.js' })

    assert.equal(loaded.length, 1)
    assert.equal(loaded[0].id, pkg.name)
    const plugin = loaded[0].factory((name) => {
      assert.ok(name in modules, `client.js 向宿主要了 ${name}`)
      return modules[name]
    })
    assert.deepEqual(Object.keys(plugin).sort(), ['apply', 'inject'])
    assert.deepEqual([...plugin.inject], ['slots'])

    const injected = []
    const registered = []
    plugin.apply({
      slots: {
        inject(key, callback) {
          injected.push({ key, callback })
          return () => {}
        },
        register(options, component) {
          registered.push({ options, component })
          return () => {}
        },
      },
      effect: (execute) => execute(),
    })
    assert.equal(injected.length, 1)
    assert.equal(injected[0].key, 'conversation.input.left')
    assert.equal(typeof injected[0].callback(), 'function')
    assert.deepEqual(
      { ...registered[0].options },
      { name: 'conversation.input.left', id: 'magic-prompt-trigger', label: 'magic', order: 30 },
    )

    const [style] = head.children
    assert.equal(style.tag, 'style')
    assert.match(style.textContent, /\.mpc-q\s*\{[^}]*gap:\s*8px/, '快捷条目文字与发送按钮之间没有间距')

    const { tools } = registered[0].component({}).props
    assert.deepEqual(Object.keys(tools).sort(), Object.keys(PANEL_INPUT_SCHEMAS).sort())
    for (const [service, actions] of Object.entries(PANEL_INPUT_SCHEMAS)) {
      assert.deepEqual(Object.keys(tools[service]).sort(), Object.keys(actions).sort(), service)
      for (const action of Object.keys(actions)) {
        assert.equal(typeof tools[service][action], 'function', `${service}.${action}`)
      }
    }
  })
})

/* -------------------------------------------------------------------------- */
/* 包清单                                                                      */
/* -------------------------------------------------------------------------- */

describe('包清单', () => {
  test('files 与 exports 指向的文件都在仓库里，并且都在包里', async () => {
    const packed = new Set()
    for (const entry of pkg.files) {
      for (const file of await expand(entry)) {
        assert.ok(existsSync(join(root, file)), `files 里的 ${file} 不存在`)
        packed.add(file.replace(/^\.\//, ''))
      }
    }
    assert.equal(pkg.main, pkg.exports['.'])
    for (const [subpath, target] of Object.entries(pkg.exports)) {
      for (const file of await expand(target)) {
        assert.ok(existsSync(join(root, file)), `${subpath} 指向的 ${file} 不存在`)
        assert.ok(packed.has(file.replace(/^\.\//, '')), `${subpath} 指向的 ${file} 不在 files 里`)
      }
    }
    assert.ok(packed.has('README.md'))
  })

  test('dsh 声明：宿主补丁、浏览器入口、版本范围、运行时零依赖', async () => {
    assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
    const patch = await readFile(join(root, 'cordis.patch.yml'), 'utf8')
    assert.match(patch, /^\s*- id: magic-prompt$/m)
    assert.match(patch, /name: 'magic-prompt'/)

    assert.equal(pkg.dsh.client.platform, 'web')
    assert.equal(typeof pkg.dsh.client.immediately, 'boolean')
    assert.ok(Array.isArray(pkg.dsh.client.inject))
    assert.ok(pkg.exports['./client'], '缺少 ./client 导出')

    assert.match(pkg.engines.dsh, /^\^\d+\.\d+\.\d+/)
    assert.equal(pkg.dependencies, undefined, '运行时不应有依赖')
    assert.equal(pkg.peerDependencies, undefined, '插件不导入宿主包，不声明 peer 依赖')
    assert.equal(pkg.license, 'MIT')
    assert.ok(existsSync(join(root, 'LICENSE')))
  })

  test('locale 的 meta.title 与 meta.description 齐备，英文文案里没有汉字', async () => {
    for (const [locale, cjk] of [['en', false], ['zh', true]]) {
      const meta = JSON.parse(await readFile(join(root, 'locale', `${locale}.json`), 'utf8')).meta
      assert.equal(typeof meta.title, 'string', locale)
      assert.ok(meta.title.length > 0, locale)
      assert.equal(typeof meta.description, 'string', locale)
      assert.ok(meta.description.length > 0, locale)
      assert.equal(/[\u4e00-\u9fff]/u.test(meta.description), cjk, `${locale} 描述的语言不对`)
    }
  })

  test('图标是自包含的 SVG，不超过 256 KiB', async () => {
    const icon = await readFile(join(root, 'icon.svg'))
    assert.ok(icon.byteLength <= 256 * 1024)
    const text = icon.toString('utf8')
    assert.match(text, /^<svg\b/)
    assert.match(text, /viewBox=/)
    assert.doesNotMatch(text, /https?:\/\/(?!www\.w3\.org\/2000\/svg)/, '图标不应引用外部资源')
  })
})

/* -------------------------------------------------------------------------- */
/* 市场索引                                                                    */
/* -------------------------------------------------------------------------- */

const indexPath = join(root, 'index.json')

describe('市场索引', () => {
  test('index.json 与包一致，版本项指向含全部运行时文件的提交', async (t) => {
    if (!existsSync(indexPath)) {
      t.skip('仓库里还没有 index.json（首次发布前）')
      return
    }
    const index = JSON.parse(await readFile(indexPath, 'utf8'))
    assert.equal(index.format, 1)
    assert.equal(typeof index.title.en, 'string')

    const entry = index.plugins.find((plugin) => plugin.name === pkg.name)
    assert.ok(entry, `index.json 里没有 ${pkg.name}`)
    for (const locale of ['en', 'zh']) {
      const meta = JSON.parse(await readFile(join(root, 'locale', `${locale}.json`), 'utf8')).meta
      assert.equal(entry.title[locale], meta.title)
      assert.equal(entry.description[locale], meta.description)
    }
    const icon = await readFile(join(root, 'icon.svg'))
    assert.equal(entry.icon, `data:image/svg+xml;base64,${icon.toString('base64')}`)
    assert.equal(entry.repository.url, REPOSITORY_URL)

    const version = entry.versions.find((candidate) => candidate.version === pkg.version)
    assert.ok(version, `index.json 里没有 ${pkg.version}`)
    assert.equal(version.engines.dsh, pkg.engines.dsh)
    assert.ok(Number.isInteger(version.publishTimestamp) && version.publishTimestamp > 0)
    assert.equal(version.source.type, 'git')
    assert.equal(version.source.url, REPOSITORY_URL)
    assert.match(version.source.commit, /^[0-9a-f]{40}$/)

    const commit = version.source.commit
    for (const file of ['package.json', 'index.js', 'client.js', 'cordis.patch.yml', 'icon.svg', 'locale/en.json', 'locale/zh.json']) {
      await run('git', ['cat-file', '-e', `${commit}:${file}`], { cwd: root })
    }
    const pinned = JSON.parse((await run('git', ['show', `${commit}:package.json`], { cwd: root })).stdout)
    assert.equal(pinned.name, pkg.name)
    assert.equal(pinned.version, version.version)
  })

  test('宿主自带的索引校验器接受 index.json', async (t) => {
    const executable = process.env.DSH_NODE_EXECUTABLE
    const installDir = process.env.DSH_INSTALL_DIR
    if (!existsSync(indexPath) || !executable || !installDir) {
      t.skip('不在 DSH 宿主会话里，或仓库里还没有 index.json')
      return
    }
    const script = [
      "const { readFile } = await import('node:fs/promises')",
      "const { createRequire } = await import('node:module')",
      "const { pathToFileURL } = await import('node:url')",
      // 从宿主自己的包出发解析校验器，兼容平铺和嵌套两种 node_modules 布局
      "const validator = createRequire(process.env.MP_HOST_PACKAGE).resolve('@deepseek-ai/dsh-plugin-market-index')",
      "const { parseMarketIndex } = await import(pathToFileURL(validator).href)",
      'const index = parseMarketIndex(JSON.parse(await readFile(process.env.MP_INDEX, "utf8")), process.env.MP_INDEX_URL)',
      'const plugin = index.plugins.find((entry) => entry.name === process.env.MP_NAME)',
      'const version = plugin?.versions.find((entry) => entry.version === process.env.MP_VERSION)',
      'process.stdout.write(JSON.stringify({ ok: Boolean(version), title: index.title }))',
    ].join(';\n')
    const { stdout } = await run(executable, ['--input-type=module', '-e', script], {
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        MP_HOST_PACKAGE: join(installDir, 'package.json'),
        MP_INDEX: indexPath,
        MP_INDEX_URL: `git+${REPOSITORY_URL}`,
        MP_NAME: pkg.name,
        MP_VERSION: pkg.version,
      },
    })
    assert.deepEqual(JSON.parse(stdout), { ok: true, title: { en: 'mk43 plugins', zh: 'mk43 插件' } })
  })
})
