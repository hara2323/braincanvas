import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Background,
  ConnectionMode,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
  type OnEdgesChange,
  type ResizeParams,
  type XYPosition
} from '@xyflow/react'
import '@xyflow/react/style.css'
import { createId, type BoardEdit } from '../../../board/board-edit'
import { parseBoard } from '../../../board/board-file'
import type { CanvasColor, Line, LineEnd } from '../../../board/board-model'
import BottomBar, { type BarTarget } from './BottomBar'
import CardNode, { type CardFlowNode } from './CardNode'
import FrameNode, { FRAME_BODY_CLASS, FRAME_LABEL_CLASS, type FrameFlowNode } from './FrameNode'
import LineEdge, { type LineFlowEdge } from './LineEdge'
import {
  FRAME_Z_INDEX,
  nodesInside,
  toFlowEdges,
  toFlowNodes,
  toGeometryEdit,
  type BoardFlowNode
} from './board-flow'
import { CardEditingContext } from './card-editing'
import { FrameEditingContext } from './frame-editing'
import { SaveGeometryContext } from './geometry-save'
import { LineEditingContext } from './line-editing'

const nodeTypes = { card: CardNode, frame: FrameNode }
const edgeTypes = { line: LineEdge }

// 足したばかりのカードと枠の大きさ
const NEW_CARD_SIZE = { width: 260, height: 140 }
const NEW_FRAME_SIZE = { width: 480, height: 320 }

// 線を枠につなぐのは、枠の縁からこの幅（画面の px）までの内側か、枠の名前の上で離したときだけ
const FRAME_EDGE_MARGIN = 16

/** 線を離した所にあるノードの id。枠の中の空いている所や、何もない所なら undefined */
function nodeAtDropPoint(clientX: number, clientY: number): string | undefined {
  const node = document
    .elementFromPoint(clientX, clientY)
    ?.closest<HTMLElement>('.react-flow__node')
  if (node === null || node === undefined) return undefined
  if (!node.classList.contains('react-flow__node-frame')) return node.dataset.id
  // 枠の名前は枠の箱の外（上）に出しているので、箱の外ならその上で離したことになる
  const box = node.getBoundingClientRect()
  const distanceToEdge = Math.min(
    clientX - box.left,
    box.right - clientX,
    clientY - box.top,
    box.bottom - clientY
  )
  return distanceToEdge <= FRAME_EDGE_MARGIN ? node.dataset.id : undefined
}

interface BoardCanvasProps {
  /** 選んだ盤面ファイルのパス。選んでいなければ null */
  boardPath: string | null
}

/** ノードの色を変えたもの。color が undefined なら色を消す */
function withColor(node: BoardFlowNode, color: CanvasColor | undefined): BoardFlowNode {
  return node.type === 'card'
    ? { ...node, data: { ...node.data, color } }
    : { ...node, data: { ...node.data, color } }
}

/** 枠と一緒に動かしている、枠の中のノード。動かし始めたときの位置で持つ */
interface FrameDrag {
  /** 動かしている枠の 1 つ。この枠の動いた量だけ中のノードを動かす */
  anchorId: string
  anchorStart: XYPosition
  members: BoardFlowNode[]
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
          initialLines={current?.lines ?? []}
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
  initialLines: Line[]
}

// 盤面 1 つ分のキャンバス。足す、書く、つなぐ、動かす、大きさを変えるたびに、すぐファイルに保存する
function BoardView({ path, initialNodes, initialLines }: BoardViewProps): React.JSX.Element {
  const [nodes, setNodes, onNodesChange] = useNodesState<BoardFlowNode>(initialNodes)
  const [lines, setLines] = useState<Line[]>(initialLines)
  const [selectedLineIds, setSelectedLineIds] = useState<ReadonlySet<string>>(() => new Set())
  // 線は、ノードの今の位置から引き直す
  const edges = useMemo(
    () => toFlowEdges(lines, nodes, selectedLineIds),
    [lines, nodes, selectedLineIds]
  )
  const [saveFailed, setSaveFailed] = useState(false)
  // 書いている途中のカード、ラベルを書いている途中の線、名前を書いている途中の枠
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingLineId, setEditingLineId] = useState<string | null>(null)
  const [editingFrameId, setEditingFrameId] = useState<string | null>(null)
  const frameDrag = useRef<FrameDrag | null>(null)
  // 足したばかりで、まだ書き終えていないカード。空のまま書き終えたら消す
  const justAddedId = useRef<string | null>(null)
  const { screenToFlowPosition } = useReactFlow()

  // 選んだものを全部外す。下のバーは「足す」に戻る
  const clearSelection = useCallback(() => {
    setNodes((current) =>
      current.map((node) => (node.selected ? { ...node, selected: false } : node))
    )
    setSelectedLineIds(new Set())
  }, [setNodes])

  // Esc で選んだものを外す。書いている途中の欄の Esc は、その欄が受ける
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.isComposing) return
      if (event.target instanceof Element && event.target.closest('textarea, input')) return
      clearSelection()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [clearSelection])

  // 線の選び方は、React Flow から届く選ぶ・外すの知らせで覚える
  const onEdgesChange: OnEdgesChange<LineFlowEdge> = useCallback((changes) => {
    const selections = [...changes].filter((change) => change.type === 'select')
    if (selections.length === 0) return
    setSelectedLineIds((current) => {
      const next = new Set(current)
      for (const change of selections) {
        if (change.selected) next.add(change.id)
        else next.delete(change.id)
      }
      return next
    })
  }, [])

  /** 盤面の中で使っている id（ノードと線） */
  const usedIds = (): Set<string> =>
    new Set([...nodes.map((node) => node.id), ...lines.map((line) => line.id)])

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
    const id = createId(usedIds())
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
    setSelectedLineIds(new Set())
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

  // 画面の座標（client）を真ん中にして枠を足し、そのまま名前を書き始める。
  // 足した枠は枠の中で一番上（カードより下）に出す。名前を書かずに離れても枠は残す
  const addFrame = (clientX: number, clientY: number): void => {
    const center = screenToFlowPosition({ x: clientX, y: clientY })
    const id = createId(usedIds())
    const frame: FrameFlowNode = {
      id,
      type: 'frame',
      position: {
        x: Math.round(center.x - NEW_FRAME_SIZE.width / 2),
        y: Math.round(center.y - NEW_FRAME_SIZE.height / 2)
      },
      ...NEW_FRAME_SIZE,
      zIndex: FRAME_Z_INDEX,
      data: {},
      selected: true
    }
    setNodes((current) => {
      const deselected = current.map((node) =>
        node.selected ? { ...node, selected: false } : node
      )
      const lastFrame = deselected.findLastIndex((node) => node.type === 'frame')
      return [...deselected.slice(0, lastFrame + 1), frame, ...deselected.slice(lastFrame + 1)]
    })
    setSelectedLineIds(new Set())
    setEditingFrameId(id)
    save([{ type: 'add-frame', id, label: '', ...frame.position, ...NEW_FRAME_SIZE }])
  }

  // 枠の名前を書き終えたら表示に戻し、変わっていれば保存する。空白だけなら名前を消す
  const finishFrameLabel = useCallback(
    (id: string, label: string | null) => {
      setEditingFrameId((current) => (current === id ? null : current))
      if (label === null) return
      const next = label.trim() === '' ? undefined : label
      setNodes((current) =>
        current.map((node) =>
          node.id === id && node.type === 'frame'
            ? { ...node, data: { ...node.data, label: next } }
            : node
        )
      )
      save([{ type: 'set-frame-label', id, label }])
    },
    [save, setNodes]
  )
  const frameEditing = useMemo(
    () => ({ editingId: editingFrameId, finish: finishFrameLabel }),
    [editingFrameId, finishFrameLabel]
  )

  // 選んでいるカード・枠・線の色を変える。null なら色を消す
  const setColor = useCallback(
    (target: BarTarget, color: CanvasColor | null) => {
      if (target.kind === 'line') {
        const { id } = target.line
        setLines((current) =>
          current.map((line) => (line.id === id ? { ...line, color: color ?? undefined } : line))
        )
        save([{ type: 'set-line-color', id, color }])
      } else {
        const { id } = target
        setNodes((current) =>
          current.map((node) => (node.id === id ? withColor(node, color ?? undefined) : node))
        )
        save([{ type: 'set-node-color', id, color }])
      }
    },
    [save, setNodes]
  )

  // 枠を動かし始めたら、その枠の中にすっかり入っているノードを覚えておき、一緒に動かす
  const startFrameDrag = (dragged: BoardFlowNode[]): void => {
    const anchor = dragged.find((node) => node.type === 'frame')
    const members = anchor === undefined ? [] : nodesInside(dragged, nodes)
    frameDrag.current =
      anchor === undefined || members.length === 0
        ? null
        : { anchorId: anchor.id, anchorStart: { ...anchor.position }, members }
  }

  /** 枠の動いた量だけ中のノードを動かし、動かした後の中のノードを返す */
  const moveFrameMembers = (dragged: BoardFlowNode[]): BoardFlowNode[] => {
    const drag = frameDrag.current
    const anchor = dragged.find((node) => node.id === drag?.anchorId)
    if (drag === null || anchor === undefined) return []
    const dx = anchor.position.x - drag.anchorStart.x
    const dy = anchor.position.y - drag.anchorStart.y
    const moved = new Map(
      drag.members.map((member) => [
        member.id,
        { x: member.position.x + dx, y: member.position.y + dy }
      ])
    )
    setNodes((current) =>
      current.map((node) => {
        const position = moved.get(node.id)
        return position === undefined ? node : { ...node, position }
      })
    )
    return drag.members.map((member) => ({ ...member, position: moved.get(member.id)! }))
  }

  // 線を足す。足した線を選び、下のバーで矢印をすぐ変えられるようにする
  const addLine = (fromNode: string, toNode: string): void => {
    const id = createId(usedIds())
    setLines((current) => [...current, { id, fromNode, fromEnd: 'none', toNode, toEnd: 'arrow' }])
    setNodes((current) =>
      current.map((node) => (node.selected ? { ...node, selected: false } : node))
    )
    setSelectedLineIds(new Set([id]))
    save([{ type: 'add-line', id, fromNode, toNode }])
  }

  const setLineEnds = useCallback(
    (id: string, fromEnd: LineEnd, toEnd: LineEnd) => {
      setLines((current) =>
        current.map((line) => (line.id === id ? { ...line, fromEnd, toEnd } : line))
      )
      save([{ type: 'set-line-ends', id, fromEnd, toEnd }])
    },
    [save]
  )

  // ラベルを書き終えたら表示に戻し、変わっていれば保存する。空白だけならラベルを消す
  const finishLabel = useCallback(
    (id: string, label: string | null) => {
      setEditingLineId((current) => (current === id ? null : current))
      if (label === null) return
      const next = label.trim() === '' ? undefined : label
      setLines((current) =>
        current.map((line) => (line.id === id ? { ...line, label: next } : line))
      )
      save([{ type: 'set-line-label', id, label }])
    },
    [save]
  )
  const lineEditing = useMemo(
    () => ({ editingId: editingLineId, finish: finishLabel }),
    [editingLineId, finishLabel]
  )

  // カードか枠を 1 つだけ、または線を 1 本だけ選んでいるときは、下のバーをその編集にする
  const selectedNodes = nodes.filter((node) => node.selected)
  const selectedLine =
    selectedLineIds.size === 1 && selectedNodes.length === 0
      ? lines.find((line) => selectedLineIds.has(line.id))
      : undefined
  const barTarget: BarTarget | null =
    selectedNodes.length === 1 && selectedLineIds.size === 0
      ? { kind: 'node', id: selectedNodes[0].id, color: selectedNodes[0].data.color }
      : selectedLine !== undefined
        ? { kind: 'line', line: selectedLine }
        : null

  return (
    <SaveGeometryContext value={saveGeometry}>
      <CardEditingContext value={cardEditing}>
        <LineEditingContext value={lineEditing}>
          <FrameEditingContext value={frameEditing}>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              // 枠を動かすときは、中にすっかり入っているノードも一緒に動かす
              onNodeDragStart={(_event, _node, dragged) => startFrameDrag(dragged)}
              onNodeDrag={(_event, _node, dragged) => moveFrameMembers(dragged)}
              // ドラッグを離したら、動かしたノード（複数のときは全部。枠の中のノードも）の位置を保存する
              onNodeDragStop={(_event, _node, dragged) => {
                const members = moveFrameMembers(dragged)
                frameDrag.current = null
                save([...dragged, ...members].map(toGeometryEdit))
              }}
              // カードをダブルクリックすると書き始める。枠の名前の上なら名前を書き始め、
              // 枠の中の空いている所なら、そこにカードを足す
              onNodeDoubleClick={(event, node) => {
                if (node.type === 'card') {
                  setEditingId(node.id)
                  return
                }
                if (!(event.target instanceof Element)) return
                if (event.target.closest(`.${FRAME_LABEL_CLASS}`) !== null) {
                  setEditingFrameId(node.id)
                } else if (event.target.closest(`.${FRAME_BODY_CLASS}`) !== null) {
                  addCard(event.clientX, event.clientY)
                }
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
              // 線をダブルクリックするとラベルを書き始める
              onEdgeDoubleClick={(_event, edge) => setEditingLineId(edge.id)}
              // 口から引き出した線を、相手のカードの上（口でなくてもよい）か、枠の縁の近くで離したらつなぐ。
              // 自分自身にはつながない
              onConnectEnd={(event, connection) => {
                if (connection.fromNode === null) return
                const point = event instanceof MouseEvent ? event : event.changedTouches[0]
                const toNode =
                  connection.toNode?.id ?? nodeAtDropPoint(point.clientX, point.clientY)
                if (toNode !== undefined && toNode !== connection.fromNode.id) {
                  addLine(connection.fromNode.id, toNode)
                }
              }}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              // 辺の口は 1 種類（source）だけ置くので、線の終わりも同じ口につなげられるようにする
              connectionMode={ConnectionMode.Loose}
              // 選んでも前に持ち上げず、ファイルの並び（重なりの順）のまま出す。
              // 線も持ち上げない（持ち上げると、線がラベルの上に描かれて文字に重なる）
              elevateNodesOnSelect={false}
              elevateEdgesOnSelect={false}
              // 消す操作はまだ作っていないので、Delete・Backspace では消さない
              deleteKeyCode={null}
              fitView
              forceColorMode="light"
            >
              <Background />
              <Controls showInteractive={false} />
              <BottomBar
                onAddCard={addCard}
                onAddFrame={addFrame}
                target={barTarget}
                onSetLineEnds={setLineEnds}
                onSetColor={setColor}
              />
            </ReactFlow>
          </FrameEditingContext>
        </LineEditingContext>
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
