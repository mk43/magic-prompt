import {
  InvalidSettingsError,
  PromptInvalidError,
  PromptNotFoundError,
  PromptsFileBrokenError,
  PromptsFileTooLargeError,
  PromptsWriteFailedError,
  QuickFileBrokenError,
  QuickInvalidError,
  QuickWriteFailedError,
  SettingsWriteFailedError,
  SharedFileBrokenError,
  SharedVerifyFailedError,
  SharedWriteFailedError,
} from '../shared/prompts.ts'
import type {
  CreatePromptInput,
  CreatePromptOutput,
  DeletePromptInput,
  DeletePromptOutput,
  ListMineInput,
  ListMineOutput,
  ListPublicInput,
  ListPublicOutput,
  LoadDefaultSharedInput,
  LoadDefaultSharedOutput,
  ReadQuickInput,
  ReadQuickOutput,
  ReadSettingsInput,
  ReadSettingsOutput,
  SaveSettingsInput,
  SaveSettingsOutput,
  ToolInstance,
  UpdatePromptInput,
  UpdatePromptOutput,
  WriteQuickInput,
  WriteQuickOutput,
} from '../shared/prompts.ts'
import { DYNAMIC_FILE, readDynamicFile } from './dynamic.ts'
import type { DynamicPrompt } from './dynamic.ts'
import type { ResolvedPaths } from './environment.ts'
import { pathOf } from './environment.ts'
import { promptId } from './ids.ts'
import { messages } from './messages.ts'
import { readPromptsFile } from './prompt-file-io.ts'
import { normalizePrompt } from './prompts-file.ts'
import type { PromptsStore } from './prompts-store.ts'
import {
  createPromptsStore,
  LEGACY_PROMPTS_FILE,
  PROMPTS_FILE,
  PromptsStoreFailure,
} from './prompts-store.ts'
import {
  normalizeQuick,
  QUICK_FILE,
  QuickWriteError,
  readQuickFile,
  writeQuickFile,
} from './quick.ts'
import { checkSettings, createSettingsStore, SettingsWriteError } from './settings.ts'
import {
  createSharedStore,
  LEGACY_SHARED_FILE,
  SHARED_FILE,
  SharedStoreFailure,
} from './shared-store.ts'
import type { SharedStoreHooks } from './shared-store.ts'
import { createStateStore, emptyRefresh, type StatsEntry } from './state-store.ts'

/** 运行环境的注入点：运行目录与时间；业务不读进程环境。 */
export interface PromptsEnvironment extends ResolvedPaths {
  now: () => number
}

function toBusinessError(error: unknown): unknown {
  if (!(error instanceof PromptsStoreFailure)) return error
  const failure = error.failure
  switch (failure.kind) {
    case 'broken':
      return new PromptsFileBrokenError({ message: failure.message })
    case 'not-found':
      return new PromptNotFoundError({ id: failure.id, message: failure.message })
    case 'too-large':
      return new PromptsFileTooLargeError({
        bytes: failure.bytes,
        limit: failure.limit,
        message: failure.message,
      })
    case 'write-failed':
      return new PromptsWriteFailedError({ message: failure.message })
  }
}

function toSharedError(error: unknown): unknown {
  if (!(error instanceof SharedStoreFailure)) return error
  const failure = error.failure
  switch (failure.kind) {
    case 'broken':
      return new SharedFileBrokenError({ message: failure.message })
    case 'write-failed':
      return new SharedWriteFailedError({ message: failure.message })
    case 'verify-failed':
      return new SharedVerifyFailedError({ message: failure.message })
  }
}

function usageIndex(entries: StatsEntry[]): Map<string, StatsEntry> {
  return new Map(entries.map((entry) => [entry.id, entry]))
}

function usageOf(index: Map<string, StatsEntry>, id: string): { copies: number; inserts: number } {
  const entry = index.get(id)
  return { copies: entry?.copies ?? 0, inserts: entry?.inserts ?? 0 }
}

/**
 * 动态条目没存提示时，由来源、链接与抓取时间派生一段提示（空的字段不写），保证每条都有提示可看。
 * 只在读取侧派生，dynamic.json 不改写；存了提示就用存的值。
 */
function tipsOf(prompt: DynamicPrompt): string {
  if (prompt.tips) return prompt.tips
  const lines: string[] = []
  const from = [prompt.source, prompt.url].filter(Boolean).join(' ')
  if (from) lines.push(messages.dynamicTipsFrom(from))
  if (prompt.fetchedAt) lines.push(messages.dynamicTipsFetchedAt(prompt.fetchedAt))
  return lines.join('\n')
}

/**
 * 面板私有的十个 Action：设置读写、我的 prompts.json 读写、公共 shared.json 与 dynamic.json 只读、
 * 用户主动载入默认 shared.json、面板快捷输入 quick.json 整表读写。读操作一律不抛错，问题写进 problem；
 * 写操作抛声明过的业务错误，文件保持不变。
 * hooks 只给测试用：替换 shared.json 的原子写入，模拟写入后内容与默认内容不一致。
 */
export function createPromptsService(
  environment: PromptsEnvironment,
  hooks: SharedStoreHooks = {},
): ToolInstance {
  const path = pathOf(environment.platform)
  const settings = createSettingsStore(environment)
  const state = createStateStore(
    environment.settingsRoot,
    () => new Date(environment.now()),
    environment.platform,
  )

  /** 设置不可用时不知道 prompts.json 在哪，按文件读不到处理，不按默认设置去读写文件。 */
  async function promptsStore(signal: AbortSignal): Promise<PromptsStore> {
    const snapshot = await settings.read(signal)
    if (snapshot.settingsPath === '' || snapshot.homeDataResolved === '')
      throw new PromptsFileBrokenError({
        message: snapshot.problem || messages.homeDataNotAbsolute,
      })
    return createPromptsStore(path.join(snapshot.homeDataResolved, PROMPTS_FILE))
  }

  return {
    api: {
      async 'read-settings'(_input: ReadSettingsInput, options): Promise<ReadSettingsOutput> {
        options.signal.throwIfAborted()
        return settings.read(options.signal)
      },

      async 'save-settings'(input: SaveSettingsInput, options): Promise<SaveSettingsOutput> {
        options.signal.throwIfAborted()
        const checked = checkSettings(
          { homeData: input.homeData, autoRefresh: input.autoRefresh },
          environment.home,
          environment.platform,
        )
        if (!checked.ok) throw new InvalidSettingsError({ message: checked.message })
        try {
          return await settings.write(checked.value, options.signal)
        } catch (error) {
          throw new SettingsWriteFailedError({
            message:
              error instanceof SettingsWriteError
                ? error.message
                : messages.settingsWriteFailed(''),
          })
        }
      },

      async 'list-mine'(_input: ListMineInput, options): Promise<ListMineOutput> {
        options.signal.throwIfAborted()
        const snapshot = await settings.read(options.signal)
        const stats = await state.read(options.signal)
        if (snapshot.settingsPath === '' || snapshot.homeDataResolved === '')
          return {
            homeDataResolved: '',
            path: '',
            prompts: [],
            problem: snapshot.problem || messages.homeDataNotAbsolute,
            statsProblem: stats.problem,
          }
        const file = await readPromptsFile(
          PROMPTS_FILE,
          LEGACY_PROMPTS_FILE,
          path.join(snapshot.homeDataResolved, PROMPTS_FILE),
          options.signal,
        )
        const usage = usageIndex(stats.entries)
        return {
          homeDataResolved: snapshot.homeDataResolved,
          path: file.path,
          prompts: file.prompts.map((prompt) => {
            const id = promptId('mine', prompt.title, prompt.text)
            return {
              id,
              title: prompt.title,
              text: prompt.text,
              tips: prompt.tips,
              tags: [...prompt.tags],
              // prompts.json 的文件格式里没有来源三字段：与公共两路统一成同一组字段，恒为空串
              source: '',
              url: '',
              fetchedAt: '',
              ...usageOf(usage, id),
            }
          }),
          problem: file.problem,
          statsProblem: stats.problem,
        }
      },

      async 'create-prompt'(input: CreatePromptInput, options): Promise<CreatePromptOutput> {
        options.signal.throwIfAborted()
        const checked = normalizePrompt(input)
        if (!checked.ok) throw new PromptInvalidError({ message: checked.message })
        try {
          const store = await promptsStore(options.signal)
          const result = await store.create(checked.value, options.signal)
          return { id: result.id, path: store.path, total: result.total }
        } catch (error) {
          throw toBusinessError(error)
        }
      },

      async 'update-prompt'(input: UpdatePromptInput, options): Promise<UpdatePromptOutput> {
        options.signal.throwIfAborted()
        const checked = normalizePrompt(input)
        if (!checked.ok) throw new PromptInvalidError({ message: checked.message })
        try {
          const store = await promptsStore(options.signal)
          const result = await store.update(input.id, checked.value, options.signal)
          return { id: result.id, path: store.path, total: result.total }
        } catch (error) {
          throw toBusinessError(error)
        }
      },

      async 'delete-prompt'(input: DeletePromptInput, options): Promise<DeletePromptOutput> {
        options.signal.throwIfAborted()
        try {
          const store = await promptsStore(options.signal)
          const result = await store.remove(input.id, options.signal)
          return { id: result.id, path: store.path, total: result.total }
        } catch (error) {
          throw toBusinessError(error)
        }
      },

      async 'list-public'(_input: ListPublicInput, options): Promise<ListPublicOutput> {
        options.signal.throwIfAborted()
        const snapshot = await settings.read(options.signal)
        const stats = await state.read(options.signal)
        const usage = usageIndex(stats.entries)
        const refresh = stats.ok ? stats.refresh : emptyRefresh()
        if (snapshot.settingsPath === '' || snapshot.homeDataResolved === '') {
          const problem = snapshot.problem || messages.homeDataNotAbsolute
          return {
            homeDataResolved: '',
            shared: { path: '', prompts: [], problem },
            dynamic: { path: '', updatedAt: '', prompts: [], problem },
            refresh,
            statsProblem: stats.problem,
          }
        }
        // 两路各自读取、各自失败，互不影响。
        const sharedPath = path.join(snapshot.homeDataResolved, SHARED_FILE)
        const dynamicPath = path.join(snapshot.homeDataResolved, DYNAMIC_FILE)
        const [shared, dynamic] = await Promise.all([
          readPromptsFile(SHARED_FILE, LEGACY_SHARED_FILE, sharedPath, options.signal),
          readDynamicFile(dynamicPath, options.signal),
        ])
        return {
          homeDataResolved: snapshot.homeDataResolved,
          shared: {
            path: shared.path,
            prompts: shared.prompts.map((prompt) => {
              const id = promptId('shared', prompt.title, prompt.text)
              return {
                id,
                title: prompt.title,
                text: prompt.text,
                tips: prompt.tips,
                tags: [...prompt.tags],
                // shared.json 的文件格式里没有来源三字段：与另外两路统一成同一组字段，恒为空串
                source: '',
                url: '',
                fetchedAt: '',
                ...usageOf(usage, id),
              }
            }),
            problem: shared.problem,
          },
          dynamic: {
            path: dynamicPath,
            updatedAt: dynamic.updatedAt,
            prompts: dynamic.prompts.map((prompt) => {
              const id = promptId('dynamic', prompt.title, prompt.text)
              return {
                id,
                title: prompt.title,
                text: prompt.text,
                tips: tipsOf(prompt),
                tags: [...prompt.tags],
                source: prompt.source,
                url: prompt.url,
                fetchedAt: prompt.fetchedAt,
                ...usageOf(usage, id),
              }
            }),
            problem: dynamic.problem,
          },
          refresh,
          statsProblem: stats.problem,
        }
      },

      async 'load-default-shared'(
        input: LoadDefaultSharedInput,
        options,
      ): Promise<LoadDefaultSharedOutput> {
        options.signal.throwIfAborted()
        const snapshot = await settings.read(options.signal)
        // 设置不可用时不知道 shared.json 在哪，不按默认设置去写文件。
        if (snapshot.settingsPath === '' || snapshot.homeDataResolved === '') {
          throw new SharedFileBrokenError({
            message: snapshot.problem || messages.homeDataNotAbsolute,
          })
        }
        const store = createSharedStore(
          path.join(snapshot.homeDataResolved, SHARED_FILE),
          environment.now,
          hooks,
        )
        try {
          return await store.loadDefault(input.confirm === true, options.signal)
        } catch (error) {
          throw toSharedError(error)
        }
      },

      async 'read-quick'(_input: ReadQuickInput, options): Promise<ReadQuickOutput> {
        options.signal.throwIfAborted()
        const snapshot = await settings.read(options.signal)
        if (snapshot.settingsPath === '' || snapshot.homeDataResolved === '') {
          return {
            homeDataResolved: '',
            path: '',
            quick: [],
            missing: true,
            problem: snapshot.problem || messages.homeDataNotAbsolute,
          }
        }
        const quickPath = path.join(snapshot.homeDataResolved, QUICK_FILE)
        const file = await readQuickFile(quickPath, options.signal)
        return {
          homeDataResolved: snapshot.homeDataResolved,
          path: quickPath,
          quick: file.quick,
          missing: file.missing,
          problem: file.problem,
        }
      },

      async 'write-quick'(input: WriteQuickInput, options): Promise<WriteQuickOutput> {
        options.signal.throwIfAborted()
        const checked = normalizeQuick(input.quick)
        if (!checked.ok) throw new QuickInvalidError({ message: checked.message })
        const snapshot = await settings.read(options.signal)
        // 设置不可用时不知道 quick.json 在哪，不按默认设置去写文件。
        if (snapshot.settingsPath === '' || snapshot.homeDataResolved === '') {
          throw new QuickFileBrokenError({
            message: snapshot.problem || messages.homeDataNotAbsolute,
          })
        }
        const quickPath = path.join(snapshot.homeDataResolved, QUICK_FILE)
        // 现有文件读不到或格式错时不覆盖：与 prompts.json、shared.json 同一个安全口径。
        const existing = await readQuickFile(quickPath, options.signal)
        if (!existing.missing && existing.problem) {
          throw new QuickFileBrokenError({ message: messages.quickBroken(existing.problem) })
        }
        try {
          await writeQuickFile(quickPath, checked.value)
        } catch (error) {
          throw new QuickWriteFailedError({
            message: messages.quickWriteFailed(error instanceof QuickWriteError ? error.code : ''),
          })
        }
        return { path: quickPath, total: checked.value.length }
      },
    },
  }
}
