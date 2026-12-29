/**
 * 构建插件的两个运行时文件：
 * - index.js：宿主入口，ESM，源码全部打进去，运行时零依赖；
 * - client.js：浏览器入口，包进 window.__ModuleLoader__.load 的惰性 factory，
 *   react、react-dom、react/jsx-runtime 走宿主的模块表，CSS 以文本内联。
 *
 * 两个产物都提交进仓库：按目录或按 Git 提交安装时不需要先构建。
 *
 * 用法：node scripts/build.mjs [--out <目录>]
 * --out 把两个文件写到指定目录（目录不存在会创建），不改仓库里的产物；测试用它核对提交物是否与源码一致。
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const args = process.argv.slice(2)
let outDir = root
if (args.length > 0) {
  const target = args[0] === '--out' ? args[1] : undefined
  if (args.length !== 2 || !target) {
    console.error('用法：node scripts/build.mjs [--out <目录>]')
    process.exit(1)
  }
  outDir = resolve(target)
}
await mkdir(outDir, { recursive: true })
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const note = `// ${pkg.name} ${pkg.version}：由 scripts/build.mjs 生成，请勿手改。`

/** 宿主模块表里现成的包：浏览器入口只按名字引用，不打进产物。 */
const BROWSER_EXTERNALS = ['react', 'react-dom', 'react/jsx-runtime']

await build({
  entryPoints: [join(root, 'src/host/index.ts')],
  outfile: join(outDir, 'index.js'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  charset: 'utf8',
  legalComments: 'none',
  banner: { js: note },
  logLevel: 'warning',
})

const client = await build({
  entryPoints: [join(root, 'src/client/index.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  external: BROWSER_EXTERNALS,
  loader: { '.css': 'text' },
  charset: 'utf8',
  legalComments: 'none',
  write: false,
  logLevel: 'warning',
})

const wrapped = [
  note,
  `window.__ModuleLoader__.load({ id: ${JSON.stringify(pkg.name)}, factory: (require) => {`,
  'var module = { exports: {} }; var exports = module.exports;',
  client.outputFiles[0].text.trimEnd(),
  'return module.exports; } });',
  '',
].join('\n')
await writeFile(join(outDir, 'client.js'), wrapped)

for (const name of ['index.js', 'client.js']) {
  const { size } = await stat(join(outDir, name))
  console.log(`${name} ${size} 字节`)
}
