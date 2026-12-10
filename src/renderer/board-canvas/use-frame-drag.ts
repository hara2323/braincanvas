import { useRef, type Dispatch, type SetStateAction } from 'react'
import type { XYPosition } from '@xyflow/react'
import { nodesInside, type BoardFlowNode } from './board-flow'

/** 枠と一緒に動かしている、枠の中のノード。動かし始めたときの位置で持つ */
interface FrameDrag {
  /** 動かしている枠の 1 つ。この枠の動いた量だけ中のノードを動かす */
  anchorId: string
  anchorStart: XYPosition
  members: BoardFlowNode[]
}

interface FrameDragHandlers {
  /** ドラッグを始めたとき。dragged は動かしているノード（複数のときは全部） */
  start: (dragged: BoardFlowNode[]) => void
  /** ドラッグの途中 */
  move: (dragged: BoardFlowNode[]) => void
  /** ドラッグを離したとき */
  finish: (dragged: BoardFlowNode[]) => void
}

/** 枠を動かすとき、動かし始めたときに枠の中にすっかり入っていたノードも一緒に動かす。
 * 離したら、動かしたノード（複数のときは全部。枠の中のノードも）を onMoved に渡す */
export function useFrameDrag(
  nodes: BoardFlowNode[],
  setNodes: Dispatch<SetStateAction<BoardFlowNode[]>>,
  onMoved: (moved: BoardFlowNode[]) => void
): FrameDragHandlers {
  const frameDrag = useRef<FrameDrag | null>(null)

  const start = (dragged: BoardFlowNode[]): void => {
    const anchor = dragged.find((node) => node.type === 'frame')
    const members = anchor === undefined ? [] : nodesInside(dragged, nodes)
    frameDrag.current =
      anchor === undefined || members.length === 0
        ? null
        : { anchorId: anchor.id, anchorStart: { ...anchor.position }, members }
  }

  /** 枠の動いた量だけ中のノードを動かし、動かした後の中のノードを返す */
  const moveMembers = (dragged: BoardFlowNode[]): BoardFlowNode[] => {
    const drag = frameDrag.current
    const anchor = dragged.find((node) => node.id === drag?.anchorId)
    if (drag === null || anchor === undefined) return []
    const dx = anchor.position.x - drag.anchorStart.x
    const dy = anchor.position.y - drag.anchorStart.y
    const moved = new Map(
      drag.members.map((member) => [
        member.id,
        { x: member.position.x + dx, y: member.position.y + dy }
      ])
    )
    setNodes((current) =>
      current.map((node) => {
        const position = moved.get(node.id)
        return position === undefined ? node : { ...node, position }
      })
    )
    return drag.members.map((member) => ({ ...member, position: moved.get(member.id)! }))
  }

  const finish = (dragged: BoardFlowNode[]): void => {
    const members = moveMembers(dragged)
    frameDrag.current = null
    onMoved([...dragged, ...members])
  }

  return { start, move: moveMembers, finish }
}
