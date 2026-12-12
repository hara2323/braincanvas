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

/** 枠の並べ方の向き。column は縦 1 列、row は横 1 行 */
export type LayoutFlow = 'column' | 'row'

/** 枠の並べ方（ファイルの `"layout"` の項目。Figma の Auto Layout に寄せた、BrainCanvas が足した項目）。
 * 値のある枠は、中身を flow の向きに、縁との間を padding（4 辺共通）、中身どうしの間を gap にして並べ、
 * 枠の大きさを中身に合わせる。値のない枠は、人の置き方を守る */
export interface FrameLayout {
  flow: LayoutFlow
  gap: number
  padding: number
}

/** `"layout"` で gap・padding を省いたときの値 */
export const DEFAULT_LAYOUT_SPACING = 40

/** ファイルの `"layout"` の値を読む。項目がなければ undefined、読めなければ 'unreadable'。
 * flow は column か row（なければ読めない）。gap・padding は 0 以上の数で、省けば DEFAULT_LAYOUT_SPACING。
 * 数は整数に丸める。ほかの項目は見ない */
export function readFrameLayout(value: unknown): FrameLayout | 'unreadable' | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return 'unreadable'
  const { flow, gap, padding } = value as Record<string, unknown>
  if (flow !== 'column' && flow !== 'row') return 'unreadable'
  const spacing = (number: unknown): number | undefined =>
    number === undefined
      ? DEFAULT_LAYOUT_SPACING
      : typeof number === 'number' && Number.isFinite(number) && number >= 0
        ? Math.round(number)
        : undefined
  const readGap = spacing(gap)
  const readPadding = spacing(padding)
  if (readGap === undefined || readPadding === undefined) return 'unreadable'
  return { flow, gap: readGap, padding: readPadding }
}

/** 枠（JSON Canvas の group ノード）。中に入るものは位置で決まる。missing と frame はカードと同じ
 * （枠の中に枠を入れるのはまだ扱わないので、枠の frame はアプリが消すだけ）。
 * layout は並べ方（読めない値は持たない） */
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
