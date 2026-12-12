// 選んだカード・枠を揃える決まり（下のバーの「揃える」ボタン）
import { boxContains, type Geometry } from './board-edit'

/** 揃え方。左・左右の真ん中・右・上・上下の真ん中・下と、横の等間隔・縦の等間隔 */
export type AlignMode =
  'left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom' | 'distribute-x' | 'distribute-y'

export const ALIGN_MODES: readonly string[] = [
  'left',
  'center-x',
  'right',
  'top',
  'center-y',
  'bottom',
  'distribute-x',
  'distribute-y'
] satisfies AlignMode[]

/** 揃える対象のノード（カードか枠）の位置と大きさ */
export interface AlignNode extends Geometry {
  id: string
  /** 枠か。枠が動くと、中にすっかり入っていたノードも一緒に動く */
  frame: boolean
}

export interface Position {
  x: number
  y: number
}

/** count 個選んでいるときに、mode で揃えられるか。揃えるのは 2 つ以上、等間隔は 3 つ以上 */
export function canAlign(mode: AlignMode, count: number): boolean {
  return count >= (mode === 'distribute-x' || mode === 'distribute-y' ? 3 : 2)
}

/**
 * 選んだノード（selected）を mode で揃え、位置が変わるノードの新しい位置（整数に丸める）を返す。
 * 基準は選んだもの全体を囲む四角。等間隔は、真ん中の位置の順に並べ、最初と最後を動かさずに間の隙間を同じにする。
 * 動いた枠の中にすっかり入っていた、選んでいないノード（others）も、枠と同じだけ動かす（枠のドラッグと同じ）。
 * 選んだ枠の中に選んだ枠があるときは、一番内側の枠に合わせる（その枠が動かなければ動かさない）
 */
export function alignNodes(
  selected: readonly AlignNode[],
  others: readonly AlignNode[],
  mode: AlignMode
): Map<string, Position> {
  const moved = new Map<string, Position>()
  if (!canAlign(mode, selected.length)) return moved
  const aligned = alignedPositions(selected, mode)
  for (const node of selected) {
    const to = aligned.get(node.id)
    if (to !== undefined && (to.x !== node.x || to.y !== node.y)) moved.set(node.id, to)
  }
  // 選んでいないノードは、それがすっかり入っている選んだ枠のうち一番内側の枠と同じだけ動かす。
  // 外の枠に合わせると、外と内の枠の動きが違うとき、中身が内側の枠からはみ出す
  const frames = selected.filter((node) => node.frame)
  for (const node of others) {
    const frame = innermost(frames.filter((candidate) => boxContains(candidate, node)))
    const to = frame === undefined ? undefined : moved.get(frame.id)
    if (frame === undefined || to === undefined) continue
    moved.set(node.id, { x: node.x + to.x - frame.x, y: node.y + to.y - frame.y })
  }
  return moved
}

/** 一番内側の枠（面積が一番小さいもの。同じなら先のもの）。なければ undefined */
function innermost(frames: readonly AlignNode[]): AlignNode | undefined {
  const area = (frame: AlignNode): number => frame.width * frame.height
  return frames.reduce<AlignNode | undefined>(
    (best, frame) => (best === undefined || area(frame) < area(best) ? frame : best),
    undefined
  )
}

/** 選んだノードそれぞれの、揃えた後の位置 */
function alignedPositions(nodes: readonly AlignNode[], mode: AlignMode): Map<string, Position> {
  const left = Math.min(...nodes.map((node) => node.x))
  const right = Math.max(...nodes.map((node) => node.x + node.width))
  const top = Math.min(...nodes.map((node) => node.y))
  const bottom = Math.max(...nodes.map((node) => node.y + node.height))
  const place = (
    x: (node: AlignNode) => number,
    y: (node: AlignNode) => number
  ): Map<string, Position> =>
    new Map(nodes.map((node) => [node.id, { x: Math.round(x(node)), y: Math.round(y(node)) }]))
  const keepX = (node: AlignNode): number => node.x
  const keepY = (node: AlignNode): number => node.y
  switch (mode) {
    case 'left':
      return place(() => left, keepY)
    case 'center-x':
      return place((node) => (left + right) / 2 - node.width / 2, keepY)
    case 'right':
      return place((node) => right - node.width, keepY)
    case 'top':
      return place(keepX, () => top)
    case 'center-y':
      return place(keepX, (node) => (top + bottom) / 2 - node.height / 2)
    case 'bottom':
      return place(keepX, (node) => bottom - node.height)
    case 'distribute-x': {
      const xs = distribute(
        nodes,
        (node) => node.x,
        (node) => node.width
      )
      return place((node) => xs.get(node.id) ?? node.x, keepY)
    }
    case 'distribute-y': {
      const ys = distribute(
        nodes,
        (node) => node.y,
        (node) => node.height
      )
      return place(keepX, (node) => ys.get(node.id) ?? node.y)
    }
  }
}

/** 1 つの向きで、隙間が同じになる始まりの位置。真ん中の位置の順に並べ、最初と最後は動かさない */
function distribute(
  nodes: readonly AlignNode[],
  start: (node: AlignNode) => number,
  size: (node: AlignNode) => number
): Map<string, number> {
  const center = (node: AlignNode): number => start(node) + size(node) / 2
  const sorted = [...nodes].sort((a, b) => center(a) - center(b))
  const first = sorted[0]
  const last = sorted[sorted.length - 1]
  const total = sorted.reduce((sum, node) => sum + size(node), 0)
  const gap = (start(last) + size(last) - start(first) - total) / (sorted.length - 1)
  const result = new Map<string, number>()
  let next = start(first)
  for (const node of sorted) {
    result.set(node.id, next)
    next += size(node) + gap
  }
  return result
}
