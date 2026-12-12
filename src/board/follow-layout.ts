// 人がアプリで盤面を触った後に、並べ方の値（layout）のある枠を値どおりに並べ直す。
// 値のある枠は大きさが中身にぴったりなので、人が入れたり広げたりしたものはそのままだと枠からはみ出し、
// Claude（outline・edit）には枠の外のものと読まれる。そうならないよう、edit と同じ決まり（FlowLayout）で並べ直す。
// - ドラッグを離したら、ポインタの下の一番内側の枠を落とす先にする。値のある枠なら、ポインタの位置の順で並びに入れる。
//   値のある枠から抜いたものは、抜けた枠を詰める。値のない所の出し入れは今までどおり（落とした位置のまま、詰めない）
// - 値のある枠の中のカードや値のない枠の大きさが変わったら、並べ直す
// - 値のある枠の中に足したら（ダブルクリック・下のバー・貼り付け）、その位置の順で並びに入れる
// - 値のある枠の中のものを消したら詰める。枠を消したときは中身を残し、外の値のある枠の並びに入れる
// 値のある枠に関わらない操作には何もしない（null を返す。アプリは今までどおりに保存する）
// 人が値で表せない置き方をしたとき（値のある枠そのものの大きさを変えた・値のある枠の中を揃えた）は、
// 並べ直さずに、その枠を自由な置き方の値に切り替える（人の置き方を優先する）

import type { BoardEdit, Geometry, SetFrameLayoutEdit, SetGeometryEdit } from './board-edit'
import { isFlowLayout, type Board, type BoardNode, type FreeFrameLayout } from './board-model'
import { FlowLayout, type ContainerId } from './flow-layout'

/** 盤面の座標の点 */
export interface Point {
  x: number
  y: number
}

/** 並べ直した結果：触る前の盤面から位置か大きさの変わったノード（足したものは全部）の、新しい位置と大きさ */
export type GeometryChanges = Map<string, Geometry>

type Axis = 'x' | 'y'

/** ドラッグを離したとき。before は動かし始める前の盤面、moved は動かしたノード（枠と一緒に動いた中身も）の
 * 離したときの左上、point は離したときのポインタの位置。値のある枠から抜くか、値のある枠に落としたときだけ並べ直す */
export function followDrop(
  before: Board,
  moved: ReadonlyMap<string, Point>,
  point: Point
): GeometryChanges | null {
  const layout = new FlowLayout(before)
  const dragged = new Set([...moved.keys()].filter((id) => layout.node(id) !== undefined))
  // 動かした中で一番外側のもの（動かした枠の中身は、枠と一緒に動くだけ）
  const units = [...dragged].filter((id) => !hasAncestorIn(layout, id, dragged))
  if (units.length === 0) return null
  const skip = new Set(units.flatMap((id) => [id, ...layout.descendants(id)]))
  const target = frameAt(layout, point, skip)
  const targetAxis = flowAxis(layout, target)
  if (targetAxis === undefined && !units.some((id) => inFlowFrame(layout, id))) return null
  // 入れる順番は、抜く前の位置で決める（抜いて詰まった後の位置と比べると、少し動かしただけで並べ替わるため）
  const start = targetAxis === undefined ? 0 : indexAt(layout, target, point, targetAxis, skip)

  for (const id of units) takeOut(layout, id)
  if (targetAxis === undefined) {
    // 値のない所へ落としたものは、落とした位置のまま
    for (const id of units) {
      const at = moved.get(id)!
      layout.moveTo(id, at.x, at.y)
    }
  } else {
    // 並びには、落とした位置の順（並びの向きの真ん中の順）に入れる
    const droppedCenter = (id: string): number => {
      const node = layout.node(id)!
      return moved.get(id)![targetAxis] + (targetAxis === 'x' ? node.width : node.height) / 2
    }
    const ordered = [...units].sort((a, b) => droppedCenter(a) - droppedCenter(b))
    ordered.forEach((id, index) => layout.insert(id, target, start + index))
  }
  return changesFrom(before, layout)
}

/** 大きさを変え終えたとき。before は変える前の盤面。値のある枠の中のものなら、新しい大きさで並べ直す
 * （左や上の縁をつまんで位置が変わっても、位置は並びで決まる） */
export function followResize(
  before: Board,
  id: string,
  size: { width: number; height: number }
): GeometryChanges | null {
  const layout = new FlowLayout(before)
  if (layout.node(id) === undefined || !inFlowFrame(layout, id)) return null
  layout.resize(id, size)
  return changesFrom(before, layout)
}

/** 足したとき（ダブルクリック・下のバー・貼り付け）。before は足す前の盤面、added は足すもの（貼った枠の中身も）、
 * point は足した所（ダブルクリックした所・貼った真ん中など）。値のある枠の中に足したときだけ、その位置の順で並びに入れる */
export function followAdd(
  before: Board,
  added: readonly BoardNode[],
  point: Point
): GeometryChanges | null {
  if (added.length === 0) return null
  // 足すものは、今あるものから離して入れ子を組む（足した枠の中に今あるものが入った、と読まないため）
  const right = Math.max(0, ...before.nodes.map((node) => node.x + node.width))
  const dx = right + 1000 - Math.min(...added.map((node) => node.x))
  const apart = added.map((node) => ({ ...node, x: node.x + dx }))
  const layout = new FlowLayout({ nodes: [...before.nodes, ...apart], edges: before.edges })
  const addedIds = new Set(added.map((node) => node.id))
  const target = frameAt(layout, point, addedIds)
  const axis = flowAxis(layout, target)
  if (axis === undefined) return null

  // 足したものの中で一番外側のもの（貼った枠の中身は、枠と一緒に動くだけ）
  const units = added
    .filter((node) => layout.node(node.id) !== undefined && layout.parentOf(node.id) === undefined)
    .sort((a, b) => center(a, axis) - center(b, axis))
    .map((node) => node.id)
  const start = indexAt(layout, target, point, axis, addedIds)
  for (const id of units) layout.release(id)
  units.forEach((id, index) => layout.insert(id, target, start + index))
  return changesFrom(before, layout)
}

/** 消したとき。before は消す前の盤面、ids は消したノード。値のある枠の中のものを消したときだけ、その枠を詰める。
 * 枠を消したときは中身を残し、枠の入っていた所に入れる（値のある枠なら、その並びに入れて並べ直す） */
export function followRemove(before: Board, ids: readonly string[]): GeometryChanges | null {
  const layout = new FlowLayout(before)
  const removed = ids.filter((id) => layout.node(id) !== undefined)
  if (!removed.some((id) => inFlowFrame(layout, id))) return null
  // 中のものから先に消す（枠を先に消すと、中身が外の並びに入ってから消えるので、並べ直しが無駄に増える）
  const depth = new Map(removed.map((id) => [id, depthOf(layout, id)]))
  for (const id of [...removed].sort((a, b) => depth.get(b)! - depth.get(a)!)) {
    if (layout.node(id)?.type === 'group') layout.removeFrameOnly(id)
    else if (inFlowFrame(layout, id)) layout.removeWithContents(id)
    else layout.release(id)
  }
  const changes = changesFrom(before, layout)
  for (const id of removed) changes.delete(id)
  return changes
}

/** 人が値で表せない置き方をした枠に付ける値 */
const freeLayout = (): FreeFrameLayout => ({ flow: 'free' })

/** 大きさを変え終えたとき、自由な置き方に切り替える枠。値のある枠そのものの大きさを変えたら、その枠。
 * 値のある枠は大きさが中身で決まるので、人が決めた大きさと、その後の置き方を守るために切り替える
 * （値を外すだけだと、Claude が中身を変えたときに今の並びに合う値が付き直り、縮んで広げた分が消えるため） */
export function framesFreedByResize(
  before: Board,
  id: string,
  size: { width: number; height: number }
): string[] {
  const node = before.nodes.find((each) => each.id === id)
  if (node?.type !== 'group' || !isFlowLayout(node.layout)) return []
  return node.width === size.width && node.height === size.height ? [] : [id]
}

/** 揃えて動かしたとき、自由な置き方に切り替える枠。動いたもの（moved。動いた枠の中身も）がじかに入っている値のある枠
 * （その枠も動いたなら、中身は枠と一緒に動いただけなので除く）。揃えた位置は値どおりの並びでは表せないため */
export function framesFreedByMove(before: Board, moved: ReadonlySet<string>): string[] {
  const layout = new FlowLayout(before)
  const frames = new Set<string>()
  for (const id of moved) {
    const parent = layout.parentOf(id)
    if (parent !== undefined && !moved.has(parent) && inFlowFrame(layout, id)) frames.add(parent)
  }
  return [...frames]
}

/** frames の枠を自由な置き方の値にした盤面（ほかは同じ） */
export function withFreeLayout(board: Board, frames: readonly string[]): Board {
  const ids = new Set(frames)
  return {
    ...board,
    nodes: board.nodes.map((node) =>
      node.type === 'group' && ids.has(node.id) ? { ...node, layout: freeLayout() } : node
    )
  }
}

/** frames の枠を自由な置き方の値にする編集 */
export function freeLayoutEdits(frames: readonly string[]): SetFrameLayoutEdit[] {
  return frames.map((id) => ({ type: 'set-frame-layout', id, layout: freeLayout() }))
}

/** 並べ直した結果を、位置と大きさを保存する編集にする */
export function geometryEdits(changes: GeometryChanges): SetGeometryEdit[] {
  return [...changes].map(([id, box]) => ({ type: 'set-geometry', id, ...box }))
}

/** 足す編集（カード・枠）の位置と大きさを並べ直した結果に替え、ほかの変わったノードの位置と大きさの編集を後ろに足す */
export function withFollowedGeometry(edits: BoardEdit[], changes: GeometryChanges): BoardEdit[] {
  const added = new Set<string>()
  const replaced = edits.map((edit): BoardEdit => {
    if (edit.type !== 'add-card' && edit.type !== 'add-frame') return edit
    const box = changes.get(edit.id)
    if (box === undefined) return edit
    added.add(edit.id)
    return { ...edit, ...box }
  })
  const others = new Map([...changes].filter(([id]) => !added.has(id)))
  return [...replaced, ...geometryEdits(others)]
}

/** point を含む枠のうち一番内側の枠（skip の枠とその中は除く）。なければ盤面の一番上（undefined）。
 * 同じ所に入れ子でない枠が重なっていれば、小さい方の枠に入る */
function frameAt(layout: FlowLayout, point: Point, skip: ReadonlySet<string>): ContainerId {
  let container: ContainerId = undefined
  for (;;) {
    const hits: BoardNode[] = layout
      .children(container)
      .map((id) => layout.node(id)!)
      .filter((node) => node.type === 'group' && !skip.has(node.id) && containsPoint(node, point))
    if (hits.length === 0) return container
    container = hits.reduce((best, node) => (area(node) < area(best) ? node : best)).id
  }
}

/** 入れ物が並べる値のある枠なら、並びの向きの軸（横 1 行なら x、縦 1 列なら y）。違えば undefined */
function flowAxis(layout: FlowLayout, container: ContainerId): Axis | undefined {
  const flowLayout = layout.flowLayoutOf(container)
  if (flowLayout === undefined) return undefined
  return flowLayout.flow === 'row' ? 'x' : 'y'
}

/** id が並べる値のある枠にじかに入っているか */
function inFlowFrame(layout: FlowLayout, id: string): boolean {
  return layout.flowLayoutOf(layout.parentOf(id)) !== undefined
}

/** id を入れ物から抜く。値のある枠なら詰めて並べ直し、値のない所なら何も動かさない */
function takeOut(layout: FlowLayout, id: string): void {
  if (inFlowFrame(layout, id)) layout.detach(id)
  else layout.release(id)
}

/** 値のある枠 target の中で、point の位置に入れるときの番号（skip のものを抜いた並びでの番号）。
 * 真ん中がポインタより手前にあるものの後ろに入れる */
function indexAt(
  layout: FlowLayout,
  target: ContainerId,
  point: Point,
  axis: Axis,
  skip: ReadonlySet<string>
): number {
  return layout
    .children(target)
    .filter((id) => !skip.has(id) && center(layout.node(id)!, axis) < point[axis]).length
}

/** id の入っている枠（外側へたどる）のどれかが ids にあるか */
function hasAncestorIn(layout: FlowLayout, id: string, ids: ReadonlySet<string>): boolean {
  for (let parent = layout.parentOf(id); parent !== undefined; parent = layout.parentOf(parent)) {
    if (ids.has(parent)) return true
  }
  return false
}

/** id の入っている枠の数（盤面の一番上なら 0） */
function depthOf(layout: FlowLayout, id: string): number {
  let depth = 0
  for (let parent = layout.parentOf(id); parent !== undefined; parent = layout.parentOf(parent)) {
    depth += 1
  }
  return depth
}

/** before から位置か大きさの変わったノード（before にないものは全部）の、今の位置と大きさ */
function changesFrom(before: Board, layout: FlowLayout): GeometryChanges {
  const old = new Map(before.nodes.map((node) => [node.id, node]))
  const changes: GeometryChanges = new Map()
  for (const node of layout.allNodes()) {
    const was = old.get(node.id)
    if (
      was === undefined ||
      was.x !== node.x ||
      was.y !== node.y ||
      was.width !== node.width ||
      was.height !== node.height
    ) {
      changes.set(node.id, { x: node.x, y: node.y, width: node.width, height: node.height })
    }
  }
  return changes
}

function containsPoint(box: Geometry, point: Point): boolean {
  return (
    point.x >= box.x &&
    point.x <= box.x + box.width &&
    point.y >= box.y &&
    point.y <= box.y + box.height
  )
}

function center(box: Geometry, axis: Axis): number {
  return box[axis] + (axis === 'x' ? box.width : box.height) / 2
}

function area(box: Geometry): number {
  return box.width * box.height
}
