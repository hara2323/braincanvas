import type { Node, NodeProps } from '@xyflow/react'
import SideHandles from './SideHandles'
import { toTint } from './canvas-color'

export type FrameFlowNode = Node<{ label?: string; color?: string }, 'frame'>

const DEFAULT_COLOR = '#a1a1aa' // 色のない枠は灰色

// キャンバスの上の枠。名前は枠の左上の外に出す
function FrameNode({ data }: NodeProps<FrameFlowNode>): React.JSX.Element {
  const color = data.color ?? DEFAULT_COLOR
  return (
    <div
      className="relative h-full w-full rounded-xl border-2"
      style={{ borderColor: color, backgroundColor: toTint(color, 6) }}
    >
      {data.label !== undefined && (
        <div className="absolute bottom-full left-0 mb-1 text-sm font-semibold text-muted-foreground">
          {data.label}
        </div>
      )}
      <SideHandles />
    </div>
  )
}

export default FrameNode
