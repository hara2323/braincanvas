import { useEffect, type RefObject } from 'react'
import { useReactFlow } from '@xyflow/react'
import { zoomsOnWheel } from './scroll-device'

// 拡大の範囲（React Flow の既定と同じ）と、マウスのホイールでの拡大の速さ（React Flow のスクロールでの拡大と同じ）
export const MIN_ZOOM = 0.5
export const MAX_ZOOM = 2
const WHEEL_ZOOM_SPEED = 0.002

/** マウスのホイールは、ポインタの所を中心に拡大・縮小する。トラックパッドの 2 本指は React Flow が画面を動かす
 * （panOnScroll）。ピンチと ⌘＋スクロールは React Flow が拡大・縮小する。
 * Linux では見分けられないので、スクロールはいつも React Flow に渡す（画面が動き、Ctrl＋スクロールとピンチで拡大・縮小）。
 * React Flow より先に受けるため、キャンバスの外枠（flowRef）で捕まえ、マウスのホイールなら React Flow に渡さない */
export function useWheelZoom(flowRef: RefObject<HTMLDivElement | null>): void {
  const { getViewport, setViewport } = useReactFlow()
  useEffect(() => {
    const flow = flowRef.current
    if (flow === null) return
    const onWheel = (event: WheelEvent): void => {
      if (event.ctrlKey || event.metaKey) return
      if (event.target instanceof Element && event.target.closest('.nowheel') !== null) return
      const values = event as WheelEvent & { wheelDeltaX?: number; wheelDeltaY?: number }
      if (!zoomsOnWheel(values, navigator.userAgent)) return
      event.preventDefault()
      event.stopPropagation()
      const { x, y, zoom } = getViewport()
      const box = flow.getBoundingClientRect()
      const pointerX = event.clientX - box.left
      const pointerY = event.clientY - box.top
      const next = Math.min(
        MAX_ZOOM,
        Math.max(MIN_ZOOM, zoom * 2 ** (-event.deltaY * WHEEL_ZOOM_SPEED))
      )
      void setViewport({
        x: pointerX - ((pointerX - x) * next) / zoom,
        y: pointerY - ((pointerY - y) * next) / zoom,
        zoom: next
      })
    }
    flow.addEventListener('wheel', onWheel, { capture: true, passive: false })
    return () => flow.removeEventListener('wheel', onWheel, { capture: true })
  }, [flowRef, getViewport, setViewport])
}
