/**
 * 面板动作的入参结构：面板通道在分派前按这张表检查请求体里的 input。
 *
 * 只描述结构；长度、条数这类内容规则由服务自己判。
 */
import type { PanelTools } from '../shared/panel.ts'
import type { InputSchema } from './schema-check.ts'

/** 每个服务、每个动作一份入参结构；与 PanelTools 的键一一对应，多一个键都过不了类型检查。 */
type PanelInputSchemas = {
  [Service in keyof PanelTools]: { [Action in keyof PanelTools[Service]]: InputSchema }
}

const noInput: InputSchema = { type: 'object', properties: {}, additionalProperties: false }
const text: InputSchema = { type: 'string' }
const flag: InputSchema = { type: 'boolean' }
const tags: InputSchema = { type: 'array', items: text }

/** 字段表加必填项，合成一个不允许多余字段的对象。 */
function object(properties: Record<string, InputSchema>, required: string[] = []): InputSchema {
  return { type: 'object', properties, required, additionalProperties: false }
}

export const PANEL_INPUT_SCHEMAS: PanelInputSchemas = {
  prompts: {
    'read-settings': noInput,
    'save-settings': object({ homeData: text, autoRefresh: flag }, ['homeData', 'autoRefresh']),
    'list-mine': noInput,
    'create-prompt': object({ title: text, text, tips: text, tags }, ['title', 'text']),
    'update-prompt': object({ id: text, title: text, text, tips: text, tags }, ['id', 'title', 'text']),
    'delete-prompt': object({ id: text }, ['id']),
    'list-public': noInput,
    'load-default-shared': object({ confirm: flag }),
    'read-quick': noInput,
    'write-quick': object({ quick: { type: 'array', items: object({ text }, ['text']) } }, ['quick']),
  },
  state: {
    'record-event': object(
      { id: text, kind: { type: 'string', enum: ['copy', 'insert'] } },
      ['id', 'kind'],
    ),
    'request-refresh': noInput,
  },
}
