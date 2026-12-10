import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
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
import { BringToFront, LayerArrowDown, LayerArrowUp, SendToBack } from 'lucide-react'
import {
  boxesOverlap,
  createId,
  moveInStack,
  type BoardEdit,
  type StackMove
} from '../../board/board-edit'
import { pasteEdits, pickCopy, placeCopy, readCopy, toCopyText } from '../../board/board-copy'
import { parseBoard } from '../../board/board-file'
import type { CanvasColor, Line, LineEnd } from '../../board/board-model'
import BottomBar, { type BarSelection } from './BottomBar'
import CardNode, { type CardFlowNode } from '../board-elements/CardNode'
import FrameNode, {
  FRAME_BODY_CLASS,
  FRAME_LABEL_CLASS,
  type FrameFlowNode
} from '../board-elements/FrameNode'
import LineEdge, { type LineFlowEdge } from '../board-elements/LineEdge'
import {
  FRAME_Z_INDEX,
  nodesInside,
  toBoardNode,
  toFlowEdges,
  toFlowNodes,
  toGeometryEdit,
  type BoardFlowNode
} from './board-flow'
import { historyFor } from './board-history'
import { CardEditingContext } from '../board-elements/card-editing'
import { FrameEditingContext } from '../board-elements/frame-editing'
import { SaveGeometryContext } from '../board-elements/geometry-save'
import { LineEditingContext } from '../board-elements/line-editing'
import { isMouseWheel } from './scroll-device'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger
} from '../ui/ContextMenu'

const nodeTypes = { card: CardNode, frame: FrameNode }
const edgeTypes = { line: LineEdge }

/** 足したばかりのカードや枠の操作の目印。続けて書いた中身や名前を、足したのと 1 回分の操作にまとめる */
const addedKey = (id: string): string => `add:${id}`

// 足したばかりのカードと枠の大きさ
const NEW_CARD_SIZE = { width: 260, height: 140 }
const NEW_FRAME_SIZE = { width: 480, height: 320 }

// 拡大の範囲（React Flow の既定と同じ）と、マウスのホイールでの拡大の速さ（React Flow のスクロールでの拡大と同じ）
const MIN_ZOOM = 0.5
const MAX_ZOOM = 2
const WHEEL_ZOOM_SPEED = 0.002

// 線を枠につなぐのは、枠の縁からこの幅（画面の px）までの内側か、枠の名前の上で離したときだけ
const FRAME_EDGE_MARGIN = 16

/** 書いている途中の欄（カードの中身、枠の名前、線のラベル）での操作か */
function isTyping(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('textarea, input') !== null
}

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
  // 空いている所からドラッグして、四角で選んでいる途中か
  const boxSelecting = useRef(false)
  // 右クリックのメニューを当てるノード。右クリックしたときに覚え（pending）、メニューが開いたら移す
  const pendingMenuIds = useRef<string[]>([])
  const [menuNodeIds, setMenuNodeIds] = useState<string[]>([])
  // 足したばかりで、まだ書き終えていないカード。空のまま書き終えたら消す
  const justAddedId = useRef<string | null>(null)
  const { screenToFlowPosition, deleteElements, getViewport, setViewport } = useReactFlow<
    BoardFlowNode,
    LineFlowEdge
  >()
  const flowRef = useRef<HTMLDivElement>(null)
  // マウスが盤面の上にあるときの位置（画面の座標）。盤面の外なら null。貼る場所に使う
  const pointer = useRef<XYPosition | null>(null)

  // マウスのホイールは、ポインタの所を中心に拡大・縮小する。トラックパッドの 2 本指は React Flow が画面を動かす
  // （panOnScroll）。ピンチと ⌘＋スクロールは React Flow が拡大・縮小する。
  // React Flow より先に受けるため、キャンバスの外枠で捕まえ、マウスのホイールなら React Flow に渡さない
  useEffect(() => {
    const flow = flowRef.current
    if (flow === null) return
    const onWheel = (event: WheelEvent): void => {
      if (event.ctrlKey || event.metaKey) return
      if (event.target instanceof Element && event.target.closest('.nowheel') !== null) return
      if (!isMouseWheel(event as WheelEvent & { wheelDeltaX?: number; wheelDeltaY?: number })) {
        return
      }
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
  }, [getViewport, setViewport])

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
      if (isTyping(event.target)) return
      clearSelection()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [clearSelection])

  // 線の選び方は、React Flow から届く選ぶ・外すの知らせで覚える。
  // 四角で選んでいる途中は、React Flow が片方の端だけ四角に入った線も選ぶので、選ぶ知らせは受けない
  // （四角で選び終えたときに、両端とも選んだノードにある線を選ぶ）
  const onEdgesChange: OnEdgesChange<LineFlowEdge> = useCallback((changes) => {
    const selections = [...changes].filter(
      (change) => change.type === 'select' && !(boxSelecting.current && change.selected)
    )
    if (selections.length === 0) return
    setSelectedLineIds((current) => {
      const next = new Set(current)
      for (const change of selections) {
        if (change.type !== 'select') continue
        if (change.selected) next.add(change.id)
        else next.delete(change.id)
      }
      return next
    })
  }, [])

  /** 盤面の中で使っている id（ノードと線） */
  const usedIds = (): Set<string> =>
    new Set([...nodes.map((node) => node.id), ...lines.map((line) => line.id)])

  // ファイルに保存し、それを元に戻す編集（取り消し用）を返す。保存できなければ戻すものはない
  const save = useCallback(
    (edits: BoardEdit[]): Promise<BoardEdit[]> => {
      if (path === null || edits.length === 0) return Promise.resolve([])
      return window.braincanvas.editBoard(path, edits).then(
        (undo) => {
          setSaveFailed(false)
          return undo
        },
        () => {
          setSaveFailed(true)
          return []
        }
      )
    },
    [path]
  )
  // 自分の操作として保存し、⌘Z で取り消せるように覚える。key は続きの操作と 1 回分にまとめるための目印
  const saveStep = useCallback(
    (edits: BoardEdit[], key?: string) => {
      if (path === null || edits.length === 0) return
      historyFor(path).record(save(edits), key)
    },
    [path, save]
  )
  const saveGeometry = useCallback(
    (id: string, geometry: ResizeParams) => saveStep([{ type: 'set-geometry', id, ...geometry }]),
    [saveStep]
  )

  // 画面の座標（client）を真ん中にして空のカードを足し、そのまま書き始める。足したカードは一番上に出る。
  // 盤面を開いていなければ保存先がなく、書いたものが消えるので足さない
  const addCard = (clientX: number, clientY: number): void => {
    if (path === null) return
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
    saveStep([{ type: 'add-card', id, text: '', ...card.position, ...NEW_CARD_SIZE }], addedKey(id))
  }

  // 書き終えたら表示に戻し、中身が変わっていれば保存する。足したばかりのカードが空のままなら消す。
  // 足したばかりのカードに書いたのは、足したのと 1 回分の操作にする
  const finishEditing = useCallback(
    (id: string, text: string | null) => {
      setEditingId((current) => (current === id ? null : current))
      const justAdded = justAddedId.current === id
      if (justAdded) justAddedId.current = null
      const history = path === null ? null : historyFor(path)
      if (justAdded && (text ?? '').trim() === '') {
        setNodes((current) => current.filter((node) => node.id !== id))
        // 足したことも取り消しの記録に残さない
        history?.forgetLast(addedKey(id))
        void save([{ type: 'remove-node', id }])
        return
      }
      if (text === null) return
      setNodes((current) =>
        current.map((node) =>
          node.id === id && node.type === 'card' ? { ...node, data: { ...node.data, text } } : node
        )
      )
      const undo = save([{ type: 'set-text', id, text }])
      if (!(justAdded && history?.mergeIntoLast(addedKey(id), undo))) history?.record(undo)
    },
    [path, save, setNodes]
  )
  const cardEditing = useMemo(
    () => ({ editingId, finish: finishEditing }),
    [editingId, finishEditing]
  )

  // 画面の座標（client）を真ん中にして枠を足し、そのまま名前を書き始める。
  // 足した枠は枠の中で一番上（カードより下）に出す。名前を書かずに離れても枠は残す。
  // 盤面を開いていなければ足さない（カードと同じ）
  const addFrame = (clientX: number, clientY: number): void => {
    if (path === null) return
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
    saveStep(
      [{ type: 'add-frame', id, label: '', ...frame.position, ...NEW_FRAME_SIZE }],
      addedKey(id)
    )
  }

  // 枠の名前を書き終えたら表示に戻し、変わっていれば保存する。空白だけなら名前を消す。
  // 足したばかりの枠に付けた名前は、足したのと 1 回分の操作にする
  const finishFrameLabel = useCallback(
    (id: string, label: string | null) => {
      setEditingFrameId((current) => (current === id ? null : current))
      const history = path === null ? null : historyFor(path)
      if (label === null) {
        history?.closeLast(addedKey(id))
        return
      }
      const next = label.trim() === '' ? undefined : label
      setNodes((current) =>
        current.map((node) =>
          node.id === id && node.type === 'frame'
            ? { ...node, data: { ...node.data, label: next } }
            : node
        )
      )
      const undo = save([{ type: 'set-frame-label', id, label }])
      if (!history?.mergeIntoLast(addedKey(id), undo)) history?.record(undo)
    },
    [path, save, setNodes]
  )
  const frameEditing = useMemo(
    () => ({ editingId: editingFrameId, finish: finishFrameLabel }),
    [editingFrameId, finishFrameLabel]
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

  // ドラッグを離したら、動かしたノード（複数のときは全部。枠の中のノードも）の位置を保存する
  const finishDrag = (dragged: BoardFlowNode[]): void => {
    const members = moveFrameMembers(dragged)
    frameDrag.current = null
    saveStep([...dragged, ...members].map(toGeometryEdit))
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
    saveStep([{ type: 'add-line', id, fromNode, toNode }])
  }

  const setLineEnds = useCallback(
    (id: string, fromEnd: LineEnd, toEnd: LineEnd) => {
      setLines((current) =>
        current.map((line) => (line.id === id ? { ...line, fromEnd, toEnd } : line))
      )
      saveStep([{ type: 'set-line-ends', id, fromEnd, toEnd }])
    },
    [saveStep]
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
      saveStep([{ type: 'set-line-label', id, label }])
    },
    [saveStep]
  )
  const lineEditing = useMemo(
    () => ({ editingId: editingLineId, finish: finishLabel }),
    [editingLineId, finishLabel]
  )

  // 何か選んでいるときは、下のバーをその編集にする
  const selectedNodes = nodes.filter((node) => node.selected)
  const selectedLines = lines.filter((line) => selectedLineIds.has(line.id))
  const barSelection: BarSelection | null =
    selectedNodes.length + selectedLines.length === 0
      ? null
      : {
          nodes: selectedNodes.map((node) => ({ id: node.id, color: node.data.color })),
          lines: selectedLines
        }

  // 選んでいるもの全部の色を変える。null なら色を消す
  const setColor = (color: CanvasColor | null): void => {
    const nodeIds = new Set(selectedNodes.map((node) => node.id))
    const lineIds = new Set(selectedLines.map((line) => line.id))
    setNodes((current) =>
      current.map((node) => (nodeIds.has(node.id) ? withColor(node, color ?? undefined) : node))
    )
    setLines((current) =>
      current.map((line) => (lineIds.has(line.id) ? { ...line, color: color ?? undefined } : line))
    )
    saveStep([
      ...[...nodeIds].map((id): BoardEdit => ({ type: 'set-node-color', id, color })),
      ...[...lineIds].map((id): BoardEdit => ({ type: 'set-line-color', id, color }))
    ])
  }

  // 選んでいるもの全部を消す。消すと React Flow から onDelete に届く
  const deleteSelection = (): void => {
    void deleteElements({
      nodes: selectedNodes.map(({ id }) => ({ id })),
      edges: selectedLines.map(({ id }) => ({ id }))
    })
  }

  // 重なりの順で、ノードを一番上・1 つ上・1 つ下・一番下に移す（枠は枠どうし、カードはカードどうしの中で）
  const moveNodes = (ids: string[], to: StackMove): void => {
    const moving = new Set(ids)
    const boxOf = (node: BoardFlowNode): Parameters<typeof boxesOverlap>[0] => ({
      ...node.position,
      width: node.width ?? 0,
      height: node.height ?? 0
    })
    setNodes((current) =>
      moveInStack(
        current,
        (node) => moving.has(node.id),
        to,
        (node) => node.type === 'frame',
        (a, b) => boxesOverlap(boxOf(a), boxOf(b))
      )
    )
    saveStep([{ type: 'move-nodes', ids, to }])
  }

  // コピー（⌘C）：選んでいるカードと枠に、選んだ枠の中にすっかり入っているものを足し、両端とも入っている線と一緒に
  // JSON Canvas の形でクリップボードに書く。コピーしたノードの id を返す。
  // 書いている途中の欄の中や、ノードを選んでいないときは何もせず、文字のコピーに任せる
  const copySelection = (event: ClipboardEvent): string[] | null => {
    if (isTyping(event.target) || selectedNodes.length === 0 || event.clipboardData === null) {
      return null
    }
    const ids = new Set(
      [...selectedNodes, ...nodesInside(selectedNodes, nodes)].map((node) => node.id)
    )
    const copy = pickCopy({ nodes: nodes.map(toBoardNode), edges: lines }, ids)
    event.clipboardData.setData('text/plain', toCopyText(copy))
    event.preventDefault()
    return [...ids]
  }
  const onCopy = useEffectEvent((event: ClipboardEvent) => {
    copySelection(event)
  })
  // 切り取り（⌘X）：コピーしたもの（枠の中のものも）を消す。消したノードにつながる線も消える
  const onCut = useEffectEvent((event: ClipboardEvent) => {
    const ids = copySelection(event)
    if (ids !== null) void deleteElements({ nodes: ids.map((id) => ({ id })) })
  })
  // 貼り付け（⌘V）：全体の真ん中をマウスの位置（盤面の外なら見えている範囲の真ん中）に合わせて貼り、
  // 貼ったものだけを選ぶ。JSON Canvas の形でない文字は貼らない
  const onPaste = useEffectEvent((event: ClipboardEvent) => {
    if (path === null || isTyping(event.target)) return
    const copy = readCopy(event.clipboardData?.getData('text/plain') ?? '')
    const flow = flowRef.current
    if (copy === null || flow === null) return
    event.preventDefault()
    const box = flow.getBoundingClientRect()
    const at = pointer.current ?? { x: box.left + box.width / 2, y: box.top + box.height / 2 }
    const placed = placeCopy(copy, screenToFlowPosition(at), usedIds())
    const pasted = toFlowNodes(placed).map((node) => ({ ...node, selected: true }))
    setNodes((current) => {
      const deselected = current.map((node) =>
        node.selected ? { ...node, selected: false } : node
      )
      const lastFrame = deselected.findLastIndex((node) => node.type === 'frame')
      return [
        ...deselected.slice(0, lastFrame + 1),
        ...pasted.filter((node) => node.type === 'frame'),
        ...deselected.slice(lastFrame + 1),
        ...pasted.filter((node) => node.type === 'card')
      ]
    })
    setLines((current) => [...current, ...placed.edges])
    setSelectedLineIds(new Set(placed.edges.map((line) => line.id)))
    saveStep(pasteEdits(placed))
  })
  useEffect(() => {
    const copy = (event: ClipboardEvent): void => onCopy(event)
    const cut = (event: ClipboardEvent): void => onCut(event)
    const paste = (event: ClipboardEvent): void => onPaste(event)
    document.addEventListener('copy', copy)
    document.addEventListener('cut', cut)
    document.addEventListener('paste', paste)
    return () => {
      document.removeEventListener('copy', copy)
      document.removeEventListener('cut', cut)
      document.removeEventListener('paste', paste)
    }
  }, [])

  // 盤面をファイルから読み直して出し直す（取り消し・やり直しの後）。選んでいたもので残っているものは選んだままにする
  const reload = async (): Promise<void> => {
    if (path === null) return
    const board = parseBoard(await window.braincanvas.readBoard(path))
    setNodes((current) => {
      const selected = new Set(current.filter((node) => node.selected).map((node) => node.id))
      return toFlowNodes(board).map((node) =>
        selected.has(node.id) ? { ...node, selected: true } : node
      )
    })
    setLines(board.edges)
    const lineIds = new Set(board.edges.map((line) => line.id))
    setSelectedLineIds((current) => new Set([...current].filter((id) => lineIds.has(id))))
  }

  // 取り消し・やり直しは 1 つずつ順に行う（続けて押しても順番が入れ替わらないように）
  const travelQueue = useRef<Promise<void>>(Promise.resolve())
  const travel = (direction: 'undo' | 'redo'): void => {
    if (path === null) return
    const history = historyFor(path)
    travelQueue.current = travelQueue.current
      .then(async () => {
        // 何も変えなかった操作（保存できなかったものなど）は飛ばす
        for (;;) {
          const step = direction === 'undo' ? history.takeUndo() : history.takeRedo()
          if (step === undefined) return
          const edits = await step
          if (edits.length === 0) continue
          const back = save(edits)
          if (direction === 'undo') history.pushRedo(back)
          else history.pushUndo(back)
          await back
          await reload()
          return
        }
      })
      .catch(() => setSaveFailed(true))
  }
  // ⌘Z で取り消し、⇧⌘Z でやり直す（Windows・Linux では Ctrl+Z、Ctrl+Shift+Z、Ctrl+Y）。
  // 書いている途中の欄では、文字の取り消し・やり直しに任せる
  const onUndoKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.isComposing || event.altKey || isTyping(event.target)) return
    if (!event.metaKey && !event.ctrlKey) return
    const key = event.key.toLowerCase()
    const direction =
      key === 'z'
        ? event.shiftKey
          ? 'redo'
          : 'undo'
        : key === 'y' && event.ctrlKey
          ? 'redo'
          : null
    if (direction === null) return
    event.preventDefault()
    travel(direction)
  })
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => onUndoKey(event)
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // カードか枠を右クリックしたら、メニューを当てるノードを覚える。選んでいるものを右クリックしたら選んでいるもの全部、
  // 選んでいないものを右クリックしたら、それだけを選んで当てる
  const onNodeContextMenu = (node: BoardFlowNode): void => {
    if (node.selected === true) {
      pendingMenuIds.current = selectedNodes.map((selected) => selected.id)
      return
    }
    setNodes((current) =>
      current.map((other) =>
        other.selected !== (other.id === node.id)
          ? { ...other, selected: other.id === node.id }
          : other
      )
    )
    setSelectedLineIds(new Set())
    pendingMenuIds.current = [node.id]
  }

  // ノードや線が消えたら、ファイルからも消す。枠を消しても中のノードは残す。
  // 消したノードにつながる線は、ノードと一緒に消える
  const onDelete = ({
    nodes: deletedNodes,
    edges: deletedEdges
  }: {
    nodes: BoardFlowNode[]
    edges: LineFlowEdge[]
  }): void => {
    const nodeIds = new Set(deletedNodes.map((node) => node.id))
    const lineIds = new Set(deletedEdges.map((edge) => edge.id))
    const attached = (line: Line): boolean => nodeIds.has(line.fromNode) || nodeIds.has(line.toNode)
    setLines((current) => current.filter((line) => !lineIds.has(line.id) && !attached(line)))
    setSelectedLineIds(new Set())
    saveStep([
      ...[...nodeIds].map((id): BoardEdit => ({ type: 'remove-node', id })),
      ...lines
        .filter((line) => lineIds.has(line.id) && !attached(line))
        .map((line): BoardEdit => ({ type: 'remove-line', id: line.id }))
    ])
  }

  return (
    <SaveGeometryContext value={saveGeometry}>
      <CardEditingContext value={cardEditing}>
        <LineEditingContext value={lineEditing}>
          <FrameEditingContext value={frameEditing}>
            {/* 右クリックのメニュー。カードか枠の上で右クリックしたときだけ開く（線や空いている所では開かない） */}
            <ContextMenu
              onOpenChange={(open, details) => {
                if (!open) return
                const ids = pendingMenuIds.current
                pendingMenuIds.current = []
                if (ids.length === 0) {
                  details.cancel()
                  return
                }
                setMenuNodeIds(ids)
              }}
            >
              <ContextMenuTrigger className="h-full w-full">
                <ReactFlow
                  ref={flowRef}
                  onMouseMove={(event) => {
                    pointer.current = { x: event.clientX, y: event.clientY }
                  }}
                  onMouseLeave={() => {
                    pointer.current = null
                  }}
                  nodes={nodes}
                  edges={edges}
                  onNodesChange={onNodesChange}
                  onEdgesChange={onEdgesChange}
                  // 枠を動かすときは、中にすっかり入っているノードも一緒に動かす
                  onNodeDragStart={(_event, _node, dragged) => startFrameDrag(dragged)}
                  onNodeDrag={(_event, _node, dragged) => moveFrameMembers(dragged)}
                  onNodeDragStop={(_event, _node, dragged) => finishDrag(dragged)}
                  // 四角で選んだあとは、選んだもの全体を囲む四角をつまんで動かす。ノードを動かすときと同じに扱う
                  onSelectionDragStart={(_event, dragged) => startFrameDrag(dragged)}
                  onSelectionDrag={(_event, dragged) => moveFrameMembers(dragged)}
                  onSelectionDragStop={(_event, dragged) => finishDrag(dragged)}
                  // 四角で選び終えたら、両端とも選んだノードにある線を選ぶ
                  onSelectionStart={() => {
                    boxSelecting.current = true
                  }}
                  onSelectionEnd={() => {
                    boxSelecting.current = false
                    const selected = new Set(selectedNodes.map((node) => node.id))
                    setSelectedLineIds(
                      new Set(
                        lines
                          .filter(
                            (line) => selected.has(line.fromNode) && selected.has(line.toNode)
                          )
                          .map((line) => line.id)
                      )
                    )
                  }}
                  onDelete={onDelete}
                  // カードか枠の右クリックで、最前面・最背面のメニューを出す
                  onNodeContextMenu={(_event, node) => onNodeContextMenu(node)}
                  onSelectionContextMenu={(_event, selected) => {
                    pendingMenuIds.current = selected.map((node) => node.id)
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
                  // 選んだものは Delete か Backspace で消す（書いている途中の欄では文字を消すだけ）
                  deleteKeyCode={['Delete', 'Backspace']}
                  // Shift か ⌘ を押しながらクリックすると、選ぶものに足したり外したりする
                  multiSelectionKeyCode={['Meta', 'Shift']}
                  // 空いている所のドラッグは選ぶ四角（すっかり入ったものを選ぶ）。
                  // トラックパッドの 2 本指で画面が動き、マウスのホイール・ピンチ・⌘＋スクロールで拡大縮小する。
                  // Space を押しながらのドラッグと、中・右ボタンのドラッグでも画面が動く
                  selectionOnDrag
                  panOnScroll
                  panOnDrag={[1, 2]}
                  minZoom={MIN_ZOOM}
                  maxZoom={MAX_ZOOM}
                  fitView
                  forceColorMode="light"
                >
                  <Background />
                  <Controls showInteractive={false} />
                  {/* 盤面を開いていない間（読み込み中、読めなかったときも）は、足す・直すバーを出さない */}
                  {path !== null && (
                    <BottomBar
                      onAddCard={addCard}
                      onAddFrame={addFrame}
                      selection={barSelection}
                      onSetLineEnds={setLineEnds}
                      onSetColor={setColor}
                      onDelete={deleteSelection}
                    />
                  )}
                </ReactFlow>
              </ContextMenuTrigger>
              <ContextMenuContent>
                <ContextMenuItem onClick={() => moveNodes(menuNodeIds, 'front')}>
                  <BringToFront />
                  最前面へ
                </ContextMenuItem>
                <ContextMenuItem onClick={() => moveNodes(menuNodeIds, 'forward')}>
                  <LayerArrowUp />1 つ前面へ
                </ContextMenuItem>
                <ContextMenuItem onClick={() => moveNodes(menuNodeIds, 'backward')}>
                  <LayerArrowDown />1 つ背面へ
                </ContextMenuItem>
                <ContextMenuItem onClick={() => moveNodes(menuNodeIds, 'back')}>
                  <SendToBack />
                  最背面へ
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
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
