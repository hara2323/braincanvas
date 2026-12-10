import { useEffect, useState } from 'react'
import { Background, ConnectionMode, Controls, ReactFlow, type Edge } from '@xyflow/react'
import '@xyflow/react/style.css'
import { parseBoard } from '../../../board/board-file'
import CardNode from './CardNode'
import FrameNode from './FrameNode'
import { toFlowEdges, toFlowNodes, type BoardFlowNode } from './board-flow'

const nodeTypes = { card: CardNode, frame: FrameNode }

interface BoardCanvasProps {
  /** 選んだ盤面ファイルのパス。選んでいなければ null */
  boardPath: string | null
}

interface LoadedBoard {
  path: string
  nodes: BoardFlowNode[]
  edges: Edge[]
}

// 右のキャンバス。選んだ盤面を読んで、カード・枠・線を並べる（今は見るだけ）
function BoardCanvas({ boardPath }: BoardCanvasProps): React.JSX.Element {
  // 読み終えた盤面。パスと一緒に持ち、切り替えの途中で前の盤面が混ざらないようにする
  const [loaded, setLoaded] = useState<LoadedBoard | null>(null)
  const [failedPath, setFailedPath] = useState<string | null>(null)

  useEffect(() => {
    if (boardPath === null) return
    let cancelled = false
    window.braincanvas
      .readBoard(boardPath)
      .then((source) => {
        if (cancelled) return
        const board = parseBoard(source)
        setLoaded({ path: boardPath, nodes: toFlowNodes(board), edges: toFlowEdges(board) })
        setFailedPath(null)
      })
      .catch(() => {
        if (cancelled) return
        setLoaded(null)
        setFailedPath(boardPath)
      })
    return () => {
      cancelled = true
    }
  }, [boardPath])

  const current = loaded !== null && loaded.path === boardPath ? loaded : null

  return (
    <div className="relative h-full">
      {/* 盤面を読み終えるたびに作り直し、全体が見えるように合わせる */}
      <ReactFlow
        key={loaded?.path ?? 'none'}
        nodes={current?.nodes ?? []}
        edges={current?.edges ?? []}
        nodeTypes={nodeTypes}
        // 辺の口は 1 種類（source）だけ置くので、線の終わりも同じ口につなげられるようにする
        connectionMode={ConnectionMode.Loose}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        fitView
        forceColorMode="light"
      >
        <Background />
        <Controls showInteractive={false} />
      </ReactFlow>
      {failedPath !== null && failedPath === boardPath && (
        <p className="absolute top-3 left-3 rounded-md bg-background px-2 py-1 text-xs text-destructive shadow-sm">
          この盤面は読めませんでした
        </p>
      )}
    </div>
  )
}

export default BoardCanvas
