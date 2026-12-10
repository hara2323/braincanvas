// 盤面のモデル。JSON Canvas 1.0 のうち、使うものだけを段階的に足していく

/** カード（JSON Canvas の text ノード）。中身は Markdown */
export interface Card {
  id: string
  type: 'text'
  text: string
  x: number
  y: number
  width: number
  height: number
}

export type BoardNode = Card

/** 盤面。nodes の並びは重なりの順（後ろほど上に出る） */
export interface Board {
  nodes: BoardNode[]
}
