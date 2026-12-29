/**
 * 浏览器入口：在会话输入框左侧登记一个「magic」入口，面板经宿主通道读写提示词。
 *
 * 槽位组件只多接一张工具表，其余属性原样转给 Trigger；样式在 apply 里挂到
 * document.head，清理时移除。模块顶层不做任何事。
 */
import { createElement } from 'react'
import type { ComponentType } from 'react'
import { createPanelTools } from './api.ts'
import Trigger from './trigger.tsx'
import type { TriggerSlotProps } from './trigger.tsx'
import styles from './trigger.css'

/** 入口所在的宿主槽位。 */
const SLOT = 'conversation.input.left'

interface SlotsService {
  inject(key: string, callback: () => (() => void) | void): () => void
  register(
    options: { name: string; id: string; label?: string; order?: number },
    component: ComponentType<TriggerSlotProps>,
  ): () => void
}

interface ClientContext {
  slots: SlotsService
  effect<T>(execute: () => T, label?: string): T
}

export const inject = ['slots']

/**
 * 登记输入框左侧的 magic 入口并挂上样式。
 * @param ctx - 浏览器上下文。
 */
export function apply(ctx: ClientContext): void {
  const tools = createPanelTools()

  function Slot(props: TriggerSlotProps) {
    return createElement(Trigger, { ...props, tools })
  }

  ctx.effect(
    () =>
      ctx.slots.inject(SLOT, () =>
        ctx.slots.register(
          { name: SLOT, id: 'magic-prompt-trigger', label: 'magic', order: 30 },
          Slot,
        ),
      ),
    'magic-prompt trigger slot',
  )

  ctx.effect(() => {
    const style = document.createElement('style')
    style.textContent = styles
    document.head.append(style)
    return () => style.remove()
  }, 'magic-prompt styles')
}
