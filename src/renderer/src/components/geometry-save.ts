import { createContext } from 'react'
import type { ResizeParams } from '@xyflow/react'

/** ノードの大きさを変え終えたときに、その位置と大きさを保存する（キャンバスがノードに渡す） */
export const SaveGeometryContext = createContext<(id: string, geometry: ResizeParams) => void>(
  () => undefined
)
