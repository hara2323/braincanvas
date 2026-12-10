import { useEffect, useMemo, useState } from 'react'
import { ReactFlow, ReactFlowProvider, useNodesInitialized, useReactFlow } from '@xyflow/react'
import type { MeasureRequest } from '../../board/edit-plan'
import CardNode, { type CardFlowNode } from '../board-elements/CardNode'
import { DIAGRAM_PENDING_CLASS } from '../board-elements/MermaidDiagram'

const nodeTypes = { card: CardNode }

// 測った高さが変わらなくなってから測り終えるまで待つ時間と、待つ長さの上限
// （アプリが大きさのないカードを置くときと同じ。Mermaid の図は描き終えるまで待つ）
const SETTLE_MS = 300
const MAX_WAIT_MS = 5000
const POLL_MS = 100

// 横に並べるカードの間
const GAP = 40

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// カードの高さを測るための画面（braincanvas edit）。窓を出さずに描かれる。
// アプリと同じカードの部品を、幅だけを決めて描き（アプリが大きさのないカードを描くときと同じ）、中身の高さを測って main に返す
function MeasureView(): React.JSX.Element | null {
  const [requests, setRequests] = useState<MeasureRequest[] | null>(null)
  useEffect(() => {
    window.braincanvas.measure
      .load()
      .then(setRequests)
      .catch((error: unknown) => void window.braincanvas.measure.fail(String(error)))
  }, [])
  if (requests === null) return null
  return (
    <ReactFlowProvider>
      <MeasureCanvas requests={requests} />
    </ReactFlowProvider>
  )
}

/** カードを横に並べて描き、高さが落ち着いたら測って返す */
function MeasureCanvas({ requests }: { requests: MeasureRequest[] }): React.JSX.Element {
  const nodes = useMemo(() => {
    const step = Math.max(...requests.map((request) => request.width)) + GAP
    return requests.map((request, index): CardFlowNode => ({
      id: String(index),
      type: 'card',
      position: { x: index * step, y: 0 },
      width: request.width,
      data: { text: request.text }
    }))
  }, [requests])
  const flow = useReactFlow()
  const initialized = useNodesInitialized()

  useEffect(() => {
    if (!initialized) return
    let cancelled = false
    const heights = (): number[] =>
      nodes.map((node) => flow.getInternalNode(node.id)?.measured.height ?? 0)
    const measure = async (): Promise<void> => {
      await document.fonts.ready
      const started = Date.now()
      let last = heights().join(',')
      let stableSince = Date.now()
      // 描いている途中の図がなくなり、その後 SETTLE_MS 高さが変わらなくなるまで待つ（長くても MAX_WAIT_MS）。
      // 図を描き終えてから、測った高さが変わるまでには少し間があるので、描いている間は待つ時間を数え直す
      while (Date.now() - started < MAX_WAIT_MS) {
        await sleep(POLL_MS)
        if (cancelled) return
        const now = heights().join(',')
        const drawing = document.querySelector(`.${DIAGRAM_PENDING_CLASS}`) !== null
        if (now !== last || drawing) {
          last = now
          stableSince = Date.now()
          continue
        }
        if (Date.now() - stableSince >= SETTLE_MS) break
      }
      if (cancelled) return
      await window.braincanvas.measure.done(heights())
    }
    measure().catch((error: unknown) => void window.braincanvas.measure.fail(String(error)))
    return () => {
      cancelled = true
    }
  }, [initialized, flow, nodes])

  return (
    <div className="h-screen w-screen">
      <ReactFlow
        defaultNodes={nodes}
        nodeTypes={nodeTypes}
        // 測るだけなので、どの操作も受けない
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        panOnDrag={false}
        panOnScroll={false}
        zoomOnScroll={false}
        zoomOnPinch={false}
        zoomOnDoubleClick={false}
        proOptions={{ hideAttribution: true }}
        forceColorMode="light"
      />
    </div>
  )
}

export default MeasureView
