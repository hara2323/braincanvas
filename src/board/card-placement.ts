// 座標のないカードや枠を置く決まり。線でつながる相手の近く、なければ見えている範囲の空いている所に置く。
// 置いてあるものは動かさず、どれとも（枠とも）重ねない
import { boxesOverlap, type Geometry } from './board-edit'

/** 置くものと、ほかのものとの間（盤面の座標） */
export const PLACEMENT_GAP = 40
// 相手の近くで空きを探す広さ（相手の右の位置から、GAP ずつこの回数まで外へ広げる）
const NEAR_SEARCH_RINGS = 50
// 見えている範囲が分からないときに、つながりのないものを並べる 1 行の幅
const DEFAULT_ROW_WIDTH = 1200

export interface Point {
  x: number
  y: number
}

/** 位置を決めるノード（大きさは決まっている） */
export interface NodeToPlace {
  id: string
  width: number
  height: number
}

export interface PlacementInput {
  /** 置いてあるノード（カードと枠）の四角。動かさず、置くものと重ねない */
  placed: (Geometry & { id: string })[]
  /** 位置を決めるノード。ファイルの並びの順 */
  toPlace: NodeToPlace[]
  /** 線。ファイルの並びの順 */
  lines: { fromNode: string; toNode: string }[]
  /** 今見えている範囲（盤面の座標）。分からなければ（盤面を開くときなど）undefined */
  view?: Geometry
}

/** toPlace のノードの位置（整数）を決める。
 * - 置いてあるもの（先に置いたものも）に線でつながるノードは、ファイルで最初の線の相手の右に GAP あけて置く。
 *   埋まっていれば下・左・上の順に試し、だめなら相手の右の位置から外へ広げて空きを探す
 * - どれにもつながらないノードのうち、つながりの始まり（前のノードにつながらないもの）をまとめ、
 *   左から右へ並べて見えている範囲の幅で折り返し、見えている範囲の真ん中に近い空きに置く。
 *   空きがないか、見えている範囲が分からなければ、盤面全体の右の外に置く。その続きは、また相手の近くに置く */
export function placeNodes({ placed, toPlace, lines, view }: PlacementInput): Map<string, Point> {
  const boxes = new Map<string, Geometry>(placed.map(({ id, ...box }) => [id, box]))
  const obstacles: Geometry[] = [...boxes.values()]
  const result = new Map<string, Point>()
  // 位置は整数にする（画面の四角は端数を持つことがある）
  const put = (node: NodeToPlace, { x, y }: Point): void => {
    const point = { x: Math.round(x), y: Math.round(y) }
    const box = { ...point, width: node.width, height: node.height }
    boxes.set(node.id, box)
    obstacles.push(box)
    result.set(node.id, point)
  }

  let pending = [...toPlace]
  while (pending.length > 0) {
    // 置いてあるものにつながるものを、相手の近くに置く。置いたものも次の相手になる
    for (let progressed = true; progressed;) {
      progressed = false
      for (const node of pending) {
        const partner = partnerOf(node.id, lines, boxes)
        if (partner === undefined) continue
        put(node, nearPartner(partner, node, obstacles))
        progressed = true
      }
      pending = pending.filter((node) => !result.has(node.id))
    }
    if (pending.length === 0) break
    // 残りはどれも置いてあるものにつながらない。つながりの始まりをまとめて空いている所に並べる
    const roots = pending.filter(
      (node, index) => !pending.slice(0, index).some((earlier) => connected(node, earlier, lines))
    )
    const { offsets, size } = rowLayout(roots, view)
    const start = (view && freeSpotInView(size, view, obstacles)) ?? rightOfAll(obstacles)
    roots.forEach((node, index) =>
      put(node, { x: start.x + offsets[index].x, y: start.y + offsets[index].y })
    )
    pending = pending.filter((node) => !result.has(node.id))
  }
  return result
}

interface Size {
  width: number
  height: number
}

/** id のノードと線でつながる、置いてあるノードの四角。ファイルで最初の線の相手。なければ undefined */
function partnerOf(
  id: string,
  lines: PlacementInput['lines'],
  boxes: ReadonlyMap<string, Geometry>
): Geometry | undefined {
  for (const { fromNode, toNode } of lines) {
    if (fromNode === toNode) continue
    const other = fromNode === id ? toNode : toNode === id ? fromNode : undefined
    const box = other === undefined ? undefined : boxes.get(other)
    if (box !== undefined) return box
  }
  return undefined
}

/** 2 つのノードが線でつながっているか */
function connected(a: NodeToPlace, b: NodeToPlace, lines: PlacementInput['lines']): boolean {
  return lines.some(
    ({ fromNode, toNode }) =>
      (fromNode === a.id && toNode === b.id) || (fromNode === b.id && toNode === a.id)
  )
}

/** 相手（partner）の近くの空き。右・下・左・上の順に試し、だめなら右の位置から外へ広げて探す */
function nearPartner(partner: Geometry, size: Size, obstacles: readonly Geometry[]): Point {
  const right = { x: partner.x + partner.width + PLACEMENT_GAP, y: partner.y }
  const sides = [
    right,
    { x: partner.x, y: partner.y + partner.height + PLACEMENT_GAP },
    { x: partner.x - PLACEMENT_GAP - size.width, y: partner.y },
    { x: partner.x, y: partner.y - PLACEMENT_GAP - size.height }
  ]
  const isOpen = (point: Point): boolean => isFree({ ...point, ...size }, obstacles)
  const side = sides.find(isOpen)
  if (side !== undefined) return side
  for (let ring = 1; ring <= NEAR_SEARCH_RINGS; ring++) {
    const found = ringAround(right, ring).find(isOpen)
    if (found !== undefined) return found
  }
  return rightOfAll(obstacles)
}

/** center から GAP ずつ ring 回外の、四角い輪の上の点。center に近い順 */
function ringAround(center: Point, ring: number): Point[] {
  const points: Point[] = []
  for (let dx = -ring; dx <= ring; dx++) {
    for (let dy = -ring; dy <= ring; dy++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue
      points.push({ x: center.x + dx * PLACEMENT_GAP, y: center.y + dy * PLACEMENT_GAP })
    }
  }
  return points.sort((a, b) => distance(a, center) - distance(b, center))
}

/** nodes を左から右へ GAP あけて並べ、1 行の幅（見えている範囲の幅）を超えたら折り返した位置（左上が 0,0）と全体の大きさ */
function rowLayout(
  nodes: readonly NodeToPlace[],
  view: Geometry | undefined
): { offsets: Point[]; size: Size } {
  const rowWidth = view === undefined ? DEFAULT_ROW_WIDTH : view.width - 2 * PLACEMENT_GAP
  const offsets: Point[] = []
  let x = 0
  let y = 0
  let rowHeight = 0
  const size = { width: 0, height: 0 }
  for (const node of nodes) {
    if (x > 0 && x + node.width > rowWidth) {
      x = 0
      y += rowHeight + PLACEMENT_GAP
      rowHeight = 0
    }
    offsets.push({ x, y })
    size.width = Math.max(size.width, x + node.width)
    size.height = Math.max(size.height, y + node.height)
    x += node.width + PLACEMENT_GAP
    rowHeight = Math.max(rowHeight, node.height)
  }
  return { offsets, size }
}

/** 見えている範囲に GAP あけて収まり、どれとも重ならない位置のうち、真ん中に近いもの。なければ undefined */
function freeSpotInView(
  size: Size,
  view: Geometry,
  obstacles: readonly Geometry[]
): Point | undefined {
  const left = Math.ceil(view.x + PLACEMENT_GAP)
  const top = Math.ceil(view.y + PLACEMENT_GAP)
  const right = view.x + view.width - PLACEMENT_GAP - size.width
  const bottom = view.y + view.height - PLACEMENT_GAP - size.height
  const center = { x: view.x + view.width / 2, y: view.y + view.height / 2 }
  const candidates: Point[] = []
  for (let x = left; x <= right; x += PLACEMENT_GAP) {
    for (let y = top; y <= bottom; y += PLACEMENT_GAP) candidates.push({ x, y })
  }
  const centerOf = (point: Point): Point => ({
    x: point.x + size.width / 2,
    y: point.y + size.height / 2
  })
  return candidates
    .sort((a, b) => distance(centerOf(a), center) - distance(centerOf(b), center))
    .find((point) => isFree({ ...point, ...size }, obstacles))
}

/** 盤面全体の右の外（一番上の高さにそろえる）。何もなければ 0,0 */
function rightOfAll(obstacles: readonly Geometry[]): Point {
  if (obstacles.length === 0) return { x: 0, y: 0 }
  return {
    x: Math.max(...obstacles.map((box) => box.x + box.width)) + PLACEMENT_GAP,
    y: Math.min(...obstacles.map((box) => box.y))
  }
}

/** box がどれとも GAP 以上離れているか */
function isFree(box: Geometry, obstacles: readonly Geometry[]): boolean {
  const around = {
    x: box.x - PLACEMENT_GAP,
    y: box.y - PLACEMENT_GAP,
    width: box.width + 2 * PLACEMENT_GAP,
    height: box.height + 2 * PLACEMENT_GAP
  }
  return obstacles.every((obstacle) => !boxesOverlap(around, obstacle))
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}
