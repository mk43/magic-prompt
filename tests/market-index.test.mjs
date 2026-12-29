/**
 * 市场索引生成脚本：在临时 git 仓库里跑完整的生成流程（提交包 → 生成索引 → 再提交 → 重新生成）。
 * 只用合成数据，不碰仓库自己的 index.json。
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { test } from 'node:test'
import { withTempDir } from './support/temp.mjs'

const run = promisify(execFile)
const root = dirname(dirname(fileURLToPath(import.meta.url)))
const REPOSITORY_URL = 'https://github.com/mk43/magic-prompt'

/**
 * 搭一个只含发布所需文件的临时 git 仓库。
 * @param directory - 临时目录。
 * @param version - 写入 package.json 的版本号。
 * @returns git 调用、package.json 与当前 HEAD。
 */
async function fixture(directory, version) {
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  pkg.version = version
  await mkdir(join(directory, 'locale'))
  await mkdir(join(directory, 'scripts'))
  await writeFile(join(directory, 'package.json'), JSON.stringify(pkg, null, 2))
  await writeFile(join(directory, 'scripts', 'market-index.mjs'), await readFile(join(root, 'scripts', 'market-index.mjs')))
  for (const locale of ['en', 'zh']) {
    const text = await readFile(join(root, 'locale', `${locale}.json`))
    await writeFile(join(directory, 'locale', `${locale}.json`), text)
  }
  await writeFile(join(directory, 'icon.svg'), await readFile(join(root, 'icon.svg')))
  const git = (...args) =>
    run(
      'git',
      [
        '-c', 'user.name=magic-prompt fixture',
        '-c', 'user.email=fixture@example.invalid',
        '-c', 'commit.gpgsign=false',
        ...args,
      ],
      { cwd: directory },
    )
  await git('init', '-q', '-b', 'main')
  await git('add', '-A')
  await git('commit', '-q', '-m', `release ${version}`)
  const { stdout } = await git('rev-parse', 'HEAD')
  return { git, pkg, head: stdout.trim() }
}

/**
 * @param directory - 仓库目录。
 * @param args - 脚本参数。
 * @returns 脚本的标准输出。
 */
function generate(directory, args) {
  return run(process.execPath, ['scripts/market-index.mjs', ...args], { cwd: directory })
}

test('首次发布：索引只含当前版本，钉住包提交，标题与条目取自仓库文件', async () => {
  await withTempDir('market-index', async (directory) => {
    const { pkg, head } = await fixture(directory, '1.0.0')
    const { stdout } = await generate(directory, ['--commit', head, '--timestamp', '1700000000'])
    assert.match(stdout, /magic-prompt@1\.0\.0/)

    const index = JSON.parse(await readFile(join(directory, 'index.json'), 'utf8'))
    assert.equal(index.format, 1)
    assert.deepEqual(index.title, { en: 'mk43 plugins', zh: 'mk43 插件' })
    assert.equal(index.plugins.length, 1)
    const [plugin] = index.plugins
    const meta = JSON.parse(await readFile(join(directory, 'locale', 'zh.json'), 'utf8')).meta
    assert.equal(plugin.name, 'magic-prompt')
    assert.equal(plugin.title.zh, meta.title)
    assert.equal(plugin.description.zh, meta.description)
    assert.equal(plugin.repository.url, REPOSITORY_URL)
    assert.deepEqual(plugin.versions, [
      {
        version: '1.0.0',
        publishTimestamp: 1700000000,
        source: { type: 'git', url: REPOSITORY_URL, commit: head },
        engines: { dsh: pkg.engines.dsh },
      },
    ])
  })
})

test('再次发布：保留旧版本及其提交与时间，新版本排在前面', async () => {
  await withTempDir('market-index', async (directory) => {
    const first = await fixture(directory, '1.0.0')
    await generate(directory, ['--commit', first.head, '--timestamp', '1700000000'])

    first.pkg.version = '1.0.1'
    await writeFile(join(directory, 'package.json'), JSON.stringify(first.pkg, null, 2))
    await first.git('add', 'package.json')
    await first.git('commit', '-q', '-m', 'release 1.0.1')
    const { stdout } = await first.git('rev-parse', 'HEAD')
    const second = stdout.trim()
    await generate(directory, ['--commit', second, '--timestamp', '1700003600'])

    const index = JSON.parse(await readFile(join(directory, 'index.json'), 'utf8'))
    assert.equal(index.plugins.length, 1)
    assert.deepEqual(
      index.plugins[0].versions.map((version) => [version.version, version.source.commit, version.publishTimestamp]),
      [
        ['1.0.1', second, 1700003600],
        ['1.0.0', first.head, 1700000000],
      ],
    )
  })
})

test('钉住的提交不是当前版本、或参数不合规时拒绝生成，不写 index.json', async () => {
  await withTempDir('market-index', async (directory) => {
    const { pkg, head } = await fixture(directory, '1.0.0')
    pkg.version = '1.0.1'
    await writeFile(join(directory, 'package.json'), JSON.stringify(pkg, null, 2))

    await assert.rejects(generate(directory, ['--commit', head]), /不一致/)
    await assert.rejects(generate(directory, ['--commit', 'abc']), /--commit/)
    await assert.rejects(generate(directory, ['--commit', head, '--timestamp', '1.5']), /--timestamp/)
    await assert.rejects(generate(directory, []), /--commit/)
    assert.equal(existsSync(join(directory, 'index.json')), false)
  })
})
