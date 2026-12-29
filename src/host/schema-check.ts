/**
 * 入口层的入参结构校验：只看类型、必填、多余字段和取值范围，覆盖本插件两份入参描述
 * （panel-schemas.ts 与 agent-schemas.json 的 parameters）用到的 JSON Schema 关键字。
 *
 * 面板路由是网络边界、Agent 工具是模型入参边界，入参先在这里过结构关；
 * 长度、条数这类内容规则由服务自己判，判不过时抛业务错误。
 */

/** 本插件入参描述用到的 JSON Schema 子集；description 这类注解不参与校验。 */
export interface InputSchema {
  type?: string
  properties?: Record<string, InputSchema>
  required?: readonly string[]
  /** 只有 false 有意义：出现未声明的字段就判不合规。 */
  additionalProperties?: boolean
  items?: InputSchema
  enum?: readonly unknown[]
}

interface ScalarRule {
  /** 写进不合规消息里的类型名。 */
  name: string
  matches(value: unknown): boolean
}

const SCALARS: Record<string, ScalarRule> = {
  string: { name: '字符串', matches: (value) => typeof value === 'string' },
  boolean: { name: '布尔值', matches: (value) => typeof value === 'boolean' },
  integer: { name: '整数', matches: (value) => Number.isInteger(value) },
}

/** 是不是普通对象（不是数组、不是 null）。 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 按 schema 检查一份入参，返回全部不合规之处，空数组表示通过。
 * @param schema - 入参结构描述。
 * @param value - 待检查的入参。
 * @param path - 这份入参在整份入参里的位置，根为 input。
 * @returns 每条不合规之处的说明。
 */
export function checkInput(schema: InputSchema, value: unknown, path = 'input'): string[] {
  if (schema.type === 'object') {
    if (!isRecord(value)) return [`${path} 必须是对象`]
    const properties = schema.properties ?? {}
    const problems: string[] = []
    for (const key of schema.required ?? []) {
      if (!Object.hasOwn(value, key)) problems.push(`${path}.${key} 必填`)
    }
    for (const [key, item] of Object.entries(value)) {
      if (Object.hasOwn(properties, key)) {
        problems.push(...checkInput(properties[key], item, `${path}.${key}`))
      } else if (schema.additionalProperties === false) {
        problems.push(`${path}.${key} 不是已知的字段`)
      }
    }
    return problems
  }

  if (schema.type === 'array') {
    if (!Array.isArray(value)) return [`${path} 必须是数组`]
    const items = schema.items
    if (items === undefined) return []
    return value.flatMap((item, index) => checkInput(items, item, `${path}[${index}]`))
  }

  const scalar = schema.type === undefined ? undefined : SCALARS[schema.type]
  if (scalar !== undefined && !scalar.matches(value)) return [`${path} 必须是${scalar.name}`]
  if (schema.enum !== undefined && !schema.enum.includes(value)) {
    return [`${path} 只能是 ${schema.enum.map(String).join('、')}`]
  }
  return []
}
