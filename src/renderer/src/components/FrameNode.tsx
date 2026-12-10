import { useContext } from 'react'
import { NodeResizer, type Node, type NodeProps } from '@xyflow/react'
import SideHandles from './SideHandles'
import { toTint } from './canvas-color'
import { SaveGeometryContext } from './geometry-save'

export type FrameFlowNode = Node<{ label?: string; color?: string }, 'frame'>

const DEFAULT_COLOR = '#a1a1aa' // 色のない枠は灰色

// キャンバスの上の枠。名前は枠の左上の外に出す。選んでいる間は、縁をつまんで大きさを変えられる
function FrameNode({ id, data, selected }: NodeProps<FrameFlowNode>): React.JSX.Element {
  const saveGeometry = useContext(SaveGeometryContext)
  const color = data.color ?? DEFAULT_COLOR
  return (
    <>
      <NodeResizer
        isVisible={selected}
        minWidth={160}
        minHeight={100}
        onResizeEnd={(_event, geometry) => saveGeometry(id, geometry)}
      />
      <div
        className="relative h-full w-full rounded-xl border-2"
        style={{ borderColor: color, backgroundColor: toTint(color, 6) }}
      >
        {data.label !== undefined && (
          <div className="absolute bottom-full left-0 mb-1 text-sm font-semibold text-muted-foreground">
            {data.label}
          </div>
        )}
      </div>
      <SideHandles />
    </>
  )
}

export default FrameNode
