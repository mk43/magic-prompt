# Magic Prompt

输入框旁的提示词库，DeepSeek Harness（DSH）原生插件：我的提示词、内置公共提示词、定时刷新的动态提示词，一键复制、键入，或用快捷短语键入并发送。

## 功能

- **入口**：会话输入框左侧的 magic 图标按钮，点开面板；Esc 关闭。
- **我的**：读写数据目录里的 `prompts.json`。新建、编辑、删除、复制、键入输入框；按标签与关键词筛选。
- **公共**：`shared.json`（团队共享，可在设置里「载入默认」覆盖，覆盖前自动备份）与 `dynamic.json`（Bot 定时写入，只读）。可复制、键入，或「添加到我的」。
- **快捷输入**：面板顶部的一行。点文字只键入输入框，点右侧图标键入并立即发送；右侧铅笔进入编辑态，增删和排序，写入 `quick.json`。
- **设置**：数据目录（输入框下固定显示解析后的路径与可用性）、自动刷新开关、四个提示词文件的状态。

自动刷新开关保存后不直接改宿主：面板把「建定时任务」或「删定时任务」的指令放进输入框，由你发送后由 Bot 执行。

## Agent 工具

插件向 Agent 注册四个工具，Bot 靠它们读写动态提示词和追加提示词：

| 工具 | 作用 |
| --- | --- |
| `magic_prompt_read_refresh_context` | 读取刷新需要的上下文：自动刷新开关、数据目录及探测结果、是否有待处理的刷新请求、上次刷新时间与结果 |
| `magic_prompt_read_dynamic` | 只读读取 `dynamic.json` |
| `magic_prompt_write_dynamic` | 记录一次动态刷新：给出 `prompts` 时校验后整体原子写入，省略时不动文件（用于拉取失败或跳过） |
| `magic_prompt_append_prompt` | 向 `prompts.json` 追加一条，按标题与正文去重，只追加不改已有条目 |

## 安装

1. 在 DSH 的 **插件** 里启用实验性组合包「自定义插件索引」（默认关闭）。
2. 在同一页添加索引源：`https://github.com/mk43/magic-prompt`（Git 仓库，读取默认分支根目录的 `index.json`）。
3. 在 **发现** 里找到 Magic Prompt，安装并确认。

版本按 `index.json` 里钉住的提交安装；之后索引里有新版本时，从 Git 提交安装的副本会更新。

本地开发时用 **插件** > **添加插件** 安装仓库根目录（先执行 `npm install && npm run build`）。

## 数据

| 文件 | 位置 | 谁写 |
| --- | --- | --- |
| `prompts.json` | 数据目录，默认 `~/.magic-prompt` | 面板可读写；Bot 只能追加 |
| `shared.json` | 数据目录 | 面板可读，「载入默认」时先备份再覆盖 |
| `dynamic.json` | 数据目录 | Bot 写，面板只读 |
| `quick.json` | 数据目录 | 面板读写 |
| `settings.json` | `~/.config/magic-prompt` | 面板读写 |
| `state.json` | `~/.config/magic-prompt` | 插件写：使用统计与刷新状态，只存提示词 id 与次数 |

数据目录在设置里改，填绝对路径或 `~` 开头的路径。

## 开发

```sh
npm install
npm run typecheck   # 宿主与浏览器两套 tsconfig
npm test            # node --test
npm run build       # 生成 index.js 与 client.js
npm run check       # typecheck → test → build
```

- `src/shared`：提示词、Agent 入参、状态与面板通道的合同。
- `src/host`：提示词、快捷输入、设置、状态与 Agent 四个服务；`index.ts` 是宿主入口。
- `src/client`：入口按钮与面板；`index.ts` 是浏览器入口。
- `index.js`、`client.js` 是提交进仓库的构建产物；包没有安装期脚本，安装时不需要构建。
- 运行时零依赖：宿主入口只 import Node 内置模块，浏览器入口只向宿主要 `react`、`react-dom`、`react/jsx-runtime`。

### 发布索引

`index.json` 由脚本从 `package.json`、`locale/*.json` 和 `icon.svg` 生成，版本项钉住包提交：

```sh
node scripts/market-index.mjs --commit <40 位提交 SHA>
```

提交分两步：先提交包（含 `index.js`、`client.js`），再用该提交的 SHA 生成并提交 `index.json`。

## 已知限制

- 面板文案固定为中文（集中在 `src/client/trigger-copy.ts`），没有接宿主的 locale 服务；插件名称与描述有中英两份（`locale/`）。
- 快捷输入行的发送按钮依赖宿主提供的输入框提交入口；宿主没有该入口时整行不显示。
