/** Tool 层面向用户的说明文案集中在此；UI 层文案在 src/ui/trigger-copy.ts。 */
export const messages = {
  storeRootInvalid: '宿主没有提供可用的存储目录（必须是绝对路径），设置与宿主侧状态都无法读写。',
  homeDataEmpty: 'HOME DATA 目录不能为空。',
  homeDataNul: 'HOME DATA 目录不能包含 NUL 字符。',
  homeDataLineBreak: 'HOME DATA 目录不能包含换行。',
  homeDataDotDot: 'HOME DATA 目录不能包含 .. 段。',
  homeDataNotAbsolute: 'HOME DATA 目录必须是绝对路径，或以 ~、~/ 或 ~\\ 开头。',
  homeDataWindowsChar: 'HOME DATA 目录不能包含 < > " | ? * 这些字符（Windows 不允许）。',
  homeDataWindowsColon: 'HOME DATA 目录除盘符外不能包含冒号（Windows 会把它当成备用数据流）。',
  homeDataWindowsTail: 'HOME DATA 目录的每一段都不能以 . 或空格结尾（Windows 会悄悄去掉）。',
  homeDataWindowsLong:
    'HOME DATA 目录解析后加上文件名超过 259 个字符（Windows 的路径上限），请换一个更短的目录。',
  homeDataCheckOk: '目录存在，可以读写。',
  homeDataCheckMissing: '目录还不存在，第一次写入时会自动创建。',
  homeDataCheckNotDirectory: '这个路径已经存在，但不是目录。',
  homeDataCheckAncestorNotDirectory: (ancestor: string): string =>
    `上级路径 ${ancestor} 不是目录，无法在这里创建。`,
  homeDataCheckUnwritable: '目录存在，但没有写入权限。',
  homeDataCheckAncestorUnwritable: (ancestor: string): string =>
    `目录还不存在，最近的上级目录 ${ancestor} 没有写入权限，无法自动创建。`,
  homeDataCheckNoAncestor: (ancestor: string): string =>
    `目录还不存在，连上级目录 ${ancestor} 都找不到，无法自动创建。`,
  homeDataCheckFailed: (code: string): string => `目录检查失败（${code || '未知错误'}）。`,
  homeDataLong: (limit: number): string => `HOME DATA 目录不能超过 ${limit} 个字符。`,
  settingsUnreadable: (code: string): string =>
    `设置文件无法读取（${code || '未知错误'}），已回退默认设置。`,
  settingsNotJson: '设置文件不是合法 JSON，已回退默认设置。',
  settingsInvalid: (reason: string): string => `设置文件内容无效（${reason}）已回退默认设置。`,
  settingsFormat: '设置文件的 format 不是 1。',
  settingsShape: '设置文件缺少 homeData 或 autoRefresh，或类型不对。',
  settingsTooLarge: (limit: number): string => `设置文件超过 ${limit} 字节上限，已回退默认设置。`,
  settingsWriteFailed: (code: string): string =>
    `设置文件写入失败（${code || '未知错误'}），已有设置保持不变。`,
  fileMissing: (name: string): string => `${name} 不存在。`,
  fileDenied: (name: string): string => `没有读取 ${name} 的权限。`,
  fileNotFile: (name: string): string => `${name} 不是普通文件。`,
  fileNotUtf8: (name: string): string => `${name} 不是合法的 UTF-8 文本。`,
  fileTooLarge: (name: string, limit: number): string => `${name} 超过 ${limit} 字节上限。`,
  fileUnreadable: (name: string, code: string): string =>
    `${name} 读取失败（${code || '未知错误'}）。`,
  fileNotJson: (name: string): string => `${name} 不是合法 JSON。`,
  fileFormat: (name: string): string => `${name} 的 format 不是 1。`,
  fileShape: (name: string): string => `${name} 缺少 prompts 数组，或类型不对。`,
  fileUnknownKey: (name: string, key: string): string => `${name} 里有不认识的字段 ${key}。`,
  filePromptInvalid: (name: string, position: number, reason?: string): string =>
    reason
      ? `${name} 第 ${position} 条提示词不合规：${reason}`
      : `${name} 第 ${position} 条提示词字段不合法。`,
  filePromptUnknownKey: (name: string, position: number, key: string): string =>
    `${name} 第 ${position} 条提示词里有不认识的字段 ${key}。`,
  legacyVerifyFailed: (name: string): string => `回读的 ${name} 与刚写出的内容不一致。`,
  legacyRollbackFailed: (name: string, code: string): string =>
    `没能删除刚写入的 ${name}（${code || '未知错误'}），目录里同时留着新旧两个文件。`,
  legacyRenameFailed: (legacy: string, code: string): string =>
    `没能把 ${legacy} 改名为备份（${code || '未知错误'}）。`,
  legacyBackupBusy: (legacy: string): string =>
    `连续 60 个备份文件名都被占用，没法给 ${legacy} 起备份名。`,
  legacyNotMigrated: (legacy: string, name: string, reason: string): string =>
    `${legacy} 还没迁移成 ${name}（${reason}），这次没有写入任何内容。`,
  fileNoHeading: (name: string): string => `${name} 里没有以 "## " 开头的小节标题。`,
  fileEmptyTitle: (name: string, line: number): string => `${name} 第 ${line} 行的小节标题为空。`,
  fileWriteFailed: (name: string, code: string): string =>
    `${name} 写入失败（${code || '未知错误'}），已有内容保持不变。`,
  fileTooLargeAfterWrite: (name: string, bytes: number, limit: number): string =>
    `写入后 ${name} 会有 ${bytes} 字节，超过 ${limit} 字节上限。`,
  /** reason 自带文件名与句号（例如「shared.json 不是合法 JSON。」），这里只补上「没有改动」。 */
  sharedBroken: (reason: string): string => `${reason}没有改动。`,
  sharedVerifyFailed: '写入后校验不一致，已恢复原文件。',
  sharedVerifyFailedRemoved: '写入后校验不一致，已删除刚写入的 shared.json，目录恢复为没有该文件。',
  sharedVerifyFailedKept: (code: string): string =>
    `写入后校验不一致，但没能删除刚写入的 shared.json（${code || '未知错误'}），目录里可能留有内容。`,
  sharedRestoreFailed: (backup: string, code: string): string =>
    `shared.json 写入失败，没能把 ${backup} 改回 shared.json（${code || '未知错误'}），原文件还在 ${backup}。`,
  sharedBackupBusy: 'shared.json 写入失败（连续 60 个备份文件名都被占用），已有内容保持不变。',
  titleEmpty: '标题不能为空。',
  titleLong: (limit: number): string => `标题不能超过 ${limit} 个字符。`,
  titleLineBreak: '标题不能包含换行。',
  textEmpty: '正文不能为空。',
  textTooLong: (limit: number): string => `正文不能超过 ${limit} 字节（按 UTF-8 计）。`,
  tipsTooLong: (limit: number): string => `提示不能超过 ${limit} 字节（按 UTF-8 计）。`,
  tagEmpty: '标签不能为空。',
  tagLong: (limit: number): string => `标签不能超过 ${limit} 个字符。`,
  tagSeparator: '标签不能包含逗号或换行。',
  tagsTooMany: (limit: number): string => `标签最多 ${limit} 个。`,
  promptNotFound: (id: string): string =>
    `prompts.json 里没有 id 为 ${id} 的提示词，它可能已经改过内容或被删除。`,
  dynamicNotJson: 'dynamic.json 不是合法 JSON。',
  dynamicFormat: 'dynamic.json 的 format 不是 1。',
  dynamicShape: 'dynamic.json 缺少 updatedAt 或 prompts，或类型不对。',
  dynamicPromptInvalid: (position: number): string =>
    `dynamic.json 第 ${position} 条提示词字段不合法。`,
  dynamicTooMany: (limit: number): string => `dynamic.json 的提示词超过 ${limit} 条上限。`,
  dynamicItemInvalid: (position: number, reason: string): string =>
    `第 ${position} 条提示词不合规：${reason}`,
  dynamicSourceEmpty: '来源不能为空。',
  dynamicSourceLong: (limit: number): string => `来源不能超过 ${limit} 个字符。`,
  dynamicUrlInvalid: '来源链接必须是 http 或 https 链接。',
  dynamicUrlLong: (limit: number): string => `来源链接不能超过 ${limit} 个字符。`,
  dynamicFetchedAtInvalid: '抓取时间必须是 ISO 8601 时间。',
  /** dynamic 条目没存提示时派生出来的提示行；空的字段不写。 */
  dynamicTipsFrom: (from: string): string => `来源：${from}`,
  dynamicTipsFetchedAt: (at: string): string => `抓取时间：${at}`,
  dynamicMessageLong: (limit: number): string => `message 不能超过 ${limit} 个字符。`,
  dynamicOkWithPrompts: '给出 prompts 时不能同时把 ok 设为 false。',
  dynamicWriteFailed: (code: string): string =>
    `dynamic.json 写入失败（${code || '未知错误'}），已有内容保持不变。`,
  quickNotJson: 'quick.json 不是合法 JSON。',
  quickFormat: 'quick.json 的 format 不是 1。',
  quickShape: 'quick.json 缺少 quick 数组，或类型不对。',
  quickUnknownKey: (key: string): string => `quick.json 里有不认识的字段 ${key}。`,
  quickItemInvalid: (position: number, reason?: string): string =>
    reason
      ? `quick.json 第 ${position} 条快捷输入不合规：${reason}`
      : `quick.json 第 ${position} 条快捷输入字段不合法。`,
  quickItemUnknownKey: (position: number, key: string): string =>
    `quick.json 第 ${position} 条快捷输入里有不认识的字段 ${key}。`,
  quickTooMany: (limit: number): string => `quick.json 的快捷输入超过 ${limit} 条上限。`,
  quickDuplicate: (position: number): string =>
    `quick.json 第 ${position} 条快捷输入与前面的一条重复。`,
  /** reason 自带文件名与句号（例如「quick.json 不是合法 JSON。」），这里只补上「没有改动」。 */
  quickBroken: (reason: string): string => `${reason}没有改动。`,
  quickWriteFailed: (code: string): string =>
    `quick.json 写入失败（${code || '未知错误'}），已有内容保持不变。`,
  stateUnreadable: (code: string): string => `state.json 无法读取（${code || '未知错误'}）。`,
  stateNotJson: 'state.json 不是合法 JSON。',
  stateFormat: 'state.json 的 format 不是 1。',
  stateShape: 'state.json 结构无效。',
  stateTooLarge: (limit: number): string => `state.json 超过 ${limit} 字节上限。`,
  stateWriteFailed: (code: string): string =>
    `state.json 写入失败（${code || '未知错误'}），已有内容保持不变。`,
  stateIdInvalid: '提示词 id 格式不对，state.json 保持不变。',
} as const

/** 读取 errno 风格的错误码，用于把底层失败写进面向用户的说明。 */
export function errorCode(error: unknown): string {
  if (typeof error !== 'object' || error === null || !('code' in error)) return ''
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' ? code : ''
}
