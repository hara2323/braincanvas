// 盤面と React Flow の間の変換
import { MarkerType } from '@xyflow/react'
import type { AlignNode } from '../../board/align-nodes'
import type { SetGeometryEdit } from '../../board/board-edit'
import type { Board, BoardNode, Line, LineSide } from '../../board/board-model'
import type { CardFlowNode } from '../board-elements/CardNode'
import type { FrameFlowNode } from '../board-elements/FrameNode'
import type { LineFlowEdge } from '../board-elements/LineEdge'
import { toCssColor } from '../board-elements/canvas-color'

export type BoardFlowNode = CardFlowNode | FrameFlowNode

const LINE_COLOR = '#71717a' // 色のない線は灰色

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

// 枠は線とカードの下に出す
export const FRAME_Z_INDEX = -1

// 足したばかりのカードと枠の大きさ。大きさの書いていないカードの幅と、枠の大きさにも使う
export const NEW_CARD_SIZE = { width: 260, height: 140 }
export const NEW_FRAME_SIZE = { width: 480, height: 320 }

/** ids のノードだけを選んだ並び。選び方の変わらないノードは、同じものをそのまま返す */
export function withSelection(nodes: BoardFlowNode[], ids: ReadonlySet<string>): BoardFlowNode[] {
  return nodes.map((node) => {
    const selected = ids.has(node.id)
    return (node.selected === true) === selected ? node : { ...node, selected }
  })
}

/** 外から変わって光らせているノードと線に付ける印（main.css で光らせる） */
export const CHANGED_CLASS = 'is-changed'

/** ids のノードか線に、光らせる印を付けた並び。印の要らないものは、同じものをそのまま返す */
export function withGlow<T extends { id: string; className?: string }>(
  items: T[],
  ids: ReadonlySet<string>
): T[] {
  if (ids.size === 0) return items
  return items.map((item) => (ids.has(item.id) ? { ...item, className: CHANGED_CLASS } : item))
}

/** ノードが枠か（重なりの順の決まりで、枠とカードを分けるのに使う） */
export function isFrameNode(node: BoardFlowNode): boolean {
  return node.type === 'frame'
}

/** 盤面のカードと枠をノードにする。色は盤面の値のまま持ち、出すときに CSS の色にする。
 * 位置か大きさの書いていないもの（missing）は、アプリが置くまで次のように出す（use-card-placement が置く）。
 * - 大きさがない：カードは幅を足すときと同じにし、高さは決めずに中身の高さを測らせる。枠は足すときと同じ大きさ
 * - 位置がない：見えないようにし、選べず動かせないようにする
 * `"frame"`（入れる枠の id）は data に持たせる（use-card-placement が枠の中に置いて消す） */
export function toFlowNodes(board: Board): BoardFlowNode[] {
  return board.nodes.map((node): BoardFlowNode => {
    const { color, missing, frame } = node
    const isFrame = node.type === 'group'
    const size = !missing?.size
      ? { width: node.width, height: node.height }
      : isFrame
        ? NEW_FRAME_SIZE
        : { width: NEW_CARD_SIZE.width }
    const common = {
      id: node.id,
      position: { x: node.x, y: node.y },
      ...size,
      ...(missing?.position ? UNPLACED : {})
    }
    if (node.type === 'group') {
      return {
        ...common,
        type: 'frame',
        zIndex: FRAME_Z_INDEX,
        data: { label: node.label, color, missing, frame, layout: node.layout }
      }
    }
    return { ...common, type: 'card', data: { text: node.text, color, missing, frame } }
  })
}

// 位置がまだ決まっていないノードの出し方（見えず、選べず、動かせない）。大きさは測れるように描く
const UNPLACED = {
  style: { visibility: 'hidden' },
  selectable: false,
  draggable: false,
  connectable: false,
  focusable: false
} as const

/** 置いたノード。位置と大きさを決め、置くまでの印（missing と frame）と出し方を外す */
export function toPlacedNode(node: BoardFlowNode, box: Box): BoardFlowNode {
  const placed = {
    ...node,
    position: { x: box.x, y: box.y },
    width: box.width,
    height: box.height,
    style: undefined,
    selectable: undefined,
    draggable: undefined,
    connectable: undefined,
    focusable: undefined
  }
  return placed.type === 'card'
    ? { ...placed, data: { ...placed.data, missing: undefined, frame: undefined } }
    : { ...placed, data: { ...placed.data, missing: undefined, frame: undefined } }
}

/** ノードを盤面のカードか枠に戻す（toFlowNodes の逆）。位置と大きさは今のもの */
export function toBoardNode(node: BoardFlowNode): BoardNode {
  const color = node.data.color === undefined ? {} : { color: node.data.color }
  if (node.type === 'frame') {
    const label = node.data.label === undefined ? {} : { label: node.data.label }
    const layout = node.data.layout === undefined ? {} : { layout: node.data.layout }
    return { id: node.id, type: 'group', ...toBox(node), ...label, ...color, ...layout }
  }
  return { id: node.id, type: 'text', text: node.data.text, ...toBox(node), ...color }
}

/** 並べ方の値に従って並べ直す（follow-layout）ときに渡す盤面。位置の決まっていないノード（アプリが置く前のもの）は除く。
 * 線は並べ直しに使わないので入れない */
export function toLayoutBoard(nodes: BoardFlowNode[]): Board {
  return {
    nodes: nodes.filter((node) => node.data.missing?.position !== true).map(toBoardNode),
    edges: []
  }
}

/** ノードの位置と大きさを box にしたもの */
export function withBox(node: BoardFlowNode, box: Box): BoardFlowNode {
  return {
    ...node,
    position: { x: box.x, y: box.y },
    width: box.width,
    height: box.height
  }
}

/** 動かすノード（moving）のうちの枠の中に、すっかり入っているノード。moving に入っているものは含めない。
 * JSON Canvas の枠は中身を位置で決めるので、枠を動かすときはこれを一緒に動かす */
export function nodesInside(moving: BoardFlowNode[], nodes: BoardFlowNode[]): BoardFlowNode[] {
  const movingIds = new Set(moving.map((node) => node.id))
  const frameBoxes = moving.filter((node) => node.type === 'frame').map(toBox)
  return nodes.filter(
    (node) => !movingIds.has(node.id) && frameBoxes.some((frame) => contains(frame, toBox(node)))
  )
}

/** 盤面の線を React Flow の線にする。辺の指定がない線は、今のノードの位置から向き合う辺を選ぶ */
export function toFlowEdges(
  lines: Line[],
  nodes: BoardFlowNode[],
  selectedIds: ReadonlySet<string>
): LineFlowEdge[] {
  const boxes = new Map(nodes.map((node) => [node.id, toBox(node)]))
  return lines.flatMap((line): LineFlowEdge[] => {
    const from = boxes.get(line.fromNode)
    const to = boxes.get(line.toNode)
    if (from === undefined || to === undefined) return []
    const [fromSide, toSide] = facingSides(from, to)
    // 片方がもう片方（枠）の中にあるときは、枠の側の端を覚えておき、線を枠の外から刺す
    const frameEnd = contains(from, to) ? 'source' : contains(to, from) ? 'target' : undefined
    const color = toCssColor(line.color) ?? LINE_COLOR
    const arrow = { type: MarkerType.ArrowClosed, color }
    return [
      {
        id: line.id,
        type: 'line',
        selected: selectedIds.has(line.id),
        source: line.fromNode,
        sourceHandle: line.fromSide ?? fromSide,
        target: line.toNode,
        targetHandle: line.toSide ?? toSide,
        markerStart: line.fromEnd === 'arrow' ? arrow : undefined,
        markerEnd: line.toEnd === 'arrow' ? arrow : undefined,
        label: line.label,
        style: { stroke: color, strokeWidth: 1.5 },
        data: frameEnd === undefined ? {} : { frameEnd }
      }
    ]
  })
}

/** ノードの今の位置と大きさを、保存する編集にする */
export function toGeometryEdit(node: BoardFlowNode): SetGeometryEdit {
  return { type: 'set-geometry', id: node.id, ...toBox(node) }
}

/** 揃える決まり（align-nodes）に渡す形にする */
export function toAlignNode(node: BoardFlowNode): AlignNode {
  return { id: node.id, frame: node.type === 'frame', ...toBox(node) }
}

/** ノードの今の位置と大きさ */
export function toBox(node: BoardFlowNode): Box {
  return {
    x: node.position.x,
    y: node.position.y,
    width: node.width ?? node.measured?.width ?? 0,
    height: node.height ?? node.measured?.height ?? 0
  }
}

/** 線をつなぐ辺を選ぶ。離れている 2 つは、中心の向きから向かい合う辺を選ぶ。
 * 片方がもう片方の中にある（枠と中のカード）ときは、外側の縁にいちばん近い辺どうしを選ぶ */
function facingSides(from: Box, to: Box): [LineSide, LineSide] {
  if (contains(from, to)) {
    const side = nearestSide(to, from)
    return [side, side]
  }
  if (contains(to, from)) {
    const side = nearestSide(from, to)
    return [side, side]
  }
  const dx = to.x + to.width / 2 - (from.x + from.width / 2)
  const dy = to.y + to.height / 2 - (from.y + from.height / 2)
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? ['right', 'left'] : ['left', 'right']
  return dy >= 0 ? ['bottom', 'top'] : ['top', 'bottom']
}

/** outer が inner をすっかり囲んでいるか */
function contains(outer: Box, inner: Box): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  )
}

/** 中の箱の辺のうち、外の箱の縁にいちばん近い辺 */
function nearestSide(inner: Box, outer: Box): LineSide {
  const gaps: [LineSide, number][] = [
    ['left', inner.x - outer.x],
    ['right', outer.x + outer.width - (inner.x + inner.width)],
    ['top', inner.y - outer.y],
    ['bottom', outer.y + outer.height - (inner.y + inner.height)]
  ]
  return gaps.reduce((nearest, gap) => (gap[1] < nearest[1] ? gap : nearest))[0]
}
