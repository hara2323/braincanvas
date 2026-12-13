import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Background,
  ConnectionMode,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
  type ResizeParams,
  type Viewport,
  type XYPosition
} from '@xyflow/react'
import '@xyflow/react/style.css'
import {
  BringToFront,
  Grid2x2Check,
  Grid2x2X,
  LayerArrowDown,
  LayerArrowUp,
  SendToBack
} from 'lucide-react'
import { alignNodes, type AlignMode } from '../../board/align-nodes'
import { changedIds } from '../../board/board-diff'
import { createId, insertInStack, type BoardEdit, type Geometry } from '../../board/board-edit'
import { parseBoard } from '../../board/board-file'
import {
  isFlowLayout,
  type Board,
  type CanvasColor,
  type FrameLayout,
  type Line,
  type LineEnd
} from '../../board/board-model'
import {
  followAdd,
  followAutoLayout,
  followDrop,
  followFrameResize,
  followRemove,
  followResize,
  framesFreedByMove,
  freeLayoutEdits,
  geometryEdits,
  withFollowedGeometry,
  type GeometryChanges
} from '../../board/follow-layout'
import BottomBar, { type BarSelection } from './BottomBar'
import CardNode, { type CardFlowNode } from '../board-elements/CardNode'
import FrameNode, {
  FRAME_BODY_CLASS,
  FRAME_LABEL_CLASS,
  type FrameFlowNode
} from '../board-elements/FrameNode'
import LineEdge, { type LineFlowEdge } from '../board-elements/LineEdge'
import { recordExternalChange } from './board-history'
import {
  FRAME_Z_INDEX,
  NEW_CARD_SIZE,
  NEW_FRAME_SIZE,
  isFrameNode,
  toAlignNode,
  toBoardNode,
  toFlowEdges,
  toFlowNodes,
  toGeometryEdit,
  toLayoutBoard,
  withBox,
  withGlow,
  type BoardFlowNode,
  type Box
} from './board-flow'
import { CardEditingContext } from '../board-elements/card-editing'
import { FrameEditingContext } from '../board-elements/frame-editing'
import { SaveGeometryContext } from '../board-elements/geometry-save'
import { LineEditingContext } from '../board-elements/line-editing'
import { useBoardClipboard } from './use-board-clipboard'
import { useBoardSaving } from './use-board-saving'
import { useBoardSelection } from './use-board-selection'
import { useCardPlacement } from './use-card-placement'
import { useChangeGlow } from './use-change-glow'
import { useFrameDrag } from './use-frame-drag'
import { useNodeOrderMenu } from './use-node-order-menu'
import { useExternalChanges } from './use-external-changes'
import { useUndoRedo } from './use-undo-redo'
import { MAX_ZOOM, MIN_ZOOM, useWheelZoom } from './use-wheel-zoom'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger
} from '../ui/ContextMenu'

const nodeTypes = { card: CardNode, frame: FrameNode }
const edgeTypes = { line: LineEdge }

/** 足したばかりのカードや枠の操作の目印。続けて書いた中身や名前を、足したのと 1 回分の操作にまとめる */
const addedKey = (id: string): string => `add:${id}`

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
  /** 盤面ごとの、離れたときの画面の位置と拡大（タブを替えて戻ったときに出す）。
   * 離れるときに書き込む。覚えていない盤面は、全体が見えるように合わせる */
  viewports?: Map<string, Viewport>
  /** 使っている画面か。窓全体で受けるキー（⌘Z・Esc・Delete）とコピー・貼り付けは、使っている画面だけが受ける */
  active?: boolean
}

/** ノードの色を変えたもの。color が undefined なら色を消す */
function withColor(node: BoardFlowNode, color: CanvasColor | undefined): BoardFlowNode {
  return node.type === 'card'
    ? { ...node, data: { ...node.data, color } }
    : { ...node, data: { ...node.data, color } }
}

/** ids の枠の並べ方の値を layout にしたもの（ほかのノードはそのまま） */
function withFrameLayout(
  nodes: BoardFlowNode[],
  ids: readonly string[],
  layout: FrameLayout
): BoardFlowNode[] {
  if (ids.length === 0) return nodes
  const frames = new Set(ids)
  return nodes.map((node) =>
    node.type === 'frame' && frames.has(node.id)
      ? { ...node, data: { ...node.data, layout } }
      : node
  )
}

/** キャンバスの左上に出す知らせ。info は困りごとではない知らせ（赤くしない） */
function Notice({
  children,
  info = false
}: {
  children: React.ReactNode
  info?: boolean
}): React.JSX.Element {
  return (
    <p
      className={`rounded-md bg-background px-2 py-1 text-xs shadow-sm ${info ? 'text-foreground' : 'text-destructive'}`}
    >
      {children}
    </p>
  )
}

interface LoadedBoard {
  path: string
  nodes: BoardFlowNode[]
  lines: Line[]
}

// 盤面のキャンバス。選んだ盤面を読んで、編集できるように並べる
function BoardCanvas({ boardPath, viewports, active = true }: BoardCanvasProps): React.JSX.Element {
  // 読み終えた盤面。パスと一緒に持ち、切り替えの途中で前の盤面が混ざらないようにする
  const [loaded, setLoaded] = useState<LoadedBoard | null>(null)
  const [failedPath, setFailedPath] = useState<string | null>(null)

  useEffect(() => {
    if (boardPath === null) return
    let cancelled = false
    window.braincanvas
      .readBoard(boardPath)
      .then(({ text, undo }) => {
        // タブが裏にあった間などに外から書き換えられていたら、それも ⌘Z の 1 回分として覚える
        recordExternalChange(boardPath, undo)
        if (cancelled) return
        const board = parseBoard(text)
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
      {/* 盤面ごとに作り直し、全体が見えるように合わせる（離れたときの位置を覚えていればそれを出す） */}
      <ReactFlowProvider key={current?.path ?? 'none'}>
        <BoardView
          path={current?.path ?? null}
          initialNodes={current?.nodes ?? []}
          initialLines={current?.lines ?? []}
          viewports={viewports}
          active={active}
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
  viewports?: Map<string, Viewport>
  active: boolean
}

// 盤面 1 つ分のキャンバス。足す、書く、つなぐ、動かす、大きさを変えるたびに、すぐファイルに保存する
function BoardView({
  path,
  initialNodes,
  initialLines,
  viewports,
  active
}: BoardViewProps): React.JSX.Element {
  const [nodes, setNodes, onNodesChange] = useNodesState<BoardFlowNode>(initialNodes)
  const [lines, setLines] = useState<Line[]>(initialLines)
  const {
    selectedNodes,
    selectedLines,
    selectedLineIds,
    selectOnly,
    clearLineSelection,
    keepLinesSelected,
    onEdgesChange,
    onSelectionStart,
    onSelectionEnd
  } = useBoardSelection(nodes, setNodes, lines, active)
  // 外から変わったカード・枠・線は、しばらく光らせる
  const { glowing, glow } = useChangeGlow()
  const shownNodes = useMemo(() => withGlow(nodes, glowing), [nodes, glowing])
  // 書いている途中のカード、ラベルを書いている途中の線、名前を書いている途中の枠
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingLineId, setEditingLineId] = useState<string | null>(null)
  const [editingFrameId, setEditingFrameId] = useState<string | null>(null)
  // 足したばかりで、まだ書き終えていないカード。空のまま書き終えたら消す
  const justAddedId = useRef<string | null>(null)
  // 値のある枠に足して並べ直したカードの、並べ直しで動いたノードの足す前の位置と大きさ。
  // 空のまま書き終えて消すときに、並べ直した分も戻す
  const addedRestore = useRef(new Map<string, GeometryChanges>())
  const { screenToFlowPosition, deleteElements, getNodes, getViewport } = useReactFlow<
    BoardFlowNode,
    LineFlowEdge
  >()
  // 離れるとき（タブを替える・閉じる）の画面の位置と拡大を覚える。戻ったときはそれを出す。
  // 覚えた位置は開いたときに 1 回だけ読む（開発用の StrictMode は作った直後に片付けをまねるので、
  // そのとき覚えた位置で、開いたときの全体表示を止めないように）
  const [savedViewport] = useState(() => (path === null ? undefined : viewports?.get(path)))
  useEffect(() => {
    if (path === null || viewports === undefined) return
    return () => {
      viewports.set(path, getViewport())
    }
  }, [path, viewports, getViewport])
  const flowRef = useRef<HTMLDivElement>(null)
  useWheelZoom(flowRef)

  /** 盤面の中で使っている id（ノードと線） */
  const usedIds = (): Set<string> =>
    new Set([...nodes.map((node) => node.id), ...lines.map((line) => line.id)])

  // ファイルへの保存と、⌘Z で取り消すための記録
  const { saveFailed, markSaveFailed, save, saveEdits, saveStep, history } = useBoardSaving(path)

  /** 今見えている範囲（盤面の座標） */
  const visibleArea = (): Geometry | undefined => {
    const rect = flowRef.current?.getBoundingClientRect()
    if (rect === undefined) return undefined
    const topLeft = screenToFlowPosition({ x: rect.left, y: rect.top })
    const bottomRight = screenToFlowPosition({ x: rect.right, y: rect.bottom })
    return {
      x: topLeft.x,
      y: topLeft.y,
      width: bottomRight.x - topLeft.x,
      height: bottomRight.y - topLeft.y
    }
  }
  // 位置か大きさの書いていないカード・枠（Claude が座標を書かずに足したもの）を置き、ファイルに書き戻す
  const unplaced = useCardPlacement({ nodes, setNodes, lines, save, glow, visibleArea })
  // 線は、ノードの今の位置から引き直す。位置の決まっていない（見えない）ノードにつながる線は出さない
  const edges = useMemo(() => {
    const shownLines =
      unplaced.size === 0
        ? lines
        : lines.filter((line) => !unplaced.has(line.fromNode) && !unplaced.has(line.toNode))
    return withGlow(toFlowEdges(shownLines, nodes, selectedLineIds), glowing)
  }, [lines, nodes, selectedLineIds, glowing, unplaced])
  // 盤面の中身を画面に出し直す。選んでいたもので残っているものは選んだままにする
  const showBoard = (board: Board): void => {
    setNodes((current) => {
      const selected = new Set(current.filter((node) => node.selected).map((node) => node.id))
      return toFlowNodes(board).map((node) =>
        selected.has(node.id) ? { ...node, selected: true } : node
      )
    })
    setLines(board.edges)
    keepLinesSelected(new Set(board.edges.map((line) => line.id)))
  }
  // 盤面をファイルから読み直して出し直す（取り消し・やり直しの後）。その間に外から書き換えられていたら覚える
  const reload = async (): Promise<void> => {
    if (path === null) return
    const { text, undo } = await window.braincanvas.readBoard(path)
    recordExternalChange(path, undo)
    showBoard(parseBoard(text))
  }

  // ⌘Z で取り消し、⇧⌘Z でやり直す（自分の操作と、外からの書き換え）。戻したらファイルを読み直して出し直す。
  // 戻す操作の後に変わった所は戻さず、しばらく知らせる
  const { keptLater } = useUndoRedo({
    active,
    history,
    saveEdits,
    reload,
    onFail: markSaveFailed
  })

  // 外から来た盤面を出し、今の画面から足されたものと変わったものを光らせる。
  // ノードは React Flow が持つ今の値（直前に動かした位置も入る）を、盤面の形に戻して比べる
  const showExternalBoard = (board: Board): void => {
    glow(changedIds({ nodes: getNodes().map(toBoardNode), edges: lines }, board))
    showBoard(board)
  }

  // 外から（Claude などが）書き換えたら、すぐ画面に出す。ドラッグや大きさの変更の途中なら、終えてから出す
  const { unreadable, startInteraction, endInteraction } = useExternalChanges(
    path,
    showExternalBoard
  )

  // 並べ方の値に従って並べ直すときに渡す、今の盤面（React Flow が持つ今の位置と大きさ）
  const layoutBoard = useCallback((): Board => toLayoutBoard(getNodes()), [getNodes])
  // 並べ直した結果を画面に出す。reset は、並べ直しの結果にはないが、元の位置と大きさに戻すノード
  const showChanges = useCallback(
    (changes: GeometryChanges, reset?: ReadonlyMap<string, Box>) => {
      setNodes((current) =>
        current.map((node) => {
          const box = changes.get(node.id) ?? reset?.get(node.id)
          return box === undefined ? node : withBox(node, box)
        })
      )
    },
    [setNodes]
  )

  // 大きさを変え始めたときの盤面（並べ方の値に従って並べ直すのに使う）
  const resizeBefore = useRef<Board | null>(null)
  // ノードの大きさを変え終えたら、位置と大きさを保存する。値のある枠の中のものなら、
  // 新しい大きさで値どおりに並べ直してから保存する。値のある枠そのものの幅を変えたら、
  // 幅に合う列の数（1 列なら縦 1 列。縦 1 列を広げたら列ごとに積む、横 1 行を狭めたら格子）にして並べ直す
  // （大きさは中身で決まる）。どれも ⌘Z 1 回で戻る
  const geometryEditing = useMemo(
    () => ({
      start: () => {
        startInteraction()
        resizeBefore.current = layoutBoard()
      },
      save: (id: string, geometry: ResizeParams) => {
        const before = resizeBefore.current
        resizeBefore.current = null
        const frame = before === null ? null : followFrameResize(before, id, geometry)
        const changes =
          frame?.changes ?? (before === null ? null : followResize(before, id, geometry))
        if (before === null || changes === null) {
          saveStep([{ type: 'set-geometry', id, ...geometry }])
        } else {
          const layout = frame?.layout
          if (layout !== undefined) setNodes((current) => withFrameLayout(current, [id], layout))
          // 大きさが変わらなかったときは、つまんで動いた位置と大きさも元に戻す
          const was = before.nodes.find((node) => node.id === id)
          showChanges(changes, was === undefined ? undefined : new Map([[id, was]]))
          saveStep([
            ...(layout === undefined ? [] : [{ type: 'set-frame-layout' as const, id, layout }]),
            ...geometryEdits(changes)
          ])
        }
        endInteraction()
      }
    }),
    [saveStep, startInteraction, endInteraction, layoutBoard, showChanges, setNodes]
  )

  // 足したノードと線を画面に出して、足したものだけを選び、自分の操作として保存する。
  // ノードは重なりの順の決まりどおりに入れる（枠は最後の枠のすぐ後、カードは末尾）。
  // at（足した所。盤面の座標）が値のある枠の中なら、その位置の順で並びに入れて値どおりに並べ直す（⌘Z 1 回で戻る）。
  // 並べ直したら、並べ直しで動いた今あるノードの、足す前の位置と大きさを返す
  const addElements = (
    addedNodes: BoardFlowNode[],
    addedLines: Line[],
    edits: BoardEdit[],
    key?: string,
    at?: XYPosition
  ): GeometryChanges | null => {
    const before = layoutBoard()
    const changes =
      at === undefined || addedNodes.length === 0
        ? null
        : followAdd(before, addedNodes.map(toBoardNode), at)
    const shownNodes =
      changes === null
        ? addedNodes
        : addedNodes.map((node) => {
            const box = changes.get(node.id)
            return box === undefined ? node : withBox(node, box)
          })
    if (changes !== null) showChanges(changes)
    setNodes((current) => insertInStack(current, shownNodes, isFrameNode))
    setLines((current) => [...current, ...addedLines])
    selectOnly(
      addedNodes.map((node) => node.id),
      addedLines.map((line) => line.id)
    )
    saveStep(changes === null ? edits : withFollowedGeometry(edits, changes), key)
    return changes === null
      ? null
      : new Map(before.nodes.filter((node) => changes.has(node.id)).map((node) => [node.id, node]))
  }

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
      data: { text: '' }
    }
    const restore = addElements(
      [card],
      [],
      [{ type: 'add-card', id, text: '', ...card.position, ...NEW_CARD_SIZE }],
      addedKey(id),
      center
    )
    if (restore !== null) addedRestore.current.set(id, restore)
    setEditingId(id)
    justAddedId.current = id
  }

  // 書き終えたら表示に戻し、中身が変わっていれば保存する。足したばかりのカードが空のままなら消す。
  // 足したばかりのカードに書いたのは、足したのと 1 回分の操作にする
  const finishEditing = useCallback(
    (id: string, text: string | null) => {
      setEditingId((current) => (current === id ? null : current))
      const justAdded = justAddedId.current === id
      if (justAdded) justAddedId.current = null
      const restore = addedRestore.current.get(id)
      addedRestore.current.delete(id)
      if (justAdded && (text ?? '').trim() === '') {
        // 消す前の盤面（足したカードも入っている）
        const before = layoutBoard()
        setNodes((current) => current.filter((node) => node.id !== id))
        // 足したことも取り消しの記録に残さない
        const undo = history?.forgetLast(addedKey(id))
        if (restore !== undefined && undo !== undefined) {
          // 値のある枠に足して並べ直していたら、足したときの取り消しを当て、並べ直した分も足す前に戻す
          showChanges(restore)
          void undo.then((edits) => save(edits))
          return
        }
        // 書いている間に外からの変更が記録に積まれ、足したことを取り消せないときなど：今、値のある枠に入っていれば、
        // 消したときと同じく詰める（足す前の位置に戻すと、外からの変更で動いたものまで戻すため。
        // 足したときは値のない枠でも、書いている間に Claude が値を付けて並べ直していることがある）
        const changes = followRemove(before, [id])
        if (changes !== null) showChanges(changes)
        void save([
          { type: 'remove-node', id },
          ...(changes === null ? [] : geometryEdits(changes))
        ])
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
    [history, layoutBoard, save, setNodes, showChanges]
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
      data: {}
    }
    addElements(
      [frame],
      [],
      [{ type: 'add-frame', id, label: '', ...frame.position, ...NEW_FRAME_SIZE }],
      addedKey(id),
      center
    )
    setEditingFrameId(id)
  }

  // 枠の名前を書き終えたら表示に戻し、変わっていれば保存する。空白だけなら名前を消す。
  // 足したばかりの枠に付けた名前は、足したのと 1 回分の操作にする
  const finishFrameLabel = useCallback(
    (id: string, label: string | null) => {
      setEditingFrameId((current) => (current === id ? null : current))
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
    [history, save, setNodes]
  )
  const frameEditing = useMemo(
    () => ({ editingId: editingFrameId, finish: finishFrameLabel }),
    [editingFrameId, finishFrameLabel]
  )

  // ドラッグを始めたときの盤面と、離したときのポインタの位置（盤面の座標）。並べ方の値に従って並べ直すのに使う
  const dragBefore = useRef<Board | null>(null)
  const dropPoint = useRef<XYPosition | null>(null)
  // ドラッグを離したら、動かしたノード（複数のときは全部。枠の中のノードも）の位置を保存する。
  // 値のある枠に入れたか、値のある枠から抜いたときは、値どおりに並べ直してから保存する（⌘Z 1 回で戻る）
  const onDragged = (moved: BoardFlowNode[]): void => {
    const before = dragBefore.current
    const point = dropPoint.current
    dragBefore.current = null
    dropPoint.current = null
    const changes =
      before === null || point === null
        ? null
        : followDrop(before, new Map(moved.map((node) => [node.id, node.position])), point)
    if (before === null || changes === null) {
      saveStep(moved.map(toGeometryEdit))
      return
    }
    // 動かしたもので並べ直しの結果にないもの（同じ順の所に落としたもの）は、動かす前の位置に戻す
    const beforeBoxes = new Map(before.nodes.map((node) => [node.id, node]))
    const reset = new Map(
      moved.flatMap((node) => {
        const box = beforeBoxes.get(node.id)
        return box === undefined ? [] : [[node.id, box] as const]
      })
    )
    showChanges(changes, reset)
    saveStep(geometryEdits(changes))
  }
  // 枠を動かすときは、中にすっかり入っているノードも一緒に動かす
  const frameDrag = useFrameDrag(nodes, setNodes, onDragged)
  // ドラッグ（ノードでも、選んだもの全体の四角でも）。外からの変更は、離して保存を頼んだ後に出す
  const drag = {
    start: (dragged: BoardFlowNode[]) => {
      startInteraction()
      dragBefore.current = layoutBoard()
      frameDrag.start(dragged)
    },
    move: frameDrag.move,
    finish: (dragged: BoardFlowNode[], pointer: { clientX: number; clientY: number }) => {
      dropPoint.current = screenToFlowPosition({ x: pointer.clientX, y: pointer.clientY })
      frameDrag.finish(dragged)
      endInteraction()
    }
  }

  // 線を足す。足した線を選び、下のバーで矢印をすぐ変えられるようにする
  const addLine = (fromNode: string, toNode: string): void => {
    const id = createId(usedIds())
    addElements(
      [],
      [{ id, fromNode, fromEnd: 'none', toNode, toEnd: 'arrow' }],
      [{ type: 'add-line', id, fromNode, toNode }]
    )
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

  // 選んでいるカード・枠を揃え、自分の操作として保存する。動いた枠の中のものも一緒に動かす。
  // 値のある枠の中のものが動いたら、その枠を自由な置き方の値に切り替える（揃えた位置は値どおりの並びでは表せないため。
  // 並べ直すと揃えたのが戻ってしまう）。⌘Z 1 回で戻る
  const alignSelection = (mode: AlignMode): void => {
    const selectedIds = new Set(selectedNodes.map((node) => node.id))
    const others = nodes.filter((node) => !selectedIds.has(node.id))
    const moved = alignNodes(selectedNodes.map(toAlignNode), others.map(toAlignNode), mode)
    if (moved.size === 0) return
    const freed = framesFreedByMove(toLayoutBoard(nodes), new Set(moved.keys()))
    const withMoved = (node: BoardFlowNode): BoardFlowNode => {
      const position = moved.get(node.id)
      return position === undefined ? node : { ...node, position }
    }
    setNodes((current) => withFrameLayout(current.map(withMoved), freed, { flow: 'free' }))
    saveStep([
      ...freeLayoutEdits(freed),
      ...nodes.filter((node) => moved.has(node.id)).map((node) => toGeometryEdit(withMoved(node)))
    ])
  }

  // 選んでいるもの全部を消す。消すと React Flow から onDelete に届く
  const deleteSelection = (): void => {
    void deleteElements({
      nodes: selectedNodes.map(({ id }) => ({ id })),
      edges: selectedLines.map(({ id }) => ({ id }))
    })
  }

  // カードと枠の右クリックのメニュー（重なりの順）
  const orderMenu = useNodeOrderMenu(selectedNodes, selectOnly, setNodes, saveStep)

  // 右クリックした枠 1 つ（カードや、いくつも選んでいるときは undefined）。並べ方の付け外しのメニューに使う
  const menuFrame =
    orderMenu.menuNodeIds.length === 1
      ? nodes.find((node) => node.id === orderMenu.menuNodeIds[0] && node.type === 'frame')
      : undefined
  const menuFrameFlows = menuFrame?.type === 'frame' && isFlowLayout(menuFrame.data.layout)

  // 右クリックの「自動で並べるのをやめる」：枠を自由な置き方の値にする（今あるものは動かさない）。⌘Z 1 回で戻る
  const stopAutoLayout = (id: string): void => {
    setNodes((current) => withFrameLayout(current, [id], { flow: 'free' }))
    saveStep(freeLayoutEdits([id]))
  }

  // 右クリックの「自動で並べる」：枠に並べる値を付けて並べ直す（向きは中身の並びと幅から決める）。⌘Z 1 回で戻る
  const startAutoLayout = (id: string): void => {
    const auto = followAutoLayout(layoutBoard(), id)
    if (auto === null) return
    setNodes((current) => withFrameLayout(current, [id], auto.layout))
    showChanges(auto.changes)
    saveStep([
      { type: 'set-frame-layout', id, layout: auto.layout },
      ...geometryEdits(auto.changes)
    ])
  }

  // ⌘C・⌘X・⌘V。貼る場所に使うため、マウスの位置を覚える
  const pointerTracking = useBoardClipboard({
    active,
    canPaste: path !== null,
    nodes,
    lines,
    selectedNodes,
    flowRef,
    usedIds,
    addElements
  })

  // ノードや線が消えたら、ファイルからも消す。枠を消しても中のノードは残す。
  // 消したノードにつながる線は、ノードと一緒に消える。
  // 値のある枠の中のものを消したら、その枠を詰めて値どおりに並べ直す（⌘Z 1 回で戻る）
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
    // 消す前の盤面（React Flow がもう消したノードを外していても、消したノードを足して組む）
    const shown = getNodes()
    const shownIds = new Set(shown.map((node) => node.id))
    const before = toLayoutBoard([
      ...shown,
      ...deletedNodes.filter((node) => !shownIds.has(node.id))
    ])
    const changes = nodeIds.size === 0 ? null : followRemove(before, [...nodeIds])
    if (changes !== null) showChanges(changes)
    setLines((current) => current.filter((line) => !lineIds.has(line.id) && !attached(line)))
    clearLineSelection()
    saveStep([
      ...[...nodeIds].map((id): BoardEdit => ({ type: 'remove-node', id })),
      ...lines
        .filter((line) => lineIds.has(line.id) && !attached(line))
        .map((line): BoardEdit => ({ type: 'remove-line', id: line.id })),
      ...(changes === null ? [] : geometryEdits(changes))
    ])
  }

  return (
    <SaveGeometryContext value={geometryEditing}>
      <CardEditingContext value={cardEditing}>
        <LineEditingContext value={lineEditing}>
          <FrameEditingContext value={frameEditing}>
            {/* 右クリックのメニュー。カードか枠の上で右クリックしたときだけ開く（線や空いている所では開かない） */}
            <ContextMenu onOpenChange={orderMenu.onOpenChange}>
              <ContextMenuTrigger className="h-full w-full">
                <ReactFlow
                  ref={flowRef}
                  onMouseMove={pointerTracking.onMouseMove}
                  onMouseLeave={pointerTracking.onMouseLeave}
                  nodes={shownNodes}
                  edges={edges}
                  onNodesChange={onNodesChange}
                  onEdgesChange={onEdgesChange}
                  // 枠を動かすときは、中にすっかり入っているノードも一緒に動かす
                  onNodeDragStart={(_event, _node, dragged) => drag.start(dragged)}
                  onNodeDrag={(_event, _node, dragged) => drag.move(dragged)}
                  onNodeDragStop={(event, _node, dragged) =>
                    drag.finish(
                      dragged,
                      event instanceof MouseEvent ? event : event.changedTouches[0]
                    )
                  }
                  // 四角で選んだあとは、選んだもの全体を囲む四角をつまんで動かす。ノードを動かすときと同じに扱う
                  onSelectionDragStart={(_event, dragged) => drag.start(dragged)}
                  onSelectionDrag={(_event, dragged) => drag.move(dragged)}
                  onSelectionDragStop={(event, dragged) => drag.finish(dragged, event)}
                  // 四角で選び終えたら、両端とも選んだノードにある線を選ぶ
                  onSelectionStart={onSelectionStart}
                  onSelectionEnd={onSelectionEnd}
                  onDelete={onDelete}
                  // カードか枠の右クリックで、最前面・最背面のメニューを出す
                  onNodeContextMenu={(_event, node) => orderMenu.onNodeContextMenu(node)}
                  onSelectionContextMenu={(_event, selected) =>
                    orderMenu.onSelectionContextMenu(selected)
                  }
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
                  // 選んだものは Delete か Backspace で消す（書いている途中の欄では文字を消すだけ）。
                  // 使っていない画面では受けない
                  deleteKeyCode={active ? ['Delete', 'Backspace'] : null}
                  // Shift か ⌘ を押しながらクリックすると、選ぶものに足したり外したりする
                  multiSelectionKeyCode={['Meta', 'Shift']}
                  // 空いている所のドラッグは選ぶ四角（すっかり入ったものを選ぶ）。
                  // トラックパッドの 2 本指で画面が動き、マウスのホイール・ピンチ・⌘＋スクロールで拡大縮小する
                  // （Linux ではスクロールはいつも画面を動かし、ピンチと Ctrl＋スクロールで拡大縮小する）。
                  // Space を押しながらのドラッグと、中・右ボタンのドラッグでも画面が動く
                  selectionOnDrag
                  panOnScroll
                  panOnDrag={[1, 2]}
                  minZoom={MIN_ZOOM}
                  maxZoom={MAX_ZOOM}
                  fitView={savedViewport === undefined}
                  defaultViewport={savedViewport}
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
                      onAlign={alignSelection}
                      onSetColor={setColor}
                      onDelete={deleteSelection}
                    />
                  )}
                </ReactFlow>
              </ContextMenuTrigger>
              <ContextMenuContent>
                <ContextMenuItem onClick={() => orderMenu.moveTo('front')}>
                  <BringToFront />
                  最前面へ
                </ContextMenuItem>
                <ContextMenuItem onClick={() => orderMenu.moveTo('forward')}>
                  <LayerArrowUp />1 つ前面へ
                </ContextMenuItem>
                <ContextMenuItem onClick={() => orderMenu.moveTo('backward')}>
                  <LayerArrowDown />1 つ背面へ
                </ContextMenuItem>
                <ContextMenuItem onClick={() => orderMenu.moveTo('back')}>
                  <SendToBack />
                  最背面へ
                </ContextMenuItem>
                {menuFrame !== undefined && <ContextMenuSeparator />}
                {menuFrame !== undefined &&
                  (menuFrameFlows ? (
                    <ContextMenuItem onClick={() => stopAutoLayout(menuFrame.id)}>
                      <Grid2x2X />
                      自動で並べるのをやめる
                    </ContextMenuItem>
                  ) : (
                    <ContextMenuItem onClick={() => startAutoLayout(menuFrame.id)}>
                      <Grid2x2Check />
                      自動で並べる
                    </ContextMenuItem>
                  ))}
              </ContextMenuContent>
            </ContextMenu>
          </FrameEditingContext>
        </LineEditingContext>
      </CardEditingContext>
      {(saveFailed || unreadable || keptLater) && (
        <div className="absolute top-3 left-3 flex flex-col items-start gap-1">
          {saveFailed && <Notice>保存できませんでした</Notice>}
          {unreadable && <Notice>外からの変更を読めませんでした</Notice>}
          {keptLater && <Notice info>後から変わった所は戻しませんでした</Notice>}
        </div>
      )}
    </SaveGeometryContext>
  )
}

export default BoardCanvas
