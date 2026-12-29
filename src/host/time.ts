const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/

/** 是否是带时区的 ISO 8601 时间（写文件与对外输出统一用 UTC 的 Z 形式）。 */
export function isIsoTime(value: string): boolean {
  return ISO_TIME.test(value) && !Number.isNaN(Date.parse(value))
}

/** 把合法的 ISO 8601 时间规范成 `toISOString()` 的形式；不合法时返回 undefined。 */
export function toIsoTime(value: string): string | undefined {
  return isIsoTime(value) ? new Date(value).toISOString() : undefined
}
