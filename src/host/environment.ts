import { homedir } from 'node:os'
import { posix, win32 } from 'node:path'

/** 路径语义按哪个平台解释；只有 win32 与 posix 两种。 */
export type PathPlatform = 'win32' | 'posix'

/** 宿主注入的 setup；settingsRoot 可省略。 */
export interface SetupPaths {
  settingsRoot?: string
}

/** 运行目录：home 只用于展开 ~，settingsRoot 是 settings.json 与 state.json 所在目录。 */
export interface ResolvedPaths {
  home: string
  settingsRoot: string
  platform: PathPlatform
}

/** 运行进程的平台；其它取值一律按 posix 处理。 */
export function currentPlatform(): PathPlatform {
  return process.platform === 'win32' ? 'win32' : 'posix'
}

/**
 * 取某个平台的路径实现。Tool 侧不直接用 node:path 的平台默认导出：
 * 这样 Windows 形态的路径在本机也能被单元测试覆盖。
 */
export function pathOf(platform: PathPlatform): typeof posix {
  return platform === 'win32' ? win32 : posix
}

/**
 * 把宿主注入的 setup 解析成运行目录。home 只有一个来源：os.homedir()，插件不读进程环境。
 * 相对路径或含 NUL 的注入值原样交给各存储自行拒绝。
 */
export function resolvePaths(setup: SetupPaths): ResolvedPaths {
  const home = homedir()
  const platform = currentPlatform()
  const settingsRoot = setup.settingsRoot ?? pathOf(platform).join(home, '.config', 'magic-prompt')
  return { home, settingsRoot, platform }
}

/** 路径里是否出现 `..` 段；必须在规范化之前对原始串检查。 */
export function hasDotDotSegment(value: string): boolean {
  return value.split(/[\\/]/).includes('..')
}

export function hasNul(value: string): boolean {
  return value.includes('\u0000')
}
