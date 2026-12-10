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

/** 枠（JSON Canvas の group ノード）。中に入るものは位置で決まる。missing と frame はカードと同じ
 * （枠の中に枠を入れるのはまだ扱わないので、枠の frame はアプリが消すだけ） */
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
