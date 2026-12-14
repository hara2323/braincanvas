import { useEffect, useEffectEvent, useRef, type RefObject } from 'react'
import { useReactFlow, type XYPosition } from '@xyflow/react'
import type { BoardEdit } from '../../board/board-edit'
import { pasteEdits, pickCopy, placeCopy, readCopy, toCopyText } from '../../board/board-copy'
import type { Line } from '../../board/board-model'
import type { LineFlowEdge } from '../board-elements/LineEdge'
import { nodesInside, toBoardNode, toFlowNodes, type BoardFlowNode } from './board-flow'
import { isTyping } from './typing-target'

interface BoardClipboardOptions {
  /** 使っている画面か。使っていない画面はコピー・切り取り・貼り付けを受けない */
  active: boolean
  /** 盤面を開いているか。開いていなければ保存先がないので貼らない */
  canPaste: boolean
  nodes: BoardFlowNode[]
  lines: Line[]
  selectedNodes: BoardFlowNode[]
  /** キャンバスの外枠。マウスが盤面の外にあるとき、見えている範囲の真ん中に貼るのに使う */
  flowRef: RefObject<HTMLDivElement | null>
  /** 盤面の中で使っている id（ノードと線）。貼るものに重ならない id を付けるのに使う */
  usedIds: () => Set<string>
  /** 貼ったものを画面に出して、それだけを選び、保存する。at（貼った真ん中。盤面の座標）が値のある枠の中なら、
   * その位置の順で並びに入れる */
  addElements: (
    addedNodes: BoardFlowNode[],
    addedLines: Line[],
    edits: BoardEdit[],
    key: string | undefined,
    at: XYPosition
  ) => unknown
}

interface PointerTracking {
  /** キャンバスの onMouseMove・onMouseLeave に渡す。貼る場所（マウスの位置）を覚える */
  onMouseMove: (event: React.MouseEvent) => void
  onMouseLeave: () => void
}

/** ⌘C・⌘X・⌘V。OS のクリップボードに JSON Canvas の形（nodes と edges）の文字で書き、読む。
 * 書いている途中の欄の中では、文字のコピー・切り取り・貼り付けに任せる */
export function useBoardClipboard({
  active,
  canPaste,
  nodes,
  lines,
  selectedNodes,
  flowRef,
  usedIds,
  addElements
}: BoardClipboardOptions): PointerTracking {
  const { screenToFlowPosition, deleteElements } = useReactFlow<BoardFlowNode, LineFlowEdge>()
  // マウスが盤面の上にあるときの位置（画面の座標）。盤面の外なら null。貼る場所に使う
  const pointer = useRef<XYPosition | null>(null)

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
    if (!canPaste || isTyping(event.target)) return
    const copy = readCopy(event.clipboardData?.getData('text/plain') ?? '')
    const flow = flowRef.current
    if (copy === null || flow === null) return
    event.preventDefault()
    const box = flow.getBoundingClientRect()
    const at = pointer.current ?? { x: box.left + box.width / 2, y: box.top + box.height / 2 }
    const center = screenToFlowPosition(at)
    const placed = placeCopy(copy, center, usedIds())
    addElements(toFlowNodes(placed), placed.edges, pasteEdits(placed), undefined, center)
  })
  useEffect(() => {
    if (!active) return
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
  }, [active])

  return {
    onMouseMove: (event) => {
      pointer.current = { x: event.clientX, y: event.clientY }
    },
    onMouseLeave: () => {
      pointer.current = null
    }
  }
}
