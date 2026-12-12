import { useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { boxesOverlap, moveInStack, type BoardEdit, type StackMove } from '../../board/board-edit'
import { isFrameNode, type BoardFlowNode } from './board-flow'

interface NodeOrderMenu {
  /** カードか枠を右クリックしたとき。選んでいるものなら選んでいるもの全部、選んでいないものならそれだけを選んで当てる */
  onNodeContextMenu: (node: BoardFlowNode) => void
  /** 選んだもの全体を囲む四角を右クリックしたとき */
  onSelectionContextMenu: (selected: BoardFlowNode[]) => void
  /** メニューを開くとき。当てるノードがなければ開かない（線や空いている所の右クリック） */
  onOpenChange: (open: boolean, details: { cancel: () => void }) => void
  /** メニューを当てたノードを、重なりの順で移す */
  moveTo: (to: StackMove) => void
  /** メニューを当てたノードの id（開いたときに決まる） */
  menuNodeIds: string[]
}

/** カードと枠の右クリックのメニュー（最前面へ・1 つ前面へ・1 つ背面へ・最背面へ）。
 * 右クリックしたときに当てるノードを覚え（pending）、メニューが開いたら移す */
export function useNodeOrderMenu(
  selectedNodes: BoardFlowNode[],
  selectOnly: (nodeIds: Iterable<string>) => void,
  setNodes: Dispatch<SetStateAction<BoardFlowNode[]>>,
  saveStep: (edits: BoardEdit[]) => void
): NodeOrderMenu {
  const pendingIds = useRef<string[]>([])
  const [menuNodeIds, setMenuNodeIds] = useState<string[]>([])

  const onNodeContextMenu = (node: BoardFlowNode): void => {
    if (node.selected === true) {
      pendingIds.current = selectedNodes.map((selected) => selected.id)
      return
    }
    selectOnly([node.id])
    pendingIds.current = [node.id]
  }

  const onSelectionContextMenu = (selected: BoardFlowNode[]): void => {
    pendingIds.current = selected.map((node) => node.id)
  }

  const onOpenChange = (open: boolean, details: { cancel: () => void }): void => {
    if (!open) return
    const ids = pendingIds.current
    pendingIds.current = []
    if (ids.length === 0) {
      details.cancel()
      return
    }
    setMenuNodeIds(ids)
  }

  // 重なりの順で、ノードを一番上・1 つ上・1 つ下・一番下に移す（枠は枠どうし、カードはカードどうしの中で）
  const moveTo = (to: StackMove): void => {
    const ids = menuNodeIds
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
        isFrameNode,
        (a, b) => boxesOverlap(boxOf(a), boxOf(b))
      )
    )
    saveStep([{ type: 'move-nodes', ids, to }])
  }

  return { onNodeContextMenu, onSelectionContextMenu, onOpenChange, moveTo, menuNodeIds }
}
