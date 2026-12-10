import { createContext } from 'react'
import type { ResizeParams } from '@xyflow/react'

/** ノードの大きさを変えるときの知らせ（キャンバスがノードに渡す） */
export interface GeometryEditing {
  /** 大きさを変え始めたとき */
  start: () => void
  /** 大きさを変え終えたとき。その位置と大きさを保存する */
  save: (id: string, geometry: ResizeParams) => void
}

export const SaveGeometryContext = createContext<GeometryEditing>({
  start: () => undefined,
  save: () => undefined
})
