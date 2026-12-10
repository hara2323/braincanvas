import { useEffect, useState } from 'react'
import { Background, Controls, ReactFlow } from '@xyflow/react'
import '@xyflow/react/style.css'
import { parseBoard } from '../../../board/board-file'
import type { Board } from '../../../board/board-model'
import CardNode, { type CardFlowNode } from './CardNode'

const nodeTypes = { card: CardNode }

interface BoardCanvasProps {
  /** 選んだ盤面ファイルのパス。選んでいなければ null */
  boardPath: string | null
}

// 右のキャンバス。選んだ盤面を読んで、カードを並べる（今は見るだけ）
function BoardCanvas({ boardPath }: BoardCanvasProps): React.JSX.Element {
  // 読み終えた盤面。パスとノードを一緒に持ち、切り替えの途中で前の盤面が混ざらないようにする
  const [loaded, setLoaded] = useState<{ path: string; nodes: CardFlowNode[] } | null>(null)
  const [failedPath, setFailedPath] = useState<string | null>(null)

  useEffect(() => {
    if (boardPath === null) return
    let cancelled = false
    window.braincanvas
      .readBoard(boardPath)
      .then((source) => {
        if (cancelled) return
        setLoaded({ path: boardPath, nodes: toFlowNodes(parseBoard(source)) })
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

  return (
    <div className="relative h-full">
      {/* 盤面を読み終えるたびに作り直し、全体が見えるように合わせる */}
      <ReactFlow
        key={loaded?.path ?? 'none'}
        nodes={loaded !== null && loaded.path === boardPath ? loaded.nodes : []}
        edges={[]}
        nodeTypes={nodeTypes}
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

/** 盤面を React Flow のノードにする */
function toFlowNodes(board: Board): CardFlowNode[] {
  return board.nodes.map((card) => ({
    id: card.id,
    type: 'card',
    position: { x: card.x, y: card.y },
    width: card.width,
    height: card.height,
    data: { text: card.text }
  }))
}

export default BoardCanvas
