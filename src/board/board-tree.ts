// 盤面の入れ子と並び。JSON Canvas の枠は中身の一覧を持たないので、位置から組み立てる：
// ノードの四角をすっかり含む枠のうち、一番内側の枠を親とする。
// 枠の中の並びの向き（縦 1 列・横 1 行・自由な置き方）も、位置から見分ける。
// ただし、並べ方の値（layout）のある枠は、値の向きとし、中身もその向きの順に並べる
// （列ごとに積む枠は、中身を位置で列に分け、左の列から順に、列の中は上から下に並べる）

import { boxContains, boxesOverlap, type Geometry } from './board-edit'
import type { Board, BoardNode, Card, Frame, FrameLayout } from './board-model'

/** 並びの向き。column は縦 1 列（上下に重ならずに積まれ、どれも横の範囲が重なる）、row は横 1 行
 * （左右に重ならずに並び、どれも縦の範囲が重なる）、free はどちらでもない置き方、empty は中身がない。
 * 中身が 1 つなら column とする。grid（格子）と stacks（列ごとに積む）は並べ方の値のある枠だけで、位置からは見分けない */
export type Flow = 'column' | 'row' | 'grid' | 'stacks' | 'free' | 'empty'

/** 入れ子の中の枠。children はその枠にじかに入っているもの（並びの順）。
 * 並べ方の値のある枠の flow は値の向き（中身がなければ empty） */
export interface TreeFrame {
  node: Frame
  flow: Flow
  children: TreeNode[]
}

export interface TreeCard {
  node: Card
}

export type TreeNode = TreeFrame | TreeCard

export interface BoardTree {
  /** どの枠にも入っていないもの（並びの順）。並びの向きは持たない
   * （盤面の一番上は、位置が並びに見えても自由な置き方として扱うため。人が並べた枠を、並びとみなして全部ずらさない） */
  items: TreeNode[]
  /** 位置の書いていないノード（アプリが置くまで、どこにあるか分からない）。ファイルの並びの順 */
  unplaced: BoardNode[]
}

export function isTreeFrame(item: TreeNode): item is TreeFrame {
  return item.node.type === 'group'
}

/** 盤面の入れ子を組み立てる。位置の書いてあるノードだけを入れ子にする（大きさだけがないノードは、仮の大きさで入れる） */
export function buildTree(board: Board): BoardTree {
  const placed = board.nodes.filter((node) => node.missing?.position !== true)
  const unplaced = board.nodes.filter((node) => node.missing?.position === true)
  const order = stackOrder(board)
  const frames = placed.filter((node): node is Frame => node.type === 'group')

  const childrenOf = new Map<string | undefined, BoardNode[]>()
  for (const node of placed) {
    const parent = innermostFrame(
      frames.filter((frame) => isInside(frame, node, order)),
      order
    )
    const key = parent?.id
    childrenOf.set(key, [...(childrenOf.get(key) ?? []), node])
  }

  const arrange = (
    nodes: readonly BoardNode[],
    layout?: FrameLayout
  ): { flow: Flow; children: TreeNode[] } => {
    const flow = layout === undefined || nodes.length === 0 ? flowOf(nodes) : layout.flow
    const ordered =
      layout?.flow === 'stacks'
        ? stackColumnsOf(nodes, layout.columns ?? 1).flat()
        : inFlowOrder(nodes, flow)
    return { flow, children: ordered.map(toTreeNode) }
  }
  const toTreeNode = (node: BoardNode): TreeNode =>
    node.type === 'group'
      ? { node, ...arrange(childrenOf.get(node.id) ?? [], node.layout) }
      : { node }

  const top = arrange(childrenOf.get(undefined) ?? [])
  return { items: top.children, unplaced }
}

/** ノードの重なりの順（ファイルの並びの位置） */
export function stackOrder(board: Board): Map<string, number> {
  return new Map(board.nodes.map((node, index) => [node.id, index]))
}

/** 枠 outer の中に node がすっかり入っているか。同じ大きさで重なる枠は、並びの前の方（下に出る方）を外とみなす */
export function isInside(
  outer: Frame,
  node: BoardNode,
  order: ReadonlyMap<string, number>
): boolean {
  if (outer.id === node.id || !boxContains(outer, node)) return false
  if (node.type === 'group' && boxContains(node, outer)) {
    return (order.get(outer.id) ?? 0) < (order.get(node.id) ?? 0)
  }
  return true
}

/** ノードを含む枠のうち、一番内側の枠。入れ子でない（互いにかかっているだけの）枠が並ぶときは、小さい方 */
function innermostFrame(
  outers: readonly Frame[],
  order: ReadonlyMap<string, number>
): Frame | undefined {
  return outers.reduce<Frame | undefined>((best, frame) => {
    if (best === undefined || isInside(best, frame, order)) return frame
    if (isInside(frame, best, order)) return best
    return area(frame) < area(best) ? frame : best
  }, undefined)
}

function area(box: Geometry): number {
  return box.width * box.height
}

/** ノードの群れの並びの向き */
export function flowOf(nodes: readonly Geometry[]): Flow {
  if (nodes.length === 0) return 'empty'
  if (nodes.length === 1) return 'column'
  if (isStacked(nodes, 'y') && rangesShareSpan(nodes, 'x')) return 'column'
  if (isStacked(nodes, 'x') && rangesShareSpan(nodes, 'y')) return 'row'
  return 'free'
}

type Axis = 'x' | 'y'
const sizeOf = (axis: Axis): 'width' | 'height' => (axis === 'x' ? 'width' : 'height')

/** axis の向きに、重ならずに順に並んでいるか（辺が触れていてもよい） */
function isStacked(nodes: readonly Geometry[], axis: Axis): boolean {
  const size = sizeOf(axis)
  const sorted = [...nodes].sort((a, b) => a[axis] - b[axis])
  return sorted.every((node, index) => {
    const previous = sorted[index - 1]
    return previous === undefined || node[axis] >= previous[axis] + previous[size]
  })
}

/** axis の向きの範囲が、どれも共通の部分を持つか */
function rangesShareSpan(nodes: readonly Geometry[], axis: Axis): boolean {
  const size = sizeOf(axis)
  const start = Math.max(...nodes.map((node) => node[axis]))
  const end = Math.min(...nodes.map((node) => node[axis] + node[size]))
  return start < end
}

/** 並びの順に並べる。横 1 行は左から右、それ以外（格子も）は上から下（同じ高さなら左から右） */
export function inFlowOrder<T extends Geometry>(items: readonly T[], flow: Flow): T[] {
  return flow === 'row' ? [...items].sort((a, b) => a.x - b.x || a.y - b.y) : byReadingOrder(items)
}

/** 列ごとに積む枠の中身を、位置で列に分ける（左の列から。列の中は上から下、同じ高さなら左から右）。
 * 横の範囲が重なるものを同じ列とする（重なりを左から順にたどる）。列が columns より多ければ、多い分の列の中身を
 * 列の順に、columns 本目の列の下に足す。列が columns より少なければ少ないまま返す（足りない列は空の列として右に足す） */
export function stackColumnsOf<T extends Geometry>(items: readonly T[], columns: number): T[][] {
  const groups: { items: T[]; right: number }[] = []
  for (const item of [...items].sort((a, b) => a.x - b.x || a.y - b.y)) {
    const last = groups.at(-1)
    if (last !== undefined && item.x < last.right) {
      last.items.push(item)
      last.right = Math.max(last.right, item.x + item.width)
    } else {
      groups.push({ items: [item], right: item.x + item.width })
    }
  }
  const lists = groups.map((group) => byReadingOrder(group.items))
  const limit = Math.max(1, columns)
  if (lists.length <= limit) return lists
  return [...lists.slice(0, limit - 1), lists.slice(limit - 1).flat()]
}

/** 上から下、同じ高さなら左から右の順に並べる */
export function byReadingOrder<T extends Geometry>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.y - b.y || a.x - b.x)
}

export type FindFrameResult = { ok: true; frame: Frame } | { ok: false; error: string }

/** 枠を名前か id で探す。ないとき・同じ名前の枠が 2 つ以上あるときは、わけを返す */
export function findFrame(board: Board, name: string): FindFrameResult {
  const matches = board.nodes.filter(
    (node): node is Frame => node.type === 'group' && (node.id === name || node.label === name)
  )
  if (matches.length === 0) return { ok: false, error: `枠「${name}」が見つかりません` }
  if (matches.length > 1) {
    const choices = matches.map((frame) => frame.id).join('、')
    return {
      ok: false,
      error: `「${name}」という名前の枠が ${matches.length} つあります。id で選んでください：${choices}`
    }
  }
  return { ok: true, frame: matches[0] }
}

/** 置き方の崩れ。overlap はカードどうしの重なり、straddle は枠にかかっているが入っていないもの */
export type LayoutProblem =
  { kind: 'overlap'; a: Card; b: Card } | { kind: 'straddle'; node: BoardNode; frame: Frame }

/** 置き方の崩れを探す（位置の書いてあるノードだけ）。重なり、はみ出しの順に返す。
 * - カードどうしが重なっている
 * - カードか枠が、枠にかかっているのに、その中にすっかり入っていない（枠どうしは小さい方をかかっている側とする） */
export function findLayoutProblems(board: Board): LayoutProblem[] {
  const placed = board.nodes.filter((node) => node.missing?.position !== true)
  const order = stackOrder(board)
  const overlaps: LayoutProblem[] = []
  const straddles: LayoutProblem[] = []
  for (const [index, a] of placed.entries()) {
    for (const b of placed.slice(index + 1)) {
      if (!boxesOverlap(a, b)) continue
      if (a.type === 'text' && b.type === 'text') {
        overlaps.push({ kind: 'overlap', a, b })
        continue
      }
      if (a.type === 'group' && isInside(a, b, order)) continue
      if (b.type === 'group' && isInside(b, a, order)) continue
      // 枠とカードなら、カードがかかっている側。枠どうしなら小さい方
      const [node, frame] =
        a.type === 'group' && (b.type === 'text' || area(b) <= area(a)) ? [b, a] : [a, b]
      if (frame.type === 'group') straddles.push({ kind: 'straddle', node, frame })
    }
  }
  return [...overlaps, ...straddles]
}
