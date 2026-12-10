// 座標のないカードや枠を置く決まり。線でつながる相手の近く、なければ見えている範囲の空いている所に置く。
// 入れる枠が指してあれば（Claude が書いた "frame"）、その枠の中の空きに置く。
// 置いてあるものは動かさず、どれとも（枠とも）重ねない
import { boxContains, boxesOverlap, type Geometry } from './board-edit'

/** 置くものと、ほかのものとの間（盤面の座標）。枠の中に置くときの、枠の縁との間も同じ */
export const PLACEMENT_GAP = 40
// 大きさを中身に合わせる枠で、中に入れるものを 1 行に並べる数
const FRAME_ROW_SIZE = 3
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
  /** 入れる枠の id（Claude が "frame" に書いたもの）。あればその枠の中に置く */
  frame?: string
}

export interface PlacementInput {
  /** 置いてあるノード（カードと枠）の四角。動かさず、置くものと重ねない */
  placed: (Geometry & { id: string })[]
  /** 位置を決めるノード。ファイルの並びの順 */
  toPlace: NodeToPlace[]
  /** 大きさを、中に入れるノードに合わせて決める枠（大きさの書いていなかった枠）。
   * 置いてあるものにも置くものにも入れてよい。入れるものがなければ、渡した大きさのまま */
  fitFrames?: ReadonlySet<string>
  /** 線。ファイルの並びの順 */
  lines: { fromNode: string; toNode: string }[]
  /** 今見えている範囲（盤面の座標）。分からなければ（盤面を開くときなど）undefined */
  view?: Geometry
}

/** toPlace のノードの位置（整数）を決め、決めた四角を返す。中身に合わせたり広げたりした枠の四角も入れる。
 * - 入れる枠のあるノードは、その枠の中に置く（枠が置いてなければ、枠を置くのを待つ）。
 *   大きさを中身に合わせる枠なら、入れるものを左から右へ FRAME_ROW_SIZE ずつ並べ、枠の大きさをそれに合わせる。
 *   そうでなければ、枠の縁から GAP 内側を左上から読む順に探し、最初の空きに置く。空きがなければ枠を広げる
 * - 置いてあるもの（先に置いたものも）に線でつながるノードは、ファイルで最初の線の相手の右に GAP あけて置く。
 *   埋まっていれば下・左・上の順に試し、だめなら相手の右の位置から外へ広げて空きを探す
 * - どれにもつながらないノードのうち、つながりの始まり（前のノードにつながらないもの）をまとめ、
 *   左から右へ並べて見えている範囲の幅で折り返し、見えている範囲の真ん中に近い空きに置く。
 *   空きがないか、見えている範囲が分からなければ、盤面全体の右の外に置く。その続きは、また相手の近くに置く */
export function placeNodes({
  placed,
  toPlace,
  fitFrames,
  lines,
  view
}: PlacementInput): Map<string, Geometry> {
  const boxes = new Map<string, Geometry>(placed.map(({ id, ...box }) => [id, box]))
  const result = new Map<string, Geometry>()
  const obstacles = (): Geometry[] => [...boxes.values()]
  const update = (id: string, box: Geometry): void => {
    boxes.set(id, box)
    result.set(id, box)
  }
  // 位置は整数にする（画面の四角は端数を持つことがある）
  const put = (node: NodeToPlace, { x, y }: Point): void =>
    update(node.id, { x: Math.round(x), y: Math.round(y), width: node.width, height: node.height })

  let pending = withValidFrames(toPlace, boxes)
  // 大きさを中身に合わせる枠。中に入れるものの、枠の左上からの位置を覚え、枠の大きさを決める
  const memberOffsets = new Map<string, Point>()
  for (const frameId of fitFrames ?? []) {
    const members = pending.filter((node) => node.frame === frameId)
    if (members.length === 0) continue
    const { offsets, size } = rowLayout(members, (_x, _node, count) => count === FRAME_ROW_SIZE)
    members.forEach((node, index) =>
      memberOffsets.set(node.id, {
        x: PLACEMENT_GAP + offsets[index].x,
        y: PLACEMENT_GAP + offsets[index].y
      })
    )
    const fitted = {
      width: size.width + 2 * PLACEMENT_GAP,
      height: size.height + 2 * PLACEMENT_GAP
    }
    const frame = boxes.get(frameId)
    if (frame !== undefined) update(frameId, { ...frame, ...fitted })
    else pending = pending.map((node) => (node.id === frameId ? { ...node, ...fitted } : node))
  }

  /** 大きさの決まった枠の中の空き。なければ枠を広げ、枠に重なるものの一番下から GAP 下の左端に置く */
  const insideFrame = (frameId: string, size: Size): Point => {
    const frame = boxes.get(frameId)!
    // 枠そのものと、枠を囲むもの（外側の枠）は、よけるものに入れない
    const others = [...boxes]
      .filter(([id, box]) => id !== frameId && !boxContains(box, frame))
      .map(([, box]) => box)
    const spot = freeSpotInFrame(size, frame, others)
    if (spot !== undefined) return spot
    const bottoms = others.filter((box) => boxesOverlap(box, frame)).map((b) => b.y + b.height)
    const y = Math.max(frame.y, ...bottoms) + PLACEMENT_GAP
    update(frameId, {
      ...frame,
      width: Math.max(frame.width, size.width + 2 * PLACEMENT_GAP),
      height: Math.max(frame.height, y + size.height + PLACEMENT_GAP - frame.y)
    })
    return { x: frame.x + PLACEMENT_GAP, y }
  }

  while (pending.length > 0) {
    // 置いてある枠に入れるものと、置いてあるものにつながるものを置く。置いたものも次の相手になる
    for (let progressed = true; progressed;) {
      progressed = false
      for (const node of pending) {
        if (node.frame !== undefined) {
          const frame = boxes.get(node.frame)
          if (frame === undefined) continue
          const offset = memberOffsets.get(node.id)
          put(
            node,
            offset === undefined
              ? insideFrame(node.frame, node)
              : { x: frame.x + offset.x, y: frame.y + offset.y }
          )
          progressed = true
          continue
        }
        const partner = partnerOf(node.id, lines, boxes)
        if (partner === undefined) continue
        put(node, nearPartner(partner, node, obstacles()))
        progressed = true
      }
      pending = pending.filter((node) => !result.has(node.id))
    }
    if (pending.length === 0) break
    // 残りはどれも置いてあるものにつながらない。つながりの始まりをまとめて空いている所に並べる。
    // 枠に入れるものは、枠を置くのを待つ（枠は枠に入れるものではないので、ここで必ず 1 つは置ける）
    const free = pending.filter((node) => node.frame === undefined)
    const roots = free.filter(
      (node, index) => !free.slice(0, index).some((earlier) => connected(node, earlier, lines))
    )
    const { offsets, size } = rowLayout(roots, wrapAt(view))
    const start = (view && freeSpotInView(size, view, obstacles())) ?? rightOfAll(obstacles())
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

/** 入れる枠が、置いてあるものか置くものの中にあり、それ自身が枠に入れるものでなければ、そのまま。
 * そうでなければ（ない id や自分自身など）、入れる枠を外す */
function withValidFrames(
  toPlace: readonly NodeToPlace[],
  boxes: ReadonlyMap<string, Geometry>
): NodeToPlace[] {
  const members = new Set(toPlace.filter((node) => node.frame !== undefined).map((n) => n.id))
  const ids = new Set([...boxes.keys(), ...toPlace.map((node) => node.id)])
  return toPlace.map(({ frame, ...node }) =>
    frame !== undefined && ids.has(frame) && !members.has(frame) ? { ...node, frame } : node
  )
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

/** 行を折り返すか。x はその行の次のノードの左端、count はその行に並べた数 */
type WrapRule = (x: number, node: Size, count: number) => boolean

/** 見えている範囲の幅（分からなければ DEFAULT_ROW_WIDTH）を超えたら折り返す */
function wrapAt(view: Geometry | undefined): WrapRule {
  const rowWidth = view === undefined ? DEFAULT_ROW_WIDTH : view.width - 2 * PLACEMENT_GAP
  return (x, node) => x > 0 && x + node.width > rowWidth
}

/** nodes を左から右へ GAP あけて並べ、wrap で折り返した位置（左上が 0,0）と全体の大きさ */
function rowLayout(nodes: readonly Size[], wrap: WrapRule): { offsets: Point[]; size: Size } {
  const offsets: Point[] = []
  let x = 0
  let y = 0
  let count = 0
  let rowHeight = 0
  const size = { width: 0, height: 0 }
  for (const node of nodes) {
    if (wrap(x, node, count)) {
      x = 0
      y += rowHeight + PLACEMENT_GAP
      count = 0
      rowHeight = 0
    }
    offsets.push({ x, y })
    size.width = Math.max(size.width, x + node.width)
    size.height = Math.max(size.height, y + node.height)
    x += node.width + PLACEMENT_GAP
    count += 1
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

/** 枠の縁から GAP 内側に収まり、どれとも重ならない位置のうち、左上から読む順（上の行から、行の中は左から）で最初のもの。
 * なければ undefined */
function freeSpotInFrame(
  size: Size,
  frame: Geometry,
  obstacles: readonly Geometry[]
): Point | undefined {
  const right = frame.x + frame.width - PLACEMENT_GAP - size.width
  const bottom = frame.y + frame.height - PLACEMENT_GAP - size.height
  for (let y = frame.y + PLACEMENT_GAP; y <= bottom; y += PLACEMENT_GAP) {
    for (let x = frame.x + PLACEMENT_GAP; x <= right; x += PLACEMENT_GAP) {
      if (isFree({ x, y, ...size }, obstacles)) return { x, y }
    }
  }
  return undefined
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
