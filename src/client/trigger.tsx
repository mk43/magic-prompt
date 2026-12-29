/**
 * 贴输入框的 magic 入口：工具行里的「magic」按钮 + 同一棵 React 树里的浮层面板。
 *
 * 合同：宿主给会话槽位组件的标准属性里取 inputActions（往输入框插字、提交）与 sessionId，
 * 都按运行时校验取用；工具表由插件入口（index.ts）注入。
 * - 数据只经 props.tools 调本插件的宿主动作；
 * - 面板固定浮层 portal 到 document.body，不走宿主的浮层槽位；
 * - 开关、焦点与关闭守卫都用组件 state + ref，不做模块级 store。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { PanelTools } from '../shared/panel.ts'
import { copy } from './trigger-copy.ts'
import { composerInput, focusQuietly } from './trigger-dom.ts'
import { SparkleIcon } from './trigger-icon.tsx'
import { readHost } from './trigger-model.ts'
import type { FocusTarget } from './trigger-model.ts'
import { PromptPanel } from './trigger-panel.tsx'

/** 宿主槽位给组件的属性：会话输入动作与会话标识，按运行时校验取用。 */
export interface TriggerSlotProps {
  inputActions?: unknown
  sessionId?: unknown
}

/** 面板入口的属性：槽位属性加工具表。 */
export interface TriggerProps extends TriggerSlotProps {
  tools: PanelTools
}

export default function Trigger(props: TriggerProps) {
  const { inputActions, sessionId, tools } = props
  const host = useMemo(() => readHost({ inputActions, sessionId }), [inputActions, sessionId])
  const hostRef = useRef(host)
  useEffect(() => {
    hostRef.current = host
  })

  const [open, setOpen] = useState(false)
  const openRef = useRef(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const guardRef = useRef<(() => boolean) | null>(null)

  /** 关面板并把焦点交还给：触发按钮（默认）或会话输入框（插入之后）。 */
  const close = useCallback((target: FocusTarget) => {
    openRef.current = false
    setOpen(false)
    focusQuietly(target === 'composer' ? composerInput(buttonRef.current) : buttonRef.current)
  }, [])

  const requestClose = useCallback(() => {
    const guard = guardRef.current
    if (guard && guard() === false) return
    close('trigger')
  }, [close])

  const show = useCallback(() => {
    guardRef.current = null
    openRef.current = true
    setOpen(true)
  }, [])

  const toggle = useCallback(() => {
    if (openRef.current) requestClose()
    else show()
  }, [requestClose, show])

  /* Alt+P：开关面板（用 code 判定物理键，macOS Option+P 的 key 不是 "p"） */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.code !== 'KeyP') return
      event.preventDefault()
      toggle()
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [toggle])

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="mpc-root mpc-trigger"
        data-mpc-trigger="true"
        data-open={open ? 'true' : 'false'}
        title={copy.triggerLabel}
        aria-label={copy.triggerLabel}
        aria-expanded={open ? 'true' : 'false'}
        onClick={toggle}
      >
        <SparkleIcon />
      </button>
      {open
        ? createPortal(
            <PromptPanel
              tools={tools}
              sessionId={host.sessionId}
              hostRef={hostRef}
              triggerRef={buttonRef}
              guardRef={guardRef}
              onClose={close}
              onRequestClose={requestClose}
            />,
            document.body,
          )
        : null}
    </>
  )
}
