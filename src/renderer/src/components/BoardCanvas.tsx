import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Background,
  ConnectionMode,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
  type ResizeParams
} from '@xyflow/react'
import '@xyflow/react/style.css'
import { createNodeId, type BoardEdit } from '../../../board/board-edit'
import { parseBoard } from '../../../board/board-file'
import type { Line } from '../../../board/board-model'
import BottomBar from './BottomBar'
import CardNode, { type CardFlowNode } from './CardNode'
import FrameNode from './FrameNode'
import { toFlowEdges, toFlowNodes, toGeometryEdit, type BoardFlowNode } from './board-flow'
import { CardEditingContext } from './card-editing'
import { SaveGeometryContext } from './geometry-save'

const nodeTypes = { card: CardNode, frame: FrameNode }

// 足したばかりのカードの大きさ
const NEW_CARD_SIZE = { width: 260, height: 140 }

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
      <ReactFlowProvider key={current?.path ?? 'none'}>
        <BoardView
          path={current?.path ?? null}
          initialNodes={current?.nodes ?? []}
          lines={current?.lines ?? []}
        />
      </ReactFlowProvider>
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

// 盤面 1 つ分のキャンバス。足す、書く、動かす、大きさを変えるたびに、すぐファイルに保存する
function BoardView({ path, initialNodes, lines }: BoardViewProps): React.JSX.Element {
  const [nodes, setNodes, onNodesChange] = useNodesState<BoardFlowNode>(initialNodes)
  // 線は、ノードの今の位置から引き直す
  const edges = useMemo(() => toFlowEdges(lines, nodes), [lines, nodes])
  const [saveFailed, setSaveFailed] = useState(false)
  // 書いている途中のカード
  const [editingId, setEditingId] = useState<string | null>(null)
  // 足したばかりで、まだ書き終えていないカード。空のまま書き終えたら消す
  const justAddedId = useRef<string | null>(null)
  const { screenToFlowPosition } = useReactFlow()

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

  // 画面の座標（client）を真ん中にして空のカードを足し、そのまま書き始める。足したカードは一番上に出る
  const addCard = (clientX: number, clientY: number): void => {
    const center = screenToFlowPosition({ x: clientX, y: clientY })
    const id = createNodeId(new Set(nodes.map((node) => node.id)))
    const card: CardFlowNode = {
      id,
      type: 'card',
      position: {
        x: Math.round(center.x - NEW_CARD_SIZE.width / 2),
        y: Math.round(center.y - NEW_CARD_SIZE.height / 2)
      },
      ...NEW_CARD_SIZE,
      data: { text: '' },
      selected: true
    }
    setNodes((current) => [
      ...current.map((node) => (node.selected ? { ...node, selected: false } : node)),
      card
    ])
    setEditingId(id)
    justAddedId.current = id
    save([{ type: 'add-card', id, text: '', ...card.position, ...NEW_CARD_SIZE }])
  }

  // 書き終えたら表示に戻し、中身が変わっていれば保存する。足したばかりのカードが空のままなら消す
  const finishEditing = useCallback(
    (id: string, text: string | null) => {
      setEditingId((current) => (current === id ? null : current))
      const justAdded = justAddedId.current === id
      if (justAdded) justAddedId.current = null
      if (justAdded && (text ?? '').trim() === '') {
        setNodes((current) => current.filter((node) => node.id !== id))
        save([{ type: 'remove-node', id }])
        return
      }
      if (text === null) return
      setNodes((current) =>
        current.map((node) =>
          node.id === id && node.type === 'card' ? { ...node, data: { ...node.data, text } } : node
        )
      )
      save([{ type: 'set-text', id, text }])
    },
    [save, setNodes]
  )
  const cardEditing = useMemo(
    () => ({ editingId, finish: finishEditing }),
    [editingId, finishEditing]
  )

  return (
    <SaveGeometryContext value={saveGeometry}>
      <CardEditingContext value={cardEditing}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          // ドラッグを離したら、動かしたノード（複数のときは全部）の位置を保存する
          onNodeDragStop={(_event, _node, dragged) => save(dragged.map(toGeometryEdit))}
          // カードをダブルクリックすると書き始める
          onNodeDoubleClick={(_event, node) => {
            if (node.type === 'card') setEditingId(node.id)
          }}
          // 空いている所をダブルクリックすると、そこにカードを足す（拡大はしない）
          zoomOnDoubleClick={false}
          onDoubleClick={(event) => {
            if (
              event.target instanceof Element &&
              event.target.classList.contains('react-flow__pane')
            ) {
              addCard(event.clientX, event.clientY)
            }
          }}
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
          <BottomBar onAddCard={addCard} />
        </ReactFlow>
      </CardEditingContext>
      {saveFailed && (
        <p className="absolute top-3 left-3 rounded-md bg-background px-2 py-1 text-xs text-destructive shadow-sm">
          保存できませんでした
        </p>
      )}
    </SaveGeometryContext>
  )
}

export default BoardCanvas
