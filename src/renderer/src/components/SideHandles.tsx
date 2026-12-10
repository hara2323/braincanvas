import { Handle, Position } from '@xyflow/react'

const SIDES = [
  { id: 'top', position: Position.Top },
  { id: 'right', position: Position.Right },
  { id: 'bottom', position: Position.Bottom },
  { id: 'left', position: Position.Left }
] as const

// 線をつなぐ 4 辺の口。id は JSON Canvas の辺の名前（top・right・bottom・left）。
// 今は線を引けないので見えなくしておく
function SideHandles(): React.JSX.Element {
  return (
    <>
      {SIDES.map((side) => (
        <Handle
          key={side.id}
          id={side.id}
          type="source"
          position={side.position}
          isConnectable={false}
          className="opacity-0"
        />
      ))}
    </>
  )
}

export default SideHandles
