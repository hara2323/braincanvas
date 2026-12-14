// 盤面のモデル。JSON Canvas 1.0 のうち、使うものだけを段階的に足していく

/** 色。プリセットの "1"〜"6"（赤・橙・黄・緑・水色・紫）か "#RRGGBB" */
export type CanvasColor = string

/** 盤面の色として書ける値（プリセットか "#RRGGBB"）か */
export function isCanvasColor(value: unknown): value is CanvasColor {
  return typeof value === 'string' && (/^[1-6]$/.test(value) || /^#[0-9a-fA-F]{6}$/.test(value))
}

/** ファイルに書いていなかった位置と大きさ（Claude は座標を書かない）。アプリが決めて書き戻す */
export interface MissingGeometry {
  /** x か y がなかった */
  position: boolean
  /** width か height がなかった */
  size: boolean
}

/** カード（JSON Canvas の text ノード）。中身は Markdown。
 * 位置か大きさが書いていなければ missing に印を付け、x などには仮の値を入れる。
 * frame はファイルに書いてあった `"frame"`（Claude が入れたい枠の id）。アプリがその枠の中に置いて消す */
export interface Card {
  id: string
  type: 'text'
  text: string
  x: number
  y: number
  width: number
  height: number
  color?: CanvasColor
  missing?: MissingGeometry
  frame?: string
}

/** 枠の並べ方の向き。column は縦 1 列、row は横 1 行、grid は格子（左から右へ columns 個ずつ並べ、上から下へ折り返す）、
 * stacks は列ごとに積む（columns 本の列に分け、列ごとに上から積む。どの列に入るかは位置で決まり、列ごとに数が違ってよい） */
export type LayoutFlow = 'column' | 'row' | 'grid' | 'stacks'

/** 列の数（columns）を持つ向きか（格子と列ごとに積む） */
export function hasColumns(flow: LayoutFlow): flow is 'grid' | 'stacks' {
  return flow === 'grid' || flow === 'stacks'
}

/** 並べる値：中身を flow の向きに、縁との間を padding（4 辺共通）、中身どうしの間を gap にして並べ、
 * 枠の大きさを中身に合わせる。stretch なら、中の枠の高さ（縦 1 列なら幅、格子なら幅と高さ、列ごとに積むなら幅）を、
 * 中身で一番大きいもの（格子なら同じ列・同じ行、列ごとに積むなら同じ列で一番大きいもの）にそろえる
 * （Figma の Fill。カードの大きさは変えない）。
 * columns は列の数（1 以上の整数）で、格子と列ごとに積むのときだけ持つ */
export interface FlowFrameLayout {
  flow: LayoutFlow
  columns?: number
  gap: number
  padding: number
  stretch?: true
}

/** 自由な置き方の値：人の置き方を守る（Claude は並べ方の値を付けず、今あるものを動かさない） */
export interface FreeFrameLayout {
  flow: 'free'
}

/** 枠の並べ方（ファイルの `"layout"` の項目。Figma の Auto Layout に寄せた、BrainCanvas が足した項目）。
 * 値のない枠は、人の置き方を守るが、Claude が中身を変えると今の並びに合う並べる値が付く */
export type FrameLayout = FlowFrameLayout | FreeFrameLayout

/** 並べる値か（自由な置き方の値と、値なしでない） */
export function isFlowLayout(layout: FrameLayout | undefined): layout is FlowFrameLayout {
  return layout !== undefined && layout.flow !== 'free'
}

/** `"layout"` で gap・padding を省いたときの値 */
export const DEFAULT_LAYOUT_SPACING = 40

/** 列の数（格子と列ごとに積むは columns、ほかは 1） */
export function layoutColumns(layout: FlowFrameLayout): number {
  return hasColumns(layout.flow) ? (layout.columns ?? 1) : 1
}

/** ファイルの `"layout"` の値を読む。項目がなければ undefined、読めなければ 'unreadable'。
 * flow は column・row・grid・stacks・free（なければ読めない）。free ならほかの項目は見ない。
 * grid と stacks なら columns（1 以上の整数）が要る（ほかの向きでは columns を見ない）。
 * gap・padding は 0 以上の数で、省けば DEFAULT_LAYOUT_SPACING。数は整数に丸める。
 * stretch は true か false（省けば false）。ほかの項目は見ない */
export function readFrameLayout(value: unknown): FrameLayout | 'unreadable' | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return 'unreadable'
  const { flow, columns, gap, padding, stretch } = value as Record<string, unknown>
  if (flow === 'free') return { flow }
  if (flow !== 'column' && flow !== 'row' && flow !== 'grid' && flow !== 'stacks') {
    return 'unreadable'
  }
  if (
    hasColumns(flow) &&
    !(typeof columns === 'number' && Number.isInteger(columns) && columns >= 1)
  ) {
    return 'unreadable'
  }
  const spacing = (number: unknown): number | undefined =>
    number === undefined
      ? DEFAULT_LAYOUT_SPACING
      : typeof number === 'number' && Number.isFinite(number) && number >= 0
        ? Math.round(number)
        : undefined
  const readGap = spacing(gap)
  const readPadding = spacing(padding)
  if (readGap === undefined || readPadding === undefined) return 'unreadable'
  if (stretch !== undefined && typeof stretch !== 'boolean') return 'unreadable'
  return {
    flow,
    ...(hasColumns(flow) ? { columns: columns as number } : {}),
    gap: readGap,
    padding: readPadding,
    ...(stretch === true ? { stretch } : {})
  }
}

/** 枠（JSON Canvas の group ノード）。中に入るものは位置で決まる。missing と frame はカードと同じ
 * （枠の中に枠を入れるのはまだ扱わないので、枠の frame はアプリが消すだけ）。
 * layout は並べ方（読めない値は持たず、unreadableLayout に印を付ける） */
export interface Frame {
  id: string
  type: 'group'
  label?: string
  x: number
  y: number
  width: number
  height: number
  color?: CanvasColor
  missing?: MissingGeometry
  frame?: string
  layout?: FrameLayout
  /** ファイルの `"layout"` が読めない。値のない枠として並べるが、edit は値を付けない（ファイルの値を残すため） */
  unreadableLayout?: true
}

export type BoardNode = Card | Frame

export type LineSide = 'top' | 'right' | 'bottom' | 'left'
export type LineEnd = 'none' | 'arrow'

/** 線（JSON Canvas の edge）。端の形の既定は、始まりが none、終わりが arrow */
export interface Line {
  id: string
  fromNode: string
  fromSide?: LineSide
  fromEnd: LineEnd
  toNode: string
  toSide?: LineSide
  toEnd: LineEnd
  color?: CanvasColor
  label?: string
}

/** 盤面。nodes の並びは重なりの順（後ろほど上に出る） */
export interface Board {
  nodes: BoardNode[]
  edges: Line[]
}
