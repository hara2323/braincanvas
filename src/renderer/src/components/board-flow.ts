// 盤面を React Flow のノードと線にする（今は見るだけ）
import { MarkerType, type Edge } from '@xyflow/react'
import type { Board, BoardNode, LineSide } from '../../../board/board-model'
import type { CardFlowNode } from './CardNode'
import type { FrameFlowNode } from './FrameNode'
import { toCssColor } from './canvas-color'

export type BoardFlowNode = CardFlowNode | FrameFlowNode

const LINE_COLOR = '#71717a' // 色のない線は灰色

/** 盤面のカードと枠をノードにする。枠は線とカードの下に出す */
export function toFlowNodes(board: Board): BoardFlowNode[] {
  return board.nodes.map((node): BoardFlowNode => {
    const common = {
      id: node.id,
      position: { x: node.x, y: node.y },
      width: node.width,
      height: node.height
    }
    const color = toCssColor(node.color)
    if (node.type === 'group') {
      return { ...common, type: 'frame', zIndex: -1, data: { label: node.label, color } }
    }
    return { ...common, type: 'card', data: { text: node.text, color } }
  })
}

/** 盤面の線を React Flow の線にする。端の矢印、ラベル、色をつける */
export function toFlowEdges(board: Board): Edge[] {
  const nodesById = new Map(board.nodes.map((node) => [node.id, node]))
  return board.edges.flatMap((line): Edge[] => {
    const from = nodesById.get(line.fromNode)
    const to = nodesById.get(line.toNode)
    if (from === undefined || to === undefined) return []
    const [fromSide, toSide] = facingSides(from, to)
    const color = toCssColor(line.color) ?? LINE_COLOR
    const arrow = { type: MarkerType.ArrowClosed, color }
    return [
      {
        id: line.id,
        source: line.fromNode,
        sourceHandle: line.fromSide ?? fromSide,
        target: line.toNode,
        targetHandle: line.toSide ?? toSide,
        markerStart: line.fromEnd === 'arrow' ? arrow : undefined,
        markerEnd: line.toEnd === 'arrow' ? arrow : undefined,
        label: line.label,
        style: { stroke: color, strokeWidth: 1.5 },
        labelStyle: { fontSize: 12 },
        labelBgPadding: [6, 3],
        labelBgBorderRadius: 4
      }
    ]
  })
}

/** 辺の指定がない線は、2 つのノードの中心の向きから、向かい合う辺を選ぶ */
function facingSides(from: BoardNode, to: BoardNode): [LineSide, LineSide] {
  const dx = to.x + to.width / 2 - (from.x + from.width / 2)
  const dy = to.y + to.height / 2 - (from.y + from.height / 2)
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? ['right', 'left'] : ['left', 'right']
  return dy >= 0 ? ['bottom', 'top'] : ['top', 'bottom']
}
