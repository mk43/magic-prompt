import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

/** 插件根目录；测试只读这里的源码，不改写、不直接 import .tsx。 */
export const pluginRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

const modules = new Map()

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 逐文件转写：相对导入的 .ts/.tsx 改成同目录的 .mjs，.css 改成空模块，其余交给 node_modules。 */
async function transpileInto(outputRoot, sourcePath) {
  const outputPath = join(outputRoot, relative(pluginRoot, sourcePath).replace(/\.tsx?$/, '.mjs'))
  if (modules.has(sourcePath)) return outputPath
  modules.set(sourcePath, outputPath)

  const source = await readFile(sourcePath, 'utf8')
  const result = ts.transpileModule(source, {
    fileName: sourcePath,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
      isolatedModules: true,
      skipLibCheck: true,
    },
  })
  if (result.diagnostics && result.diagnostics.length > 0) {
    const text = ts.flattenDiagnosticMessageText(result.diagnostics[0].messageText, '\n')
    throw new Error(`转写失败 ${sourcePath}: ${text}`)
  }

  const file = ts.createSourceFile(
    sourcePath,
    source,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TSX,
  )
  let output = result.outputText
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue
    const specifier = statement.moduleSpecifier
    if (!specifier || !ts.isStringLiteral(specifier)) continue
    const clause = ts.isImportDeclaration(statement) ? statement.importClause : statement
    if (clause && clause.isTypeOnly) continue
    const value = specifier.text
    if (!value.startsWith('.')) continue

    const target = resolve(dirname(sourcePath), value)
    const inside = target === pluginRoot || target.startsWith(pluginRoot + sep)
    if (!inside) throw new Error(`拒绝转写插件目录之外的模块：${value}`)
    let replacement
    if (value.endsWith('.css')) {
      replacement = `${value}.mjs`
      const stub = join(outputRoot, relative(pluginRoot, target) + '.mjs')
      await mkdir(dirname(stub), { recursive: true })
      await writeFile(stub, '// 样式在测试里只做文本检查，不参与渲染。\nexport default ""\n')
    } else if (/\.tsx?$/.test(value) && !value.endsWith('.d.ts')) {
      replacement = value.replace(/\.tsx?$/, '.mjs')
      await transpileInto(outputRoot, target)
    } else {
      throw new Error(`不支持的相对导入：${value}`)
    }
    output = output.replace(
      new RegExp(`(["'])${escapeRegExp(value)}\\1`, 'g'),
      `$1${replacement}$1`,
    )
  }

  await mkdir(dirname(outputPath), { recursive: true })
  await writeFile(outputPath, output)
  return outputPath
}

/**
 * 加载 src/client 下的模块：先转写到系统临时目录（node_modules 软链回插件的依赖），
 * 再动态 import。同一个测试进程里每个模块只加载一次。
 */
export async function loadUi(entry) {
  if (!loadUi.outputRoot) {
    loadUi.outputRoot = await mkdtemp(join(tmpdir(), 'magic-prompt-ui-'))
    await symlink(join(pluginRoot, 'node_modules'), join(loadUi.outputRoot, 'node_modules'), 'dir')
  }
  const outputPath = await transpileInto(loadUi.outputRoot, join(pluginRoot, 'src', 'client', entry))
  return import(pathToFileURL(outputPath).href)
}

export async function cleanupUi() {
  const root = loadUi.outputRoot
  loadUi.outputRoot = undefined
  modules.clear()
  if (root) await rm(root, { recursive: true, force: true })
}

/** 让出事件循环，等异步 effect 链走完。 */
export async function settle(ticks = 6) {
  for (let index = 0; index < ticks; index += 1) {
    await new Promise((done) => setTimeout(done, 0))
  }
}

export function deferred() {
  let resolve
  let reject
  const promise = new Promise((onResolve, onReject) => {
    resolve = onResolve
    reject = onReject
  })
  return { promise, resolve, reject }
}

export function abortError() {
  const error = new Error('aborted')
  error.name = 'AbortError'
  return error
}
