// magic-prompt 1.0.1：由 scripts/build.mjs 生成，请勿手改。
window.__ModuleLoader__.load({ id: "magic-prompt", factory: (require) => {
var module = { exports: {} }; var exports = module.exports;
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client/index.ts
var index_exports = {};
__export(index_exports, {
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(index_exports);
var import_react3 = require("react");

// src/client/api.ts
var DEFAULT_URL = "/magic-prompt/call";
var PanelCallError = class extends Error {
  details;
  constructor(message, details) {
    super(message);
    this.name = "PanelCallError";
    this.details = details;
  }
};
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function failureOf(response, payload) {
  const error = isRecord(payload) && isRecord(payload.error) ? payload.error : null;
  const message = error && typeof error.message === "string" && error.message ? error.message : `面板通道返回 HTTP ${response.status}`;
  const details = error && isRecord(error.details) && typeof error.details.message === "string" ? { message: error.details.message } : void 0;
  return new PanelCallError(message, details);
}
async function request(url, fetchImpl, service, name, input, options) {
  const response = await fetchImpl(url, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ service, action: name, input }),
    signal: options?.signal
  });
  let payload;
  try {
    payload = JSON.parse(await response.text());
  } catch {
    throw new PanelCallError(`面板通道返回了无法识别的响应（HTTP ${response.status}）`);
  }
  if (!isRecord(payload) || typeof payload.ok !== "boolean") {
    throw new PanelCallError(`面板通道返回了无法识别的响应（HTTP ${response.status}）`);
  }
  if (!payload.ok || !response.ok) throw failureOf(response, payload);
  return payload.value;
}
function createPanelTools(options = {}) {
  const url = options.url ?? DEFAULT_URL;
  const fetchImpl = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  const action = (service, name) => (input, callOptions2) => request(url, fetchImpl, service, name, input, callOptions2);
  return {
    prompts: {
      "read-settings": action("prompts", "read-settings"),
      "save-settings": action("prompts", "save-settings"),
      "list-mine": action("prompts", "list-mine"),
      "create-prompt": action("prompts", "create-prompt"),
      "update-prompt": action("prompts", "update-prompt"),
      "delete-prompt": action("prompts", "delete-prompt"),
      "list-public": action("prompts", "list-public"),
      "load-default-shared": action(
        "prompts",
        "load-default-shared"
      ),
      "read-quick": action("prompts", "read-quick"),
      "write-quick": action("prompts", "write-quick")
    },
    state: {
      "record-event": action("state", "record-event"),
      "request-refresh": action("state", "request-refresh")
    }
  };
}

// src/client/trigger.tsx
var import_react2 = require("react");
var import_react_dom = require("react-dom");

// src/client/trigger-copy.ts
var copy = {
  triggerLabel: "magic",
  panelLabel: "magic",
  closeLabel: "关闭",
  closeTip: "关闭 · Esc",
  tabMine: "我的",
  tabPublic: "公共",
  tabSettings: "设置",
  searchLabel: "搜索提示词",
  searchPlaceholder: "搜索…",
  newPrompt: "新建提示词",
  allTags: "全部",
  /** 标签或搜索词生效后，筛选行尾显示剩多少条。 */
  filtered: (count) => `筛选出 ${count} 条`,
  empty: "这里还没有提示词。",
  noMatch: "没有匹配的提示词",
  never: "从未",
  failureUnknown: "未知错误",
  /** 写操作已落盘、但紧接着的重读失败时接在结果后面。 */
  rereadFailed: (done, reason) => `${done}但重新读取失败：${reason}`,
  files: {
    mine: "prompts.json",
    shared: "shared.json",
    dynamic: "dynamic.json",
    quick: "quick.json"
  },
  /**
   * 表头下方的快捷输入行：点文字只键入输入框，点右侧图标键入并立即提交。
   * 只有宿主提供了提交入口（DSH 浮层）才显示；页面里没有这一行。
   */
  quick: {
    label: "快捷",
    type: (text) => `键入输入框：${text}`,
    send: (text) => `键入并发送：${text}`,
    edit: "编辑快捷",
    /** 编辑态里还没填文字的行在顶部的预览里显示这个。 */
    empty: "（空）",
    rowLabel: (position) => `快捷 ${position}`,
    placeholder: "要发送的一句话",
    up: "上移",
    down: "下移",
    remove: "删除这一条",
    add: "添加一条",
    cancel: "取消",
    done: "完成",
    sendUnavailable: "宿主没有提供提交入口，没有发送；请手动键入。",
    note: "顶部的快捷行就是预览：文字就是会发送的原文。「完成」写入数据目录的 quick.json。",
    broken: (reason) => `quick.json 读不了（${reason}），先修好或删掉它再保存；现在显示的是默认条目。`,
    saving: "写入中…",
    saved: (total, dropped) => `已写入 quick.json：${total} 条` + (dropped > 0 ? `（去掉 ${dropped} 条空的、重复的或超限的）` : ""),
    saveFailed: (reason) => `没能写入 quick.json：${reason}`,
    readFailed: (reason) => `读取 quick.json 失败：${reason}`
  },
  info: {
    settingsLoading: "读取设置…",
    settingsResolved: (path) => `数据目录 ${path || "（未解析）"}`,
    mineLoading: "读取 prompts.json…",
    mineReady: (count) => `prompts.json · ${count} 条`,
    publicLoading: "读取公共提示词…",
    publicReady: (shared, dynamic, refreshed) => `shared.json ${shared} · 动态 ${dynamic} · 刷新 ${refreshed}`,
    readSettingsFailed: (reason) => `读取设置失败：${reason}`,
    readMineFailed: (reason) => `读取我的提示词失败：${reason}`,
    readPublicFailed: (reason) => `读取公共提示词失败：${reason}`
  },
  refresh: {
    idle: "立即刷新",
    busy: "请求中…",
    requested: "已请求",
    /** 写待办成功、列表还没重读成功时，按钮悬停显示请求时间。 */
    requestedAt: (at) => `已请求 · ${at}`,
    done: "已请求刷新：Bot 下次被唤醒或定时任务到点时处理。",
    rereadFailed: (reason) => `已请求刷新，但重新读取失败：${reason}`,
    notRecorded: "刷新请求没有写进状态文件。",
    failed: (reason) => `请求刷新失败：${reason}`
  },
  origin: {
    sharedReadonly: (name) => `${name} · 只读`,
    dynamic: (source) => source ? `动态 · ${source}` : "动态"
  },
  card: {
    /** 卡片右上角的图标按钮：文字只在 aria-label / title 里。 */
    copy: "复制",
    copied: "已复制",
    insert: "键入输入框",
    edit: "编辑",
    delete: "删除",
    confirmDelete: "再点一次确认删除",
    /** 有提示的卡片才有的图标：点开或收起卡片上的提示浮层。 */
    tips: "提示",
    /** 公共卡片才有的图标：把这一条原样追加到 prompts.json。 */
    add: "添加到我的",
    added: "已添加到我的",
    addDone: (title) => `已添加到 prompts.json：「${title}」`,
    /** 悬浮详情里的统计：图标加数字，悬停或读屏时读这句。 */
    uses: (inserts, copies) => `插入 ${inserts} · 复制 ${copies}`
  },
  guard: {
    close: "有未保存的改动：先保存或放弃，再关闭。",
    editor: "编辑器里还有没保存的内容：先保存或取消。",
    settings: "设置里有未保存的改动：先保存或放弃，再切换。",
    quick: "快捷输入还有没保存的改动：先完成或取消。"
  },
  clipboard: {
    unsupported: "浏览器不支持剪贴板。",
    rejected: "复制失败：浏览器拒绝了剪贴板访问。"
  },
  insert: {
    unavailable: "当前会话的输入框不可用，没有可插入的位置。",
    rejected: "草稿已变化或输入框已锁定，没有插入；请重试。"
  },
  /**
   * 自动刷新开关保存后放进输入框的指令：用户发送后由 Bot 建任务或删任务，面板自己不调宿主。
   * 建任务指令的任务名与频率是固定的，删任务指令点名同一个任务名，并要求 Bot 回报结果。
   * 建任务指令里不写数据目录的路径：目录由用户在设置里配置，Bot 运行时从 read-refresh-context
   * 返回的 homeDataResolved 取；目录不可用时按 homeDataCheck 的说明结束。
   */
  schedule: {
    taskName: "刷新 magic-prompt 动态提示词",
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

删除后请用一句话告诉我结果：删掉了几个；如果没有找到同名任务，或者删除失败，也请说明原因。`
  },
  editor: {
    titleLabel: "标题",
    tagsLabel: "标签",
    textLabel: "正文",
    tipsLabel: "提示",
    titlePlaceholder: "标题",
    tagsPlaceholder: "标签，逗号分隔，最多 8 个",
    textPlaceholder: "正文，可用 {{变量}}",
    tipsPlaceholder: "来源、用法等，可留空",
    variablesFound: (count) => `{{变量}} ${count} 个`,
    variablesNone: "没有 {{变量}}",
    saving: "保存中…",
    save: "保存",
    cancel: "取消",
    discard: "放弃改动",
    saveHint: "⌘/Ctrl + Enter 保存",
    titleEmpty: "标题不能为空。",
    titleLong: "标题最多 200 个字符。",
    textEmpty: "正文不能为空。",
    textLong: "正文最多 8192 个字符。",
    tipsLong: "提示最多 8192 个字符。",
    tagLong: (name) => `每个标签最多 32 个字符：「${name}」太长了。`,
    tagsTooMany: (count) => `标签最多 8 个（现在 ${count} 个）。`,
    created: (title) => `已写入 prompts.json：「${title}」`,
    updated: (title, recount) => `已更新 prompts.json：「${title}」${recount ? "（统计从 0 重计）" : ""}`,
    removed: (title) => `已从 prompts.json 删除：「${title}」`
  },
  /**
   * 设置页：每个分区是「标题 + 副标题 + 卡片」。
   * 标题 14/600，副标题与说明 12/400；文件名和状态是卡片里的主信息。
   */
  settings: {
    homeDataLabel: "数据目录",
    homeDataSub: "提示词文件都放在这个目录里。",
    homeDataPlaceholder: "~/.magic-prompt",
    autoRefreshLabel: "自动刷新",
    autoRefreshSub: "打开并保存后，输入框里会出现建任务的指令，发送即可。",
    taskInfo: "任务「刷新 magic-prompt 动态提示词」· 每天 08:00（北京时间）",
    autoOn: "已开启",
    autoOff: "已关闭",
    lastRefreshed: (label) => ` · 上次刷新 ${label}`,
    pendingRequest: " · 有待处理的请求",
    /** 数据目录输入框下方的校验结果行：图标 + 解析后的路径 + 结论。 */
    checkOk: "可用",
    checkMissing: "目录还不存在，首次写入时自动创建",
    checkSyntaxOk: "格式正确，保存后检查目录",
    checkPending: "保存后检查目录是否可用",
    /** 编辑中只做语法校验；原因与 Tool 的 messages 同句，保存时仍以 Tool 为准。 */
    errorHomeDataControl: "输入里有不可见的控制字符，请重新填写。",
    errorHomeDataDotDot: "HOME DATA 目录不能包含 .. 段。",
    errorHomeDataLong: "HOME DATA 目录不能超过 4096 个字符。",
    errorHomeDataShape: "HOME DATA 目录必须是绝对路径，或以 ~、~/ 或 ~\\ 开头。",
    errorHomeDataWindowsChar: 'HOME DATA 目录不能包含 < > " | ? * 这些字符（Windows 不允许）。',
    errorHomeDataWindowsColon: "HOME DATA 目录除盘符外不能包含冒号（Windows 会把它当成备用数据流）。",
    errorHomeDataWindowsTail: "HOME DATA 目录的每一段都不能以 . 或空格结尾（Windows 会悄悄去掉）。",
    errorHomeDataWindowsLong: "HOME DATA 目录解析后加上文件名超过 259 个字符（Windows 的路径上限），请换一个更短的目录。",
    scheduleQueued: "指令已放入输入框，发送后生效。",
    scheduleFailed: (reason) => `设置已保存，但没能把指令放进输入框：${reason}`,
    filesTitle: "提示词文件",
    filesSub: "文件名固定，不能单独配置。",
    filesLayers: "提示词分三层：私有、团队共享、动态抓取；快捷输入单独一个文件。",
    whoMine: "可读写",
    whoShared: "可载入",
    whoDynamic: "只读",
    whoQuick: "可读写",
    fileMine: "私有：只有你自己的提示词。在「我的」里新建、编辑和删除，不会同步给别人。",
    fileShared: "团队共享：大家共用的提示词，在「公共」里复制和插入。点右侧「载入默认」可以把插件自带的默认提示词放进这个文件。",
    fileDynamic: "动态：Bot 全网抓取回来的提示词，由 Bot 定时写入，你只能在「公共」里复制和插入。",
    fileQuick: "快捷输入：面板顶部那一行的条目。点文字只键入输入框，点右侧图标键入并立即发送；用那一行右侧的铅笔增删和排序。",
    statusLoading: "…",
    statusFailed: (problem) => `读取失败：${problem}`,
    statusCount: (count) => `${count} 条`,
    statusCountRefreshed: (count, label) => `${count} 条 · ${label}`,
    statusDefault: (count) => `未创建 · 默认 ${count} 条`,
    saving: "保存中…",
    save: "保存",
    discard: "放弃改动",
    homeDataEmpty: "数据目录不能为空。",
    saved: "已保存，提示词与快捷输入文件会立即重新读取。",
    discarded: "已放弃改动。",
    /**
     * shared.json 行的「载入默认」：只有面板能触发，Bot 不写这个文件。
     * 成功文案放在底栏；失败不加前缀，原样显示工具给的原因。
     * 确认说明里的 {时间戳} 是字面量：备份名要等覆盖完成才知道，成功文案里才是真实的名字。
     */
    loadDefault: {
      button: "载入默认",
      confirmButton: "覆盖（先自动备份）",
      cancel: "取消",
      written: (count) => `已载入 ${count} 条默认提示词。`,
      confirm: (existing, total) => `shared.json 已有 ${existing} 条。覆盖会先自动备份为 shared.json.bak-{时间戳}，再写入插件自带的 ${total} 条默认提示词。`,
      overwritten: (backup) => `已覆盖，原文件备份为 ${backup}。`
    }
  }
};
var pageCopy = {
  page: {
    characters: (count) => `${count} 字`,
    idLabel: "提示词 id",
    openSource: (label) => `打开来源 ${label}`,
    copied: (title) => `已复制「${title}」。`,
    copiedWithUnfilled: (title, count) => `已复制「${title}」；其中 ${count} 个变量没填，已保留 {{原样}}。`,
    /** 页面里开关下面的一句：这里不放指令，定时任务在 DSH 的输入框面板里建或删。 */
    autoRefreshSub: "这里只保存开关；定时任务要在 DSH 输入框旁的 magic 面板里建或删。",
    /** 设置文件、数据文件两块说明（只在页面里）。 */
    savedTitle: "设置文件",
    savedSub: "宿主侧的 settings.json，保存后写入这里。",
    storeTitle: "数据文件",
    storeNote: "前三个是提示词，dynamic.json 由 Bot 写入；quick.json 是快捷输入；state.json 只存提示词 id 与次数。",
    storeUnavailable: "宿主没有提供可用的数据目录。",
    stateLabel: "使用统计"
  },
  /** 复制前的变量填空对话框（只在页面里；DSH 浮层复制正文原样）。 */
  fill: {
    title: "填写变量",
    intro: (title, count) => `「${title}」里有 ${count} 个变量；没填的会保留 {{原样}}。`,
    label: (name) => `变量 ${name}`,
    preview: "成品预览",
    pending: (count) => `还有 ${count} 个变量没填，复制时会保留 {{原样}}。`,
    done: "全部填好了。",
    cancel: "取消",
    confirm: "复制"
  },
  /** 列表下方的使用统计（只在页面里）。 */
  stats: {
    title: "使用统计",
    note: "只记录提示词 id 与次数，不保存正文；数字按当前页签里每条的累计次数现算。",
    copies: "复制总数",
    inserts: "插入总数",
    used: "用过的提示词",
    empty: "还没有使用记录。",
    count: (copies, inserts) => `复制 ${copies} · 插入 ${inserts}`,
    lastUsed: (value) => `最后使用 ${value}`,
    insertNote: "页面只记「复制」；「插入」由 DSH 输入框旁的 magic 面板记录。"
  }
};

// src/client/trigger-dom.ts
var COMPOSER_INPUT = 'textarea, [contenteditable="true"]';
var COMPOSER_SEAT = "[data-composer-seat]";
var PROBE_ROWS = [0.25, 0.5, 0.75];
var PROBE_STEPS = 12;
function findComposer(el) {
  let node = el;
  while (node && node !== document.body) {
    if (node.querySelector(COMPOSER_INPUT)) {
      const rect = node.getBoundingClientRect();
      if (rect.width >= 360) return node;
    }
    node = node.parentElement;
  }
  return null;
}
function composerSeat(el) {
  const composer = findComposer(el);
  if (!composer || typeof composer.closest !== "function") return null;
  return composer.closest(COMPOSER_SEAT);
}
function topmostAt(x, y) {
  for (const hit of document.elementsFromPoint(x, y)) {
    if (typeof hit.closest === "function" && hit.closest(".mpc-root")) continue;
    return hit;
  }
  return null;
}
function shownAt(node, rows, x) {
  return rows.some((y) => {
    const top = topmostAt(x, y);
    return top !== null && (top === node || node.contains(top));
  });
}
function boundary(shown, a, b) {
  let yes = a;
  let no = b;
  for (let step = 0; step < PROBE_STEPS; step += 1) {
    const mid = (yes + no) / 2;
    if (shown(mid)) yes = mid;
    else no = mid;
  }
  return yes;
}
function visibleSpan(node, rect) {
  const left = rect.left;
  const right = rect.left + rect.width;
  if (typeof document.elementsFromPoint !== "function" || rect.width < 4 || rect.height <= 0)
    return { left, right };
  const rows = PROBE_ROWS.map((ratio) => rect.top + rect.height * ratio);
  const shown = (x) => shownAt(node, rows, x);
  const first = left + 1;
  const last = right - 1;
  const from = shown(first) ? first : shown(last) ? boundary(shown, last, first) : null;
  const to = shown(last) ? last : shown(first) ? boundary(shown, first, last) : null;
  if (from === null || to === null || to - from < 1) return { left, right };
  return { left: from === first ? left : from, right: to === last ? right : to };
}
function findPanelAnchor(el) {
  const node = findComposer(el);
  if (!node) return el ? el.getBoundingClientRect() : null;
  const rect = node.getBoundingClientRect();
  const seat = composerSeat(el);
  const top = seat ? Math.min(seat.getBoundingClientRect().top, rect.top) : rect.top;
  const span = visibleSpan(node, rect);
  return { top, left: span.left, width: span.right - span.left };
}
function composerInput(el) {
  const box = findComposer(el);
  return box ? box.querySelector(COMPOSER_INPUT) : null;
}
function draftText(el) {
  const input = composerInput(el);
  if (!input) return null;
  const value = input.value;
  if (typeof value === "string") return value;
  const blocks = input.children;
  if (!blocks || blocks.length === 0)
    return typeof input.textContent === "string" ? input.textContent : null;
  const parts = [];
  for (const block of Array.from(blocks)) parts.push(block.textContent ?? "");
  return parts.join("\n");
}
function focusQuietly(el) {
  if (!el || typeof el.focus !== "function") return;
  try {
    el.focus({ preventScroll: true });
  } catch {
  }
}
function holds(host, target) {
  if (!host) return false;
  if (host === target) return true;
  return typeof host.contains === "function" && host.contains(target);
}
function insideComposer(el, target) {
  const composer = findComposer(el);
  if (!composer) return false;
  return holds(composer, target) || holds(composerInput(el), target);
}

// src/client/trigger-icon.tsx
var import_jsx_runtime = require("react/jsx-runtime");
var outline = {
  viewBox: "0 0 24 24",
  width: 16,
  height: 16,
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.7,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
  focusable: "false"
};
function Outline(props) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { ...outline, children: props.children });
}
function SparkleIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "svg",
    {
      viewBox: "0 0 24 24",
      width: "16",
      height: "16",
      fill: "currentColor",
      "aria-hidden": "true",
      focusable: "false",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M11 1.6 Q12.7 7.8 19.5 9.3 Q12.7 10.8 11 17 Q9.3 10.8 2.5 9.3 Q9.3 7.8 11 1.6Z" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M17.8 16.5 Q18.5 19 21.5 19.6 Q18.5 20.2 17.8 22.7 Q17.1 20.2 14.1 19.6 Q17.1 19 17.8 16.5Z" })
      ]
    }
  );
}
function CloseIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Outline, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M6.5 6.5l11 11M17.5 6.5l-11 11" }) });
}
function PlusIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Outline, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M12 5.5v13M5.5 12h13" }) });
}
function PencilIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Outline, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M4.5 19.5l.9-3.9L16.6 4.4a1.9 1.9 0 0 1 2.7 2.7L8.1 18.3l-3.6 1.2z" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M14.8 6.2l3 3" })
  ] });
}
function TrashIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Outline, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M4.5 7h15" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M9.5 7V5.6a1.1 1.1 0 0 1 1.1-1.1h2.8a1.1 1.1 0 0 1 1.1 1.1V7" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M6.6 7l.7 11.2a1.5 1.5 0 0 0 1.5 1.3h6.4a1.5 1.5 0 0 0 1.5-1.3L17.4 7" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M10.2 11v4.5M13.8 11v4.5" })
  ] });
}
function CopyIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Outline, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "8.5", y: "8.5", width: "11", height: "11", rx: "1.8" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M15.5 5.8A2 2 0 0 0 13.7 4.5H6.3a1.8 1.8 0 0 0-1.8 1.8v7.4a2 2 0 0 0 1.3 1.8" })
  ] });
}
function CheckIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Outline, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M5 12.8l4.4 4.4L19 7.5" }) });
}
function AddIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Outline, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M4.5 6.5h10M4.5 11.5h10M4.5 16.5h5.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M17.5 13.5v7M14 17h7" })
  ] });
}
function InsertIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Outline, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "2.75", y: "5", width: "18.5", height: "14", rx: "2.6" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M12 8.7v6.6M10.6 8.7h2.8M10.6 15.3h2.8" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M6.3 12h1.5M16.2 12h1.5" })
  ] });
}
function TipsIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Outline, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "12", cy: "12", r: "8.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M12 11v5.2" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M12 7.9v.1" })
  ] });
}
function LockIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Outline, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "5.5", y: "10.5", width: "13", height: "9", rx: "2" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" })
  ] });
}
function CheckCircleIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Outline, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "12", cy: "12", r: "8.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M8.3 12.3l2.6 2.6 4.8-5.2" })
  ] });
}
function CrossIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Outline, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "12", cy: "12", r: "8.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M9.4 9.4l5.2 5.2M14.6 9.4l-5.2 5.2" })
  ] });
}
function RefreshIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Outline, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M20.5 12a8.5 8.5 0 1 1-2.5-6" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M20.5 4v5h-5" })
  ] });
}
function UndoIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Outline, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M3.5 12a8.5 8.5 0 1 0 2.5-6" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M3.5 4v5h5" })
  ] });
}
function SearchIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Outline, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "11", cy: "11", r: "6.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M15.8 15.8L20 20" })
  ] });
}
function SendIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Outline, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M12 19V5.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M6.5 10.5L12 5l5.5 5.5" })
  ] });
}
function UpIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Outline, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M6.5 14.5L12 9l5.5 5.5" }) });
}
function DownIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Outline, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M6.5 9.5L12 15l5.5-5.5" }) });
}

// src/client/trigger-model.ts
var TABS = [
  { id: "mine", label: copy.tabMine },
  { id: "public", label: copy.tabPublic },
  { id: "settings", label: copy.tabSettings }
];
var ContractError = class extends Error {
  constructor(what) {
    super(`工具返回的数据不符合合同：${what}`);
    this.name = "ContractError";
  }
};
function isRecord2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function reader(value, what) {
  if (!isRecord2(value)) throw new ContractError(`${what} 不是对象`);
  const source = value;
  const at = (key) => `${what}.${key}`;
  return {
    raw(key) {
      return source[key];
    },
    text(key) {
      const item = source[key];
      if (typeof item !== "string") throw new ContractError(`${at(key)} 不是字符串`);
      return item;
    },
    flag(key) {
      const item = source[key];
      if (typeof item !== "boolean") throw new ContractError(`${at(key)} 不是布尔值`);
      return item;
    },
    count(key) {
      const item = source[key];
      if (typeof item !== "number" || !Number.isInteger(item) || item < 0)
        throw new ContractError(`${at(key)} 不是非负整数`);
      return item;
    },
    strings(key) {
      const item = source[key];
      if (!Array.isArray(item)) throw new ContractError(`${at(key)} 不是数组`);
      return item.map((entry, index) => {
        if (typeof entry !== "string") throw new ContractError(`${at(key)}[${index}] 不是字符串`);
        return entry;
      });
    },
    objects(key) {
      const item = source[key];
      if (!Array.isArray(item)) throw new ContractError(`${at(key)} 不是数组`);
      return item;
    },
    child(key) {
      return reader(source[key], at(key));
    }
  };
}
function promptRow(value, what) {
  const row = reader(value, what);
  return {
    id: row.text("id"),
    title: row.text("title"),
    text: row.text("text"),
    tags: row.strings("tags"),
    copies: row.count("copies"),
    inserts: row.count("inserts")
  };
}
function originRow(value, what) {
  const row = reader(value, what);
  return { source: row.text("source"), url: row.text("url"), fetchedAt: row.text("fetchedAt") };
}
function dynamicRow(value, what) {
  const row = reader(value, what);
  return { ...promptRow(value, what), tips: row.text("tips"), ...originRow(value, what) };
}
function mineRow(value, what) {
  const row = reader(value, what);
  return { ...promptRow(value, what), tips: row.text("tips"), ...originRow(value, what) };
}
function sharedRow(value, what) {
  const row = reader(value, what);
  return { ...promptRow(value, what), tips: row.text("tips"), ...originRow(value, what) };
}
function refreshFrom(root) {
  const last = root.child("lastResult");
  return {
    requestedAt: root.text("requestedAt"),
    refreshedAt: root.text("refreshedAt"),
    lastResult: {
      present: last.flag("present"),
      ok: last.flag("ok"),
      at: last.text("at"),
      message: last.text("message")
    }
  };
}
function platformOf(value, what) {
  if (value === "win32" || value === "posix") return value;
  throw new ContractError(`${what} 不是 win32 或 posix`);
}
function checkStatusOf(value, what) {
  if (value === "ok" || value === "missing" || value === "not-directory" || value === "unwritable" || value === "invalid")
    return value;
  throw new ContractError(`${what} 不是已知的数据目录检查状态`);
}
function parseSettings(value) {
  const root = reader(value, "read-settings");
  const snapshot = {
    settingsRoot: root.text("settingsRoot"),
    settingsPath: root.text("settingsPath"),
    homeData: root.text("homeData"),
    autoRefresh: root.flag("autoRefresh"),
    homeDataResolved: root.text("homeDataResolved"),
    problem: root.text("problem"),
    platform: platformOf(root.raw("platform"), "read-settings.platform")
  };
  const check = root.child("homeDataCheck");
  return {
    ...snapshot,
    homeDataCheck: {
      status: checkStatusOf(check.raw("status"), "read-settings.homeDataCheck.status"),
      message: check.text("message")
    }
  };
}
function parseMine(value) {
  const root = reader(value, "list-mine");
  return {
    homeDataResolved: root.text("homeDataResolved"),
    path: root.text("path"),
    prompts: root.objects("prompts").map((item, index) => mineRow(item, `list-mine.prompts[${index}]`)),
    problem: root.text("problem"),
    statsProblem: root.text("statsProblem")
  };
}
function parsePublic(value) {
  const root = reader(value, "list-public");
  const shared = root.child("shared");
  const dynamic = root.child("dynamic");
  return {
    homeDataResolved: root.text("homeDataResolved"),
    shared: {
      path: shared.text("path"),
      prompts: shared.objects("prompts").map((item, index) => sharedRow(item, `list-public.shared.prompts[${index}]`)),
      problem: shared.text("problem")
    },
    dynamic: {
      path: dynamic.text("path"),
      updatedAt: dynamic.text("updatedAt"),
      prompts: dynamic.objects("prompts").map((item, index) => dynamicRow(item, `list-public.dynamic.prompts[${index}]`)),
      problem: dynamic.text("problem")
    },
    refresh: refreshFrom(root.child("refresh")),
    statsProblem: root.text("statsProblem")
  };
}
function parseWrite(value, what) {
  const root = reader(value, what);
  return { id: root.text("id"), path: root.text("path"), total: root.count("total") };
}
function parseUsage(value) {
  const root = reader(value, "record-event");
  return {
    id: root.text("id"),
    copies: root.count("copies"),
    inserts: root.count("inserts"),
    lastUsedAt: root.text("lastUsedAt")
  };
}
function parseLoadDefault(value) {
  const root = reader(value, "load-default-shared");
  const status = root.raw("status");
  if (status !== "written" && status !== "confirm" && status !== "overwritten")
    throw new ContractError("load-default-shared.status 不是已知的结果");
  return {
    status,
    path: root.text("path"),
    existing: root.count("existing"),
    total: root.count("total"),
    backup: root.text("backup")
  };
}
function requestedAtOf(value) {
  if (!isRecord2(value)) return "";
  const at = value.requestedAt;
  return typeof at === "string" ? at : "";
}
function readHost(value) {
  const source = isRecord2(value) ? value : null;
  const sessionId = source && typeof source.sessionId === "string" ? source.sessionId : "";
  const actions = source && isRecord2(source.inputActions) ? source.inputActions : null;
  if (!actions || typeof actions.captureInsertion !== "function" || typeof actions.insertText !== "function") {
    return { inputActions: null, sessionId };
  }
  const captureInsertion = actions.captureInsertion;
  const insertText = actions.insertText;
  const submit = typeof actions.submit === "function" ? actions.submit : null;
  return {
    sessionId,
    inputActions: {
      captureInsertion: () => captureInsertion.call(actions),
      insertText: (text, span) => insertText.call(actions, text, span),
      ...submit ? { submit: () => submit.call(actions) } : {}
    }
  };
}
function insertInto(actions, text) {
  if (!actions) return { ok: false, reason: "unavailable" };
  try {
    const span = actions.captureInsertion();
    return actions.insertText(text, span) === true ? { ok: true } : { ok: false, reason: "rejected" };
  } catch (failure) {
    return { ok: false, reason: "threw", failure };
  }
}
function spanOffset(span, key, fallback) {
  const value = isRecord2(span) ? span[key] : void 0;
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}
function sendBody(text, span, draft) {
  const start = spanOffset(span, "start", 0);
  const end = spanOffset(span, "end", start);
  const after = draft !== null && draft.slice(end).trim() !== "";
  return `${start > 0 ? "\n" : ""}${text}${after ? "\n" : ""}`;
}
function sendInto(actions, text, draft = null) {
  if (!actions || typeof actions.submit !== "function") return { ok: false, reason: "unavailable" };
  try {
    const span = actions.captureInsertion();
    if (actions.insertText(sendBody(text, span, draft), span) !== true)
      return { ok: false, reason: "rejected" };
    actions.submit();
    return { ok: true };
  } catch (failure) {
    return { ok: false, reason: "threw", failure };
  }
}
var QUICK_LIMIT = 12;
var DEFAULT_QUICK = ["继续", "好的", "确认", "下一步"];
function parseQuick(value) {
  const root = reader(value, "read-quick");
  return {
    homeDataResolved: root.text("homeDataResolved"),
    path: root.text("path"),
    quick: root.objects("quick").map((item, index) => reader(item, `read-quick.quick[${index}]`).text("text")),
    missing: root.flag("missing"),
    problem: root.text("problem")
  };
}
function parseQuickWrite(value) {
  const root = reader(value, "write-quick");
  return { path: root.text("path"), total: root.count("total") };
}
function quickEntries(snapshot) {
  if (!snapshot || snapshot.missing || snapshot.problem) return [...DEFAULT_QUICK];
  return [...snapshot.quick];
}
function normalizeQuickTexts(texts) {
  const kept = [];
  let dropped = 0;
  for (const raw of texts) {
    const text = raw.replace(/\r\n?/g, "\n").trim();
    if (!text || kept.includes(text) || kept.length >= QUICK_LIMIT) {
      dropped += 1;
      continue;
    }
    kept.push(text);
  }
  return { texts: kept, dropped };
}
function variablePattern() {
  return /\{\{([^}]+)\}\}/g;
}
function variablesOf(text) {
  const found = [];
  for (const match of text.matchAll(variablePattern())) {
    const name = match[1].trim();
    if (name && !found.includes(name)) found.push(name);
  }
  return found;
}
function formatTime(iso, now = /* @__PURE__ */ new Date()) {
  if (!iso) return copy.never;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (value) => String(value).padStart(2, "0");
  const hm = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const sameDay = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  return sameDay ? hm : `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${hm}`;
}
function fileName(path, fallback, platform = "posix") {
  const name = path.split(platform === "win32" ? /[\\/]/ : "/").filter(Boolean).pop();
  return name || fallback;
}
function mineCards(mine, platform = "posix") {
  if (!mine) return [];
  const name = fileName(mine.path, copy.files.mine, platform);
  return mine.prompts.map((item) => ({
    id: item.id,
    title: item.title,
    text: item.text,
    tips: item.tips,
    tags: item.tags,
    origin: name,
    originTitle: mine.path || name,
    editable: true,
    locked: false
  }));
}
function publicCards(pub, platform = "posix") {
  if (!pub) return [];
  const sharedName = fileName(pub.shared.path, copy.files.shared, platform);
  const dynamicPath = pub.dynamic.path || copy.files.dynamic;
  return [
    ...pub.shared.prompts.map((item) => ({
      id: item.id,
      title: item.title,
      text: item.text,
      tips: item.tips,
      tags: item.tags,
      origin: copy.origin.sharedReadonly(sharedName),
      originTitle: pub.shared.path || sharedName,
      editable: false,
      locked: true
    })),
    ...pub.dynamic.prompts.map((item) => ({
      id: item.id,
      title: item.title,
      text: item.text,
      tips: item.tips,
      tags: item.tags,
      origin: copy.origin.dynamic(item.source),
      originTitle: dynamicPath,
      editable: false,
      locked: false
    }))
  ];
}
function promptKey(title, text) {
  return `${title.replace(/\r\n?/g, "\n").trim()}\0${text.replace(/\r\n?/g, "\n").trim()}`;
}
function addedCardIds(cards, mine) {
  const keys = new Set((mine?.prompts ?? []).map((item) => promptKey(item.title, item.text)));
  return new Set(
    cards.filter((item) => !item.editable && keys.has(promptKey(item.title, item.text))).map((item) => item.id)
  );
}
function cardsOf(tab, mine, pub, platform = "posix") {
  if (tab === "mine") return mineCards(mine, platform);
  if (tab === "public") return publicCards(pub, platform);
  return [];
}
function matchesQuery(item, needle) {
  if (!needle) return true;
  return item.title.toLowerCase().includes(needle) || item.text.toLowerCase().includes(needle) || item.tags.some((name) => name.toLowerCase().includes(needle));
}
function searchNeedle(query) {
  return query.trim().toLowerCase();
}
function filterCards(items, tag, needle) {
  return items.filter((item) => (!tag || item.tags.includes(tag)) && matchesQuery(item, needle));
}
function tagCounts(items) {
  const count = /* @__PURE__ */ new Map();
  for (const item of items) {
    for (const name of item.tags) count.set(name, (count.get(name) ?? 0) + 1);
  }
  return [...count.entries()].sort(
    (left, right) => right[1] !== left[1] ? right[1] - left[1] : left[0].localeCompare(right[0], "zh")
  ).map(([name, n]) => ({ name, count: n }));
}
function clampIndex(active, length) {
  return length ? Math.min(active, length - 1) : 0;
}
function stepIndex(active, length, step) {
  if (length <= 0) return 0;
  const current = clampIndex(active, length);
  return ((current + step) % length + length) % length;
}
function columnCount(gridTemplateColumns) {
  const tracks = gridTemplateColumns.trim().split(/\s+/).filter(Boolean);
  return tracks.length > 0 && tracks[0] !== "none" ? tracks.length : 1;
}
var LIMITS = { title: 200, text: 8192, tips: 8192, tag: 32, tags: 8 };
function draftFrom(card) {
  return card ? {
    id: card.id,
    title: card.title,
    tags: card.tags.join(", "),
    text: card.text,
    tips: card.tips,
    dirty: false
  } : { id: null, title: "", tags: "", text: "", tips: "", dirty: false };
}
function draftWith(draft, field, value) {
  const next = field === "title" ? { ...draft, title: value } : field === "tags" ? { ...draft, tags: value } : field === "text" ? { ...draft, text: value } : { ...draft, tips: value };
  return {
    ...next,
    dirty: [next.title, next.tags, next.text, next.tips].some((item) => item.trim() !== "")
  };
}
function parseTags(raw) {
  return [
    ...new Set(
      raw.split(/[,，]/).map((name) => name.trim()).filter(Boolean)
    )
  ];
}
function checkDraft(draft) {
  const title = draft.title.trim();
  const text = draft.text;
  const tips = draft.tips;
  const tags = parseTags(draft.tags);
  if (!title) return { ok: false, problem: copy.editor.titleEmpty };
  if (title.length > LIMITS.title) return { ok: false, problem: copy.editor.titleLong };
  if (!text.trim()) return { ok: false, problem: copy.editor.textEmpty };
  if (text.length > LIMITS.text) return { ok: false, problem: copy.editor.textLong };
  if (tips.length > LIMITS.tips) return { ok: false, problem: copy.editor.tipsLong };
  const tooLong = tags.find((name) => name.length > LIMITS.tag);
  if (tooLong) return { ok: false, problem: copy.editor.tagLong(tooLong) };
  if (tags.length > LIMITS.tags) return { ok: false, problem: copy.editor.tagsTooMany(tags.length) };
  return { ok: true, title, text, tips, tags };
}
function formOf(snapshot) {
  return { homeData: snapshot.homeData, autoRefresh: snapshot.autoRefresh };
}
function formWith(form, patch) {
  return { ...form ?? { homeData: "", autoRefresh: false }, ...patch };
}
function settingsDirty(settings, form) {
  if (!settings || !form) return false;
  return form.homeData !== settings.homeData || form.autoRefresh !== settings.autoRefresh;
}
var MAX_HOME_DATA = 4096;
var WINDOWS_MAX_PATH = 259;
var LONGEST_FILE_NAME = 54;
function looksAbsolute(value, platform) {
  if (value === "~" || value.startsWith("~/") || value.startsWith("~\\")) return true;
  if (value.startsWith("/")) return true;
  if (platform !== "win32") return false;
  return value.startsWith("\\") || /^[A-Za-z]:[\\/]/.test(value);
}
function hasControl(value) {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 32 || code === 127) return true;
  }
  return false;
}
function hasDotDotSegment(value) {
  return value.split(/[\\/]/).includes("..");
}
function windowsSegments(value) {
  const tilde = value === "~" || value.startsWith("~/") || value.startsWith("~\\");
  let body = tilde ? value.slice(2) : value;
  const absolute = /^[A-Za-z]:[\\/]/.test(body) || body.startsWith("\\\\") || body.startsWith("//");
  if (tilde && !absolute) body = body.replace(/^[\\/]+/, "");
  return body.split(/[\\/]/).filter((segment) => segment !== "" && segment !== ".");
}
function windowsLength(value, segments) {
  const drive = /^[A-Za-z]:$/.test(segments[0] ?? "");
  const unc = !drive && (value.startsWith("\\\\") || value.startsWith("//"));
  const body = segments.reduce(
    (sum, segment, index) => sum + (drive && index === 0 ? 0 : segment.length),
    0
  );
  return (unc ? 2 : drive ? 2 : 1) + body + Math.max(0, segments.length - 1);
}
function windowsProblem(value) {
  if (/^~[\\/]+[A-Za-z]:/.test(value)) return copy.settings.errorHomeDataWindowsColon;
  const segments = windowsSegments(value);
  for (const [index, segment] of segments.entries()) {
    if (index === 0 && /^[A-Za-z]:$/.test(segment)) continue;
    if (segment.includes(":")) return copy.settings.errorHomeDataWindowsColon;
    if (/[<>""|?*]/.test(segment)) return copy.settings.errorHomeDataWindowsChar;
    if (/[. ]$/.test(segment)) return copy.settings.errorHomeDataWindowsTail;
  }
  if (value.startsWith("~")) return "";
  if (windowsLength(value, segments) + 1 + LONGEST_FILE_NAME > WINDOWS_MAX_PATH)
    return copy.settings.errorHomeDataWindowsLong;
  return "";
}
function checkHomeData(value, platform) {
  const homeData = value.trim();
  if (!homeData) return copy.settings.homeDataEmpty;
  if (hasControl(homeData)) return copy.settings.errorHomeDataControl;
  if (hasDotDotSegment(homeData)) return copy.settings.errorHomeDataDotDot;
  if (homeData.length > MAX_HOME_DATA) return copy.settings.errorHomeDataLong;
  if (!looksAbsolute(homeData, platform)) return copy.settings.errorHomeDataShape;
  return platform === "win32" ? windowsProblem(homeData) : "";
}
function pathCheckOf(status, icon, path, text) {
  return { status, icon, path, text, title: path ? `${path} · ${text}` : text };
}
function pathCheck(settings, draft) {
  if (!settings) return pathCheckOf("", "none", "", copy.settings.checkPending);
  if (draft === settings.homeData) {
    const { status, message } = settings.homeDataCheck;
    const path = settings.homeDataResolved;
    if (status === "ok") return pathCheckOf("ok", "check", path, copy.settings.checkOk);
    if (status === "missing")
      return pathCheckOf("missing", "info", path, copy.settings.checkMissing);
    return pathCheckOf("bad", "cross", path, message);
  }
  const problem = checkHomeData(draft, settings.platform);
  if (problem) return pathCheckOf("bad", "cross", "", problem);
  return pathCheckOf("ok", "info", draft.trim(), copy.settings.checkSyntaxOk);
}
function scheduleQuery(on) {
  return on ? copy.schedule.create : copy.schedule.remove;
}
function leaveProblem(kind, dirtyEditor, dirtySettings, dirtyQuick = false) {
  if (kind === "close") return dirtyEditor || dirtySettings || dirtyQuick ? copy.guard.close : "";
  if (dirtyEditor) return copy.guard.editor;
  if (dirtyQuick) return copy.guard.quick;
  if (kind === "tab" && dirtySettings) return copy.guard.settings;
  return "";
}
function refreshRequested(pub) {
  return Boolean(pub && pub.refresh.requestedAt);
}
function refreshLabel(pub, now) {
  return formatTime(pub ? pub.refresh.refreshedAt : "", now);
}
function infoLine(input) {
  const { notice, tab, mode, editorVariables, settings, mine, pub, refreshedLabel } = input;
  if (notice) return { tone: notice.tone, text: notice.text };
  if (mode === "edit") {
    const variables = editorVariables > 0 ? copy.editor.variablesFound(editorVariables) : copy.editor.variablesNone;
    return { tone: "", text: `${variables} · ${copy.editor.saveHint}` };
  }
  if (tab === "settings") {
    if (!settings) return { tone: "", text: copy.info.settingsLoading };
    if (settings.problem) return { tone: "warn", text: settings.problem };
    return { tone: "", text: copy.info.settingsResolved(settings.homeDataResolved) };
  }
  if (tab === "mine") {
    if (!mine) return { tone: "", text: copy.info.mineLoading };
    if (mine.problem) return { tone: "warn", text: mine.problem };
    return { tone: "", text: copy.info.mineReady(mine.prompts.length) };
  }
  if (!pub) return { tone: "", text: copy.info.publicLoading };
  const problem = pub.shared.problem || pub.dynamic.problem || pub.statsProblem;
  if (problem) return { tone: "warn", text: problem };
  return {
    tone: "",
    text: copy.info.publicReady(
      pub.shared.prompts.length,
      pub.dynamic.prompts.length,
      refreshedLabel
    )
  };
}
function fileRows(mine, pub, refreshedLabel, quick = null) {
  const row = (name, who, desc, file, status) => {
    const problem = file ? file.problem : "";
    return {
      name,
      who,
      desc,
      status: !file ? copy.settings.statusLoading : problem ? copy.settings.statusFailed(problem) : status(file.count),
      failed: Boolean(file && problem),
      title: file ? problem || file.path : ""
    };
  };
  return [
    row(
      copy.files.mine,
      copy.settings.whoMine,
      copy.settings.fileMine,
      mine && { path: mine.path, count: mine.prompts.length, problem: mine.problem },
      copy.settings.statusCount
    ),
    row(
      copy.files.shared,
      copy.settings.whoShared,
      copy.settings.fileShared,
      pub && {
        path: pub.shared.path,
        count: pub.shared.prompts.length,
        problem: pub.shared.problem
      },
      copy.settings.statusCount
    ),
    row(
      copy.files.dynamic,
      copy.settings.whoDynamic,
      copy.settings.fileDynamic,
      pub && {
        path: pub.dynamic.path,
        count: pub.dynamic.prompts.length,
        problem: pub.dynamic.problem
      },
      (count) => copy.settings.statusCountRefreshed(count, refreshedLabel)
    ),
    row(
      copy.files.quick,
      copy.settings.whoQuick,
      copy.settings.fileQuick,
      quick && {
        path: quick.path,
        // 文件不存在时面板显示的是内置条目，状态里报内置条数。
        count: quick.missing ? DEFAULT_QUICK.length : quick.quick.length,
        problem: quick.problem
      },
      (count) => quick?.missing ? copy.settings.statusDefault(count) : copy.settings.statusCount(count)
    )
  ];
}
function autoRefreshTip(autoRefresh, refreshedLabel, requested) {
  return (autoRefresh ? copy.settings.autoOn : copy.settings.autoOff) + copy.settings.lastRefreshed(refreshedLabel) + (requested ? copy.settings.pendingRequest : "");
}
function httpLink(value) {
  if (!value) return "";
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}
function cardLinks(pub) {
  const links = /* @__PURE__ */ new Map();
  for (const item of pub ? pub.dynamic.prompts : []) {
    const link = httpLink(item.url);
    if (link) links.set(item.id, link);
  }
  return links;
}
function countCharacters(text) {
  return Array.from(text.trim()).length;
}
var TOP_ROWS = 10;
function deriveStats(items, problem, usedAt) {
  const base = { problem: "", totalCopies: 0, totalInserts: 0, usedPrompts: 0, top: [] };
  if (problem) return { ...base, problem };
  const used = items.filter((item) => item.copies + item.inserts > 0);
  const top = [...used].sort(
    (left, right) => right.copies + right.inserts - (left.copies + left.inserts) || left.id.localeCompare(right.id)
  ).slice(0, TOP_ROWS).map((item) => ({
    id: item.id,
    title: item.title,
    copies: item.copies,
    inserts: item.inserts,
    lastUsedAt: usedAt[item.id] ?? ""
  }));
  return {
    ...base,
    totalCopies: items.reduce((sum, item) => sum + item.copies, 0),
    totalInserts: items.reduce((sum, item) => sum + item.inserts, 0),
    usedPrompts: used.length,
    top
  };
}
function storePath(root, file, platform = "posix") {
  if (!root) return "";
  if (platform !== "win32") return root.endsWith("/") ? `${root}${file}` : `${root}/${file}`;
  return /[\\/]$/.test(root) ? `${root.slice(0, -1)}\\${file}` : `${root}\\${file}`;
}
var PANEL_GEOMETRY = {
  maxHeight: 470,
  gap: 10,
  edge: 8,
  minWidth: 280,
  minHeight: 180
};
var DETAIL_GEOMETRY = {
  width: 320,
  gap: 8,
  edge: 8,
  maxHeight: 360,
  minHeight: 120
};
var DETAIL_TIMING = { show: 280, hide: 200 };
var TIPS_GEOMETRY = { width: 260, gap: 4, edge: 6 };
function placeTips(anchor, panel, natural) {
  const { width: want, gap, edge } = TIPS_GEOMETRY;
  const inset = Math.min(edge, Math.max(0, panel.width / 2));
  const width = Math.max(0, Math.min(want, panel.width - inset * 2));
  const left = Math.max(
    panel.left + inset,
    Math.min(anchor.left + anchor.width - width, panel.left + panel.width - inset - width)
  );
  const bottom = panel.top + panel.height - inset;
  const below = Math.max(0, bottom - (anchor.top + anchor.height) - gap);
  const above = Math.max(0, anchor.top - gap - (panel.top + inset));
  const downTop = (height) => Math.min(anchor.top + anchor.height + gap, bottom - height);
  if (natural <= below) return { left, top: downTop(natural), width, maxHeight: natural };
  if (natural <= above) return { left, top: anchor.top - gap - natural, width, maxHeight: natural };
  return below >= above ? { left, top: downTop(below), width, maxHeight: below } : { left, top: panel.top + inset, width, maxHeight: above };
}
var DETAIL_STACK_MIN_WIDTH = 160;
function placePanel(box, viewport) {
  const { maxHeight, gap, edge, minWidth, minHeight } = PANEL_GEOMETRY;
  const above = Math.max(0, box.top - gap - edge);
  const want = Math.min(maxHeight, Math.round(viewport.height * 0.62));
  const height = Math.max(Math.min(minHeight, above), Math.min(want, above));
  const room = Math.max(0, viewport.width - edge * 2);
  const width = Math.max(Math.min(minWidth, room), Math.min(box.width, room));
  const left = Math.max(edge, Math.min(box.left, viewport.width - width - edge));
  const top = Math.max(edge, box.top - gap - height);
  return { left, top, width, height };
}
function stackedWidth(card, base) {
  if (typeof card.actsLeft !== "number") return base;
  const under = Math.max(0, card.actsLeft - card.left - DETAIL_GEOMETRY.gap);
  return under >= DETAIL_STACK_MIN_WIDTH ? Math.min(base, under) : base;
}
function placeDetail(card, viewport, floor = viewport.height - DETAIL_GEOMETRY.edge) {
  const { width: want, gap, edge, maxHeight, minHeight } = DETAIL_GEOMETRY;
  const room = Math.max(0, viewport.width - edge * 2);
  const width = Math.min(want, room);
  const right = card.left + card.width + gap;
  const fitsRight = right + width <= viewport.width - edge;
  const fitsLeft = card.left - gap - width >= edge;
  const bottom = Math.min(floor, viewport.height - edge);
  if (!fitsRight && !fitsLeft && typeof card.height === "number") {
    const stacked = stackedWidth(card, width);
    const left2 = Math.max(edge, Math.min(card.left, viewport.width - stacked - edge));
    const below = Math.max(0, bottom - (card.top + card.height + gap));
    const above = Math.max(0, card.top - gap - edge);
    if (below >= minHeight)
      return {
        left: left2,
        top: card.top + card.height + gap,
        width: stacked,
        maxHeight: Math.min(maxHeight, below)
      };
    if (above >= minHeight) {
      const height2 = Math.min(maxHeight, above);
      return { left: left2, top: card.top - gap - height2, width: stacked, maxHeight: height2 };
    }
    return below >= above ? { left: left2, top: card.top + card.height + gap, width: stacked, maxHeight: below } : { left: left2, top: edge, width: stacked, maxHeight: above };
  }
  const left = fitsRight || !fitsLeft ? Math.max(edge, Math.min(right, viewport.width - width - edge)) : card.left - gap - width;
  const top = Math.max(edge, Math.min(card.top, bottom - minHeight));
  const height = Math.max(0, Math.min(maxHeight, bottom - top));
  return { left, top, width, maxHeight: height };
}
function describeFailure(failure) {
  const outer = isRecord2(failure) && isRecord2(failure.details) ? failure.details : null;
  const inner = outer && isRecord2(outer.details) ? outer.details : null;
  if (inner && typeof inner.message === "string" && inner.message) return inner.message;
  if (outer && typeof outer.message === "string" && outer.message) return outer.message;
  if (isRecord2(failure) && typeof failure.message === "string" && failure.message)
    return failure.message;
  return copy.failureUnknown;
}

// src/client/trigger-panel.tsx
var import_react = require("react");
var import_jsx_runtime2 = require("react/jsx-runtime");
var SCHEDULE_CLOSE_DELAY = 1200;
function settled(promise) {
  return promise.then(
    (value) => ({ ok: true, value }),
    (failure) => ({ ok: false, failure })
  );
}
function callOptions(signal) {
  return signal ? { signal } : void 0;
}
var FILL_PATTERN = /\{\{\s*([^{}\n]+?)\s*\}\}/g;
function fillNames(text) {
  const names = [];
  for (const match of text.matchAll(FILL_PATTERN)) {
    const name = match[1];
    if (!names.includes(name)) names.push(name);
  }
  return names;
}
function unfilledCount(text, values) {
  return fillNames(text).filter((name) => (values[name] ?? "").trim() === "").length;
}
function fillVariables(text, values) {
  return text.replace(FILL_PATTERN, (raw, name) => {
    const value = values[name] ?? "";
    return value.trim() === "" ? raw : value;
  });
}
function fillSegments(text) {
  const segments = [];
  let cursor = 0;
  for (const match of text.matchAll(FILL_PATTERN)) {
    const index = match.index ?? cursor;
    if (index > cursor)
      segments.push({
        kind: "text",
        value: text.slice(cursor, index),
        raw: text.slice(cursor, index)
      });
    segments.push({ kind: "variable", value: match[1], raw: match[0] });
    cursor = index + match[0].length;
  }
  if (cursor < text.length)
    segments.push({ kind: "text", value: text.slice(cursor), raw: text.slice(cursor) });
  return segments;
}
function settingsPreview(form) {
  return JSON.stringify(
    { format: 1, homeData: form.homeData, autoRefresh: form.autoRefresh },
    null,
    2
  );
}
function StatsSection({ stats }) {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
    "aside",
    {
      className: "mpc-stats",
      role: "listitem",
      "aria-label": pageCopy.stats.title,
      "data-mpc-stats": "true",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h5", { className: "mpc-stats-title", children: pageCopy.stats.title }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-stats-note", children: pageCopy.stats.note }),
        stats.problem ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-stats-problem", role: "alert", children: stats.problem }) : null,
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("dl", { className: "mpc-facts", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("dt", { children: pageCopy.stats.copies }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("dd", { children: String(stats.totalCopies) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("dt", { children: pageCopy.stats.inserts }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("dd", { children: String(stats.totalInserts) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("dt", { children: pageCopy.stats.used }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("dd", { children: String(stats.usedPrompts) })
          ] })
        ] }),
        stats.top.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("ol", { className: "mpc-rank", children: stats.top.map((row) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("li", { className: "mpc-rank-row", "data-mpc-rank": row.id, children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "mpc-rank-title", children: row.title || row.id }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "mpc-rank-counts", children: pageCopy.stats.count(row.copies, row.inserts) }),
          row.lastUsedAt ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "mpc-rank-time", children: pageCopy.stats.lastUsed(row.lastUsedAt) }) : null
        ] }, row.id)) }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-stats-empty", children: stats.problem ? "" : pageCopy.stats.empty }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-stats-note", children: pageCopy.stats.insertNote })
      ]
    }
  );
}
function MagicPanel(props) {
  const { tools, host, panelRef } = props;
  const { embedded, insert, send, settle, requestClose } = host;
  const floor = props.floor ?? 0;
  const detailRef = (0, import_react.useRef)(null);
  const tipsRef = (0, import_react.useRef)(null);
  const tipsToggleRef = (0, import_react.useRef)(null);
  const searchRef = (0, import_react.useRef)(null);
  const listRef = (0, import_react.useRef)(null);
  const homeRef = (0, import_react.useRef)(null);
  const titleRef = (0, import_react.useRef)(null);
  const quickFirstRef = (0, import_react.useRef)(null);
  const dialogRef = (0, import_react.useRef)(null);
  const loadDialogRef = (0, import_react.useRef)(null);
  const copiedTimer = (0, import_react.useRef)(null);
  const showTimer = (0, import_react.useRef)(null);
  const hideTimer = (0, import_react.useRef)(null);
  const closeTimer = (0, import_react.useRef)(null);
  const dirtyRef = (0, import_react.useRef)(false);
  const formDirtyRef = (0, import_react.useRef)(false);
  const reloadSeen = (0, import_react.useRef)(host.reloadKey);
  const navRef = (0, import_react.useRef)(false);
  const lastFocus = (0, import_react.useRef)("");
  const skipFocus = (0, import_react.useRef)(embedded);
  const [tab, setTab] = (0, import_react.useState)("mine");
  const [mode, setMode] = (0, import_react.useState)("list");
  const [query, setQuery] = (0, import_react.useState)("");
  const [needle, setNeedle] = (0, import_react.useState)("");
  const [tag, setTag] = (0, import_react.useState)("");
  const [active, setActive] = (0, import_react.useState)(0);
  const [notice, setNotice] = (0, import_react.useState)(null);
  const [busy, setBusy] = (0, import_react.useState)(false);
  const [settings, setSettings] = (0, import_react.useState)(null);
  const [mine, setMine] = (0, import_react.useState)(null);
  const [pub, setPub] = (0, import_react.useState)(null);
  const [written, setWritten] = (0, import_react.useState)(null);
  const [form, setForm] = (0, import_react.useState)(null);
  const [usage, setUsage] = (0, import_react.useState)({});
  const [usedAt, setUsedAt] = (0, import_react.useState)({});
  const [copied, setCopied] = (0, import_react.useState)("");
  const [armed, setArmed] = (0, import_react.useState)("");
  const [editor, setEditor] = (0, import_react.useState)(null);
  const [focusId, setFocusId] = (0, import_react.useState)("");
  const [detail, setDetail] = (0, import_react.useState)(null);
  const [added, setAdded] = (0, import_react.useState)(() => /* @__PURE__ */ new Set());
  const [adding, setAdding] = (0, import_react.useState)("");
  const [tipsFor, setTipsFor] = (0, import_react.useState)("");
  const [tipsBox, setTipsBox] = (0, import_react.useState)(null);
  const [naved, setNaved] = (0, import_react.useState)(false);
  const [fill, setFill] = (0, import_react.useState)(null);
  const [loadingDefault, setLoadingDefault] = (0, import_react.useState)(false);
  const [confirmLoad, setConfirmLoad] = (0, import_react.useState)(null);
  const [quick, setQuick] = (0, import_react.useState)(null);
  const [quickDraft, setQuickDraft] = (0, import_react.useState)(null);
  const [quickSaving, setQuickSaving] = (0, import_react.useState)(false);
  const warn = (0, import_react.useCallback)((text, ms) => {
    setNotice(ms ? { tone: "warn", text, ms } : { tone: "warn", text, sticky: true });
  }, []);
  const good = (0, import_react.useCallback)((text, ms = 2600) => {
    setNotice({ tone: "good", text, ms });
  }, []);
  const closeTips = (0, import_react.useCallback)(() => {
    setTipsFor("");
    setTipsBox(null);
  }, []);
  const dirtySettings = (0, import_react.useMemo)(() => settingsDirty(settings, form), [settings, form]);
  const dirtyEditor = Boolean(editor && editor.dirty);
  const quickSaved = (0, import_react.useMemo)(() => quickEntries(quick), [quick]);
  const quickEditing = quickDraft !== null;
  const dirtyQuick = (0, import_react.useMemo)(() => {
    if (quickDraft === null) return false;
    const { texts } = normalizeQuickTexts(quickDraft);
    return texts.length !== quickSaved.length || texts.some((text, index) => text !== quickSaved[index]);
  }, [quickDraft, quickSaved]);
  const dirty = dirtySettings || dirtyEditor || dirtyQuick;
  const toolsRef = (0, import_react.useRef)(tools);
  (0, import_react.useEffect)(() => {
    toolsRef.current = tools;
  });
  const api = (0, import_react.useMemo)(
    () => ({
      readSettings: async (signal) => parseSettings(await toolsRef.current.prompts["read-settings"]({}, callOptions(signal))),
      saveSettings: async (input) => parseSettings(await toolsRef.current.prompts["save-settings"](input)),
      listMine: async (signal) => parseMine(await toolsRef.current.prompts["list-mine"]({}, callOptions(signal))),
      createPrompt: async (input) => parseWrite(await toolsRef.current.prompts["create-prompt"](input), "create-prompt"),
      updatePrompt: async (input) => parseWrite(await toolsRef.current.prompts["update-prompt"](input), "update-prompt"),
      deletePrompt: async (id) => parseWrite(await toolsRef.current.prompts["delete-prompt"]({ id }), "delete-prompt"),
      listPublic: async (signal) => parsePublic(await toolsRef.current.prompts["list-public"]({}, callOptions(signal))),
      readQuick: async (signal) => parseQuick(await toolsRef.current.prompts["read-quick"]({}, callOptions(signal))),
      /** 整表替换 quick.json；写成功与否只看工具有没有抛错。 */
      writeQuick: async (input) => parseQuickWrite(await toolsRef.current.prompts["write-quick"](input)),
      recordEvent: async (id, kind) => parseUsage(await toolsRef.current.state["record-event"]({ id, kind })),
      /** 只有面板能触发：不带 confirm 时文件已存在就只回数字，由界面弹确认。 */
      loadDefault: async (input) => parseLoadDefault(await toolsRef.current.prompts["load-default-shared"](input)),
      /** 写成功与否只看工具有没有抛错；返回值只用来取请求时间。 */
      requestRefresh: async () => requestedAtOf(await toolsRef.current.state["request-refresh"]({}))
    }),
    []
  );
  const seedUsage = (0, import_react.useCallback)((prompts) => {
    setUsage((prev) => {
      const next = { ...prev };
      for (const item of prompts) next[item.id] = { copies: item.copies, inserts: item.inserts };
      return next;
    });
  }, []);
  const applySettings = (0, import_react.useCallback)((value) => {
    setSettings(value);
    setForm(formOf(value));
  }, []);
  const applyMine = (0, import_react.useCallback)(
    (value) => {
      setMine(value);
      seedUsage(value.prompts);
    },
    [seedUsage]
  );
  const applyPublic = (0, import_react.useCallback)(
    (value) => {
      setPub(value);
      setWritten(null);
      seedUsage([...value.shared.prompts, ...value.dynamic.prompts]);
    },
    [seedUsage]
  );
  const loadAll = (0, import_react.useCallback)(
    async (signal, keepForm = false) => {
      const [s, q, m, p] = await Promise.all([
        settled(api.readSettings(signal)),
        settled(api.readQuick(signal)),
        settled(api.listMine(signal)),
        settled(api.listPublic(signal))
      ]);
      if (signal.aborted) return;
      if (s.ok) {
        if (keepForm && formDirtyRef.current) setSettings(s.value);
        else applySettings(s.value);
      } else
        setNotice({
          tone: "warn",
          text: copy.info.readSettingsFailed(describeFailure(s.failure)),
          sticky: true
        });
      if (q.ok) setQuick(q.value);
      else
        setNotice({
          tone: "warn",
          text: copy.quick.readFailed(describeFailure(q.failure)),
          sticky: true
        });
      if (m.ok) applyMine(m.value);
      else
        setNotice({
          tone: "warn",
          text: copy.info.readMineFailed(describeFailure(m.failure)),
          sticky: true
        });
      if (p.ok) applyPublic(p.value);
      else
        setNotice({
          tone: "warn",
          text: copy.info.readPublicFailed(describeFailure(p.failure)),
          sticky: true
        });
    },
    [api, applySettings, applyMine, applyPublic]
  );
  (0, import_react.useEffect)(() => {
    const controller = new AbortController();
    setNotice(null);
    setQuery("");
    setNeedle("");
    setTag("");
    setActive(0);
    setCopied("");
    setArmed("");
    setMode("list");
    setEditor(null);
    setQuick(null);
    setQuickDraft(null);
    setFocusId("");
    setUsage({});
    setWritten(null);
    setDetail(null);
    setAdded(/* @__PURE__ */ new Set());
    setAdding("");
    closeTips();
    setNaved(false);
    void loadAll(controller.signal);
    return () => controller.abort();
  }, [host.sessionId, loadAll, closeTips]);
  const reloadKey = host.reloadKey;
  (0, import_react.useEffect)(() => {
    if (reloadKey === void 0 || reloadKey === reloadSeen.current) return;
    reloadSeen.current = reloadKey;
    if (busy) return;
    const controller = new AbortController();
    void loadAll(controller.signal, true);
    return () => controller.abort();
  }, [reloadKey, busy, loadAll]);
  (0, import_react.useEffect)(() => {
    const timer = setTimeout(() => setNeedle(searchNeedle(query)), 120);
    return () => clearTimeout(timer);
  }, [query]);
  (0, import_react.useEffect)(() => {
    if (!notice || notice.sticky) return void 0;
    const timer = setTimeout(() => setNotice(null), notice.ms || 2600);
    return () => clearTimeout(timer);
  }, [notice]);
  (0, import_react.useEffect)(() => {
    dirtyRef.current = dirty;
    formDirtyRef.current = dirtySettings;
    const guard = host.guardRef;
    if (!guard) return void 0;
    guard.current = dirty ? () => {
      setNotice({ tone: "warn", text: copy.guard.close, sticky: true });
      return false;
    } : null;
    return () => {
      guard.current = null;
    };
  }, [dirty, dirtySettings, host.guardRef]);
  const focusKey = `o:${tab}:${mode}:${quickEditing ? "quick" : "plain"}`;
  (0, import_react.useEffect)(() => {
    if (lastFocus.current === focusKey) return;
    lastFocus.current = focusKey;
    if (skipFocus.current) {
      skipFocus.current = false;
      return;
    }
    const fine = typeof window.matchMedia !== "function" || window.matchMedia("(pointer: fine)").matches;
    if (!fine) return;
    const target = quickEditing ? quickFirstRef.current : mode === "edit" ? titleRef.current : tab === "settings" ? homeRef.current : searchRef.current;
    target?.focus();
  }, [tab, mode, focusKey, quickEditing]);
  const platform = settings ? settings.platform : "posix";
  const items = (0, import_react.useMemo)(() => cardsOf(tab, mine, pub, platform), [tab, mine, pub, platform]);
  const tags = (0, import_react.useMemo)(() => tagCounts(items), [items]);
  const links = (0, import_react.useMemo)(() => embedded ? cardLinks(pub) : null, [embedded, pub]);
  const visible = (0, import_react.useMemo)(() => filterCards(items, tag, needle), [items, tag, needle]);
  const visibleNow = (0, import_react.useCallback)(
    () => filterCards(items, tag, searchNeedle(query)),
    [items, tag, query]
  );
  const activeIndex = clampIndex(active, visible.length);
  const addedIds = (0, import_react.useMemo)(() => {
    const ids = addedCardIds(items, mine);
    for (const id of added) ids.add(id);
    return ids;
  }, [items, mine, added]);
  const clearDetailTimers = (0, import_react.useCallback)(() => {
    if (showTimer.current) clearTimeout(showTimer.current);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    showTimer.current = null;
    hideTimer.current = null;
  }, []);
  const hideDetail = (0, import_react.useCallback)(() => {
    clearDetailTimers();
    setDetail(null);
  }, [clearDetailTimers]);
  const onListScroll = (0, import_react.useCallback)(() => {
    hideDetail();
    closeTips();
  }, [hideDetail, closeTips]);
  const showDetail = (0, import_react.useCallback)(
    (item, el, delay) => {
      if (tipsFor) return;
      clearDetailTimers();
      const open = () => {
        const rect = el.getBoundingClientRect();
        const acts = el.querySelector(".mpc-acts");
        setDetail({
          item,
          box: {
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
            actsLeft: acts ? acts.getBoundingClientRect().left : void 0
          }
        });
      };
      if (delay <= 0) open();
      else showTimer.current = setTimeout(open, delay);
    },
    [clearDetailTimers, tipsFor]
  );
  const deferHide = (0, import_react.useCallback)(() => {
    if (showTimer.current) clearTimeout(showTimer.current);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    showTimer.current = null;
    hideTimer.current = setTimeout(() => setDetail(null), DETAIL_TIMING.hide);
  }, []);
  (0, import_react.useEffect)(() => {
    if (detail && !visible.some((item) => item.id === detail.item.id)) setDetail(null);
  }, [detail, visible]);
  const toggleTips = (item) => {
    if (tipsFor === item.id) {
      closeTips();
      return;
    }
    hideDetail();
    setTipsBox(null);
    setTipsFor(item.id);
  };
  (0, import_react.useEffect)(() => {
    if (tipsFor && !visible.some((item) => item.id === tipsFor && item.tips)) closeTips();
  }, [tipsFor, visible, closeTips]);
  (0, import_react.useLayoutEffect)(() => {
    if (!tipsFor) return;
    const pop = tipsRef.current;
    const anchor = tipsToggleRef.current;
    const panel = panelRef.current;
    if (!pop || !anchor || !panel) return;
    const frame2 = panel.getBoundingClientRect();
    const originLeft = frame2.left + panel.clientLeft;
    const originTop = frame2.top + panel.clientTop;
    const rect = anchor.getBoundingClientRect();
    const placed = placeTips(
      {
        top: rect.top - originTop,
        left: rect.left - originLeft,
        width: rect.width,
        height: rect.height
      },
      { top: 0, left: 0, width: panel.clientWidth, height: panel.clientHeight },
      pop.offsetHeight
    );
    const box = {
      left: originLeft + placed.left,
      top: originTop + placed.top,
      width: placed.width,
      maxHeight: placed.maxHeight
    };
    setTipsBox(
      (prev) => prev && prev.left === box.left && prev.top === box.top && prev.width === box.width && prev.maxHeight === box.maxHeight ? prev : box
    );
  }, [tipsFor, items, panelRef]);
  (0, import_react.useEffect)(() => {
    if (!tipsFor) return void 0;
    window.addEventListener("resize", closeTips);
    return () => window.removeEventListener("resize", closeTips);
  }, [tipsFor, closeTips]);
  (0, import_react.useEffect)(
    () => () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      if (closeTimer.current) clearTimeout(closeTimer.current);
      clearDetailTimers();
    },
    [clearDetailTimers]
  );
  (0, import_react.useEffect)(() => {
    if (!navRef.current) return;
    navRef.current = false;
    const el = listRef.current ? listRef.current.querySelector('[data-active="true"]') : null;
    el?.scrollIntoView({ block: "nearest" });
  }, [active]);
  (0, import_react.useEffect)(() => {
    if (!focusId) return;
    const list2 = listRef.current;
    const el = list2 ? list2.querySelector(`[data-mpc-card="${focusId}"]`) : null;
    const index = visible.findIndex((item) => item.id === focusId);
    if (index >= 0) setActive(index);
    el?.scrollIntoView({ block: "nearest" });
    setFocusId("");
  }, [focusId, visible, mode]);
  const record = (0, import_react.useCallback)(
    (id, kind) => {
      api.recordEvent(id, kind).then((value) => {
        setUsage((prev) => {
          const next = { ...prev };
          next[id] = { copies: value.copies, inserts: value.inserts };
          return next;
        });
        if (value.lastUsedAt)
          setUsedAt(
            (prev) => prev[id] === value.lastUsedAt ? prev : { ...prev, [id]: value.lastUsedAt }
          );
      }).catch((error) => {
        console.warn("[magic-prompt] record-event 失败", error);
      });
    },
    [api]
  );
  const writeClipboard = (0, import_react.useCallback)(
    async (item, text, unfilled) => {
      try {
        if (!navigator.clipboard || !navigator.clipboard.writeText) {
          warn(copy.clipboard.unsupported, 2600);
          return;
        }
        await navigator.clipboard.writeText(text);
      } catch {
        warn(copy.clipboard.rejected, 2600);
        return;
      }
      record(item.id, "copy");
      setCopied(item.id);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(""), 900);
      if (embedded)
        good(
          unfilled > 0 ? pageCopy.page.copiedWithUnfilled(item.title, unfilled) : pageCopy.page.copied(item.title)
        );
    },
    [record, warn, good, embedded]
  );
  const copyCard = (0, import_react.useCallback)(
    (item) => {
      if (embedded && fillNames(item.text).length > 0) {
        hideDetail();
        closeTips();
        setFill({ item, values: {} });
        return;
      }
      return writeClipboard(item, item.text, 0);
    },
    [embedded, hideDetail, closeTips, writeClipboard]
  );
  const closeFill = (0, import_react.useCallback)(() => {
    const node = dialogRef.current;
    if (node && node.open && typeof node.close === "function") node.close();
    setFill(null);
  }, []);
  (0, import_react.useEffect)(() => {
    const node = fill ? dialogRef.current : null;
    if (node && !node.open && typeof node.showModal === "function") node.showModal();
  }, [fill]);
  const confirmFill = () => {
    if (!fill) return;
    const left = unfilledCount(fill.item.text, fill.values);
    const text = fillVariables(fill.item.text, fill.values);
    const item = fill.item;
    closeFill();
    void writeClipboard(item, text, left);
  };
  const commitInsert = (0, import_react.useCallback)(
    (item) => {
      if (!insert) return;
      const outcome = insert(item.text);
      if (!outcome.ok) {
        if (outcome.reason === "threw")
          console.error(
            "[magic-prompt] 插入失败",
            "failure" in outcome ? outcome.failure : void 0
          );
        warn(
          outcome.reason === "unavailable" ? copy.insert.unavailable : copy.insert.rejected,
          2600
        );
        return;
      }
      record(item.id, "insert");
      settle?.();
    },
    [insert, settle, record, warn]
  );
  const quickType = (0, import_react.useCallback)(
    (text) => {
      if (!insert) return;
      const outcome = insert(text);
      if (!outcome.ok) {
        warn(
          outcome.reason === "unavailable" ? copy.insert.unavailable : copy.insert.rejected,
          2600
        );
        return;
      }
      settle?.();
    },
    [insert, settle, warn]
  );
  const quickSend = (0, import_react.useCallback)(
    (text) => {
      if (!send) return;
      const outcome = send(text);
      if (!outcome.ok) {
        if (outcome.reason === "threw")
          console.error(
            "[magic-prompt] 发送失败",
            "failure" in outcome ? outcome.failure : void 0
          );
        warn(
          outcome.reason === "unavailable" ? copy.quick.sendUnavailable : copy.insert.rejected,
          2600
        );
        return;
      }
      settle?.();
    },
    [send, settle, warn]
  );
  const openQuick = () => {
    hideDetail();
    closeTips();
    setQuickDraft(quickSaved);
    setNotice(null);
  };
  const cancelQuick = () => {
    setQuickDraft(null);
    setNotice(null);
  };
  const changeQuick = (index, value) => {
    setQuickDraft((prev) => prev ? prev.map((text, at) => at === index ? value : text) : prev);
  };
  const moveQuick = (index, delta) => {
    setQuickDraft((prev) => {
      if (!prev) return prev;
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };
  const removeQuick = (index) => {
    setQuickDraft((prev) => prev ? prev.filter((_, at) => at !== index) : prev);
  };
  const addQuick = () => {
    setQuickDraft((prev) => prev && prev.length < QUICK_LIMIT ? [...prev, ""] : prev);
  };
  const saveQuick = (0, import_react.useCallback)(async () => {
    if (quickDraft === null || quickSaving) return;
    if (quick && quick.problem) {
      warn(copy.quick.broken(quick.problem));
      return;
    }
    const { texts, dropped } = normalizeQuickTexts(quickDraft);
    setQuickSaving(true);
    try {
      const value = await api.writeQuick({ quick: texts.map((text) => ({ text })) });
      const re = await settled(api.readQuick());
      if (re.ok) setQuick(re.value);
      setQuickDraft(null);
      good(copy.quick.saved(value.total, dropped));
    } catch (error) {
      warn(copy.quick.saveFailed(describeFailure(error)));
    } finally {
      setQuickSaving(false);
    }
  }, [quickDraft, quickSaving, quick, api, warn, good]);
  const openEditor = (0, import_react.useCallback)(
    (item) => {
      hideDetail();
      closeTips();
      setEditor(draftFrom(item));
      setMode("edit");
      setArmed("");
      setNotice(null);
    },
    [hideDetail, closeTips]
  );
  const openNew = () => {
    const problem = leaveProblem("new", dirtyEditor, dirtySettings, dirtyQuick);
    if (problem) {
      warn(problem);
      return;
    }
    openEditor(null);
  };
  const changeEditor = (field, value) => {
    setEditor((prev) => prev ? draftWith(prev, field, value) : prev);
  };
  const cancelEditor = () => {
    setEditor(null);
    setMode("list");
    setNotice(null);
  };
  const saveEditor = (0, import_react.useCallback)(async () => {
    const current = editor;
    if (!current || busy) return;
    const check = checkDraft(current);
    if (!check.ok) {
      warn(check.problem, 2600);
      return;
    }
    const id = current.id;
    setBusy(true);
    try {
      const value = id === null ? await api.createPrompt({
        title: check.title,
        text: check.text,
        tips: check.tips,
        tags: check.tags
      }) : await api.updatePrompt({
        id,
        title: check.title,
        text: check.text,
        tips: check.tips,
        tags: check.tags
      });
      const re = await settled(api.listMine());
      setEditor(null);
      setMode("list");
      setArmed("");
      if (re.ok) applyMine(re.value);
      const done = id === null ? copy.editor.created(check.title) : copy.editor.updated(check.title, value.id !== id);
      if (re.ok) good(done);
      else warn(copy.rereadFailed(done, describeFailure(re.failure)));
      setFocusId(value.id);
    } catch (error) {
      warn(describeFailure(error));
    } finally {
      setBusy(false);
    }
  }, [editor, busy, api, applyMine, warn, good]);
  const remove = (0, import_react.useCallback)(
    async (item) => {
      if (armed !== item.id) {
        setArmed(item.id);
        return;
      }
      setBusy(true);
      try {
        await api.deletePrompt(item.id);
        setArmed("");
        const re = await settled(api.listMine());
        if (re.ok) applyMine(re.value);
        const done = copy.editor.removed(item.title);
        if (re.ok) good(done);
        else warn(copy.rereadFailed(done, describeFailure(re.failure)));
      } catch (error) {
        setArmed("");
        warn(describeFailure(error));
      } finally {
        setBusy(false);
      }
    },
    [armed, api, applyMine, warn, good]
  );
  const addToMine = (0, import_react.useCallback)(
    async (item) => {
      if (busy || adding) return;
      setAdding(item.id);
      try {
        await api.createPrompt({
          title: item.title,
          text: item.text,
          tips: item.tips,
          tags: [...item.tags]
        });
        setAdded((prev) => new Set(prev).add(item.id));
        const re = await settled(api.listMine());
        if (re.ok) {
          applyMine(re.value);
          setAdded(/* @__PURE__ */ new Set());
        }
        const done = copy.card.addDone(item.title);
        if (re.ok) good(done);
        else warn(copy.rereadFailed(done, describeFailure(re.failure)));
      } catch (error) {
        warn(describeFailure(error));
      } finally {
        setAdding("");
      }
    },
    [busy, adding, api, applyMine, warn, good]
  );
  const saveSettings = (0, import_react.useCallback)(async () => {
    if (busy || !form) return;
    const homeData = form.homeData.trim();
    if (!homeData) {
      warn(copy.settings.homeDataEmpty, 2600);
      return;
    }
    const before = settings ? settings.autoRefresh : form.autoRefresh;
    setBusy(true);
    try {
      const value = await api.saveSettings({ homeData, autoRefresh: form.autoRefresh });
      applySettings(value);
      host.onSettingsSaved?.();
      const [m, p, q] = await Promise.all([
        settled(api.listMine()),
        settled(api.listPublic()),
        settled(api.readQuick())
      ]);
      if (m.ok) applyMine(m.value);
      if (p.ok) applyPublic(p.value);
      if (q.ok) setQuick(q.value);
      const failure = !m.ok ? m.failure : !p.ok ? p.failure : !q.ok ? q.failure : null;
      if (value.autoRefresh === before || !insert) {
        if (failure === null) good(copy.settings.saved);
        else warn(copy.rereadFailed(copy.settings.saved, describeFailure(failure)));
        return;
      }
      const outcome = insert(scheduleQuery(value.autoRefresh));
      if (failure !== null) console.warn("[magic-prompt] 保存后重读失败", failure);
      if (!outcome.ok) {
        if (outcome.reason === "threw")
          console.error(
            "[magic-prompt] 放入定时任务指令失败",
            "failure" in outcome ? outcome.failure : void 0
          );
        const reason = outcome.reason === "unavailable" ? copy.insert.unavailable : outcome.reason === "rejected" ? copy.insert.rejected : describeFailure("failure" in outcome ? outcome.failure : outcome);
        warn(copy.settings.scheduleFailed(reason));
        return;
      }
      good(copy.settings.scheduleQueued, SCHEDULE_CLOSE_DELAY);
      if (closeTimer.current) clearTimeout(closeTimer.current);
      closeTimer.current = setTimeout(() => {
        closeTimer.current = null;
        if (dirtyRef.current) return;
        settle?.();
      }, SCHEDULE_CLOSE_DELAY);
    } catch (error) {
      warn(describeFailure(error));
    } finally {
      setBusy(false);
    }
  }, [
    busy,
    form,
    settings,
    api,
    applySettings,
    applyMine,
    applyPublic,
    warn,
    good,
    insert,
    settle,
    host
  ]);
  const discardSettings = () => {
    if (!settings) return;
    setForm(formOf(settings));
    good(copy.settings.discarded, 2e3);
  };
  const closeLoad = (0, import_react.useCallback)(() => {
    const node = loadDialogRef.current;
    if (node && node.open && typeof node.close === "function") node.close();
    setConfirmLoad(null);
  }, []);
  (0, import_react.useEffect)(() => {
    const node = confirmLoad ? loadDialogRef.current : null;
    if (node && !node.open && typeof node.showModal === "function") node.showModal();
  }, [confirmLoad]);
  const loadDefault = (0, import_react.useCallback)(
    async (confirm) => {
      if (loadingDefault) return;
      setLoadingDefault(true);
      try {
        const result = await api.loadDefault(confirm ? { confirm: true } : {});
        if (result.status === "confirm") {
          setConfirmLoad({ existing: result.existing, total: result.total });
          return;
        }
        closeLoad();
        const re = await settled(api.listPublic());
        if (re.ok) applyPublic(re.value);
        const done = result.status === "written" ? copy.settings.loadDefault.written(result.total) : copy.settings.loadDefault.overwritten(result.backup);
        if (re.ok) good(done);
        else warn(copy.rereadFailed(done, describeFailure(re.failure)));
      } catch (error) {
        closeLoad();
        warn(describeFailure(error));
      } finally {
        setLoadingDefault(false);
      }
    },
    [loadingDefault, api, applyPublic, closeLoad, warn, good]
  );
  const requestRefresh = (0, import_react.useCallback)(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const at = await api.requestRefresh();
      setWritten({ at });
      const re = await settled(api.listPublic());
      if (!re.ok) {
        warn(copy.refresh.rereadFailed(describeFailure(re.failure)));
        return;
      }
      applyPublic(re.value);
      if (re.value.refresh.requestedAt) good(copy.refresh.done, 3200);
      else warn(copy.refresh.notRecorded, 2600);
    } catch (error) {
      warn(copy.refresh.failed(describeFailure(error)));
    } finally {
      setBusy(false);
    }
  }, [busy, api, applyPublic, warn, good]);
  const switchTab = (next) => {
    if (next === tab) return;
    const problem = leaveProblem("tab", dirtyEditor, dirtySettings, dirtyQuick);
    if (problem) {
      warn(problem);
      return;
    }
    setQuickDraft(null);
    setTab(next);
    setMode("list");
    setQuery("");
    setNeedle("");
    setTag("");
    setActive(0);
    setNaved(false);
    setArmed("");
    setNotice(null);
    hideDetail();
    closeTips();
  };
  const keyHandler = (0, import_react.useRef)(() => {
  });
  keyHandler.current = (event) => {
    if (embedded) {
      const panel = panelRef.current;
      const target = event.target;
      if (!panel || !(target instanceof Node) || !panel.contains(target)) return;
    }
    if (event.key === "Escape") {
      if (tipsFor) {
        event.preventDefault();
        closeTips();
        return;
      }
      if (fill) {
        event.preventDefault();
        closeFill();
        return;
      }
      if (confirmLoad) {
        event.preventDefault();
        closeLoad();
        return;
      }
      if (!requestClose) return;
      event.preventDefault();
      requestClose();
      return;
    }
    if (fill || confirmLoad) return;
    if (quickEditing) {
      if (event.key === "Enter" && ctrlKey(event)) {
        event.preventDefault();
        void saveQuick();
      }
      return;
    }
    if (mode === "edit") {
      if (event.key === "Enter" && (event.metaKey || ctrlKey(event))) {
        event.preventDefault();
        void saveEditor();
      }
      return;
    }
    if (tab === "settings") return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const list2 = visibleNow();
      if (!list2.length) return;
      event.preventDefault();
      navRef.current = true;
      setNaved(true);
      const grid = listRef.current;
      const columns = grid && typeof window.getComputedStyle === "function" ? columnCount(window.getComputedStyle(grid).gridTemplateColumns) : 1;
      setActive(stepIndex(active, list2.length, event.key === "ArrowDown" ? columns : -columns));
      return;
    }
    if (event.key === "Enter" && !event.isComposing && document.activeElement === searchRef.current) {
      if (!insert) return;
      const list2 = visibleNow();
      const item = list2[clampIndex(active, list2.length)];
      if (!item) return;
      event.preventDefault();
      commitInsert(item);
    }
  };
  (0, import_react.useEffect)(() => {
    const onPointerDown = (event) => {
      const target = event.target;
      const tipsEl = tipsRef.current;
      if (tipsEl && target instanceof Node) {
        const toggle = tipsToggleRef.current;
        if (!tipsEl.contains(target) && !(toggle && toggle.contains(target))) closeTips();
      }
      if (!requestClose) return;
      const panel = panelRef.current;
      const detailEl = detailRef.current;
      if (target instanceof Node) {
        if (panel && panel.contains(target)) return;
        if (detailEl && detailEl.contains(target)) return;
        if (host.exempt && host.exempt(target)) return;
      }
      requestClose();
    };
    const onKeyDown = (event) => keyHandler.current(event);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [requestClose, host.exempt, panelRef, closeTips]);
  const requested = written !== null || refreshRequested(pub);
  const requestedTip = written && written.at ? copy.refresh.requestedAt(formatTime(written.at)) : void 0;
  const refreshedLabel = refreshLabel(pub);
  const editorVariables = editor ? variablesOf(editor.text).length : 0;
  const info = (0, import_react.useMemo)(
    () => infoLine({ notice, tab, mode, editorVariables, settings, mine, pub, refreshedLabel }),
    [notice, tab, mode, editorVariables, settings, mine, pub, refreshedLabel]
  );
  const rows = fileRows(mine, pub, refreshedLabel, quick);
  const autoOn = Boolean(form && form.autoRefresh);
  const autoTip = autoRefreshTip(autoOn, refreshedLabel, requested);
  const pathRow = pathCheck(settings, form ? form.homeData : settings ? settings.homeData : "");
  const editing = mode === "edit" && editor !== null;
  const stats = (0, import_react.useMemo)(() => {
    if (!embedded || tab === "settings") return null;
    const source = tab === "mine" ? mine ? mine.prompts : [] : pub ? [...pub.shared.prompts, ...pub.dynamic.prompts] : [];
    const rowsNow = source.map((item) => ({ ...item, ...usage[item.id] ?? {} }));
    const problem = (mine ? mine.statsProblem : "") || (pub ? pub.statsProblem : "");
    return deriveStats(rowsNow, problem, usedAt);
  }, [embedded, tab, mine, pub, usage, usedAt]);
  const tabs = TABS;
  const tabIndex = Math.max(
    0,
    tabs.findIndex((item) => item.id === tab)
  );
  const refreshText = requested ? copy.refresh.requested : busy ? copy.refresh.busy : copy.refresh.idle;
  const headActs = quickEditing ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
      "button",
      {
        type: "button",
        className: "mpc-icon",
        "data-mpc-act": "quick-cancel",
        "aria-label": copy.quick.cancel,
        title: copy.quick.cancel,
        disabled: quickSaving,
        onClick: cancelQuick,
        children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(UndoIcon, {})
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
      "button",
      {
        type: "submit",
        form: "mpc-quick-form",
        className: "mpc-btn mpc-btn-primary",
        "data-mpc-act": "quick-save",
        disabled: quickSaving,
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(CheckIcon, {}),
          quickSaving ? copy.quick.saving : copy.quick.done
        ]
      }
    )
  ] }) : editing ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
      "button",
      {
        type: "button",
        className: "mpc-icon",
        "data-mpc-act": "editor-cancel",
        "aria-label": copy.editor.cancel,
        title: copy.editor.cancel,
        disabled: busy,
        onClick: cancelEditor,
        children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(UndoIcon, {})
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
      "button",
      {
        type: "submit",
        form: "mpc-editor-form",
        className: "mpc-btn mpc-btn-primary",
        "data-mpc-act": "editor-save",
        disabled: busy,
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(CheckIcon, {}),
          busy ? copy.editor.saving : copy.editor.save
        ]
      }
    )
  ] }) : tab === "settings" ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
      "button",
      {
        type: "button",
        className: "mpc-icon",
        "data-mpc-act": "discard",
        "aria-label": copy.settings.discard,
        title: copy.settings.discard,
        disabled: busy || !dirtySettings,
        onClick: discardSettings,
        children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(UndoIcon, {})
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
      "button",
      {
        type: "submit",
        form: "mpc-settings-form",
        className: "mpc-btn mpc-btn-primary",
        "data-mpc-act": "save",
        disabled: busy || !form || !dirtySettings,
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(CheckIcon, {}),
          busy ? copy.settings.saving : copy.settings.save
        ]
      }
    )
  ] }) : tab === "public" ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_jsx_runtime2.Fragment, { children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
    "button",
    {
      type: "button",
      className: "mpc-icon",
      "data-mpc-act": "refresh",
      "aria-label": refreshText,
      title: requestedTip ?? refreshText,
      disabled: busy || requested,
      onClick: () => void requestRefresh(),
      children: requested ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(CheckIcon, {}) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(RefreshIcon, {})
    }
  ) }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_jsx_runtime2.Fragment, { children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
    "button",
    {
      type: "button",
      className: "mpc-icon mpc-icon-primary",
      "data-mpc-act": "new",
      "aria-label": copy.newPrompt,
      title: copy.newPrompt,
      onClick: openNew,
      children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(PlusIcon, {})
    }
  ) });
  const head = /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "mpc-head", children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(SparkleIcon, {}),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "mpc-pop-title", children: copy.panelLabel }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "mpc-tabs", role: "tablist", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
        "span",
        {
          className: "mpc-tabs-ind",
          "aria-hidden": "true",
          style: {
            width: `calc((100% - 4px) / ${String(tabs.length)})`,
            transform: `translateX(${String(tabIndex * 100)}%)`
          }
        }
      ),
      tabs.map((item) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
        "button",
        {
          type: "button",
          role: "tab",
          className: "mpc-tab",
          "aria-selected": tab === item.id ? "true" : "false",
          "data-mpc-tab": item.id,
          onClick: () => switchTab(item.id),
          children: item.label
        },
        item.id
      ))
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "mpc-head-acts", children: headActs }),
    requestClose ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "mpc-head-sep", "aria-hidden": "true" }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
        "button",
        {
          type: "button",
          className: "mpc-x",
          "aria-label": copy.closeLabel,
          title: copy.closeTip,
          onClick: () => requestClose(),
          children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(CloseIcon, {})
        }
      )
    ] }) : null
  ] });
  const countsOf = (item) => {
    const row = usage[item.id];
    return { inserts: row ? row.inserts : 0, copies: row ? row.copies : 0 };
  };
  const usesOf = (item) => {
    const { inserts, copies } = countsOf(item);
    const text = copy.card.uses(inserts, copies);
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "mpc-uses", role: "group", "aria-label": text, title: text, children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "mpc-use", children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(InsertIcon, {}),
        String(inserts)
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "mpc-use", children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(CopyIcon, {}),
        String(copies)
      ] })
    ] });
  };
  const badge = (count) => count > 0 ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "mpc-badge", "aria-hidden": "true", children: String(count) }) : null;
  const chip = (name, label, n) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
    "button",
    {
      type: "button",
      className: "mpc-chip",
      "aria-pressed": tag === name ? "true" : "false",
      "data-mpc-chip": name || "__all__",
      onClick: () => {
        setTag((prev) => prev === name ? "" : name);
        setActive(0);
        setArmed("");
      },
      children: [
        label,
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "mpc-n", children: String(n) })
      ]
    },
    name || "__all__"
  );
  const filtering = tag !== "" || needle !== "";
  const filtersRow = mode === "list" && !quickEditing && tab !== "settings" ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "mpc-filters", children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "mpc-search", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(SearchIcon, {}),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
        "input",
        {
          ref: searchRef,
          className: "mpc-search-input",
          type: "search",
          placeholder: copy.searchPlaceholder,
          "aria-label": copy.searchLabel,
          "data-mpc-search": "true",
          value: query,
          onChange: (event) => {
            setQuery(event.target.value);
            setActive(0);
            setArmed("");
          }
        }
      )
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "mpc-chips", children: [
      chip("", copy.allTags, items.length),
      tags.map((item) => chip(item.name, item.name, item.count))
    ] }),
    filtering ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "mpc-count", children: copy.filtered(visible.length) }) : null
  ] }) : null;
  const quickTexts = quickDraft ?? quickSaved;
  const quickRow = send && mode !== "edit" ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "mpc-quick", "data-mpc-quick": "true", children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "mpc-quick-label", children: copy.quick.label }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "mpc-quick-list", children: quickTexts.map((text, index) => {
      const shown = text.trim() === "" ? copy.quick.empty : text;
      const off = quickEditing || text.trim() === "";
      return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "mpc-q", "data-mpc-q": String(index), children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
          "button",
          {
            type: "button",
            className: "mpc-q-text",
            "aria-label": copy.quick.type(shown),
            title: copy.quick.type(shown),
            disabled: off,
            onClick: () => quickType(text),
            children: shown
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
          "button",
          {
            type: "button",
            className: "mpc-q-send",
            "aria-label": copy.quick.send(shown),
            title: copy.quick.send(shown),
            disabled: off,
            onClick: () => quickSend(text),
            children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(SendIcon, {})
          }
        )
      ] }, index);
    }) }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
      "button",
      {
        type: "button",
        className: "mpc-icon mpc-quick-edit",
        "data-on": quickEditing ? "true" : "false",
        "aria-label": copy.quick.edit,
        title: copy.quick.edit,
        disabled: quickEditing,
        onClick: openQuick,
        children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(PencilIcon, {})
      }
    )
  ] }) : null;
  const quickForm = quickDraft ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
    "form",
    {
      id: "mpc-quick-form",
      className: "mpc-form mpc-qedit",
      "data-mpc-qedit": "true",
      onSubmit: (event) => {
        event.preventDefault();
        void saveQuick();
      },
      children: [
        quickDraft.map((text, index) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "mpc-qedit-row", "data-mpc-qrow": String(index), children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
            "input",
            {
              ref: index === 0 ? quickFirstRef : null,
              className: "mpc-input",
              type: "text",
              "aria-label": copy.quick.rowLabel(index + 1),
              placeholder: copy.quick.placeholder,
              "data-mpc-qfield": String(index),
              value: text,
              onChange: (event) => changeQuick(index, event.target.value)
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
            "button",
            {
              type: "button",
              className: "mpc-icon",
              "aria-label": copy.quick.up,
              title: copy.quick.up,
              disabled: index === 0,
              onClick: () => moveQuick(index, -1),
              children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(UpIcon, {})
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
            "button",
            {
              type: "button",
              className: "mpc-icon",
              "aria-label": copy.quick.down,
              title: copy.quick.down,
              disabled: index === quickDraft.length - 1,
              onClick: () => moveQuick(index, 1),
              children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(DownIcon, {})
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
            "button",
            {
              type: "button",
              className: "mpc-icon",
              "data-mpc-act": "delete",
              "aria-label": copy.quick.remove,
              title: copy.quick.remove,
              onClick: () => removeQuick(index),
              children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(TrashIcon, {})
            }
          )
        ] }, index)),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
          "button",
          {
            type: "button",
            className: "mpc-btn mpc-qedit-add",
            "data-mpc-act": "add",
            disabled: quickDraft.length >= QUICK_LIMIT,
            onClick: addQuick,
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(PlusIcon, {}),
              copy.quick.add
            ]
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-qedit-note", children: quick && quick.problem ? copy.quick.broken(quick.problem) : copy.quick.note })
      ]
    }
  ) : null;
  const cardText = (item) => embedded ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { children: fillSegments(item.text).map(
    (segment, index) => segment.kind === "variable" ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("mark", { className: "mpc-var", children: segment.raw }, index) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: segment.value }, index)
  ) }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { children: item.text });
  const list = visible.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-empty", children: items.length === 0 ? copy.empty : copy.noMatch }) : visible.map((item, index) => {
    const isArmed = armed === item.id;
    const counts = countsOf(item);
    const tipsOpen = tipsFor === item.id && item.tips !== "";
    const isAdded = addedIds.has(item.id);
    const link = links ? links.get(item.id) ?? "" : "";
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
      "article",
      {
        className: "mpc-card",
        role: "listitem",
        "data-mpc-card": item.id,
        "data-active": naved && index === activeIndex ? "true" : "false",
        onPointerEnter: (event) => showDetail(item, event.currentTarget, DETAIL_TIMING.show),
        onPointerLeave: deferHide,
        onFocus: (event) => showDetail(item, event.currentTarget, 0),
        onBlur: (event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) deferHide();
        },
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "mpc-card-head", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h4", { children: item.title }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "mpc-acts", children: [
              item.editable ? null : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
                "button",
                {
                  type: "button",
                  className: "mpc-icon",
                  "data-mpc-act": "add",
                  "data-added": isAdded ? "true" : "false",
                  "aria-label": isAdded ? copy.card.added : copy.card.add,
                  title: isAdded ? copy.card.added : copy.card.add,
                  disabled: isAdded || busy || adding === item.id,
                  onClick: () => void addToMine(item),
                  children: isAdded ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(CheckIcon, {}) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(AddIcon, {})
                }
              ),
              item.editable ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
                "button",
                {
                  type: "button",
                  className: "mpc-icon",
                  "data-mpc-act": "edit",
                  "aria-label": copy.card.edit,
                  title: copy.card.edit,
                  disabled: busy,
                  onClick: () => openEditor(item),
                  children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(PencilIcon, {})
                }
              ) : null,
              item.editable ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
                "button",
                {
                  type: "button",
                  className: "mpc-icon",
                  "data-mpc-act": "delete",
                  "data-armed": isArmed ? "true" : "false",
                  "aria-label": isArmed ? copy.card.confirmDelete : copy.card.delete,
                  title: isArmed ? copy.card.confirmDelete : copy.card.delete,
                  disabled: busy,
                  onClick: () => void remove(item),
                  children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(TrashIcon, {})
                }
              ) : null,
              item.tips ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
                "button",
                {
                  type: "button",
                  className: "mpc-icon",
                  "data-mpc-act": "tips",
                  "data-open": tipsOpen ? "true" : "false",
                  ref: tipsOpen ? tipsToggleRef : void 0,
                  "aria-label": copy.card.tips,
                  title: copy.card.tips,
                  "aria-expanded": tipsOpen,
                  onClick: () => toggleTips(item),
                  children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(TipsIcon, {})
                }
              ) : null,
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
                "button",
                {
                  type: "button",
                  className: "mpc-icon",
                  "data-mpc-act": "copy",
                  "aria-label": copied === item.id ? copy.card.copied : copy.card.copy,
                  title: copied === item.id ? copy.card.copied : copy.card.copy,
                  onClick: () => void copyCard(item),
                  children: [
                    copied === item.id ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(CheckIcon, {}) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(CopyIcon, {}),
                    badge(counts.copies)
                  ]
                }
              ),
              insert ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
                "button",
                {
                  type: "button",
                  className: "mpc-icon mpc-icon-primary",
                  "data-mpc-act": "insert",
                  "aria-label": copy.card.insert,
                  title: copy.card.insert,
                  onClick: () => commitInsert(item),
                  children: [
                    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(InsertIcon, {}),
                    badge(counts.inserts)
                  ]
                }
              ) : null,
              tipsOpen ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
                "span",
                {
                  ref: tipsRef,
                  className: "mpc-tips",
                  role: "note",
                  "aria-label": copy.card.tips,
                  "data-mpc-tips": "true",
                  style: tipsBox ? {
                    left: `${tipsBox.left}px`,
                    top: `${tipsBox.top}px`,
                    width: `${tipsBox.width}px`,
                    maxHeight: `${tipsBox.maxHeight}px`
                  } : { visibility: "hidden", animation: "none" },
                  children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "mpc-tips-text", children: item.tips })
                }
              ) : null
            ] })
          ] }),
          cardText(item),
          embedded ? (
            /* 页面里卡片多一行：id 与字数，一眼能对上文件里的条目 */
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("p", { className: "mpc-card-line", "data-mpc-card-line": "true", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("code", { className: "mpc-id", title: pageCopy.page.idLabel, children: item.id }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: pageCopy.page.characters(countCharacters(item.text)) })
            ] })
          ) : null,
          item.editable ? item.tags.length ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "mpc-card-tags", children: item.tags.map((name) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "mpc-tag", children: name }, name)) }) : null : (
            /* 公共卡片同一套版式：最下面一行是来源指示（shared 是锁形图标，文字只在悬停与无障碍标签里）加标签 */
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "mpc-card-foot", children: [
              item.locked ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
                "span",
                {
                  className: "mpc-lock",
                  role: "img",
                  "aria-label": item.origin,
                  title: item.origin,
                  children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(LockIcon, {})
                }
              ) : link ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
                "a",
                {
                  className: "mpc-src mpc-link",
                  href: link,
                  target: "_blank",
                  rel: "noreferrer noopener",
                  "aria-label": pageCopy.page.openSource(item.origin),
                  title: pageCopy.page.openSource(item.origin),
                  children: item.origin
                }
              ) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "mpc-src", title: item.originTitle, children: item.origin }),
              item.tags.length ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "mpc-card-tags", children: item.tags.map((name) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "mpc-tag", children: name }, name)) }) : null
            ] })
          )
        ]
      },
      item.id
    );
  });
  const fileSections = embedded && settings ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "mpc-sec", "data-mpc-page": "settings-files", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h5", { className: "mpc-sec-title", children: pageCopy.page.savedTitle }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-sec-sub", children: pageCopy.page.savedSub }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("ul", { className: "mpc-box mpc-files", children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("li", { className: "mpc-file", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "mpc-file-head", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("code", { className: "mpc-file-name", children: "settings.json" }) }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-file-desc", children: settings.settingsPath })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("li", { className: "mpc-file", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "mpc-file-head", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("code", { className: "mpc-file-name", children: "state.json" }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "mpc-pill", "data-write": "true", children: pageCopy.page.stateLabel })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-file-desc", children: storePath(settings.settingsRoot, "state.json", platform) })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("code", { className: "mpc-json", children: settingsPreview(formOf(settings)) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "mpc-sec", "data-mpc-page": "data-files", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h5", { className: "mpc-sec-title", children: pageCopy.page.storeTitle }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-sec-sub", children: pageCopy.page.storeNote }),
      settings.homeDataResolved ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("ul", { className: "mpc-box mpc-files", children: [copy.files.mine, copy.files.shared, copy.files.dynamic, copy.files.quick].map(
        (name) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("li", { className: "mpc-file", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "mpc-file-head", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("code", { className: "mpc-file-name", children: name }) }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-file-desc", children: storePath(settings.homeDataResolved, name, platform) })
        ] }, name)
      ) }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-sec-sub", children: pageCopy.page.storeUnavailable })
    ] })
  ] }) : null;
  const settingsForm = /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
    "form",
    {
      id: "mpc-settings-form",
      className: "mpc-form mpc-settings",
      "data-mpc-form": "settings",
      onSubmit: (event) => {
        event.preventDefault();
        void saveSettings();
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "mpc-col", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "mpc-sec", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h5", { className: "mpc-sec-title", children: copy.settings.homeDataLabel }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-sec-sub", children: copy.settings.homeDataSub }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "mpc-box", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
                "input",
                {
                  id: "mpc-home-data",
                  ref: homeRef,
                  className: "mpc-input",
                  type: "text",
                  placeholder: copy.settings.homeDataPlaceholder,
                  "aria-describedby": "mpc-path-check",
                  "data-mpc-field": "homeData",
                  value: form ? form.homeData : "",
                  disabled: !form || busy,
                  onChange: (event) => setForm((prev) => formWith(prev, { homeData: event.target.value }))
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
                "p",
                {
                  className: "mpc-check",
                  id: "mpc-path-check",
                  "data-mpc-path-check": "true",
                  "data-status": pathRow.status,
                  title: pathRow.title,
                  children: [
                    pathRow.icon === "check" ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(CheckCircleIcon, {}) : null,
                    pathRow.icon === "info" ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(TipsIcon, {}) : null,
                    pathRow.icon === "cross" ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(CrossIcon, {}) : null,
                    pathRow.path ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "mpc-check-path", children: pathRow.path }) : null,
                    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "mpc-check-text", children: pathRow.text })
                  ]
                }
              )
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "mpc-sec", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h5", { className: "mpc-sec-title", children: copy.settings.autoRefreshLabel }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-sec-sub", children: embedded ? pageCopy.page.autoRefreshSub : copy.settings.autoRefreshSub }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "mpc-box mpc-auto", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "mpc-auto-row", children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-tip", "data-mpc-auto-tip": "true", "data-on": autoOn ? "true" : "false", children: autoTip }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { className: "mpc-switch", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
                    "input",
                    {
                      type: "checkbox",
                      id: "mpc-auto-refresh",
                      "data-mpc-field": "autoRefresh",
                      "aria-label": copy.settings.autoRefreshLabel,
                      checked: autoOn,
                      disabled: !form || busy,
                      onChange: (event) => setForm((prev) => formWith(prev, { autoRefresh: event.target.checked }))
                    }
                  ),
                  /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", {})
                ] })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-task", children: copy.settings.taskInfo })
            ] })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "mpc-sec", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h5", { className: "mpc-sec-title", children: copy.settings.filesTitle }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-sec-sub", children: copy.settings.filesSub }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-sec-sub", children: copy.settings.filesLayers }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("ul", { className: "mpc-box mpc-files", "data-mpc-files": "true", children: rows.map((row) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("li", { className: "mpc-file", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "mpc-file-head", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("code", { className: "mpc-file-name", children: row.name }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
                "span",
                {
                  className: "mpc-pill",
                  "data-write": row.who === copy.settings.whoMine ? "true" : "false",
                  children: row.who
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
                "span",
                {
                  className: "mpc-file-status",
                  "data-failed": row.failed ? "true" : "false",
                  title: row.title,
                  children: row.status
                }
              ),
              row.name === copy.files.shared ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
                "button",
                {
                  type: "button",
                  className: "mpc-btn mpc-file-load",
                  "data-mpc-act": "load-default",
                  disabled: loadingDefault,
                  onClick: () => void loadDefault(false),
                  children: copy.settings.loadDefault.button
                }
              ) : null
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-file-desc", children: row.desc })
          ] }, row.name)) })
        ] }),
        fileSections
      ]
    }
  );
  const editorField = (field, label, placeholder) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "mpc-field", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
    "input",
    {
      id: `mpc-e-${field}`,
      ref: field === "title" ? titleRef : null,
      className: "mpc-input",
      type: "text",
      "aria-label": label,
      placeholder,
      "data-mpc-field": field,
      value: editor ? editor[field] : "",
      onChange: (event) => changeEditor(field, event.target.value)
    }
  ) }, field);
  const editorForm = editor ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
    "form",
    {
      id: "mpc-editor-form",
      className: "mpc-form mpc-editor",
      "data-mpc-editor": "true",
      onSubmit: (event) => {
        event.preventDefault();
        void saveEditor();
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "mpc-row", children: [
          editorField("title", copy.editor.titleLabel, copy.editor.titlePlaceholder),
          editorField("tags", copy.editor.tagsLabel, copy.editor.tagsPlaceholder)
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "mpc-field mpc-field-text", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
          "textarea",
          {
            id: "mpc-e-text",
            className: "mpc-textarea",
            "aria-label": copy.editor.textLabel,
            placeholder: copy.editor.textPlaceholder,
            "data-mpc-field": "text",
            value: editor.text,
            onChange: (event) => changeEditor("text", event.target.value)
          }
        ) }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "mpc-field mpc-field-tips", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
          "textarea",
          {
            id: "mpc-e-tips",
            className: "mpc-textarea",
            "aria-label": copy.editor.tipsLabel,
            placeholder: copy.editor.tipsPlaceholder,
            "data-mpc-field": "tips",
            rows: 3,
            value: editor.tips,
            onChange: (event) => changeEditor("tips", event.target.value)
          }
        ) })
      ]
    }
  ) : null;
  const body = quickEditing ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "mpc-fit", children: quickForm }) : editing ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "mpc-fit", children: editorForm }) : tab === "settings" ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "mpc-scroll", children: settingsForm }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
    "div",
    {
      className: "mpc-list",
      role: "list",
      "data-mpc-list": tab,
      "data-count": String(visible.length),
      ref: listRef,
      onScroll: onListScroll,
      children: [
        list,
        stats ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(StatsSection, { stats }) : null
      ]
    }
  );
  const foot = /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "mpc-foot", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "mpc-hint", "data-tone": info.tone, "data-mpc-info": "true", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "mpc-txt", title: info.text, children: info.text }) }) });
  const fillNamesOf = fill ? fillNames(fill.item.text) : [];
  const fillLeft = fill ? unfilledCount(fill.item.text, fill.values) : 0;
  const fillDialog = fill ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
    "dialog",
    {
      ref: dialogRef,
      className: "mpc-dialog",
      "aria-labelledby": "mpc-fill-title",
      "data-mpc-fill": "true",
      onCancel: (event) => {
        event.preventDefault();
        closeFill();
      },
      onClose: closeFill,
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h5", { className: "mpc-dialog-title", id: "mpc-fill-title", children: pageCopy.fill.title }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-dialog-sub", children: pageCopy.fill.intro(fill.item.title, fillNamesOf.length) }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "mpc-fill-fields", children: fillNamesOf.map((name, index) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { className: "mpc-field", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "mpc-field-label", children: pageCopy.fill.label(name) }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
            "input",
            {
              className: "mpc-input",
              type: "text",
              value: fill.values[name] ?? "",
              autoFocus: index === 0,
              "data-mpc-fill-field": name,
              onChange: (event) => setFill(
                (prev) => prev ? { ...prev, values: { ...prev.values, [name]: event.target.value } } : prev
              )
            }
          )
        ] }, name)) }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-field-label", children: pageCopy.fill.preview }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "mpc-preview", children: fillVariables(fill.item.text, fill.values) }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-fill-status", role: "status", "aria-live": "polite", children: fillLeft > 0 ? pageCopy.fill.pending(fillLeft) : pageCopy.fill.done }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "mpc-dialog-acts", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "mpc-btn", onClick: closeFill, children: pageCopy.fill.cancel }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "mpc-btn mpc-btn-primary", onClick: confirmFill, children: pageCopy.fill.confirm })
        ] })
      ]
    }
  ) : null;
  const loadDialog = confirmLoad ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
    "dialog",
    {
      ref: loadDialogRef,
      className: "mpc-dialog",
      "aria-labelledby": "mpc-load-text",
      "data-mpc-load": "true",
      onCancel: (event) => {
        event.preventDefault();
        closeLoad();
      },
      onClose: closeLoad,
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "mpc-dialog-sub", id: "mpc-load-text", children: copy.settings.loadDefault.confirm(confirmLoad.existing, confirmLoad.total) }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "mpc-dialog-acts", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "mpc-btn", onClick: closeLoad, children: copy.settings.loadDefault.cancel }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
            "button",
            {
              type: "button",
              className: "mpc-btn mpc-btn-primary",
              disabled: loadingDefault,
              onClick: () => void loadDefault(true),
              children: copy.settings.loadDefault.confirmButton
            }
          )
        ] })
      ]
    }
  ) : null;
  const detailView = (() => {
    if (!detail) return null;
    const placed = placeDetail(
      detail.box,
      { width: window.innerWidth, height: window.innerHeight },
      floor
    );
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
      "div",
      {
        ref: detailRef,
        className: "mpc-root mpc-detail",
        role: "tooltip",
        "data-mpc-detail": "true",
        style: {
          left: `${placed.left}px`,
          top: `${placed.top}px`,
          width: `${placed.width}px`,
          maxHeight: `${placed.maxHeight}px`
        },
        onPointerEnter: clearDetailTimers,
        onPointerLeave: deferHide,
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h5", { children: detail.item.title }),
          detail.item.tags.length ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "mpc-detail-tags", children: detail.item.tags.map((name) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "mpc-tag", children: name }, name)) }) : null,
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { children: detail.item.text }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "mpc-detail-foot", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "mpc-src", title: detail.item.originTitle, children: detail.item.origin }),
            usesOf(detail.item)
          ] })
        ]
      },
      detail.item.id
    );
  })();
  const frame = /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
    head,
    quickRow,
    filtersRow,
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "mpc-body", children: body }),
    foot,
    fillDialog,
    loadDialog
  ] });
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
    embedded ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
      "section",
      {
        ref: panelRef,
        className: "mpc-root mpc-page",
        role: "region",
        "aria-label": copy.panelLabel,
        "data-mpc-panel": "true",
        "data-open": "1",
        "data-embedded": "true",
        "data-tab": tab,
        "data-mode": quickEditing ? "quick-edit" : mode,
        children: frame
      }
    ) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
      "section",
      {
        ref: panelRef,
        className: "mpc-root mpc-pop",
        role: "dialog",
        "aria-label": copy.panelLabel,
        "data-mpc-panel": "true",
        "data-open": "1",
        "data-embedded": "false",
        "data-tab": tab,
        "data-mode": quickEditing ? "quick-edit" : mode,
        children: frame
      }
    ),
    detailView
  ] });
}
function ctrlKey(event) {
  return event.metaKey || event.ctrlKey;
}
function PromptPanel(props) {
  const { tools, sessionId, hostRef, triggerRef, guardRef, onClose, onRequestClose } = props;
  const panelRef = (0, import_react.useRef)(null);
  const scrimRef = (0, import_react.useRef)(null);
  const [floor, setFloor] = (0, import_react.useState)(0);
  const canSend = typeof hostRef.current.inputActions?.submit === "function";
  const host = (0, import_react.useMemo)(
    () => ({
      sessionId,
      insert: (text) => insertInto(hostRef.current.inputActions, text),
      send: canSend ? (text) => sendInto(hostRef.current.inputActions, text, draftText(triggerRef.current)) : null,
      requestClose: onRequestClose,
      settle: () => onClose("composer"),
      guardRef,
      exempt: (target) => {
        const trigger = triggerRef.current;
        return Boolean(trigger && trigger.contains(target)) || insideComposer(trigger, target);
      },
      embedded: false
    }),
    [sessionId, hostRef, triggerRef, guardRef, onClose, onRequestClose, canSend]
  );
  (0, import_react.useLayoutEffect)(() => {
    const apply2 = () => {
      const panel = panelRef.current;
      const scrim = scrimRef.current;
      const box = findPanelAnchor(triggerRef.current);
      if (!panel || !box) return;
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const placement = placePanel(box, viewport);
      panel.style.left = `${placement.left}px`;
      panel.style.top = `${placement.top}px`;
      panel.style.width = `${placement.width}px`;
      panel.style.height = `${placement.height}px`;
      if (scrim) scrim.style.height = `${Math.max(0, Math.min(box.top, viewport.height))}px`;
      setFloor(placement.top + placement.height);
    };
    apply2();
    window.addEventListener("resize", apply2);
    window.addEventListener("scroll", apply2, true);
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(apply2) : null;
    for (const node of [composerSeat(triggerRef.current), findComposer(triggerRef.current)]) {
      if (node) observer?.observe(node);
    }
    return () => {
      window.removeEventListener("resize", apply2);
      window.removeEventListener("scroll", apply2, true);
      observer?.disconnect();
    };
  }, [triggerRef]);
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { ref: scrimRef, className: "mpc-root mpc-scrim", "data-mpc-scrim": "true", "aria-hidden": "true" }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(MagicPanel, { tools, host, panelRef, floor })
  ] });
}

// src/client/trigger.tsx
var import_jsx_runtime3 = require("react/jsx-runtime");
function Trigger(props) {
  const { inputActions, sessionId, tools } = props;
  const host = (0, import_react2.useMemo)(() => readHost({ inputActions, sessionId }), [inputActions, sessionId]);
  const hostRef = (0, import_react2.useRef)(host);
  (0, import_react2.useEffect)(() => {
    hostRef.current = host;
  });
  const [open, setOpen] = (0, import_react2.useState)(false);
  const openRef = (0, import_react2.useRef)(false);
  const buttonRef = (0, import_react2.useRef)(null);
  const guardRef = (0, import_react2.useRef)(null);
  const close = (0, import_react2.useCallback)((target) => {
    openRef.current = false;
    setOpen(false);
    focusQuietly(target === "composer" ? composerInput(buttonRef.current) : buttonRef.current);
  }, []);
  const requestClose = (0, import_react2.useCallback)(() => {
    const guard = guardRef.current;
    if (guard && guard() === false) return;
    close("trigger");
  }, [close]);
  const show = (0, import_react2.useCallback)(() => {
    guardRef.current = null;
    openRef.current = true;
    setOpen(true);
  }, []);
  const toggle = (0, import_react2.useCallback)(() => {
    if (openRef.current) requestClose();
    else show();
  }, [requestClose, show]);
  (0, import_react2.useEffect)(() => {
    const onKeyDown = (event) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.code !== "KeyP") return;
      event.preventDefault();
      toggle();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [toggle]);
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(import_jsx_runtime3.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
      "button",
      {
        ref: buttonRef,
        type: "button",
        className: "mpc-root mpc-trigger",
        "data-mpc-trigger": "true",
        "data-open": open ? "true" : "false",
        title: copy.triggerLabel,
        "aria-label": copy.triggerLabel,
        "aria-expanded": open ? "true" : "false",
        onClick: toggle,
        children: /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(SparkleIcon, {})
      }
    ),
    open ? (0, import_react_dom.createPortal)(
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
        PromptPanel,
        {
          tools,
          sessionId: host.sessionId,
          hostRef,
          triggerRef: buttonRef,
          guardRef,
          onClose: close,
          onRequestClose: requestClose
        }
      ),
      document.body
    ) : null
  ] });
}

// src/client/trigger.css
var trigger_default = "/*\n * 贴输入框的 magic 面板样式（入口 src/ui/trigger.tsx）。\n * 布局是宽卡片版：面板左右与输入框对齐，不压暗会话（遮罩全透明，只负责点外面关闭），\n * 列表按卡片宽度自动分列，悬浮详情贴在卡片侧面。\n * 外框在四个视图里是同一套：表头（图标 + magic + 页签 + 当前视图的动作 + X）、\n * 快捷输入行（只在宿主能提交时）、筛选行（只在列表视图）、主体、底栏（只有统一的提示区）。\n * 字层：标题 14/600，副标题与说明 12/400，正文 13/400，文件名 13/600 等宽，状态 13/500。\n * 配色全部走宿主 token（--dsw-alias-*），不声明明暗方案：亮暗两套由宿主主题给出（#W19 裁定）。\n * 控件形态抄自宿主已渲染的控件（分段页签、图标按钮、主按钮、胶囊标签、开关、输入框、浮层阴影），\n * class 一律加 mpc- 前缀，与 src/ui/trigger*.tsx 一一对应，改名时两处一起改。\n */\n.mpc-root {\n  --mpc-text: var(--dsw-alias-label-primary, #0f1115);\n  --mpc-ink2: var(--dsw-alias-label-secondary, #61666b);\n  --mpc-ink3: var(--dsw-alias-label-tertiary, #81858c);\n  --mpc-ink4: var(--dsw-alias-label-caption, #adb2b8);\n  --mpc-line: var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.04));\n  --mpc-line2: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));\n  --mpc-line3: var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.12));\n  --mpc-line4: var(--dsw-alias-border-l4, rgba(0, 0, 0, 0.16));\n  --mpc-panel: var(--dsw-alias-bg-base, #ffffff);\n  --mpc-raised: var(--dsw-alias-bg-layer-3, #ffffff);\n  --mpc-well: var(--dsw-alias-bg-module-platform, #f5f6f7);\n  --mpc-card: var(--dsw-alias-card-fill, #fafafa);\n  --mpc-card-hover: var(--dsw-alias-card-fill-hover, #f5f5f5);\n  --mpc-hover: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06));\n  --mpc-active: var(--dsw-alias-interactive-bg-active, rgba(38, 49, 72, 0.1));\n  --mpc-fill: var(--dsw-alias-button-primary-fill, #0f1115);\n  --mpc-fill-hover: var(--dsw-alias-button-primary-hover, #43454a);\n  --mpc-on-fill: var(--dsw-alias-label-primary-foreground, #ffffff);\n  --mpc-focus: var(--dsw-alias-state-business-primary, #4176e6);\n  --mpc-focus-weak: color-mix(in srgb, var(--mpc-focus) 22%, transparent);\n  --mpc-danger: var(--dsw-alias-state-error-primary, #ec1313);\n  --mpc-danger-weak: var(--dsw-alias-interactive-bg-hover-danger, rgba(236, 19, 19, 0.05));\n  --mpc-good: color-mix(\n    in srgb,\n    var(--dsw-alias-state-success-primary, #22c55e) 62%,\n    var(--mpc-text)\n  );\n  --mpc-good-weak: color-mix(\n    in srgb,\n    var(--dsw-alias-state-success-primary, #22c55e) 12%,\n    transparent\n  );\n  --mpc-warn: color-mix(in srgb, var(--dsw-alias-state-warn-label, #dd8629) 66%, var(--mpc-text));\n  --mpc-warn-weak: color-mix(in srgb, var(--dsw-alias-state-warn-label, #dd8629) 12%, transparent);\n  /* 浮层阴影与宿主一致：0.5px 描边 + 两层很淡的投影，亮暗共用一套 */\n  --mpc-shadow: var(\n    --dsw-elevation-prominent,\n    0 0 0 0.5px var(--mpc-line2),\n    0 3px 8px 0 rgba(0, 0, 0, 0.04),\n    0 0 20px 0 rgba(0, 0, 0, 0.05)\n  );\n  color: var(--mpc-text);\n  font-size: 13px;\n  line-height: 1.5;\n}\n.mpc-trigger {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 28px;\n  height: 28px;\n  padding: 0;\n  border: 0;\n  border-radius: var(--dsw-radius-sm, 8px);\n  background: transparent;\n  color: var(--mpc-ink2);\n  font: inherit;\n  font-size: 12px;\n  line-height: 1;\n  white-space: nowrap;\n  cursor: pointer;\n}\n.mpc-trigger svg {\n  width: 15px;\n  height: 15px;\n  flex: none;\n}\n@media (hover: hover) {\n  .mpc-trigger:hover {\n    background: var(--mpc-hover);\n    color: var(--mpc-text);\n  }\n}\n.mpc-trigger[data-open='true'] {\n  background: var(--mpc-active);\n  color: var(--mpc-text);\n}\n.mpc-trigger:focus-visible {\n  outline: var(--dsw-focus-ring-width, 2px) solid var(--mpc-focus);\n  outline-offset: 1px;\n}\n/* 遮罩只负责「点面板外关闭」：全透明，不改会话背景（用户 2026-12-14 要求） */\n.mpc-scrim {\n  position: fixed;\n  left: 0;\n  right: 0;\n  top: 0;\n  z-index: 1;\n  background: transparent;\n  animation: mpc-fade 0.14s ease-out;\n}\n.mpc-pop {\n  position: fixed;\n  z-index: 2;\n  container: mpc-pop / inline-size;\n  box-sizing: border-box;\n  display: flex;\n  flex-direction: column;\n  overflow: hidden;\n  overscroll-behavior: contain;\n  border: 1px solid var(--mpc-line2);\n  border-radius: var(--dsw-radius-xl, 20px);\n  background: var(--mpc-panel);\n  box-shadow: var(--mpc-shadow);\n  animation: mpc-rise 0.16s ease-out;\n}\n/* 第一段：表头。图标、名字、页签在四个视图里位置不变；右侧是当前视图的动作、分隔线、X */\n.mpc-head {\n  flex: none;\n  display: flex;\n  align-items: center;\n  gap: 10px;\n  box-sizing: border-box;\n  height: 48px;\n  padding: 0 10px 0 14px;\n  border-bottom: 1px solid var(--mpc-line2);\n}\n.mpc-head > svg {\n  flex: none;\n  width: 16px;\n  height: 16px;\n}\n.mpc-pop-title {\n  flex: none;\n  min-width: 0;\n  font-size: 14px;\n  font-weight: 600;\n  line-height: 20px;\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n}\n/* 分段页签：轨道 + 滑块 + 等分页签，形态抄宿主的 SegmentedTabs（sm） */\n.mpc-tabs {\n  --mpc-tabs-inset: 2px;\n  position: relative;\n  flex: none;\n  display: grid;\n  grid-auto-flow: column;\n  grid-auto-columns: minmax(0, 1fr);\n  margin-left: 4px;\n  padding: var(--mpc-tabs-inset);\n  border-radius: calc(var(--dsw-radius-md, 12px) + var(--mpc-tabs-inset));\n  background: var(--mpc-well);\n}\n.mpc-tabs-ind {\n  position: absolute;\n  inset: var(--mpc-tabs-inset) auto var(--mpc-tabs-inset) var(--mpc-tabs-inset);\n  box-sizing: border-box;\n  border: 0.5px solid var(--mpc-line3);\n  border-radius: var(--dsw-radius-md, 12px);\n  background: var(--mpc-raised);\n  transition: transform 0.18s ease;\n  pointer-events: none;\n}\n.mpc-tab {\n  position: relative;\n  justify-content: center;\n  height: 30px;\n  padding: 0 16px;\n  border: 0;\n  border-radius: var(--dsw-radius-md, 12px);\n  background: transparent;\n  color: var(--mpc-ink2);\n  font: inherit;\n  font-size: 14px;\n  line-height: 20px;\n  white-space: nowrap;\n  cursor: pointer;\n}\n@media (hover: hover) {\n  .mpc-tab:hover {\n    color: var(--mpc-text);\n  }\n}\n.mpc-tab[aria-selected='true'] {\n  color: var(--mpc-text);\n  font-weight: 500;\n}\n.mpc-tab:focus-visible {\n  outline: none;\n  text-decoration: underline;\n  text-decoration-thickness: 1px;\n  text-underline-offset: 4px;\n}\n/* 表头右侧：当前视图的动作（图标按钮与主按钮都高 28，和 X 等高），与 X 之间一条短竖线 */\n.mpc-head-acts {\n  flex: none;\n  display: flex;\n  align-items: center;\n  gap: 4px;\n  margin-left: auto;\n}\n.mpc-head-acts .mpc-icon {\n  width: 28px;\n  height: 28px;\n}\n.mpc-head-acts .mpc-btn {\n  height: 28px;\n}\n.mpc-head-sep {\n  flex: none;\n  width: 1px;\n  height: 16px;\n  background: var(--mpc-line2);\n}\n.mpc-x {\n  flex: none;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 28px;\n  height: 28px;\n  padding: 0;\n  border: 0;\n  border-radius: var(--dsw-radius-sm, 8px);\n  background: transparent;\n  color: var(--mpc-ink2);\n  cursor: pointer;\n}\n.mpc-x svg {\n  width: 16px;\n  height: 16px;\n}\n@media (hover: hover) {\n  .mpc-x:hover {\n    background: var(--mpc-hover);\n    color: var(--mpc-text);\n  }\n}\n.mpc-x:active {\n  background: var(--mpc-active);\n}\n.mpc-x:focus-visible {\n  outline: var(--dsw-focus-ring-width, 2px) solid var(--mpc-focus);\n  outline-offset: -1px;\n}\n/* 表头与筛选行之间：快捷输入行（DSH 浮层且宿主给了提交入口时才有） */\n.mpc-quick {\n  flex: none;\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  box-sizing: border-box;\n  height: 40px;\n  padding: 0 10px 0 14px;\n  border-bottom: 1px solid var(--mpc-line);\n}\n.mpc-quick-label {\n  flex: none;\n  color: var(--mpc-ink3);\n  font-size: 12px;\n  line-height: 18px;\n  white-space: nowrap;\n}\n.mpc-quick-list {\n  flex: 1;\n  min-width: 0;\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  overflow-x: auto;\n  overflow-y: hidden;\n  scrollbar-width: none;\n}\n.mpc-quick-list::-webkit-scrollbar {\n  display: none;\n}\n/* 一个快捷条目：文字按钮 + 发送图标按钮，中间留 8px 空隙（用户 2026-12-22：两个按钮不要挨着） */\n.mpc-q {\n  flex: none;\n  display: inline-flex;\n  align-items: center;\n  gap: 8px;\n  height: 28px;\n  padding: 0 3px 0 12px;\n  border: 1px solid var(--mpc-line2);\n  border-radius: 999px;\n  background: var(--mpc-card);\n}\n@media (hover: hover) {\n  .mpc-q:hover {\n    border-color: var(--mpc-line3);\n    background: var(--mpc-card-hover);\n  }\n}\n.mpc-q-text {\n  max-width: 168px;\n  height: 26px;\n  padding: 0;\n  border: 0;\n  background: transparent;\n  color: var(--mpc-text);\n  font: inherit;\n  font-size: 13px;\n  line-height: 26px;\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  cursor: pointer;\n}\n.mpc-q-send {\n  flex: none;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 24px;\n  height: 24px;\n  padding: 0;\n  border: 0;\n  border-radius: 999px;\n  background: transparent;\n  color: var(--mpc-ink2);\n  cursor: pointer;\n}\n.mpc-q-send svg {\n  width: 14px;\n  height: 14px;\n}\n@media (hover: hover) {\n  .mpc-q-send:hover {\n    background: var(--mpc-fill);\n    color: var(--mpc-on-fill);\n  }\n}\n.mpc-q-send:active {\n  background: var(--mpc-fill-hover);\n}\n.mpc-q-text:focus-visible,\n.mpc-q-send:focus-visible {\n  outline: var(--dsw-focus-ring-width, 2px) solid var(--mpc-focus);\n  outline-offset: 1px;\n}\n/* 编辑态里这一行只是预览：条目按草稿显示，不响应点击 */\n.mpc-q-text:disabled,\n.mpc-q-send:disabled {\n  opacity: 0.6;\n  cursor: default;\n}\n.mpc-quick-edit[data-on='true'] {\n  background: var(--mpc-active);\n  color: var(--mpc-text);\n  opacity: 1;\n  cursor: default;\n}\n/* 第二段：筛选行（只在列表视图出现）——搜索框、标签胶囊、筛选后的条数 */\n.mpc-filters {\n  flex: none;\n  display: flex;\n  align-items: center;\n  gap: 10px;\n  box-sizing: border-box;\n  height: 44px;\n  padding: 0 14px;\n  border-bottom: 1px solid var(--mpc-line);\n}\n.mpc-search {\n  position: relative;\n  flex: 0 1 220px;\n  min-width: 120px;\n  display: flex;\n  align-items: center;\n}\n.mpc-search svg {\n  position: absolute;\n  left: 9px;\n  width: 15px;\n  height: 15px;\n  color: var(--mpc-ink3);\n  pointer-events: none;\n}\n.mpc-search-input {\n  box-sizing: border-box;\n  width: 100%;\n  min-width: 0;\n  height: 30px;\n  padding: 0 8px 0 30px;\n  border: 1px solid var(--mpc-line2);\n  border-radius: var(--dsw-radius-sm, 8px);\n  background: var(--mpc-raised);\n  color: var(--mpc-text);\n  font: inherit;\n  font-size: 13px;\n  outline: none;\n}\n.mpc-search-input::placeholder {\n  color: var(--mpc-ink4);\n}\n.mpc-search-input::-webkit-search-cancel-button {\n  -webkit-appearance: none;\n}\n.mpc-search-input:focus {\n  border-color: var(--mpc-focus);\n  box-shadow: 0 0 0 2px var(--mpc-focus-weak);\n}\n.mpc-chips {\n  flex: 1;\n  min-width: 0;\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  overflow-x: auto;\n  overflow-y: hidden;\n  scrollbar-width: none;\n}\n.mpc-chips::-webkit-scrollbar {\n  display: none;\n}\n/* 标签胶囊：形态抄宿主的 Tag（neutral / solid） */\n.mpc-chip {\n  flex: none;\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  height: 24px;\n  padding: 0 10px;\n  border: 0;\n  border-radius: 999px;\n  background: var(--mpc-well);\n  color: var(--mpc-ink2);\n  font: inherit;\n  font-size: 12px;\n  line-height: 1;\n  white-space: nowrap;\n  cursor: pointer;\n}\n@media (hover: hover) {\n  .mpc-chip:hover {\n    background: var(--mpc-card-hover);\n    color: var(--mpc-text);\n  }\n}\n.mpc-chip[aria-pressed='true'] {\n  background: var(--mpc-text);\n  color: var(--mpc-panel);\n}\n.mpc-chip:focus-visible {\n  outline: var(--dsw-focus-ring-width, 2px) solid var(--mpc-focus);\n  outline-offset: 1px;\n}\n.mpc-n {\n  color: var(--mpc-ink2);\n  font-size: 11px;\n  font-variant-numeric: tabular-nums;\n}\n.mpc-chip[aria-pressed='true'] .mpc-n {\n  color: inherit;\n  opacity: 0.7;\n}\n.mpc-count {\n  flex: none;\n  color: var(--mpc-ink2);\n  font-size: 12px;\n  font-variant-numeric: tabular-nums;\n  white-space: nowrap;\n}\n/* 第三段：主体 */\n.mpc-body {\n  flex: 1;\n  min-height: 0;\n  display: flex;\n  flex-direction: column;\n}\n.mpc-list {\n  flex: 1;\n  min-height: 0;\n  display: grid;\n  grid-template-columns: repeat(auto-fill, minmax(min(340px, 100%), 1fr));\n  grid-auto-rows: max-content;\n  align-content: start;\n  gap: 10px;\n  padding: 12px 14px;\n  overflow-y: auto;\n  overscroll-behavior: contain;\n}\n.mpc-scroll {\n  flex: 1;\n  min-height: 0;\n  display: flex;\n  flex-direction: column;\n  padding: 14px;\n  overflow-y: auto;\n  overscroll-behavior: contain;\n}\n/* 编辑器：一屏放下，正文框跟着面板长高；只有面板被压得很矮时才滚动 */\n.mpc-fit {\n  flex: 1;\n  min-height: 0;\n  display: flex;\n  flex-direction: column;\n  padding: 14px;\n  overflow-y: auto;\n  overscroll-behavior: contain;\n}\n.mpc-empty {\n  grid-column: 1/-1;\n  margin: 0;\n  padding: 28px 8px;\n  text-align: center;\n  color: var(--mpc-ink2);\n  font-size: 13px;\n}\n.mpc-card {\n  position: relative;\n  min-width: 0;\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n  padding: 12px;\n  box-sizing: border-box;\n  border: 1px solid var(--mpc-line2);\n  border-radius: var(--dsw-radius-md, 12px);\n  background: var(--mpc-card);\n  transition:\n    border-color 0.12s,\n    background-color 0.12s;\n}\n@media (hover: hover) {\n  .mpc-card:hover {\n    border-color: var(--mpc-line3);\n    background: var(--mpc-card-hover);\n  }\n}\n.mpc-card[data-active='true'] {\n  border-color: var(--mpc-focus);\n  box-shadow: 0 0 0 2px var(--mpc-focus-weak);\n}\n.mpc-card-head {\n  display: flex;\n  align-items: flex-start;\n  gap: 8px;\n  min-height: 26px;\n}\n.mpc-card-head h4 {\n  flex: 1;\n  min-width: 0;\n  margin: 0;\n  padding-top: 2px;\n  font-size: 14px;\n  font-weight: 600;\n  line-height: 22px;\n  overflow-wrap: anywhere;\n}\n.mpc-tag {\n  display: inline-block;\n  height: 18px;\n  margin-left: 6px;\n  padding: 0 7px;\n  border-radius: 999px;\n  background: var(--mpc-well);\n  color: var(--mpc-ink2);\n  font-size: 11px;\n  font-weight: 400;\n  line-height: 18px;\n  vertical-align: 1px;\n  white-space: nowrap;\n}\n/* 卡片最下面一行的标签小片（我的卡片是这一行本身，公共卡片包在 .mpc-card-foot 里）；没有标签就不渲染 */\n.mpc-card-tags {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 4px;\n  margin-top: auto;\n}\n.mpc-card-tags .mpc-tag {\n  margin-left: 0;\n}\n.mpc-card p {\n  margin: 0;\n  display: -webkit-box;\n  -webkit-box-orient: vertical;\n  -webkit-line-clamp: 2;\n  overflow: hidden;\n  color: var(--mpc-ink2);\n  font-size: 13px;\n  line-height: 1.6;\n  white-space: pre-wrap;\n  overflow-wrap: anywhere;\n}\n/* 卡片动作固定在右上角：编辑、删除、提示、复制（图标按钮）｜ 插入（主色图标按钮） */\n.mpc-acts {\n  position: relative;\n  flex: none;\n  display: flex;\n  align-items: center;\n  gap: 2px;\n}\n.mpc-icon {\n  position: relative;\n  flex: none;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 26px;\n  height: 26px;\n  padding: 0;\n  border: 0;\n  border-radius: var(--dsw-radius-sm, 8px);\n  background: transparent;\n  color: var(--mpc-ink2);\n  cursor: pointer;\n}\n.mpc-icon svg {\n  width: 15px;\n  height: 15px;\n}\n@media (hover: hover) {\n  .mpc-icon:hover {\n    background: var(--mpc-hover);\n    color: var(--mpc-text);\n  }\n  .mpc-icon[data-mpc-act='delete']:hover {\n    background: var(--mpc-danger-weak);\n    color: var(--mpc-danger);\n  }\n}\n.mpc-icon:active {\n  background: var(--mpc-active);\n}\n.mpc-icon:focus-visible {\n  outline: var(--dsw-focus-ring-width, 2px) solid var(--mpc-focus);\n  outline-offset: -1px;\n}\n.mpc-icon:disabled {\n  opacity: 0.4;\n  cursor: not-allowed;\n}\n.mpc-icon-primary {\n  background: var(--mpc-fill);\n  color: var(--mpc-on-fill);\n}\n@media (hover: hover) {\n  .mpc-icon-primary:hover {\n    background: var(--mpc-fill-hover);\n    color: var(--mpc-on-fill);\n  }\n}\n.mpc-icon[data-armed='true'] {\n  background: var(--mpc-danger);\n  color: var(--mpc-on-fill);\n}\n.mpc-icon[data-mpc-act='tips'][data-open='true'] {\n  background: var(--mpc-active);\n  color: var(--mpc-text);\n}\n/* 角标：键入与复制次数，0 不渲染；绝对定位在图标右上角，不占按钮布局、不挤图标 */\n.mpc-badge {\n  position: absolute;\n  top: -3px;\n  right: -3px;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  box-sizing: border-box;\n  min-width: 14px;\n  height: 14px;\n  padding: 0 3px;\n  border: 1px solid var(--mpc-line4);\n  border-radius: 999px;\n  background: var(--mpc-raised);\n  color: var(--mpc-text);\n  font-size: 9px;\n  font-weight: 600;\n  line-height: 1;\n  font-variant-numeric: tabular-nums;\n  pointer-events: none;\n}\n/* 提示浮层：固定定位（坐标相对视口，和面板自己的落点同一套），所以列表的 overflow 裁不到它；\n   落点由 trigger-model 的 placeTips 先按面板 padding box 内坐标算，再由 trigger-panel 加回面板原点换算成视口坐标，\n   量完之前不可见。不占布局，不撑高卡片、不改列表排布 */\n.mpc-tips {\n  position: fixed;\n  z-index: 2;\n  display: block;\n  width: 260px;\n  max-width: calc(100% - 12px);\n  box-sizing: border-box;\n  padding: 8px 10px;\n  overflow-y: auto;\n  overscroll-behavior: contain;\n  border: 1px solid var(--mpc-line2);\n  border-radius: var(--dsw-radius-sm, 8px);\n  background: var(--mpc-raised);\n  box-shadow: var(--mpc-shadow);\n  animation: mpc-fade 0.12s ease-out;\n}\n.mpc-tips-text {\n  display: block;\n  color: var(--mpc-ink2);\n  font-size: 12px;\n  line-height: 1.6;\n  white-space: pre-wrap;\n  overflow-wrap: anywhere;\n}\n/* 公共卡片最下面一行：来源指示（shared 是锁形图标，dynamic 是文字）后面跟标签小片 */\n.mpc-card-foot {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  min-height: 18px;\n  margin-top: auto;\n  color: var(--mpc-ink2);\n  font-size: 12px;\n}\n.mpc-card-foot .mpc-card-tags {\n  margin-top: 0;\n}\n.mpc-card-foot .mpc-src {\n  flex: 0 1 auto;\n}\n.mpc-lock {\n  flex: none;\n  display: inline-flex;\n  align-items: center;\n  color: var(--mpc-ink3);\n}\n.mpc-lock svg {\n  width: 13px;\n  height: 13px;\n}\n.mpc-src {\n  flex: 1;\n  min-width: 0;\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n}\n.mpc-uses {\n  flex: none;\n  display: inline-flex;\n  align-items: center;\n  gap: 10px;\n  white-space: nowrap;\n}\n.mpc-use {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  font-variant-numeric: tabular-nums;\n}\n.mpc-use svg {\n  width: 13px;\n  height: 13px;\n  color: var(--mpc-ink3);\n}\n/* 悬浮详情：贴卡片侧面的浮层，用宿主的第三层底色与浮层阴影 */\n.mpc-detail {\n  position: fixed;\n  z-index: 3;\n  box-sizing: border-box;\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  padding: 12px 14px;\n  overflow: hidden;\n  border-radius: var(--dsw-radius-md, 12px);\n  background: var(--mpc-raised);\n  box-shadow: var(--mpc-shadow);\n  animation: mpc-fade 0.12s ease-out;\n}\n.mpc-detail h5 {\n  margin: 0;\n  font-size: 14px;\n  font-weight: 600;\n  line-height: 1.4;\n  overflow-wrap: anywhere;\n}\n.mpc-detail-tags {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 4px;\n}\n.mpc-detail-tags .mpc-tag {\n  margin-left: 0;\n}\n.mpc-detail p {\n  flex: 1;\n  min-height: 0;\n  margin: 0;\n  overflow-y: auto;\n  overscroll-behavior: contain;\n  color: var(--mpc-ink2);\n  font-size: 13px;\n  line-height: 1.6;\n  white-space: pre-wrap;\n  overflow-wrap: anywhere;\n}\n.mpc-detail-foot {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  color: var(--mpc-ink2);\n  font-size: 12px;\n}\n/* 设置与编辑器表单 */\n.mpc-form {\n  display: flex;\n  flex-direction: column;\n  gap: 14px;\n}\n.mpc-editor {\n  flex: 1;\n  gap: 10px;\n}\n/* 标题与标签并排，正文框吃掉剩余高度 */\n.mpc-row {\n  display: grid;\n  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);\n  gap: 10px;\n}\n.mpc-field {\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n  min-width: 0;\n}\n.mpc-field-text {\n  flex: 1;\n}\n.mpc-field-text .mpc-textarea {\n  flex: 1;\n  min-height: 96px;\n  resize: none;\n}\n/* 提示框固定三行高、紧凑、不可拖拽；正文框让出高度，编辑页仍然一屏放下 */\n.mpc-field-tips {\n  flex: none;\n}\n.mpc-field-tips .mpc-textarea {\n  flex: none;\n  min-height: 0;\n  padding: 6px 10px;\n  line-height: 1.5;\n  resize: none;\n}\n.mpc-input,\n.mpc-textarea {\n  box-sizing: border-box;\n  width: 100%;\n  min-width: 0;\n  border: 1px solid var(--mpc-line2);\n  border-radius: var(--dsw-radius-sm, 8px);\n  background: var(--mpc-raised);\n  color: var(--mpc-text);\n  font: inherit;\n  font-size: 13px;\n  outline: none;\n}\n.mpc-input {\n  height: 32px;\n  padding: 0 10px;\n}\n.mpc-textarea {\n  min-height: 120px;\n  padding: 8px 10px;\n  line-height: 1.6;\n  resize: vertical;\n}\n.mpc-input::placeholder,\n.mpc-textarea::placeholder {\n  color: var(--mpc-ink4);\n}\n.mpc-input:focus,\n.mpc-textarea:focus {\n  border-color: var(--mpc-focus);\n  box-shadow: 0 0 0 2px var(--mpc-focus-weak);\n}\n/* 快捷编辑态：每行一个输入框 + 上移 / 下移 / 删除 */\n.mpc-qedit {\n  gap: 8px;\n}\n.mpc-qedit-row {\n  display: flex;\n  align-items: center;\n  gap: 4px;\n}\n.mpc-qedit-row .mpc-input {\n  flex: 1;\n  min-width: 0;\n  height: 30px;\n}\n.mpc-qedit-add {\n  align-self: flex-start;\n  margin-top: 2px;\n}\n.mpc-qedit-note {\n  margin: 0;\n  color: var(--mpc-ink2);\n  font-size: 12px;\n  line-height: 18px;\n}\n/* 设置页：两栏；每个分区是「标题 + 副标题 + 卡片」，标题与副标题分出主次 */\n.mpc-settings {\n  display: grid;\n  grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);\n  gap: 0 36px;\n  align-items: start;\n}\n.mpc-col {\n  display: flex;\n  flex-direction: column;\n  gap: 20px;\n  min-width: 0;\n}\n.mpc-sec {\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n  min-width: 0;\n}\n.mpc-sec-title {\n  margin: 0;\n  color: var(--mpc-text);\n  font-size: 14px;\n  font-weight: 600;\n  line-height: 20px;\n}\n.mpc-sec-sub {\n  margin: 0;\n  color: var(--mpc-ink2);\n  font-size: 12px;\n  line-height: 18px;\n}\n.mpc-box {\n  box-sizing: border-box;\n  min-width: 0;\n  margin-top: 4px;\n  padding: 10px 12px;\n  border: 1px solid var(--mpc-line);\n  border-radius: var(--dsw-radius-md, 12px);\n  background: var(--mpc-card);\n}\n.mpc-auto {\n  display: flex;\n  flex-direction: column;\n  justify-content: center;\n  gap: 6px;\n  min-height: 48px;\n}\n/* 自动刷新：第一行是状态与开关，第二行是定时任务的任务名与频率 */\n.mpc-auto-row {\n  display: flex;\n  align-items: center;\n  gap: 12px;\n  min-width: 0;\n}\n.mpc-task {\n  margin: 0;\n  color: var(--mpc-ink3);\n  font-size: 12px;\n  line-height: 18px;\n}\n/* 数据目录校验结果：输入框下方固定一行，图标 + 解析后的路径 + 结论；放不下时省略 */\n.mpc-check {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  height: 18px;\n  min-width: 0;\n  margin: 6px 0 0;\n  color: var(--mpc-ink2);\n  font-size: 12px;\n  line-height: 18px;\n}\n.mpc-check > svg {\n  flex: none;\n  width: 14px;\n  height: 14px;\n}\n.mpc-check[data-status='ok'] {\n  color: var(--mpc-good);\n}\n.mpc-check[data-status='bad'] {\n  color: var(--mpc-warn);\n}\n.mpc-check[data-status=''] {\n  color: var(--mpc-ink3);\n}\n.mpc-check-path {\n  flex: 1 1 auto;\n  min-width: 0;\n  overflow: hidden;\n  white-space: nowrap;\n  text-overflow: ellipsis;\n}\n.mpc-check-text {\n  flex: 0 1 auto;\n  min-width: 0;\n  overflow: hidden;\n  white-space: nowrap;\n  text-overflow: ellipsis;\n}\n.mpc-tip {\n  flex: 1;\n  min-width: 0;\n  margin: 0;\n  color: var(--mpc-ink2);\n  font-size: 12px;\n  line-height: 18px;\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n}\n/* 自动刷新的状态前面一颗圆点：开启是成功色，关闭是三级文字色 */\n.mpc-tip[data-mpc-auto-tip]::before {\n  content: '';\n  display: inline-block;\n  width: 6px;\n  height: 6px;\n  margin-right: 7px;\n  border-radius: 50%;\n  background: var(--mpc-ink3);\n  vertical-align: 1px;\n}\n.mpc-tip[data-mpc-auto-tip][data-on='true']::before {\n  background: var(--mpc-good);\n}\n/* 开关：形态抄宿主的 Switch（36×20，轨道 border-l3 / brand-primary，滑块 16） */\n.mpc-switch {\n  position: relative;\n  flex: none;\n  width: 36px;\n  height: 20px;\n}\n.mpc-switch input {\n  position: absolute;\n  inset: 0;\n  z-index: 1;\n  width: 100%;\n  height: 100%;\n  margin: 0;\n  opacity: 0;\n  cursor: pointer;\n}\n.mpc-switch span {\n  position: absolute;\n  inset: 0;\n  border-radius: 999px;\n  background: var(--mpc-line3);\n  transition: background 0.12s ease;\n}\n.mpc-switch span::after {\n  content: '';\n  position: absolute;\n  top: 2px;\n  left: 2px;\n  width: 16px;\n  height: 16px;\n  border-radius: 50%;\n  background: var(--dsw-alias-switch-thumb, #ffffff);\n  transition:\n    transform 0.12s ease,\n    background-color 0.12s ease;\n}\n.mpc-switch input:checked + span {\n  background: var(--mpc-fill);\n}\n.mpc-switch input:checked + span::after {\n  background: var(--mpc-on-fill);\n  transform: translateX(16px);\n}\n.mpc-switch input:disabled {\n  cursor: not-allowed;\n}\n.mpc-switch input:disabled + span {\n  opacity: 0.5;\n}\n.mpc-switch input:focus-visible + span {\n  outline: var(--dsw-focus-ring-width, 2px) solid var(--mpc-focus);\n  outline-offset: 2px;\n}\n/* 提示词文件：一张卡片三行，每行是「文件名 + 权限胶囊 + 状态」和一句说明 */\n.mpc-files {\n  margin: 4px 0 0;\n  padding: 0 12px;\n  list-style: none;\n}\n.mpc-file {\n  display: flex;\n  flex-direction: column;\n  gap: 2px;\n  padding: 10px 0;\n  border-top: 1px solid var(--mpc-line);\n}\n.mpc-file:first-child {\n  border-top: 0;\n}\n.mpc-file-head {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  min-width: 0;\n}\n.mpc-file-name {\n  color: var(--mpc-text);\n  font:\n    600 13px/20px ui-monospace,\n    SFMono-Regular,\n    Menlo,\n    monospace;\n}\n.mpc-pill {\n  flex: none;\n  display: inline-flex;\n  align-items: center;\n  height: 18px;\n  padding: 0 7px;\n  border-radius: 999px;\n  background: var(--mpc-well);\n  color: var(--mpc-ink2);\n  font-size: 11px;\n  font-weight: 500;\n  line-height: 1;\n  white-space: nowrap;\n}\n/* 可读写的文件用实心胶囊，和只读一眼能分开 */\n.mpc-pill[data-write='true'] {\n  background: var(--mpc-text);\n  color: var(--mpc-panel);\n}\n.mpc-file-status {\n  flex: 1;\n  min-width: 0;\n  color: var(--mpc-text);\n  font-size: 13px;\n  font-weight: 500;\n  font-variant-numeric: tabular-nums;\n  text-align: right;\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n}\n.mpc-file-status[data-failed='true'] {\n  color: var(--mpc-warn);\n}\n/* shared.json 行的「载入默认」：状态右边的文字按钮，比表头的动作矮一号 */\n.mpc-file-load {\n  height: 24px;\n}\n.mpc-file-desc {\n  margin: 0;\n  color: var(--mpc-ink2);\n  font-size: 12px;\n  line-height: 18px;\n}\n/* 窄面板：两栏收成一栏，主体自己滚动 */\n@container mpc-pop (max-width: 680px) {\n  .mpc-settings {\n    grid-template-columns: minmax(0, 1fr);\n    gap: 20px;\n  }\n}\n/* 很窄的面板：表头先让出名字，保证页签、动作和 X 不打架 */\n@container mpc-pop (max-width: 520px) {\n  .mpc-pop-title {\n    display: none;\n  }\n}\n/* 第四段：底栏。只有统一的提示区；动作都在表头右侧 */\n.mpc-foot {\n  flex: none;\n  display: flex;\n  align-items: center;\n  gap: 12px;\n  box-sizing: border-box;\n  height: 48px;\n  padding: 0 14px;\n  border-top: 1px solid var(--mpc-line2);\n}\n.mpc-hint {\n  flex: 1;\n  min-width: 0;\n  display: flex;\n  align-items: center;\n  height: 28px;\n}\n.mpc-txt {\n  min-width: 0;\n  max-width: 100%;\n  box-sizing: border-box;\n  color: var(--mpc-ink2);\n  font-size: 12px;\n  line-height: 28px;\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n}\n/* 有话要说时套一层胶囊底色；文字左缘不动，胶囊向左多伸出 8px */\n.mpc-hint[data-tone='warn'] .mpc-txt,\n.mpc-hint[data-tone='good'] .mpc-txt {\n  margin-left: -8px;\n  padding: 0 8px;\n  border-radius: var(--dsw-radius-sm, 8px);\n}\n.mpc-hint[data-tone='warn'] .mpc-txt {\n  background: var(--mpc-warn-weak);\n  color: var(--mpc-warn);\n}\n.mpc-hint[data-tone='good'] .mpc-txt {\n  background: var(--mpc-good-weak);\n  color: var(--mpc-good);\n}\n.mpc-btn {\n  flex: none;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  gap: 5px;\n  height: 30px;\n  padding: 0 12px;\n  border: 0;\n  border-radius: var(--dsw-radius-sm, 8px);\n  background: transparent;\n  color: var(--mpc-ink2);\n  font: inherit;\n  font-size: 13px;\n  line-height: 1;\n  white-space: nowrap;\n  cursor: pointer;\n}\n.mpc-btn svg {\n  width: 15px;\n  height: 15px;\n}\n@media (hover: hover) {\n  .mpc-btn:hover {\n    background: var(--mpc-hover);\n    color: var(--mpc-text);\n  }\n}\n.mpc-btn:active {\n  background: var(--mpc-active);\n}\n.mpc-btn:focus-visible {\n  outline: var(--dsw-focus-ring-width, 2px) solid var(--mpc-focus);\n  outline-offset: 1px;\n}\n.mpc-btn:disabled {\n  opacity: 0.4;\n  cursor: not-allowed;\n}\n.mpc-btn-primary {\n  background: var(--mpc-fill);\n  color: var(--mpc-on-fill);\n  font-weight: 500;\n}\n@media (hover: hover) {\n  .mpc-btn-primary:hover {\n    background: var(--mpc-fill-hover);\n    color: var(--mpc-on-fill);\n  }\n}\n@keyframes mpc-fade {\n  from {\n    opacity: 0;\n  }\n  to {\n    opacity: 1;\n  }\n}\n@keyframes mpc-rise {\n  from {\n    opacity: 0;\n    transform: translateY(6px);\n  }\n  to {\n    opacity: 1;\n    transform: none;\n  }\n}\n@media (prefers-reduced-motion: reduce) {\n  .mpc-scrim,\n  .mpc-pop,\n  .mpc-detail,\n  .mpc-card,\n  .mpc-tabs-ind,\n  .mpc-switch span,\n  .mpc-switch span::after {\n    animation: none;\n    transition: none;\n  }\n}\n/* ---------------------------------------------------------------------------\n * 侧栏页面里的同一块面板（根元素多一个 mpc-page）：不定位、不投影，跟着页面容器长高。\n * 下面只写页面模式多出来的部分，控件的底色、边框与内边距沿用上面的规则。\n * 宿主对 button / input / textarea 设了基础样式（特异度 0,1,1），会盖掉上面单类规则里的\n * 颜色、底色、边框、圆角、内边距与字号，所以页面模式按控件带根类名前缀重声明一遍。\n * ------------------------------------------------------------------------- */\n.mpc-root.mpc-page {\n  position: relative;\n  height: 100%;\n  min-height: 0;\n  container: mpc-pop / inline-size;\n  box-sizing: border-box;\n  display: flex;\n  flex-direction: column;\n  overflow: hidden;\n  border: 1px solid var(--mpc-line2);\n  border-radius: var(--dsw-radius-xl, 20px);\n  background: var(--mpc-panel);\n}\n.mpc-root.mpc-page .mpc-tab {\n  padding: 0 16px;\n  border: 0;\n  border-radius: var(--dsw-radius-md, 12px);\n  background: transparent;\n  color: var(--mpc-ink2);\n  font-size: 14px;\n  line-height: 20px;\n}\n.mpc-root.mpc-page .mpc-tab[aria-selected='true'] {\n  color: var(--mpc-text);\n}\n@media (hover: hover) {\n  .mpc-root.mpc-page .mpc-tab:hover {\n    color: var(--mpc-text);\n  }\n}\n.mpc-root.mpc-page .mpc-tab:focus-visible {\n  outline: none;\n  text-decoration: underline;\n  text-decoration-thickness: 1px;\n  text-underline-offset: 4px;\n}\n.mpc-root.mpc-page .mpc-chip {\n  padding: 0 10px;\n  border: 0;\n  border-radius: 999px;\n  background: var(--mpc-well);\n  color: var(--mpc-ink2);\n  font-size: 12px;\n  line-height: 1;\n}\n@media (hover: hover) {\n  .mpc-root.mpc-page .mpc-chip:hover {\n    background: var(--mpc-card-hover);\n    color: var(--mpc-text);\n  }\n}\n.mpc-root.mpc-page .mpc-chip[aria-pressed='true'] {\n  background: var(--mpc-text);\n  color: var(--mpc-panel);\n}\n.mpc-root.mpc-page .mpc-chip:focus-visible {\n  outline: var(--dsw-focus-ring-width, 2px) solid var(--mpc-focus);\n  outline-offset: 1px;\n}\n.mpc-root.mpc-page .mpc-icon {\n  padding: 0;\n  border: 0;\n  border-radius: var(--dsw-radius-sm, 8px);\n  background: transparent;\n  color: var(--mpc-ink2);\n}\n@media (hover: hover) {\n  .mpc-root.mpc-page .mpc-icon:hover {\n    background: var(--mpc-hover);\n    color: var(--mpc-text);\n  }\n  .mpc-root.mpc-page .mpc-icon[data-mpc-act='delete']:hover {\n    background: var(--mpc-danger-weak);\n    color: var(--mpc-danger);\n  }\n}\n.mpc-root.mpc-page .mpc-icon:active {\n  background: var(--mpc-active);\n}\n.mpc-root.mpc-page .mpc-icon:focus-visible {\n  outline: var(--dsw-focus-ring-width, 2px) solid var(--mpc-focus);\n  outline-offset: -1px;\n}\n.mpc-root.mpc-page .mpc-icon:disabled {\n  cursor: not-allowed;\n}\n.mpc-root.mpc-page .mpc-icon-primary {\n  background: var(--mpc-fill);\n  color: var(--mpc-on-fill);\n}\n@media (hover: hover) {\n  .mpc-root.mpc-page .mpc-icon-primary:hover {\n    background: var(--mpc-fill-hover);\n    color: var(--mpc-on-fill);\n  }\n}\n.mpc-root.mpc-page .mpc-icon[data-armed='true'] {\n  background: var(--mpc-danger);\n  color: var(--mpc-on-fill);\n}\n.mpc-root.mpc-page .mpc-icon[data-mpc-act='tips'][data-open='true'] {\n  background: var(--mpc-active);\n  color: var(--mpc-text);\n}\n.mpc-root.mpc-page .mpc-btn {\n  padding: 0 12px;\n  border: 0;\n  border-radius: var(--dsw-radius-sm, 8px);\n  background: transparent;\n  color: var(--mpc-ink2);\n  font-size: 13px;\n  line-height: 1;\n}\n@media (hover: hover) {\n  .mpc-root.mpc-page .mpc-btn:hover {\n    background: var(--mpc-hover);\n    color: var(--mpc-text);\n  }\n}\n.mpc-root.mpc-page .mpc-btn:active {\n  background: var(--mpc-active);\n}\n.mpc-root.mpc-page .mpc-btn:focus-visible {\n  outline: var(--dsw-focus-ring-width, 2px) solid var(--mpc-focus);\n  outline-offset: 1px;\n}\n.mpc-root.mpc-page .mpc-btn:disabled {\n  cursor: not-allowed;\n}\n.mpc-root.mpc-page .mpc-btn-primary {\n  background: var(--mpc-fill);\n  color: var(--mpc-on-fill);\n  font-weight: 500;\n}\n@media (hover: hover) {\n  .mpc-root.mpc-page .mpc-btn-primary:hover {\n    background: var(--mpc-fill-hover);\n    color: var(--mpc-on-fill);\n  }\n}\n.mpc-root.mpc-page .mpc-search-input,\n.mpc-root.mpc-page .mpc-input,\n.mpc-root.mpc-page .mpc-textarea {\n  border: 1px solid var(--mpc-line2);\n  border-radius: var(--dsw-radius-sm, 8px);\n  background: var(--mpc-raised);\n}\n.mpc-root.mpc-page .mpc-search-input {\n  padding: 0 8px 0 30px;\n}\n.mpc-root.mpc-page .mpc-input {\n  padding: 0 10px;\n}\n.mpc-root.mpc-page .mpc-textarea {\n  padding: 8px 10px;\n}\n/* 输入框的焦点态是边框变色加一圈淡色，宿主的焦点框在这里会叠成两层 */\n.mpc-root.mpc-page .mpc-search-input:focus-visible,\n.mpc-root.mpc-page .mpc-input:focus-visible,\n.mpc-root.mpc-page .mpc-textarea:focus-visible,\n.mpc-root.mpc-page .mpc-switch input:focus-visible {\n  outline: none;\n}\n/* 页面里的卡片多一行：id 与字数；正文里的 {{变量}} 高亮出来 */\n.mpc-card .mpc-card-line {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  margin: 0;\n  overflow: hidden;\n  color: var(--mpc-ink3);\n  font-size: 12px;\n  line-height: 18px;\n  white-space: nowrap;\n}\n.mpc-id {\n  flex: 0 1 auto;\n  min-width: 0;\n  overflow: hidden;\n  color: var(--mpc-ink2);\n  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;\n  font-size: 12px;\n  line-height: 18px;\n  white-space: nowrap;\n  text-overflow: ellipsis;\n}\n.mpc-var {\n  padding: 0 3px;\n  border-radius: 4px;\n  background: var(--mpc-focus-weak);\n  color: inherit;\n  font: inherit;\n}\n.mpc-link {\n  color: var(--mpc-focus);\n  text-decoration: none;\n}\n.mpc-link:hover {\n  text-decoration: underline;\n}\n/* 列表下方的使用统计：占满整行 */\n.mpc-stats {\n  grid-column: 1/-1;\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n  box-sizing: border-box;\n  padding: 12px 14px;\n  border: 1px solid var(--mpc-line);\n  border-radius: var(--dsw-radius-md, 12px);\n  background: var(--mpc-well);\n}\n.mpc-stats-title {\n  margin: 0;\n  color: var(--mpc-text);\n  font-size: 14px;\n  font-weight: 600;\n  line-height: 20px;\n}\n.mpc-stats-note {\n  margin: 0;\n  color: var(--mpc-ink2);\n  font-size: 12px;\n  line-height: 18px;\n}\n.mpc-stats-problem {\n  margin: 0;\n  color: var(--mpc-warn);\n  font-size: 12px;\n  line-height: 18px;\n}\n.mpc-stats-empty {\n  margin: 0;\n  color: var(--mpc-ink3);\n  font-size: 12px;\n  line-height: 18px;\n}\n.mpc-facts {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 8px 28px;\n  margin: 2px 0;\n}\n.mpc-facts > div {\n  display: flex;\n  align-items: baseline;\n  gap: 6px;\n}\n.mpc-facts dt {\n  color: var(--mpc-ink2);\n  font-size: 12px;\n  line-height: 18px;\n}\n.mpc-facts dd {\n  margin: 0;\n  color: var(--mpc-text);\n  font-size: 14px;\n  font-weight: 600;\n  line-height: 20px;\n  font-variant-numeric: tabular-nums;\n}\n.mpc-rank {\n  display: flex;\n  flex-direction: column;\n  gap: 2px;\n  margin: 0;\n  padding: 0;\n  list-style: none;\n}\n.mpc-rank-row {\n  display: flex;\n  align-items: baseline;\n  gap: 10px;\n  min-width: 0;\n  font-size: 12px;\n  line-height: 18px;\n}\n.mpc-rank-title {\n  flex: 1;\n  min-width: 0;\n  overflow: hidden;\n  color: var(--mpc-text);\n  white-space: nowrap;\n  text-overflow: ellipsis;\n}\n.mpc-rank-counts {\n  flex: none;\n  color: var(--mpc-ink2);\n  font-variant-numeric: tabular-nums;\n  white-space: nowrap;\n}\n.mpc-rank-time {\n  flex: none;\n  color: var(--mpc-ink3);\n  white-space: nowrap;\n}\n/* 设置页：已保存设置的 JSON 预览 */\n.mpc-json {\n  display: block;\n  margin-top: 4px;\n  padding: 8px 10px;\n  overflow-x: auto;\n  border: 1px solid var(--mpc-line);\n  border-radius: var(--dsw-radius-sm, 8px);\n  background: var(--mpc-well);\n  color: var(--mpc-ink2);\n  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;\n  font-size: 12px;\n  line-height: 18px;\n  white-space: pre-wrap;\n  overflow-wrap: anywhere;\n}\n/* 模态对话框（变量填空只在页面里，覆盖确认两个宿主都有）：套面板同一套 token */\n.mpc-dialog {\n  width: min(520px, calc(100% - 32px));\n  max-height: calc(100% - 48px);\n  box-sizing: border-box;\n  margin: auto;\n  padding: 16px 18px;\n  overflow-y: auto;\n  border: 1px solid var(--mpc-line2);\n  border-radius: var(--dsw-radius-xl, 20px);\n  background: var(--mpc-panel);\n  box-shadow: var(--mpc-shadow);\n  color: var(--mpc-text);\n  font-size: 13px;\n  line-height: 1.5;\n}\n.mpc-dialog::backdrop {\n  background: color-mix(in srgb, var(--mpc-text) 32%, transparent);\n}\n.mpc-dialog-title {\n  margin: 0;\n  color: var(--mpc-text);\n  font-size: 14px;\n  font-weight: 600;\n  line-height: 20px;\n}\n.mpc-dialog-sub {\n  margin: 4px 0 12px;\n  color: var(--mpc-ink2);\n  font-size: 12px;\n  line-height: 18px;\n}\n.mpc-fill-fields {\n  display: flex;\n  flex-direction: column;\n  gap: 10px;\n}\n.mpc-field-label {\n  margin: 0;\n  color: var(--mpc-ink2);\n  font-size: 12px;\n  line-height: 18px;\n}\np.mpc-field-label {\n  margin-top: 12px;\n}\n.mpc-preview {\n  max-height: 160px;\n  margin-top: 4px;\n  padding: 8px 10px;\n  overflow-y: auto;\n  border: 1px solid var(--mpc-line);\n  border-radius: var(--dsw-radius-sm, 8px);\n  background: var(--mpc-well);\n  color: var(--mpc-ink2);\n  font-size: 13px;\n  line-height: 1.6;\n  white-space: pre-wrap;\n  overflow-wrap: anywhere;\n}\n.mpc-fill-status {\n  margin: 8px 0 0;\n  color: var(--mpc-ink2);\n  font-size: 12px;\n  line-height: 18px;\n}\n.mpc-dialog-acts {\n  display: flex;\n  justify-content: flex-end;\n  gap: 8px;\n  margin-top: 12px;\n}\n";

// src/client/index.ts
var SLOT = "conversation.input.left";
var inject = ["slots"];
function apply(ctx) {
  const tools = createPanelTools();
  function Slot(props) {
    return (0, import_react3.createElement)(Trigger, { ...props, tools });
  }
  ctx.effect(
    () => ctx.slots.inject(
      SLOT,
      () => ctx.slots.register(
        { name: SLOT, id: "magic-prompt-trigger", label: "magic", order: 30 },
        Slot
      )
    ),
    "magic-prompt trigger slot"
  );
  ctx.effect(() => {
    const style = document.createElement("style");
    style.textContent = trigger_default;
    document.head.append(style);
    return () => style.remove();
  }, "magic-prompt styles");
}
return module.exports; } });
