import { StateBrokenError, StateWriteFailedError } from '../shared/state.ts'
import type {
  RecordEventInput,
  RecordEventOutput,
  RequestRefreshInput,
  RequestRefreshOutput,
  ToolInstance,
} from '../shared/state.ts'
import type { PathPlatform } from './environment.ts'
import { createStateStore, StateStoreFailure } from './state-store.ts'

/** 运行环境的注入点：存储目录与时间；业务不读进程环境。 */
export interface StateEnvironment {
  settingsRoot: string
  platform: PathPlatform
  now: () => number
}

function toBusinessError(error: unknown): unknown {
  if (!(error instanceof StateStoreFailure)) return error
  const failure = error.failure
  return failure.kind === 'broken'
    ? new StateBrokenError({ message: failure.message })
    : new StateWriteFailedError({ message: failure.message })
}

/**
 * 面板私有的两个 Action：record-event 按提示词 id 记一次复制或插入，
 * request-refresh 只写待办时间。都不读提示词文件、不改数据、不访问网络。
 */
export function createStateService(environment: StateEnvironment): ToolInstance {
  const store = createStateStore(
    environment.settingsRoot,
    () => new Date(environment.now()),
    environment.platform,
  )

  return {
    api: {
      async 'record-event'(input: RecordEventInput, options): Promise<RecordEventOutput> {
        options.signal.throwIfAborted()
        try {
          const entry = await store.record(input.id, input.kind, options.signal)
          return {
            id: entry.id,
            copies: entry.copies,
            inserts: entry.inserts,
            lastUsedAt: entry.lastUsedAt,
          }
        } catch (error) {
          throw toBusinessError(error)
        }
      },

      async 'request-refresh'(_input: RequestRefreshInput, options): Promise<RequestRefreshOutput> {
        options.signal.throwIfAborted()
        try {
          return await store.requestRefresh(options.signal)
        } catch (error) {
          throw toBusinessError(error)
        }
      },
    },
  }
}
