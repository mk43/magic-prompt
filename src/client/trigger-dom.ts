/**
 * 触发按钮与面板共用的浏览器小工具：找输入框、量位置、安静地聚焦。
 * 行为与 #W38 实测过的 companion（dsh-companion/client.js）一致；
 * 面板的落点自 0.2.1 起是「整个输入区之上 + 输入框露出来的那一段」。
 */
import type { Box } from './trigger-model.ts'

const COMPOSER_INPUT = 'textarea, [contenteditable="true"]'
/** 宿主把输入框和它上方停靠的卡片（To-dos 等）放在同一个座位里。 */
const COMPOSER_SEAT = '[data-composer-seat]'
/** 探测输入框左右露出范围时取的几行（相对高度）。 */
const PROBE_ROWS = [0.25, 0.5, 0.75]
/** 二分找露出边界的次数：1000 宽的输入框会收敛到 0.3 以内。 */
const PROBE_STEPS = 12

/** 从触发按钮向上找包住输入框的祖先；太窄的（工具行本身）继续往上找。 */
export function findComposer(el: HTMLElement | null): HTMLElement | null {
  let node: HTMLElement | null = el
  while (node && node !== document.body) {
    if (node.querySelector(COMPOSER_INPUT)) {
      const rect = node.getBoundingClientRect()
      if (rect.width >= 360) return node
    }
    node = node.parentElement
  }
  return null
}

/** 输入区座位：输入框连同它上方停靠的卡片；宿主没给标记时是 null。 */
export function composerSeat(el: HTMLElement | null): HTMLElement | null {
  const composer = findComposer(el)
  if (!composer || typeof composer.closest !== 'function') return null
  return composer.closest<HTMLElement>(COMPOSER_SEAT)
}

/** (x, y) 处最上层的元素；本插件自己的浮层（面板、遮罩、悬浮详情）不算遮挡。 */
function topmostAt(x: number, y: number): Element | null {
  for (const hit of document.elementsFromPoint(x, y)) {
    if (typeof hit.closest === 'function' && hit.closest('.mpc-root')) continue
    return hit
  }
  return null
}

/** 输入框在 x 这一列是否露出来：任一行没被别的浮层盖住就算。 */
function shownAt(node: HTMLElement, rows: number[], x: number): boolean {
  return rows.some((y) => {
    const top = topmostAt(x, y)
    return top !== null && (top === node || node.contains(top))
  })
}

/** a 处露出、b 处被盖住时，二分出最靠近 b 的露出点。 */
function boundary(shown: (x: number) => boolean, a: number, b: number): number {
  let yes = a
  let no = b
  for (let step = 0; step < PROBE_STEPS; step += 1) {
    const mid = (yes + no) / 2
    if (shown(mid)) yes = mid
    else no = mid
  }
  return yes
}

/**
 * 输入框左右真正露出来的那一段。输入框有时会伸到别的浮层底下
 * （抽屉式侧栏、别的面板），面板只对齐露出来的部分，不跟着被遮住。
 * 两头都被盖住或浏览器不支持时退回完整盒子。
 */
function visibleSpan(node: HTMLElement, rect: DOMRect): { left: number; right: number } {
  const left = rect.left
  const right = rect.left + rect.width
  if (typeof document.elementsFromPoint !== 'function' || rect.width < 4 || rect.height <= 0)
    return { left, right }
  const rows = PROBE_ROWS.map((ratio) => rect.top + rect.height * ratio)
  const shown = (x: number): boolean => shownAt(node, rows, x)
  const first = left + 1
  const last = right - 1
  const from = shown(first) ? first : shown(last) ? boundary(shown, last, first) : null
  const to = shown(last) ? last : shown(first) ? boundary(shown, first, last) : null
  if (from === null || to === null || to - from < 1) return { left, right }
  return { left: from === first ? left : from, right: to === last ? right : to }
}

/**
 * 面板的落点盒子：顶边取整个输入区的上沿（面板落在停靠卡片之上，不与它们重叠），
 * 左右取输入框露出来的那一段；找不到输入框时退回触发按钮本身。
 */
export function findPanelAnchor(el: HTMLElement | null): Box | null {
  const node = findComposer(el)
  if (!node) return el ? el.getBoundingClientRect() : null
  const rect = node.getBoundingClientRect()
  const seat = composerSeat(el)
  const top = seat ? Math.min(seat.getBoundingClientRect().top, rect.top) : rect.top
  const span = visibleSpan(node, rect)
  return { top, left: span.left, width: span.right - span.left }
}

/** 插入成功后要把焦点交还给会话输入框。 */
export function composerInput(el: HTMLElement | null): HTMLElement | null {
  const box = findComposer(el)
  return box ? box.querySelector<HTMLElement>(COMPOSER_INPUT) : null
}

/**
 * 输入框里现在的草稿文本，按宿主的插入坐标拼：顶层段落之间算一个换行。
 * 只用来判断插入点后面还有没有内容；引用片在宿主坐标里按一个字算，这里按标签文字算，
 * 量不准时最多多一个换行。读不到输入框时返回 null。
 */
export function draftText(el: HTMLElement | null): string | null {
  const input = composerInput(el)
  if (!input) return null
  const value = (input as HTMLTextAreaElement).value
  if (typeof value === 'string') return value
  const blocks = input.children
  if (!blocks || blocks.length === 0)
    return typeof input.textContent === 'string' ? input.textContent : null
  const parts: string[] = []
  for (const block of Array.from(blocks)) parts.push(block.textContent ?? '')
  return parts.join('\n')
}

/** 聚焦不滚动页面；聚焦失败不影响已经完成的操作。 */
export function focusQuietly(el: HTMLElement | null): void {
  if (!el || typeof el.focus !== 'function') return
  try {
    el.focus({ preventScroll: true })
  } catch {
    /* 聚焦失败不影响已完成的操作 */
  }
}

function holds(host: HTMLElement | null, target: unknown): boolean {
  if (!host) return false
  if (host === target) return true
  return typeof host.contains === 'function' && host.contains(target as Node)
}

/**
 * 面板开着时点在输入框里不算「点外面」：用户可以边看提示词边改草稿。
 * 输入框容器或输入框本身包住目标都算在里面。
 */
export function insideComposer(el: HTMLElement | null, target: unknown): boolean {
  const composer = findComposer(el)
  if (!composer) return false
  return holds(composer, target) || holds(composerInput(el), target)
}
