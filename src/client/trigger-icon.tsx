/**
 * 入口按钮、面板表头与动作按钮共用的图标：全部 24 视框、16px 渲染、颜色跟 currentColor、
 * 尺寸跟外层 CSS。SparkleIcon 是用户 2026-12-14 给的双四芒星（实心）；其余是同一套描边
 * （1.7 粗、圆头圆角）的线性图标。单独一个文件，入口与面板都能引而不互相引。
 */
import type { ReactNode } from 'react'

const outline = {
  viewBox: '0 0 24 24',
  width: 16,
  height: 16,
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
  focusable: 'false',
} as const

function Outline(props: { children: ReactNode }) {
  return <svg {...outline}>{props.children}</svg>
}

export function SparkleIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M11 1.6 Q12.7 7.8 19.5 9.3 Q12.7 10.8 11 17 Q9.3 10.8 2.5 9.3 Q9.3 7.8 11 1.6Z" />
      <path d="M17.8 16.5 Q18.5 19 21.5 19.6 Q18.5 20.2 17.8 22.7 Q17.1 20.2 14.1 19.6 Q17.1 19 17.8 16.5Z" />
    </svg>
  )
}

/** 关闭面板 */
export function CloseIcon() {
  return (
    <Outline>
      <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
    </Outline>
  )
}

/** 新建 */
export function PlusIcon() {
  return (
    <Outline>
      <path d="M12 5.5v13M5.5 12h13" />
    </Outline>
  )
}

/** 编辑 */
export function PencilIcon() {
  return (
    <Outline>
      <path d="M4.5 19.5l.9-3.9L16.6 4.4a1.9 1.9 0 0 1 2.7 2.7L8.1 18.3l-3.6 1.2z" />
      <path d="M14.8 6.2l3 3" />
    </Outline>
  )
}

/** 删除 */
export function TrashIcon() {
  return (
    <Outline>
      <path d="M4.5 7h15" />
      <path d="M9.5 7V5.6a1.1 1.1 0 0 1 1.1-1.1h2.8a1.1 1.1 0 0 1 1.1 1.1V7" />
      <path d="M6.6 7l.7 11.2a1.5 1.5 0 0 0 1.5 1.3h6.4a1.5 1.5 0 0 0 1.5-1.3L17.4 7" />
      <path d="M10.2 11v4.5M13.8 11v4.5" />
    </Outline>
  )
}

/** 复制 */
export function CopyIcon() {
  return (
    <Outline>
      <rect x="8.5" y="8.5" width="11" height="11" rx="1.8" />
      <path d="M15.5 5.8A2 2 0 0 0 13.7 4.5H6.3a1.8 1.8 0 0 0-1.8 1.8v7.4a2 2 0 0 0 1.3 1.8" />
    </Outline>
  )
}

/** 完成：复制成功、保存 */
export function CheckIcon() {
  return (
    <Outline>
      <path d="M5 12.8l4.4 4.4L19 7.5" />
    </Outline>
  )
}

/**
 * 添加到我的：公共卡片右上角，列表三横线加右下角的加号。
 * 用户 2026-12-14 否过「箭头落进托盘」（像下载），这里用「清单 + 加号」表达加入。
 */
export function AddIcon() {
  return (
    <Outline>
      <path d="M4.5 6.5h10M4.5 11.5h10M4.5 16.5h5.5" />
      <path d="M17.5 13.5v7M14 17h7" />
    </Outline>
  )
}

/**
 * 键入输入框：输入框里一根文字光标，两侧各一小段文字。
 * 用户 2026-12-14 指出原来的「箭头落进托盘」像下载，换成这个。
 */
export function InsertIcon() {
  return (
    <Outline>
      <rect x="2.75" y="5" width="18.5" height="14" rx="2.6" />
      <path d="M12 8.7v6.6M10.6 8.7h2.8M10.6 15.3h2.8" />
      <path d="M6.3 12h1.5M16.2 12h1.5" />
    </Outline>
  )
}

/** 提示：圆圈里一个 i；有提示的卡片才显示 */
export function TipsIcon() {
  return (
    <Outline>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.2" />
      <path d="M12 7.9v.1" />
    </Outline>
  )
}

/** 只读：公共卡片底部的锁形图标，来源文字只在悬停提示与无障碍标签里 */
export function LockIcon() {
  return (
    <Outline>
      <rect x="5.5" y="10.5" width="13" height="9" rx="2" />
      <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
    </Outline>
  )
}

/** 数据目录校验结果：圆圈里的对勾（目录可用） */
export function CheckCircleIcon() {
  return (
    <Outline>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M8.3 12.3l2.6 2.6 4.8-5.2" />
    </Outline>
  )
}

/** 数据目录校验结果：圆圈里的叉（目录不可用或写法不合法） */
export function CrossIcon() {
  return (
    <Outline>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.4 9.4l5.2 5.2M14.6 9.4l-5.2 5.2" />
    </Outline>
  )
}

/** 刷新 */
export function RefreshIcon() {
  return (
    <Outline>
      <path d="M20.5 12a8.5 8.5 0 1 1-2.5-6" />
      <path d="M20.5 4v5h-5" />
    </Outline>
  )
}

/** 放弃改动 / 取消 */
export function UndoIcon() {
  return (
    <Outline>
      <path d="M3.5 12a8.5 8.5 0 1 0 2.5-6" />
      <path d="M3.5 4v5h5" />
    </Outline>
  )
}

/** 搜索 */
export function SearchIcon() {
  return (
    <Outline>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M15.8 15.8L20 20" />
    </Outline>
  )
}

/** 键入并立即发送：快捷输入右侧的向上箭头 */
export function SendIcon() {
  return (
    <Outline>
      <path d="M12 19V5.5" />
      <path d="M6.5 10.5L12 5l5.5 5.5" />
    </Outline>
  )
}

/** 快捷编辑：上移一行 */
export function UpIcon() {
  return (
    <Outline>
      <path d="M6.5 14.5L12 9l5.5 5.5" />
    </Outline>
  )
}

/** 快捷编辑：下移一行 */
export function DownIcon() {
  return (
    <Outline>
      <path d="M6.5 9.5L12 15l5.5-5.5" />
    </Outline>
  )
}
