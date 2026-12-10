import { Handle, Position } from '@xyflow/react'

const SIDES = [
  { id: 'top', position: Position.Top },
  { id: 'right', position: Position.Right },
  { id: 'bottom', position: Position.Bottom },
  { id: 'left', position: Position.Left }
] as const

// 線をつなぐ 4 辺の口。id は JSON Canvas の辺の名前（top・right・bottom・left）。
// ここから引き出して、相手のカードや枠の上で離すと線になる。見えるのは、ポインタを重ねている間だけ（main.css）
function SideHandles(): React.JSX.Element {
  return (
    <>
      {SIDES.map((side) => (
        <Handle key={side.id} id={side.id} type="source" position={side.position} />
      ))}
    </>
  )
}

export default SideHandles
