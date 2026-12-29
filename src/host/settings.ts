import { constants, type Stats } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import type { PathPlatform, ResolvedPaths } from './environment.ts'
import { hasDotDotSegment, hasNul, pathOf } from './environment.ts'
import { FileWriteError, readJsonFile, unusableDirectory, writeJsonFile } from './json-file.ts'
import { errorCode, messages } from './messages.ts'

/** 设置页可改的两个字段；落盘与读取都只认这两项。 */
export interface Settings {
  homeData: string
  autoRefresh: boolean
}

/** 数据目录探测的结论：只有这五种状态，message 写给用户与 Bot 看。 */
export type HomeDataCheckStatus = 'ok' | 'missing' | 'not-directory' | 'unwritable' | 'invalid'

export interface HomeDataCheck {
  status: HomeDataCheckStatus
  message: string
}

/** 一次读取或保存之后回给调用方的完整视图。 */
export interface SettingsSnapshot extends Settings {
  settingsRoot: string
  settingsPath: string
  homeDataResolved: string
  problem: string
  platform: PathPlatform
  homeDataCheck: HomeDataCheck
}

export const DEFAULT_HOME_DATA = '~/.magic-prompt'
export const SETTINGS_FILE = 'settings.json'
const MAX_SETTINGS_BYTES = 64 * 1024
const MAX_HOME_DATA = 4096
/** Windows 传统路径上限：目录、一个分隔符、最长的文件名加起来不能超过它。 */
const WINDOWS_MAX_PATH = 259
/** 最长的文件名：写 dynamic.json 时的临时文件 `.dynamic.json.<36 位 uuid>.tmp`。 */
const LONGEST_FILE_NAME = 54

export function defaultSettings(): Settings {
  return { homeData: DEFAULT_HOME_DATA, autoRefresh: false }
}

export type SettingsCheck = { ok: true; value: Settings } | { ok: false; message: string }

/**
 * 只展开 ~、~/ 与 ~\；其余写法必须是该平台下的绝对路径。返回 undefined 表示不接受。
 * win32 上 ~ 后面的部分必须是不带盘符的相对路径。解析结果用该平台的原生分隔符。
 */
export function expandHomeData(
  homeData: string,
  home: string,
  platform: PathPlatform,
): string | undefined {
  const path = pathOf(platform)
  if (homeData === '~' || homeData.startsWith('~/') || homeData.startsWith('~\\')) {
    if (!path.isAbsolute(home)) return undefined
    if (homeData === '~') return path.resolve(home)
    // win32 上剩下的部分不能以分隔符开头，否则会跳到盘符根而不是主目录。
    const rest = platform === 'win32' ? homeData.slice(2).replace(/^[\\/]+/, '') : homeData.slice(2)
    // 也不能以盘符开头：C:prompts 相对的是盘符的当前目录，C:\prompts 根本不在主目录下。
    if (platform === 'win32' && /^[A-Za-z]:/.test(rest)) return undefined
    return path.resolve(home, rest)
  }
  if (path.isAbsolute(homeData)) return path.resolve(homeData)
  return undefined
}

/** win32 专属的拒绝规则；posix 下这些写法都合法，不检查。 */
function windowsProblem(resolved: string): string | undefined {
  const segments = resolved.split(/[\\/]/).filter((segment) => segment !== '')
  for (const [index, segment] of segments.entries()) {
    // 只有第 0 段的盘符（`C:`）可以带冒号。
    if (index === 0 && /^[A-Za-z]:$/.test(segment)) continue
    if (segment.includes(':')) return messages.homeDataWindowsColon
    if (/[<>""|?*]/.test(segment)) return messages.homeDataWindowsChar
    if (/[. ]$/.test(segment)) return messages.homeDataWindowsTail
  }
  if (resolved.length + 1 + LONGEST_FILE_NAME > WINDOWS_MAX_PATH)
    return messages.homeDataWindowsLong
  return undefined
}

/** 语义校验与规范化：去首尾空白，其余原样保存。两平台通用规则在前，win32 专属规则在后。 */
export function checkSettings(
  input: Settings,
  home: string,
  platform: PathPlatform,
): SettingsCheck {
  const homeData = input.homeData.trim()
  if (!homeData) return { ok: false, message: messages.homeDataEmpty }
  if (hasNul(homeData)) return { ok: false, message: messages.homeDataNul }
  if (homeData.includes('\n') || homeData.includes('\r'))
    return { ok: false, message: messages.homeDataLineBreak }
  if (hasDotDotSegment(homeData)) return { ok: false, message: messages.homeDataDotDot }
  if (homeData.length > MAX_HOME_DATA)
    return { ok: false, message: messages.homeDataLong(MAX_HOME_DATA) }
  const resolved = expandHomeData(homeData, home, platform)
  if (resolved === undefined) {
    // win32 上 ~/ 后面跟着盘符写法（C:prompts、C:\prompts）：它不相对主目录，按冒号规则拒绝。
    if (platform === 'win32' && /^~[\\/]+[A-Za-z]:/.test(homeData))
      return { ok: false, message: messages.homeDataWindowsColon }
    return { ok: false, message: messages.homeDataNotAbsolute }
  }
  const problem = platform === 'win32' ? windowsProblem(resolved) : undefined
  if (problem !== undefined) return { ok: false, message: problem }
  return { ok: true, value: { homeData, autoRefresh: input.autoRefresh } }
}

/** 设置文件写入失败；已有文件保持不变。 */
export class SettingsWriteError extends Error {}

export interface SettingsStore {
  read(signal: AbortSignal): Promise<SettingsSnapshot>
  write(settings: Settings, signal?: AbortSignal): Promise<SettingsSnapshot>
}

function parseStored(value: unknown, home: string, platform: PathPlatform): SettingsCheck {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return { ok: false, message: messages.settingsShape }
  const record = value as Record<string, unknown>
  if (record.format !== 1) return { ok: false, message: messages.settingsFormat }
  const { homeData, autoRefresh } = record
  if (typeof homeData !== 'string' || typeof autoRefresh !== 'boolean')
    return { ok: false, message: messages.settingsShape }
  return checkSettings({ homeData, autoRefresh }, home, platform)
}

/** 存在但读不到（不存在，或上级是普通文件）时返回 undefined；其它错误抛给上层。 */
async function statOrUndefined(target: string): Promise<Stats | undefined> {
  try {
    return await stat(target)
  } catch (error) {
    const code = errorCode(error)
    if (code === 'ENOENT' || code === 'ENOTDIR') return undefined
    throw error
  }
}

async function isWritable(directory: string, signal: AbortSignal): Promise<boolean> {
  signal.throwIfAborted()
  try {
    await access(directory, constants.W_OK)
    return true
  } catch (error) {
    const code = errorCode(error)
    if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') return false
    throw error
  }
}

/** 目录不存在时往上一级找，直到找到第一个存在的祖先；它的可写性决定能不能自动创建。 */
async function probeMissing(
  directory: string,
  platform: PathPlatform,
  signal: AbortSignal,
): Promise<HomeDataCheck> {
  const path = pathOf(platform)
  let ancestor = path.dirname(directory)
  for (;;) {
    signal.throwIfAborted()
    const stats = await statOrUndefined(ancestor)
    if (stats !== undefined) {
      if (!stats.isDirectory())
        return {
          status: 'not-directory',
          message: messages.homeDataCheckAncestorNotDirectory(ancestor),
        }
      if (!(await isWritable(ancestor, signal)))
        return { status: 'unwritable', message: messages.homeDataCheckAncestorUnwritable(ancestor) }
      return { status: 'missing', message: messages.homeDataCheckMissing }
    }
    const parent = path.dirname(ancestor)
    if (parent === ancestor)
      return { status: 'unwritable', message: messages.homeDataCheckNoAncestor(ancestor) }
    ancestor = parent
  }
}

async function probe(
  directory: string,
  platform: PathPlatform,
  signal: AbortSignal,
): Promise<HomeDataCheck> {
  const stats = await statOrUndefined(directory)
  if (stats === undefined) return probeMissing(directory, platform, signal)
  if (!stats.isDirectory())
    return { status: 'not-directory', message: messages.homeDataCheckNotDirectory }
  if (!(await isWritable(directory, signal)))
    return { status: 'unwritable', message: messages.homeDataCheckUnwritable }
  return { status: 'ok', message: messages.homeDataCheckOk }
}

/**
 * 只读地探测数据目录：存在、是目录、可写。目录不存在时看最近的已存在的祖先能不能写。
 * 不创建任何文件；探测本身出错时记为 invalid 并带上错误码；取消时抛出取消错误。
 */
async function probeHomeData(
  directory: string,
  platform: PathPlatform,
  signal: AbortSignal,
): Promise<HomeDataCheck> {
  signal.throwIfAborted()
  try {
    return await probe(directory, platform, signal)
  } catch (error) {
    if (signal.aborted) throw error
    return { status: 'invalid', message: messages.homeDataCheckFailed(errorCode(error)) }
  }
}

/** 设置落盘在宿主注入的设置目录，宿主侧可读；不依赖浏览器存储。 */
export function createSettingsStore(paths: ResolvedPaths): SettingsStore {
  const platform = paths.platform
  const directory = paths.settingsRoot
  const unusable = unusableDirectory(directory, platform)
  const settingsPath = unusable ? '' : pathOf(platform).join(directory, SETTINGS_FILE)

  async function snapshot(
    settings: Settings,
    problem: string,
    signal: AbortSignal,
  ): Promise<SettingsSnapshot> {
    const homeDataResolved = expandHomeData(settings.homeData, paths.home, platform) ?? ''
    return {
      settingsRoot: directory,
      settingsPath,
      homeData: settings.homeData,
      autoRefresh: settings.autoRefresh,
      homeDataResolved,
      problem: problem || unusable,
      platform,
      homeDataCheck:
        homeDataResolved === ''
          ? { status: 'invalid', message: problem || messages.homeDataNotAbsolute }
          : await probeHomeData(homeDataResolved, platform, signal),
    }
  }

  return {
    async read(signal: AbortSignal): Promise<SettingsSnapshot> {
      if (unusable) return snapshot(defaultSettings(), '', signal)
      const stored = await readJsonFile(settingsPath, MAX_SETTINGS_BYTES, signal)
      if (stored.status === 'missing') return snapshot(defaultSettings(), '', signal)
      if (stored.status === 'too-large')
        return snapshot(defaultSettings(), messages.settingsTooLarge(MAX_SETTINGS_BYTES), signal)
      if (stored.status === 'unreadable')
        return snapshot(defaultSettings(), messages.settingsUnreadable(stored.code), signal)
      if (stored.status === 'invalid')
        return snapshot(defaultSettings(), messages.settingsNotJson, signal)
      const checked = parseStored(stored.value, paths.home, platform)
      if (!checked.ok)
        return snapshot(defaultSettings(), messages.settingsInvalid(checked.message), signal)
      return snapshot(checked.value, '', signal)
    },

    async write(settings: Settings, signal?: AbortSignal): Promise<SettingsSnapshot> {
      if (unusable) throw new SettingsWriteError(unusable)
      try {
        await writeJsonFile(directory, SETTINGS_FILE, { format: 1, ...settings })
      } catch (error) {
        throw new SettingsWriteError(
          messages.settingsWriteFailed(error instanceof FileWriteError ? error.code : ''),
        )
      }
      return snapshot(settings, '', signal ?? new AbortController().signal)
    },
  }
}
