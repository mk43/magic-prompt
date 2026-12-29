import { mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'

/** 每个用例一个隔离临时目录；只放合成数据，用完即删。 */
export async function withTempDir(prefix, run) {
  const directory = await mkdtemp(join(tmpdir(), `magic-prompt-${prefix}-`))
  try {
    return await run(directory)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

/** 目录内容的快照：相对路径 + 字节数 + 修改时间，用来证明某个操作没有写任何东西。 */
export async function snapshotTree(directory) {
  const entries = []
  async function walk(current) {
    for (const name of (await readdir(current)).sort()) {
      const path = join(current, name)
      const info = await stat(path)
      if (info.isDirectory()) await walk(path)
      else entries.push(`${relative(directory, path)} ${info.size} ${info.mtimeMs}`)
    }
  }
  await walk(directory)
  return entries
}
