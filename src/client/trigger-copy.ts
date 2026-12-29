/**
 * magic 面板的全部可见文案集中在这里（入口 src/client/trigger.tsx）。
 * 合同没有 locale 端口，宿主切换语言时这些文案保持不变；新增文案只改这一个文件。
 * 规则：能用图标表达的按钮不写文字，只留 aria-label / title；提示尽量短。
 */
export const copy = {
  triggerLabel: 'magic',
  panelLabel: 'magic',
  closeLabel: '关闭',
  closeTip: '关闭 · Esc',
  tabMine: '我的',
  tabPublic: '公共',
  tabSettings: '设置',
  searchLabel: '搜索提示词',
  searchPlaceholder: '搜索…',
  newPrompt: '新建提示词',
  allTags: '全部',
  /** 标签或搜索词生效后，筛选行尾显示剩多少条。 */
  filtered: (count: number): string => `筛选出 ${count} 条`,
  empty: '这里还没有提示词。',
  noMatch: '没有匹配的提示词',
  never: '从未',
  failureUnknown: '未知错误',
  /** 写操作已落盘、但紧接着的重读失败时接在结果后面。 */
  rereadFailed: (done: string, reason: string): string => `${done}但重新读取失败：${reason}`,

  files: {
    mine: 'prompts.json',
    shared: 'shared.json',
    dynamic: 'dynamic.json',
    quick: 'quick.json',
  },

  /**
   * 表头下方的快捷输入行：点文字只键入输入框，点右侧图标键入并立即提交。
   * 只有宿主提供了提交入口（DSH 浮层）才显示；页面里没有这一行。
   */
  quick: {
    label: '快捷',
    type: (text: string): string => `键入输入框：${text}`,
    send: (text: string): string => `键入并发送：${text}`,
    edit: '编辑快捷',
    /** 编辑态里还没填文字的行在顶部的预览里显示这个。 */
    empty: '（空）',
    rowLabel: (position: number): string => `快捷 ${position}`,
    placeholder: '要发送的一句话',
    up: '上移',
    down: '下移',
    remove: '删除这一条',
    add: '添加一条',
    cancel: '取消',
    done: '完成',
    sendUnavailable: '宿主没有提供提交入口，没有发送；请手动键入。',
    note: '顶部的快捷行就是预览：文字就是会发送的原文。「完成」写入数据目录的 quick.json。',
    broken: (reason: string): string =>
      `quick.json 读不了（${reason}），先修好或删掉它再保存；现在显示的是默认条目。`,
    saving: '写入中…',
    saved: (total: number, dropped: number): string =>
      `已写入 quick.json：${total} 条` +
      (dropped > 0 ? `（去掉 ${dropped} 条空的、重复的或超限的）` : ''),
    saveFailed: (reason: string): string => `没能写入 quick.json：${reason}`,
    readFailed: (reason: string): string => `读取 quick.json 失败：${reason}`,
  },

  info: {
    settingsLoading: '读取设置…',
    settingsResolved: (path: string): string => `数据目录 ${path || '（未解析）'}`,
    mineLoading: '读取 prompts.json…',
    mineReady: (count: number): string => `prompts.json · ${count} 条`,
    publicLoading: '读取公共提示词…',
    publicReady: (shared: number, dynamic: number, refreshed: string): string =>
      `shared.json ${shared} · 动态 ${dynamic} · 刷新 ${refreshed}`,
    readSettingsFailed: (reason: string): string => `读取设置失败：${reason}`,
    readMineFailed: (reason: string): string => `读取我的提示词失败：${reason}`,
    readPublicFailed: (reason: string): string => `读取公共提示词失败：${reason}`,
  },

  refresh: {
    idle: '立即刷新',
    busy: '请求中…',
    requested: '已请求',
    /** 写待办成功、列表还没重读成功时，按钮悬停显示请求时间。 */
    requestedAt: (at: string): string => `已请求 · ${at}`,
    done: '已请求刷新：Bot 下次被唤醒或定时任务到点时处理。',
    rereadFailed: (reason: string): string => `已请求刷新，但重新读取失败：${reason}`,
    notRecorded: '刷新请求没有写进状态文件。',
    failed: (reason: string): string => `请求刷新失败：${reason}`,
  },

  origin: {
    sharedReadonly: (name: string): string => `${name} · 只读`,
    dynamic: (source: string): string => (source ? `动态 · ${source}` : '动态'),
  },

  card: {
    /** 卡片右上角的图标按钮：文字只在 aria-label / title 里。 */
    copy: '复制',
    copied: '已复制',
    insert: '键入输入框',
    edit: '编辑',
    delete: '删除',
    confirmDelete: '再点一次确认删除',
    /** 有提示的卡片才有的图标：点开或收起卡片上的提示浮层。 */
    tips: '提示',
    /** 公共卡片才有的图标：把这一条原样追加到 prompts.json。 */
    add: '添加到我的',
    added: '已添加到我的',
    addDone: (title: string): string => `已添加到 prompts.json：「${title}」`,
    /** 悬浮详情里的统计：图标加数字，悬停或读屏时读这句。 */
    uses: (inserts: number, copies: number): string => `插入 ${inserts} · 复制 ${copies}`,
  },

  guard: {
    close: '有未保存的改动：先保存或放弃，再关闭。',
    editor: '编辑器里还有没保存的内容：先保存或取消。',
    settings: '设置里有未保存的改动：先保存或放弃，再切换。',
    quick: '快捷输入还有没保存的改动：先完成或取消。',
  },

  clipboard: {
    unsupported: '浏览器不支持剪贴板。',
    rejected: '复制失败：浏览器拒绝了剪贴板访问。',
  },

  insert: {
    unavailable: '当前会话的输入框不可用，没有可插入的位置。',
    rejected: '草稿已变化或输入框已锁定，没有插入；请重试。',
  },

  /**
   * 自动刷新开关保存后放进输入框的指令：用户发送后由 Bot 建任务或删任务，面板自己不调宿主。
   * 建任务指令的任务名与频率是固定的，删任务指令点名同一个任务名，并要求 Bot 回报结果。
   * 建任务指令里不写数据目录的路径：目录由用户在设置里配置，Bot 运行时从 read-refresh-context
   * 返回的 homeDataResolved 取；目录不可用时按 homeDataCheck 的说明结束。
   */
  schedule: {
    taskName: '刷新 magic-prompt 动态提示词',
    create: `请帮我建一个定时任务，刷新 magic-prompt 的动态提示词。

任务名：刷新 magic-prompt 动态提示词
频率：每天 08:00（北京时间），target 用 this_session

每次到点请按下面步骤执行：

1. 调用 magic_hprompt__agent__read_hrefresh_hcontext 读取设置。
   - 记下返回里的 homeDataResolved，它是数据目录解析后的绝对路径。后面各步提到的「数据目录」都指这个值，不要写死路径。
   - 如果 homeDataCheck.status 既不是 ok 也不是 missing，说明数据目录不可用：用一句话告诉我它的 message，然后结束，不做后面的步骤。
   - 如果 autoRefresh 为 false：调用 magic_hprompt__agent__write_hdynamic，prompts 传空数组，message 写「自动刷新已关闭，跳过」，ok 省略，然后结束，不做后面的步骤。
2. 全网检索最近一年内新发布的、可直接复制使用的提示词，时间以运行当天往前推 12 个月为界：优先搜 Simon Willison、Ethan Mollick、Karpathy、Matt Pocock、Lauren Tan（土豆姐）的博客、X 帖和 GitHub，再搜知乎、掘金上最近一年的提示词分享。
   - 只收「键入后就能直接使用」的提示词，不要观点文、教程和新闻。
   - 每条提示词必须有：可访问的原文链接、作者、发布日期；发布日期核实不到的不收，早于最近一年的也不收。
   - 正文用中文；原文是英文的翻译成中文，代码和专有名词保留原文。
   - 同一主题只收一条；已在数据目录下 shared.json 里出现过的不再收。
3. 把结果交给 magic_hprompt__agent__write_hdynamic 写入：
   - 先把检索结果存成一个 JSON 文件（每条一个对象，字段同下），再照它填写工具参数；这个文件是下一步比对的基准。
   - 每条填 title、text、tags、source、url、fetchedAt；tips 可选，写一句使用方法。
   - title 不超过 200 字符；text 不超过 8 KiB。
   - source 写作者名加平台，例如「Simon Willison 博客」；fetchedAt 用 ISO 8601 时间。
   - 检索失败或一条都没收到时，prompts 传空数组，ok 省略，message 写明原因。
4. 核对写入结果：用脚本读取数据目录下的 dynamic.json，把 prompts 里的 title、text、tags、source、url 与第 3 步的 JSON 文件逐字段比对。
   - 正文是手抄进工具参数的，可能抄错；只要有一处不一致，就更正后重新整体写入，再比对一次，直到完全一致。
   - 再调用 magic_hprompt__agent__read_hrefresh_hcontext，确认 refreshedAt 是刚才的时间、lastResult.ok 为 true。
5. 结束后用一句话告诉我：这次写进了几条，来源分别是什么；如果有来源访问不了，也一并说明。

不要修改数据目录下的 shared.json 和 prompts.json。`,
    remove: `请帮我删除名为「刷新 magic-prompt 动态提示词」的定时任务。

任务名：刷新 magic-prompt 动态提示词

删除后请用一句话告诉我结果：删掉了几个；如果没有找到同名任务，或者删除失败，也请说明原因。`,
  },

  editor: {
    titleLabel: '标题',
    tagsLabel: '标签',
    textLabel: '正文',
    tipsLabel: '提示',
    titlePlaceholder: '标题',
    tagsPlaceholder: '标签，逗号分隔，最多 8 个',
    textPlaceholder: '正文，可用 {{变量}}',
    tipsPlaceholder: '来源、用法等，可留空',
    variablesFound: (count: number): string => `{{变量}} ${count} 个`,
    variablesNone: '没有 {{变量}}',
    saving: '保存中…',
    save: '保存',
    cancel: '取消',
    discard: '放弃改动',
    saveHint: '⌘/Ctrl + Enter 保存',
    titleEmpty: '标题不能为空。',
    titleLong: '标题最多 200 个字符。',
    textEmpty: '正文不能为空。',
    textLong: '正文最多 8192 个字符。',
    tipsLong: '提示最多 8192 个字符。',
    tagLong: (name: string): string => `每个标签最多 32 个字符：「${name}」太长了。`,
    tagsTooMany: (count: number): string => `标签最多 8 个（现在 ${count} 个）。`,
    created: (title: string): string => `已写入 prompts.json：「${title}」`,
    updated: (title: string, recount: boolean): string =>
      `已更新 prompts.json：「${title}」${recount ? '（统计从 0 重计）' : ''}`,
    removed: (title: string): string => `已从 prompts.json 删除：「${title}」`,
  },

  /**
   * 设置页：每个分区是「标题 + 副标题 + 卡片」。
   * 标题 14/600，副标题与说明 12/400；文件名和状态是卡片里的主信息。
   */
  settings: {
    homeDataLabel: '数据目录',
    homeDataSub: '提示词文件都放在这个目录里。',
    homeDataPlaceholder: '~/.magic-prompt',
    autoRefreshLabel: '自动刷新',
    autoRefreshSub: '打开并保存后，输入框里会出现建任务的指令，发送即可。',
    taskInfo: '任务「刷新 magic-prompt 动态提示词」· 每天 08:00（北京时间）',
    autoOn: '已开启',
    autoOff: '已关闭',
    lastRefreshed: (label: string): string => ` · 上次刷新 ${label}`,
    pendingRequest: ' · 有待处理的请求',
    /** 数据目录输入框下方的校验结果行：图标 + 解析后的路径 + 结论。 */
    checkOk: '可用',
    checkMissing: '目录还不存在，首次写入时自动创建',
    checkSyntaxOk: '格式正确，保存后检查目录',
    checkPending: '保存后检查目录是否可用',
    /** 编辑中只做语法校验；原因与 Tool 的 messages 同句，保存时仍以 Tool 为准。 */
    errorHomeDataControl: '输入里有不可见的控制字符，请重新填写。',
    errorHomeDataDotDot: 'HOME DATA 目录不能包含 .. 段。',
    errorHomeDataLong: 'HOME DATA 目录不能超过 4096 个字符。',
    errorHomeDataShape: 'HOME DATA 目录必须是绝对路径，或以 ~、~/ 或 ~\\ 开头。',
    errorHomeDataWindowsChar: 'HOME DATA 目录不能包含 < > " | ? * 这些字符（Windows 不允许）。',
    errorHomeDataWindowsColon:
      'HOME DATA 目录除盘符外不能包含冒号（Windows 会把它当成备用数据流）。',
    errorHomeDataWindowsTail: 'HOME DATA 目录的每一段都不能以 . 或空格结尾（Windows 会悄悄去掉）。',
    errorHomeDataWindowsLong:
      'HOME DATA 目录解析后加上文件名超过 259 个字符（Windows 的路径上限），请换一个更短的目录。',
    scheduleQueued: '指令已放入输入框，发送后生效。',
    scheduleFailed: (reason: string): string => `设置已保存，但没能把指令放进输入框：${reason}`,
    filesTitle: '提示词文件',
    filesSub: '文件名固定，不能单独配置。',
    filesLayers: '提示词分三层：私有、团队共享、动态抓取；快捷输入单独一个文件。',
    whoMine: '可读写',
    whoShared: '可载入',
    whoDynamic: '只读',
    whoQuick: '可读写',
    fileMine: '私有：只有你自己的提示词。在「我的」里新建、编辑和删除，不会同步给别人。',
    fileShared:
      '团队共享：大家共用的提示词，在「公共」里复制和插入。点右侧「载入默认」可以把插件自带的默认提示词放进这个文件。',
    fileDynamic: '动态：Bot 全网抓取回来的提示词，由 Bot 定时写入，你只能在「公共」里复制和插入。',
    fileQuick:
      '快捷输入：面板顶部那一行的条目。点文字只键入输入框，点右侧图标键入并立即发送；用那一行右侧的铅笔增删和排序。',
    statusLoading: '…',
    statusFailed: (problem: string): string => `读取失败：${problem}`,
    statusCount: (count: number): string => `${count} 条`,
    statusCountRefreshed: (count: number, label: string): string => `${count} 条 · ${label}`,
    statusDefault: (count: number): string => `未创建 · 默认 ${count} 条`,
    saving: '保存中…',
    save: '保存',
    discard: '放弃改动',
    homeDataEmpty: '数据目录不能为空。',
    saved: '已保存，提示词与快捷输入文件会立即重新读取。',
    discarded: '已放弃改动。',
    /**
     * shared.json 行的「载入默认」：只有面板能触发，Bot 不写这个文件。
     * 成功文案放在底栏；失败不加前缀，原样显示工具给的原因。
     * 确认说明里的 {时间戳} 是字面量：备份名要等覆盖完成才知道，成功文案里才是真实的名字。
     */
    loadDefault: {
      button: '载入默认',
      confirmButton: '覆盖（先自动备份）',
      cancel: '取消',
      written: (count: number): string => `已载入 ${count} 条默认提示词。`,
      confirm: (existing: number, total: number): string =>
        `shared.json 已有 ${existing} 条。覆盖会先自动备份为 shared.json.bak-{时间戳}，再写入插件自带的 ${total} 条默认提示词。`,
      overwritten: (backup: string): string => `已覆盖，原文件备份为 ${backup}。`,
    },
  },
}

/**
 * 页面附加文案：以下三组只在面板嵌进页面时出现；DSH 浮层里没有这些动作。
 * 单独导出一份，copy 保持 DSH 浮层的既有文案不变。
 * 页面没有「写入会话输入框」的端口：键入不显示，自动刷新开关只保存设置。
 */
export const pageCopy = {
  page: {
    characters: (count: number): string => `${count} 字`,
    idLabel: '提示词 id',
    openSource: (label: string): string => `打开来源 ${label}`,
    copied: (title: string): string => `已复制「${title}」。`,
    copiedWithUnfilled: (title: string, count: number): string =>
      `已复制「${title}」；其中 ${count} 个变量没填，已保留 {{原样}}。`,
    /** 页面里开关下面的一句：这里不放指令，定时任务在 DSH 的输入框面板里建或删。 */
    autoRefreshSub: '这里只保存开关；定时任务要在 DSH 输入框旁的 magic 面板里建或删。',
    /** 设置文件、数据文件两块说明（只在页面里）。 */
    savedTitle: '设置文件',
    savedSub: '宿主侧的 settings.json，保存后写入这里。',
    storeTitle: '数据文件',
    storeNote:
      '前三个是提示词，dynamic.json 由 Bot 写入；quick.json 是快捷输入；state.json 只存提示词 id 与次数。',
    storeUnavailable: '宿主没有提供可用的数据目录。',
    stateLabel: '使用统计',
  },

  /** 复制前的变量填空对话框（只在页面里；DSH 浮层复制正文原样）。 */
  fill: {
    title: '填写变量',
    intro: (title: string, count: number): string =>
      `「${title}」里有 ${count} 个变量；没填的会保留 {{原样}}。`,
    label: (name: string): string => `变量 ${name}`,
    preview: '成品预览',
    pending: (count: number): string => `还有 ${count} 个变量没填，复制时会保留 {{原样}}。`,
    done: '全部填好了。',
    cancel: '取消',
    confirm: '复制',
  },

  /** 列表下方的使用统计（只在页面里）。 */
  stats: {
    title: '使用统计',
    note: '只记录提示词 id 与次数，不保存正文；数字按当前页签里每条的累计次数现算。',
    copies: '复制总数',
    inserts: '插入总数',
    used: '用过的提示词',
    empty: '还没有使用记录。',
    count: (copies: number, inserts: number): string => `复制 ${copies} · 插入 ${inserts}`,
    lastUsed: (value: string): string => `最后使用 ${value}`,
    insertNote: '页面只记「复制」；「插入」由 DSH 输入框旁的 magic 面板记录。',
  },
}
