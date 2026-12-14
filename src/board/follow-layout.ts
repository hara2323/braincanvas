// 人がアプリで盤面を触った後に、並べ方の値（layout）のある枠を値どおりに並べ直す。
// 値のある枠は大きさが中身にぴったりなので、人が入れたり広げたりしたものはそのままだと枠からはみ出し、
// Claude（outline・edit）には枠の外のものと読まれる。そうならないよう、edit と同じ決まり（FlowLayout）で並べ直す。
// - ドラッグを離したら、ポインタの下の一番内側の枠を落とす先にする。値のある枠なら、ポインタの位置の順で並びに入れる
//   （列ごとに積む枠なら、ポインタの下の列の、ポインタの高さの所）。
//   値のある枠から抜いたものは、抜けた枠を詰める。値のない所の出し入れは今までどおり（落とした位置のまま、詰めない）
// - 値のある枠の中のカードや値のない枠の大きさが変わったら、並べ直す
// - 値のある枠そのものの幅を変えたら、幅に一番近くなる列の数にする（1 列なら縦 1 列。縦 1 列と列ごとに積むの枠は
//   列ごとに積む（増えた列は右に空で足す）、横 1 行と格子の枠は格子）。大きさは中身で決まる
// - 値のある枠の中に足したら（ダブルクリック・下のバー・貼り付け）、その位置の順で並びに入れる
// - 値のある枠の中のものを消したら詰める。枠を消したときは中身を残し、外の値のある枠の並びに入れる
// 値のある枠に関わらない操作には何もしない（null を返す。アプリは今までどおりに保存する）
// 人が値で表せない置き方をしたとき（値のある枠の中を揃えた）は、並べ直さずに、その枠を自由な置き方の値に切り替える
// （人の置き方を優先する）

import type { BoardEdit, Geometry, SetFrameLayoutEdit, SetGeometryEdit } from './board-edit'
import {
  layoutColumns,
  type Board,
  type BoardNode,
  type FlowFrameLayout,
  type FreeFrameLayout
} from './board-model'
import { flowOf, stackColumnsOf } from './board-tree'
import { FlowLayout, type ContainerId, type StackSpot } from './flow-layout'

/** 盤面の座標の点 */
export interface Point {
  x: number
  y: number
}

/** 並べ直した結果：触る前の盤面から位置か大きさの変わったノード（足したものは全部）の、新しい位置と大きさ */
export type GeometryChanges = Map<string, Geometry>

type Axis = 'x' | 'y'

/** 値のある枠の並びの種類：横 1 行（x）、縦 1 列（y）、格子（grid）、列ごとに積む（stacks） */
type FlowKind = Axis | 'grid' | 'stacks'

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
  const kind = flowKind(layout, target)
  if (kind === undefined && !units.some((id) => inFlowFrame(layout, id))) return null
  // 入れる順番は、抜く前の位置で決める（抜いて詰まった後の位置と比べると、少し動かしただけで並べ替わるため）
  const start = kind === undefined ? 0 : indexAt(layout, target, point, kind, skip)
  // 落とす先の枠の、抜く前の位置（抜いて詰めると、落とす先の枠も一緒に動くことがある）
  const anchor = topLeft(layout, target)

  for (const id of units) takeOut(layout, id)
  if (kind === undefined) {
    // 値のない所へ落としたものは、落とした位置のまま。ただし抜いて詰めたときに落とす先の枠が動いたら、
    // 同じだけずらす（動く前の位置に置くと、落とす先の枠にも抜いた枠にも入らないため）
    const now = topLeft(layout, target)
    for (const id of units) {
      const at = moved.get(id)!
      layout.moveTo(id, at.x + now.x - anchor.x, at.y + now.y - anchor.y)
    }
  } else {
    // 並びには、落とした位置の順（並びの向きの真ん中の順。格子は読む順）に入れる
    const dropped = (id: string): Geometry => {
      const { width, height } = layout.node(id)!
      return { ...moved.get(id)!, width, height }
    }
    const ordered = [...units].sort((a, b) => compareIn(kind, dropped(a), dropped(b)))
    insertAll(layout, ordered, target, start)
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

/** 値のある枠そのものの大きさを変え終えたとき。幅が変わったら、中身にぴったりの幅が一番近くなる列の数にして
 * （1 列なら縦 1 列。縦 1 列と列ごとに積むの枠は列ごとに積む。横 1 行の枠で全部が 1 行に入るなら横 1 行のまま、
 * ほかは格子）、値どおりに並べ直す。
 * 大きさは中身で決まるので、高さだけを変えても戻る。外側に値のある枠があれば、外側も並べ直す。
 * layout は変えた値（変わらなければ省く）。値のある枠でなければ null */
export function followFrameResize(
  before: Board,
  id: string,
  size: { width: number; height: number }
): { changes: GeometryChanges; layout?: FlowFrameLayout } | null {
  const layout = new FlowLayout(before)
  const current = layout.flowLayoutOf(id)
  const node = layout.node(id)
  if (current === undefined || node === undefined) return null
  const next = size.width === node.width ? current : layoutForWidth(layout, id, current, size.width)
  layout.applyLayout(id, next)
  return { changes: changesFrom(before, layout), ...(next === current ? {} : { layout: next }) }
}

/** 右クリックの「自動で並べる」：並べる値のない枠（自由な置き方の値の枠も）に並べる値を付け、すぐ並べ直す。
 * 向きは、中身が縦 1 列・横 1 行に見えればその向き、ほかは列ごとに積む（列は今の位置で分ける。横の範囲が重なるものが
 * 同じ列。1 列なら縦 1 列）。間隔と余白は今の並びから決める（edit が値を付けるときと同じ）。
 * 大きさが変われば、入っている所もずらす（edit と同じ）。並べる値のある枠・枠でないものには null */
export function followAutoLayout(
  before: Board,
  id: string
): { changes: GeometryChanges; layout: FlowFrameLayout } | null {
  const layout = new FlowLayout(before)
  const node = layout.node(id)
  if (node?.type !== 'group' || layout.flowLayoutOf(id) !== undefined) return null
  const spacing = layout.inferredSpacing(id)
  // 自由な置き方の値の枠は、値の向き（free）ではなく、中身の位置から向きを見分ける
  const shape = flowOf(layout.children(id).map((child) => layout.node(child)!))
  let next: FlowFrameLayout
  if (shape === 'row' || shape === 'column') next = { flow: shape, ...spacing }
  else if (shape === 'empty') next = { flow: 'column', ...spacing }
  else {
    const boxes = layout.children(id).map((child) => layout.node(child)!)
    const columns = stackColumnsOf(boxes, Number.MAX_SAFE_INTEGER).length
    next = columns === 1 ? { flow: 'column', ...spacing } : { flow: 'stacks', columns, ...spacing }
  }
  layout.applyLayout(id, next)
  return { changes: changesFrom(before, layout), layout: next }
}

/** 値のある枠 id を幅 width にしたときの値。変わらなければ current をそのまま返す */
function layoutForWidth(
  layout: FlowLayout,
  id: string,
  current: FlowFrameLayout,
  width: number
): FlowFrameLayout {
  const count = layout.children(id).length
  if (count === 0) return current
  const spacing = {
    gap: current.gap,
    padding: current.padding,
    ...(current.stretch === true ? { stretch: true as const } : {})
  }
  if (current.flow === 'column' || current.flow === 'stacks') {
    // 縦 1 列を広げたら列ごとに積む（今の中身は左の列のまま、増えた列は右に空で足す）
    const stacked = layout.columnsForWidth(id, width, { flow: 'stacks', columns: 1, ...spacing })
    if (stacked === 1) return current.flow === 'column' ? current : { flow: 'column', ...spacing }
    if (current.flow === 'stacks' && layoutColumns(current) === stacked) return current
    return { flow: 'stacks', columns: stacked, ...spacing }
  }
  const columns = layout.columnsForWidth(id, width)
  if (columns === 1) return { flow: 'column', ...spacing }
  if (current.flow === 'row' && columns >= count) return current
  if (current.flow === 'grid' && layoutColumns(current) === columns) return current
  return { flow: 'grid', columns, ...spacing }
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
  const kind = flowKind(layout, target)
  if (kind === undefined) return null

  // 足したものの中で一番外側のもの（貼った枠の中身は、枠と一緒に動くだけ）
  const units = added
    .filter((node) => layout.node(node.id) !== undefined && layout.parentOf(node.id) === undefined)
    .sort((a, b) => compareIn(kind, a, b))
    .map((node) => node.id)
  const start = indexAt(layout, target, point, kind, addedIds)
  for (const id of units) layout.release(id)
  insertAll(layout, units, target, start)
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

/** 入れ物の今の左上（盤面の一番上は動かないので原点） */
function topLeft(layout: FlowLayout, container: ContainerId): Point {
  const node = container === undefined ? undefined : layout.node(container)
  return node === undefined ? { x: 0, y: 0 } : { x: node.x, y: node.y }
}

/** 入れ物が並べる値のある枠なら、並びの種類（横 1 行なら x、縦 1 列なら y、格子なら grid、列ごとに積むなら stacks）。
 * 違えば undefined */
function flowKind(layout: FlowLayout, container: ContainerId): FlowKind | undefined {
  const flowLayout = layout.flowLayoutOf(container)
  if (flowLayout === undefined) return undefined
  if (flowLayout.flow === 'row') return 'x'
  if (flowLayout.flow === 'column') return 'y'
  return flowLayout.flow
}

/** 並びの順に比べる：横 1 行・縦 1 列は並びの向きの真ん中、格子と列ごとに積むは読む順（真ん中の高さ、同じなら真ん中の左右） */
function compareIn(kind: FlowKind, a: Geometry, b: Geometry): number {
  if (kind === 'x' || kind === 'y') return center(a, kind) - center(b, kind)
  return center(a, 'y') - center(b, 'y') || center(a, 'x') - center(b, 'x')
}

/** ids をこの順で target の start に入れる。列ごとに積む枠なら、2 つ目からは前のものの下に入れる */
function insertAll(
  layout: FlowLayout,
  ids: readonly string[],
  target: ContainerId,
  start: number | StackSpot
): void {
  ids.forEach((id, index) => {
    if (typeof start === 'number') {
      layout.insert(id, target, start + index)
      return
    }
    const previous = index === 0 ? undefined : layout.stackPlace(ids[index - 1])
    layout.insert(
      id,
      target,
      previous === undefined ? start : { column: previous.column, index: previous.index + 1 }
    )
  })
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
 * 縦 1 列・横 1 行は、真ん中がポインタより手前にあるものの後ろに入れる。格子は、ポインタの高さの行
 * （行と行の間なら近い方。一番下の行より下なら一番下の行）で、真ん中がポインタより左にあるものの後ろに入れる。
 * 列ごとに積むは stackSpotAt */
function indexAt(
  layout: FlowLayout,
  target: ContainerId,
  point: Point,
  kind: FlowKind,
  skip: ReadonlySet<string>
): number | StackSpot {
  if (kind === 'stacks') return stackSpotAt(layout, target!, point, skip)
  const ids = layout.children(target).filter((id) => !skip.has(id))
  if (kind !== 'grid') {
    return ids.filter((id) => center(layout.node(id)!, kind) < point[kind]).length
  }
  // 並びの順に見て、前の行と縦の範囲が重ならなければ次の行とする
  const rows: { ids: string[]; top: number; bottom: number }[] = []
  for (const id of ids) {
    const box = layout.node(id)!
    const row = rows.at(-1)
    if (row !== undefined && box.y < row.bottom) {
      row.ids.push(id)
      row.bottom = Math.max(row.bottom, box.y + box.height)
    } else {
      rows.push({ ids: [id], top: box.y, bottom: box.y + box.height })
    }
  }
  let index = 0
  for (const [rowIndex, row] of rows.entries()) {
    const next = rows[rowIndex + 1]
    if (next === undefined || point.y < (row.bottom + next.top) / 2) {
      return index + row.ids.filter((id) => center(layout.node(id)!, 'x') < point.x).length
    }
    index += row.ids.length
  }
  return index
}

/** 列ごとに積む枠 target の中で、point の位置に入れる所（skip のものを抜いた後の列で数える）。
 * ポインタの左右の位置で列を選び（列の横の範囲に入っていなければ一番近い列）、その列の、真ん中がポインタより
 * 上にあるものの後ろに入れる。列の横の範囲は、中身のある列は中身の左端から右端まで、空の列は、中身のある一番右の列の
 * 右から枠の内側の右までを、空の列の数で分けたもの。選んだ列の中身がすべて skip（その列から抜いたもの）なら、
 * そこに新しい列を作って入れる（抜いた後で列が詰まっても、落とした所の列になるように） */
function stackSpotAt(
  layout: FlowLayout,
  target: string,
  point: Point,
  skip: ReadonlySet<string>
): StackSpot {
  const lists = layout.stackColumns(target)
  const frame = layout.node(target)!
  const padding = layout.flowLayoutOf(target)?.padding ?? 0
  const filledSlots = lists
    .filter((ids) => ids.length > 0)
    .map((ids) => {
      const boxes = ids.map((id) => layout.node(id)!)
      return {
        left: Math.min(...boxes.map((box) => box.x)),
        right: Math.max(...boxes.map((box) => box.x + box.width)),
        kept: ids.filter((id) => !skip.has(id))
      }
    })
  const emptyCount = lists.length - filledSlots.length
  const emptyLeft = Math.max(frame.x + padding, ...filledSlots.map((slot) => slot.right))
  const emptyWidth = (frame.x + frame.width - padding - emptyLeft) / Math.max(1, emptyCount)
  const slots = [
    ...filledSlots,
    ...Array.from({ length: emptyCount }, (_, index) => ({
      left: emptyLeft + emptyWidth * index,
      right: emptyLeft + emptyWidth * (index + 1),
      kept: [] as string[]
    }))
  ]
  const distance = (slot: { left: number; right: number }): number =>
    point.x < slot.left ? slot.left - point.x : point.x > slot.right ? point.x - slot.right : 0
  const chosen = slots.reduce((best, slot) => (distance(slot) < distance(best) ? slot : best))
  const chosenIndex = slots.indexOf(chosen)
  const column = slots.slice(0, chosenIndex).filter((slot) => slot.kept.length > 0).length
  if (chosenIndex >= filledSlots.length) return { column, index: 0 }
  if (chosen.kept.length === 0) return { column, index: 0, fresh: true }
  const index = chosen.kept.filter((id) => center(layout.node(id)!, 'y') < point.y).length
  return { column, index }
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
