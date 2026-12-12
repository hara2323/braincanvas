// 盤面を画像にして Claude に見せるときの、撮る範囲の決まり。
// 1 枚の大きさは、Claude が縮めずに読める上限（長い辺と、28px 四方を 1 つと数える画像のトークン）に収める。
// 収まらなければ枠を切らずに分ける：縮めた全体図、一番外側の枠ごと（収まらない枠はその中の枠で分ける）、枠の外のカード。
// 中に枠がなく 1 枚に収まらない範囲は、マス目に分ける（カードを切ることがある）

import type { Geometry } from './board-edit'
import type { Board, BoardNode, Frame } from './board-model'
import {
  buildTree,
  byReadingOrder,
  findFrame,
  isInside,
  isTreeFrame,
  stackOrder
} from './board-tree'

/** 撮る倍率。カードの見出しと補足の文を Claude が読める大きさ（2026-12-11 に本物の盤面で確かめた） */
export const SHOT_SCALE = 0.5
/** 1 枚の画像の長い辺の上限（px） */
export const SHOT_MAX_EDGE = 2576
/** 1 枚の画像のトークンの上限 */
export const SHOT_MAX_TOKENS = 4784
/** 撮る範囲で、ノードのまわりに足す余白（盤面の座標） */
export const SHOT_MARGIN = 20
/** 名前のある枠の上に足す高さ。名前は枠の左上の外に出る（文字の行の高さ 20 と間 4）ので、その分も写す */
export const FRAME_LABEL_SPACE = 24

/** 何を撮った画像か。board は盤面全体（1 枚に収まったとき）、overview は分けたときの縮めた全体図 */
export type ShotKind = 'board' | 'overview' | 'frame' | 'outside'

/** 撮る範囲。x などは盤面の座標 */
export interface ShotRegion extends Geometry {
  kind: ShotKind
  /** 撮る枠（kind が frame のとき。分けた全体図なら、--frame で選んだ枠） */
  frame?: { id: string; label?: string }
  /** マス目に分けたときの何枚目か（1 から）と枚数 */
  part?: { index: number; count: number }
  /** 枠を中の枠で分けたときの、中の枠に入っていないカード（kind が frame のとき） */
  loose?: true
  scale: number
  pixelWidth: number
  pixelHeight: number
  tokens: number
}

export interface ShotPlan {
  regions: ShotRegion[]
  /** 位置か大きさが書いていないので写さないノードの数（アプリで開くと置かれる） */
  unplaced: number
}

export type ShotPlanResult = { ok: true; plan: ShotPlan } | { ok: false; error: string }

/** 撮るための画面に渡すもの：盤面ファイルの中身と、撮る範囲（この順に撮る） */
export interface ShotJob {
  text: string
  regions: ShotRegion[]
}

/** 画像のトークン（28px 四方を 1 つと数える） */
export function imageTokens(pixelWidth: number, pixelHeight: number): number {
  return Math.ceil(pixelWidth / 28) * Math.ceil(pixelHeight / 28)
}

/** 盤面の範囲 box を倍率 scale で撮ったときの画像が、1 枚の上限に収まるか */
function fitsInImage(box: Geometry, scale: number): boolean {
  const width = Math.ceil(box.width * scale)
  const height = Math.ceil(box.height * scale)
  return Math.max(width, height) <= SHOT_MAX_EDGE && imageTokens(width, height) <= SHOT_MAX_TOKENS
}

/** 1 枚に収まる一番大きい倍率（SHOT_SCALE を超えない）。0.001 刻みで切り下げる */
function fittingScale(box: Geometry): number {
  const byEdge = SHOT_MAX_EDGE / Math.max(box.width, box.height)
  const byTokens = Math.sqrt((SHOT_MAX_TOKENS * 28 * 28) / (box.width * box.height))
  let scale = Math.floor(Math.min(SHOT_SCALE, byEdge, byTokens) * 1000) / 1000
  // 28px 単位の切り上げで上限を超えることがあるので、収まるまで小さくする
  while (scale > 0.001 && !fitsInImage(box, scale))
    scale = Math.round((scale - 0.001) * 1000) / 1000
  return scale
}

/** 撮る範囲の、何を撮ったかを表す項目 */
type RegionFields = Pick<ShotRegion, 'kind' | 'frame' | 'part' | 'loose'>

/** 撮る範囲を、倍率と画像の大きさを添えて作る */
function region(box: Geometry, scale: number, fields: RegionFields): ShotRegion {
  const pixelWidth = Math.ceil(box.width * scale)
  const pixelHeight = Math.ceil(box.height * scale)
  return {
    ...fields,
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
    scale,
    pixelWidth,
    pixelHeight,
    tokens: imageTokens(pixelWidth, pixelHeight)
  }
}

/** ノードの群れを囲む四角に、まわりの余白を足して整数にしたもの。名前のある枠は、上に出る名前も含める */
function boundsWithMargin(nodes: readonly BoardNode[]): Geometry {
  const labelSpace = (node: BoardNode): number =>
    node.type === 'group' && node.label !== undefined ? FRAME_LABEL_SPACE : 0
  const left = Math.min(...nodes.map((node) => node.x)) - SHOT_MARGIN
  const top = Math.min(...nodes.map((node) => node.y - labelSpace(node))) - SHOT_MARGIN
  const right = Math.max(...nodes.map((node) => node.x + node.width)) + SHOT_MARGIN
  const bottom = Math.max(...nodes.map((node) => node.y + node.height)) + SHOT_MARGIN
  return {
    x: Math.floor(left),
    y: Math.floor(top),
    width: Math.ceil(right) - Math.floor(left),
    height: Math.ceil(bottom) - Math.floor(top)
  }
}

// マス目の列と行の数の上限（これを超える大きさの盤面は考えない）
const MAX_GRID = 64

/** 範囲 box をマス目に分けて撮る。中身の範囲（余白を除く）を、枚数が一番少なくなる列と行の数で等しく分け、
 * どのマスにもまわりの余白を足して 1 枚の上限に収める。並びは上の行から、行の中は左から */
function tiles(box: Geometry, fields: RegionFields): ShotRegion[] {
  const inner = {
    x: box.x + SHOT_MARGIN,
    y: box.y + SHOT_MARGIN,
    width: box.width - 2 * SHOT_MARGIN,
    height: box.height - 2 * SHOT_MARGIN
  }
  const grid = (columns: number, rows: number): Geometry[] => {
    const cells: Geometry[] = []
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const left = Math.floor(inner.x + (inner.width * column) / columns) - SHOT_MARGIN
        const top = Math.floor(inner.y + (inner.height * row) / rows) - SHOT_MARGIN
        const right = Math.ceil(inner.x + (inner.width * (column + 1)) / columns) + SHOT_MARGIN
        const bottom = Math.ceil(inner.y + (inner.height * (row + 1)) / rows) + SHOT_MARGIN
        cells.push({ x: left, y: top, width: right - left, height: bottom - top })
      }
    }
    return cells
  }
  const fitsGrid = (columns: number, rows: number): boolean =>
    grid(columns, rows).every((cell) => fitsInImage(cell, SHOT_SCALE))
  let best = { columns: MAX_GRID, rows: MAX_GRID }
  for (let columns = 1; columns <= MAX_GRID; columns++) {
    let rows = 1
    while (rows < MAX_GRID && !fitsGrid(columns, rows)) rows++
    if (fitsGrid(columns, rows) && columns * rows < best.columns * best.rows) {
      best = { columns, rows }
    }
  }
  const cells = grid(best.columns, best.rows)
  return cells.map((cell, index) =>
    region(cell, SHOT_SCALE, { ...fields, part: { index: index + 1, count: cells.length } })
  )
}

/** 範囲の中身 nodes を、一番外側の枠ごとと、その枠に入っていないカードに分けて撮る。
 * 中に枠がなければ、範囲 box をマス目に分ける。fields は範囲そのものを表す項目
 * （盤面全体なら kind が outside、枠なら kind が frame とその枠） */
function splitByFrames(
  box: Geometry,
  nodes: readonly BoardNode[],
  order: ReadonlyMap<string, number>,
  fields: RegionFields
): ShotRegion[] {
  const frames = nodes.filter((node): node is Frame => node.type === 'group')
  const outerFrames = frames.filter(
    (frame) => !frames.some((other) => isInside(other, frame, order))
  )
  if (outerFrames.length === 0) return tiles(box, fields)
  const regions: ShotRegion[] = []
  for (const frame of byReadingOrder(outerFrames)) {
    regions.push(...shootFrame(frame, nodes, order))
  }
  const outside = nodes.filter(
    (node) => node.type === 'text' && !outerFrames.some((frame) => isInside(frame, node, order))
  )
  if (outside.length > 0) {
    // 盤面全体なら枠の外のカード、枠の中なら中の枠に入っていないカード
    const looseFields: RegionFields =
      fields.kind === 'frame' ? { ...fields, loose: true } : { kind: 'outside' }
    const bounds = boundsWithMargin(outside)
    regions.push(
      ...(fitsInImage(bounds, SHOT_SCALE)
        ? [region(bounds, SHOT_SCALE, looseFields)]
        : tiles(bounds, looseFields))
    )
  }
  return regions
}

/** 枠 frame を撮る。1 枚に収まらなければ、その中の枠で分ける */
function shootFrame(
  frame: Frame,
  nodes: readonly BoardNode[],
  order: ReadonlyMap<string, number>
): ShotRegion[] {
  const fields = { kind: 'frame' as const, frame: frameRef(frame) }
  const bounds = boundsWithMargin([frame])
  if (fitsInImage(bounds, SHOT_SCALE)) return [region(bounds, SHOT_SCALE, fields)]
  const inside = nodes.filter((node) => isInside(frame, node, order))
  return splitByFrames(bounds, inside, order, fields)
}

function frameRef(frame: Frame): { id: string; label?: string } {
  return frame.label === undefined ? { id: frame.id } : { id: frame.id, label: frame.label }
}

/** 何を撮った画像かを、人と Claude が読む言葉にする */
export function describeRegion(region: ShotRegion): string {
  const frameName =
    region.frame === undefined
      ? ''
      : region.frame.label === undefined
        ? `名前のない枠（${region.frame.id}）`
        : `枠「${region.frame.label}」`
  const part = region.part === undefined ? '' : `（${region.part.index}/${region.part.count}）`
  switch (region.kind) {
    case 'board':
      return '盤面全体'
    case 'overview':
      return `${frameName === '' ? '盤面' : frameName}の全体図（縮めたもの）`
    case 'frame':
      return region.loose === true
        ? `${frameName}の中の、枠に入っていないカード${part}`
        : `${frameName}${part}`
    case 'outside':
      return `枠の外のカード${part}`
  }
}

/** 枠 1 つを撮る範囲。分けたときは、枠の全体図を先頭につける */
function frameRegions(
  frame: Frame,
  placed: readonly BoardNode[],
  order: Map<string, number>
): ShotRegion[] {
  const bounds = boundsWithMargin([frame])
  const regions = shootFrame(frame, placed, order)
  const overview =
    regions.length > 1
      ? [region(bounds, fittingScale(bounds), { kind: 'overview', frame: frameRef(frame) })]
      : []
  return [...overview, ...regions]
}

/** `braincanvas edit --shot` で撮る範囲：触ったもの（touched）を含む一番上の枠ごと。
 * 触ったものに、枠に入っていない一番上のカードがあれば、盤面全体（planShots と同じ）。触ったものがなければ撮らない */
export function planEditShots(board: Board, touched: ReadonlySet<string>): ShotPlanResult {
  const tree = buildTree(board)
  const ids = (item: (typeof tree.items)[number]): string[] =>
    isTreeFrame(item) ? [item.node.id, ...item.children.flatMap(ids)] : [item.node.id]
  const roots = tree.items.filter((item) => ids(item).some((id) => touched.has(id)))
  if (roots.some((item) => !isTreeFrame(item))) return planShots(board)
  const placed = board.nodes.filter((node) => node.missing === undefined)
  const order = stackOrder(board)
  return {
    ok: true,
    plan: {
      regions: roots.filter(isTreeFrame).flatMap((item) => frameRegions(item.node, placed, order)),
      unplaced: board.nodes.length - placed.length
    }
  }
}

/** 盤面を撮る範囲を決める。frame（枠の名前か id）を渡せば、その枠だけを撮る。
 * 位置か大きさが書いていないノードは写さず、数だけを返す */
export function planShots(board: Board, options: { frame?: string } = {}): ShotPlanResult {
  const placed = board.nodes.filter((node) => node.missing === undefined)
  const unplaced = board.nodes.length - placed.length
  const order = stackOrder(board)

  if (options.frame !== undefined) {
    const name = options.frame
    const found = findFrame(board, name)
    if (!found.ok) return found
    const frame = found.frame
    if (frame.missing !== undefined) {
      return { ok: false, error: `枠「${name}」はまだ置かれていません（アプリで開くと置かれます）` }
    }
    return { ok: true, plan: { regions: frameRegions(frame, placed, order), unplaced } }
  }

  if (placed.length === 0) {
    return {
      ok: false,
      error:
        unplaced > 0
          ? 'まだ置かれていないノードだけで、写せるものがありません（アプリで開くと置かれます）'
          : '盤面が空です'
    }
  }
  const bounds = boundsWithMargin(placed)
  if (fitsInImage(bounds, SHOT_SCALE)) {
    return {
      ok: true,
      plan: { regions: [region(bounds, SHOT_SCALE, { kind: 'board' })], unplaced }
    }
  }
  const overview = region(bounds, fittingScale(bounds), { kind: 'overview' })
  const parts = splitByFrames(bounds, placed, order, { kind: 'outside' })
  return { ok: true, plan: { regions: [overview, ...parts], unplaced } }
}
