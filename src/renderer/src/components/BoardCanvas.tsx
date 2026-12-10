import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Background,
  ConnectionMode,
  Controls,
  ReactFlow,
  useNodesState,
  type ResizeParams
} from '@xyflow/react'
import '@xyflow/react/style.css'
import type { BoardEdit } from '../../../board/board-edit'
import { parseBoard } from '../../../board/board-file'
import type { Line } from '../../../board/board-model'
import CardNode from './CardNode'
import FrameNode from './FrameNode'
import { toFlowEdges, toFlowNodes, toGeometryEdit, type BoardFlowNode } from './board-flow'
import { SaveGeometryContext } from './geometry-save'

const nodeTypes = { card: CardNode, frame: FrameNode }

interface BoardCanvasProps {
  /** 選んだ盤面ファイルのパス。選んでいなければ null */
  boardPath: string | null
}

interface LoadedBoard {
  path: string
  nodes: BoardFlowNode[]
  lines: Line[]
}

// 右のキャンバス。選んだ盤面を読んで、編集できるように並べる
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
        setLoaded({ path: boardPath, nodes: toFlowNodes(board), lines: board.edges })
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
      {/* 盤面ごとに作り直し、全体が見えるように合わせる */}
      <BoardView
        key={current?.path ?? 'none'}
        path={current?.path ?? null}
        initialNodes={current?.nodes ?? []}
        lines={current?.lines ?? []}
      />
      {failedPath !== null && failedPath === boardPath && (
        <p className="absolute top-3 left-3 rounded-md bg-background px-2 py-1 text-xs text-destructive shadow-sm">
          この盤面は読めませんでした
        </p>
      )}
    </div>
  )
}

interface BoardViewProps {
  /** 保存先の盤面ファイル。盤面を開いていなければ null */
  path: string | null
  initialNodes: BoardFlowNode[]
  lines: Line[]
}

// 盤面 1 つ分のキャンバス。動かしたり大きさを変えたりしたら、すぐファイルに保存する
function BoardView({ path, initialNodes, lines }: BoardViewProps): React.JSX.Element {
  const [nodes, , onNodesChange] = useNodesState<BoardFlowNode>(initialNodes)
  // 線は、ノードの今の位置から引き直す
  const edges = useMemo(() => toFlowEdges(lines, nodes), [lines, nodes])
  const [saveFailed, setSaveFailed] = useState(false)

  const save = useCallback(
    (edits: BoardEdit[]) => {
      if (path === null || edits.length === 0) return
      window.braincanvas.editBoard(path, edits).then(
        () => setSaveFailed(false),
        () => setSaveFailed(true)
      )
    },
    [path]
  )
  const saveGeometry = useCallback(
    (id: string, geometry: ResizeParams) => save([{ type: 'set-geometry', id, ...geometry }]),
    [save]
  )

  return (
    <SaveGeometryContext value={saveGeometry}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        // ドラッグを離したら、動かしたノード（複数のときは全部）の位置を保存する
        onNodeDragStop={(_event, _node, dragged) => save(dragged.map(toGeometryEdit))}
        nodeTypes={nodeTypes}
        // 辺の口は 1 種類（source）だけ置くので、線の終わりも同じ口につなげられるようにする
        connectionMode={ConnectionMode.Loose}
        nodesConnectable={false}
        // 選んでも前に持ち上げず、ファイルの並び（重なりの順）のまま出す
        elevateNodesOnSelect={false}
        // 消す操作はまだ作っていないので、Delete・Backspace では消さない
        deleteKeyCode={null}
        fitView
        forceColorMode="light"
      >
        <Background />
        <Controls showInteractive={false} />
      </ReactFlow>
      {saveFailed && (
        <p className="absolute top-3 left-3 rounded-md bg-background px-2 py-1 text-xs text-destructive shadow-sm">
          保存できませんでした
        </p>
      )}
    </SaveGeometryContext>
  )
}

export default BoardCanvas
