import { useEffect, useMemo, useState } from 'react'
import {
  ConnectionMode,
  ReactFlow,
  ReactFlowProvider,
  useNodesInitialized,
  useReactFlow
} from '@xyflow/react'
import { parseBoard } from '../../board/board-file'
import type { Board } from '../../board/board-model'
import type { ShotRegion } from '../../board/shot-plan'
import { toFlowEdges, toFlowNodes } from '../board-canvas/board-flow'
import CardNode from '../board-elements/CardNode'
import FrameNode from '../board-elements/FrameNode'
import LineEdge from '../board-elements/LineEdge'
import { DIAGRAM_PENDING_CLASS } from '../board-elements/MermaidDiagram'

const nodeTypes = { card: CardNode, frame: FrameNode }
const edgeTypes = { line: LineEdge }

// Mermaid の図を描き終えるのを待つ長さの上限（座標のないカードを置くときと同じ）
const DIAGRAM_WAIT_MS = 5000

/** 位置と大きさの書いてあるノードと、その間の線だけにする（書いていないものは写さない） */
function placedOnly(board: Board): Board {
  const nodes = board.nodes.filter((node) => node.missing === undefined)
  const ids = new Set(nodes.map((node) => node.id))
  return {
    nodes,
    edges: board.edges.filter((line) => ids.has(line.fromNode) && ids.has(line.toNode))
  }
}

/** 描いたものが画面に出るまで待つ（2 回の描画と、少しの間） */
function nextPaint(): Promise<void> {
  return new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 50)))
  )
}

/** Mermaid の図を描き終えるまで待つ。長くかかる図は待たずに撮る */
async function waitForDiagrams(): Promise<void> {
  const started = Date.now()
  while (
    document.querySelector(`.${DIAGRAM_PENDING_CLASS}`) !== null &&
    Date.now() - started < DIAGRAM_WAIT_MS
  ) {
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

// 盤面を撮るための画面（braincanvas shot）。窓を出さずに描かれ、main が範囲ごとに画面の左上を撮る。
// カード・枠・線はアプリと同じ部品で描き、操作はできない。点の背景・拡大のボタン・バーは出さない
function ShotView(): React.JSX.Element | null {
  const [job, setJob] = useState<{ board: Board; regions: ShotRegion[] } | null>(null)
  useEffect(() => {
    window.braincanvas.shot
      .load()
      .then(({ text, regions }) => setJob({ board: placedOnly(parseBoard(text)), regions }))
      .catch((error: unknown) => void window.braincanvas.shot.fail(String(error)))
  }, [])
  if (job === null) return null
  return (
    <ReactFlowProvider>
      <ShotCanvas board={job.board} regions={job.regions} />
    </ReactFlowProvider>
  )
}

/** 盤面を描き、範囲ごとに、その範囲が画面の左上に来るように動かして撮ってもらう */
function ShotCanvas({
  board,
  regions
}: {
  board: Board
  regions: ShotRegion[]
}): React.JSX.Element {
  const nodes = useMemo(() => toFlowNodes(board), [board])
  const edges = useMemo(() => toFlowEdges(board.edges, nodes, new Set()), [board, nodes])
  const flow = useReactFlow()
  const initialized = useNodesInitialized()

  useEffect(() => {
    if (!initialized) return
    let cancelled = false
    const shoot = async (): Promise<void> => {
      await waitForDiagrams()
      await document.fonts.ready
      for (const [index, region] of regions.entries()) {
        await flow.setViewport({
          x: -region.x * region.scale,
          y: -region.y * region.scale,
          zoom: region.scale
        })
        await nextPaint()
        if (cancelled) return
        await window.braincanvas.shot.capture(index)
      }
      await window.braincanvas.shot.done()
    }
    shoot().catch((error: unknown) => void window.braincanvas.shot.fail(String(error)))
    return () => {
      cancelled = true
    }
  }, [initialized, flow, regions])

  return (
    <div className="h-screen w-screen">
      <ReactFlow
        defaultNodes={nodes}
        defaultEdges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        // 辺の口は 1 種類（source）だけなので、線の終わりも同じ口につなぐ（アプリのキャンバスと同じ）
        connectionMode={ConnectionMode.Loose}
        // 撮るだけなので、どの操作も受けない
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        panOnDrag={false}
        panOnScroll={false}
        zoomOnScroll={false}
        zoomOnPinch={false}
        zoomOnDoubleClick={false}
        // 縮めた全体図は 0.5 倍より小さく撮る
        minZoom={0.01}
        maxZoom={1}
        proOptions={{ hideAttribution: true }}
        forceColorMode="light"
      />
    </div>
  )
}

export default ShotView
