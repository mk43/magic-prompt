/**
 * 生成市场索引 index.json：DSH 的「自定义插件索引」读 Git 仓库默认分支根目录的这份文件。
 *
 * 插件条目从 package.json、locale/*.json 和 icon.svg 取；版本项钉住一个包提交，
 * 所以必须先提交包，再用那个提交的 SHA 生成索引并提交索引。
 * 已有索引里的其他插件和旧版本原样保留。
 *
 * 用法：node scripts/market-index.mjs --commit <40 位提交 SHA> [--timestamp <Unix 秒>]
 * --timestamp 发布时间的 Unix 秒，默认取当前时间；同一版本已存在时沿用原来的时间。
 */
import { execFile } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const root = dirname(dirname(fileURLToPath(import.meta.url)))
const INDEX_FILE = join(root, 'index.json')
const LOCALES = ['en', 'zh']
const DEFAULT_TITLE = { en: 'mk43 plugins', zh: 'mk43 插件' }
/** 索引内联图标解码后的上限，与 DSH 的索引校验器一致。 */
const MAX_ICON_BYTES = 32 * 1024
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/

/**
 * 解析命令行。
 * @param argv - 不含 node 与脚本名的参数。
 * @returns 提交 SHA 与可选的时间戳。
 */
function parseArgs(argv) {
  let commit
  let timestamp
  for (let position = 0; position < argv.length; position += 2) {
    const [flag, value] = [argv[position], argv[position + 1]]
    if (flag === '--commit' && value !== undefined) commit = value
    else if (flag === '--timestamp' && value !== undefined) timestamp = Number(value)
    else {
      console.error('用法：node scripts/market-index.mjs --commit <40 位提交 SHA> [--timestamp <Unix 秒>]')
      process.exit(1)
    }
  }
  if (!/^[0-9a-f]{40}$/.test(commit ?? '')) {
    console.error(`--commit 必须是 40 位小写十六进制提交 SHA，收到：${commit ?? '（缺少）'}`)
    process.exit(1)
  }
  if (timestamp !== undefined && !(Number.isInteger(timestamp) && timestamp >= 0 && timestamp < 1e11)) {
    console.error(`--timestamp 必须是 [0, 10^11) 内的整数，收到：${String(timestamp)}`)
    process.exit(1)
  }
  return { commit, timestamp }
}

/**
 * 比较两个版本的前后（按 SemVer 优先级）。
 * @param left - 版本号。
 * @param right - 版本号。
 * @returns left 更新时为正，更旧时为负，相同时为 0。
 */
function compareVersions(left, right) {
  const a = SEMVER.exec(left)
  const b = SEMVER.exec(right)
  if (!a || !b) throw new Error(`版本号不是精确 SemVer：${!a ? left : right}`)
  for (let part = 1; part <= 3; part += 1) {
    const difference = Number(a[part]) - Number(b[part])
    if (difference !== 0) return difference
  }
  if (a[4] === undefined && b[4] === undefined) return 0
  if (a[4] === undefined) return 1
  if (b[4] === undefined) return -1
  const identifiersA = a[4].split('.')
  const identifiersB = b[4].split('.')
  for (let position = 0; position < Math.max(identifiersA.length, identifiersB.length); position += 1) {
    const first = identifiersA[position]
    const second = identifiersB[position]
    if (first === undefined) return -1
    if (second === undefined) return 1
    const numericFirst = /^\d+$/.test(first)
    const numericSecond = /^\d+$/.test(second)
    if (numericFirst && numericSecond) {
      const difference = Number(first) - Number(second)
      if (difference !== 0) return difference
    } else if (numericFirst !== numericSecond) {
      return numericFirst ? -1 : 1
    } else if (first !== second) {
      return first < second ? -1 : 1
    }
  }
  return 0
}

const { commit, timestamp } = parseArgs(process.argv.slice(2))
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
if (!SEMVER.test(pkg.version)) throw new Error(`package.json 的 version 不是精确 SemVer：${pkg.version}`)

// 钉住的提交必须存在，并且就是当前这个版本的包：索引给的是提交地址，装到的是提交里的文件。
await run('git', ['cat-file', '-e', `${commit}^{commit}`], { cwd: root })
const pinned = JSON.parse((await run('git', ['show', `${commit}:package.json`], { cwd: root })).stdout)
if (pinned.name !== pkg.name || pinned.version !== pkg.version) {
  throw new Error(
    `提交 ${commit.slice(0, 12)} 里的包是 ${pinned.name}@${pinned.version}，与当前的 ${pkg.name}@${pkg.version} 不一致`,
  )
}

const meta = {}
for (const locale of LOCALES) {
  meta[locale] = JSON.parse(await readFile(join(root, 'locale', `${locale}.json`), 'utf8')).meta
}
const icon = await readFile(join(root, 'icon.svg'))
if (icon.byteLength > MAX_ICON_BYTES) {
  throw new Error(`icon.svg 有 ${icon.byteLength} 字节，超过索引内联图标的 ${MAX_ICON_BYTES} 字节上限`)
}

const repositoryUrl = pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, '')
const previous = await readFile(INDEX_FILE, 'utf8').then(
  (text) => JSON.parse(text),
  (error) => {
    if (error.code !== 'ENOENT') throw error
    return { format: 1, title: DEFAULT_TITLE, plugins: [] }
  },
)

const existing = previous.plugins.find((plugin) => plugin.name === pkg.name)
const versions = (existing?.versions ?? []).filter((version) => version.version !== pkg.version)
const published = existing?.versions.find((version) => version.version === pkg.version)
versions.push({
  version: pkg.version,
  publishTimestamp: timestamp ?? published?.publishTimestamp ?? Math.floor(Date.now() / 1000),
  source: { type: 'git', url: repositoryUrl, commit },
  engines: { dsh: pkg.engines.dsh },
})
versions.sort((left, right) => compareVersions(right.version, left.version))

const plugin = {
  name: pkg.name,
  title: Object.fromEntries(LOCALES.map((locale) => [locale, meta[locale].title])),
  description: Object.fromEntries(LOCALES.map((locale) => [locale, meta[locale].description])),
  icon: `data:image/svg+xml;base64,${icon.toString('base64')}`,
  author: pkg.author,
  homepage: pkg.homepage,
  repository: { url: repositoryUrl },
  versions,
}
const plugins = existing ? previous.plugins.map((entry) => (entry.name === pkg.name ? plugin : entry)) : [...previous.plugins, plugin]

const index = { ...previous, format: 1, title: previous.title ?? DEFAULT_TITLE, plugins }
await writeFile(INDEX_FILE, `${JSON.stringify(index, null, 2)}\n`)
console.log(`index.json：${pkg.name}@${pkg.version} → ${commit.slice(0, 12)}，共 ${versions.length} 个版本`)
