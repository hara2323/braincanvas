import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { OnEdgesChange } from '@xyflow/react'
import type { Line } from '../../board/board-model'
import type { LineFlowEdge } from '../board-elements/LineEdge'
import { withSelection, type BoardFlowNode } from './board-flow'
import { isTyping } from './typing-target'

interface BoardSelection {
  selectedNodes: BoardFlowNode[]
  selectedLines: Line[]
  selectedLineIds: ReadonlySet<string>
  /** nodeIds のノードと lineIds の線だけを選ぶ。下のバーはその編集になり、何も選ばなければ「足す」に戻る */
  selectOnly: (nodeIds?: Iterable<string>, lineIds?: Iterable<string>) => void
  /** 線の選択だけを外す */
  clearLineSelection: () => void
  /** 選んでいる線のうち、existing にあるものだけを選んだままにする（盤面を読み直したとき） */
  keepLinesSelected: (existing: ReadonlySet<string>) => void
  /** React Flow から届く線の変化（選ぶ・外す） */
  onEdgesChange: OnEdgesChange<LineFlowEdge>
  /** 空いている所からドラッグして、四角で選び始めたとき・選び終えたとき */
  onSelectionStart: () => void
  onSelectionEnd: () => void
}

/** 選んでいるもの。ノードは React Flow のノードの selected で持ち、線はここで id を持つ。
 * Esc で選んだものを全部外す（書いている途中の欄の Esc は、その欄が受ける）。
 * active が false の画面（2 画面のうち使っていない方）は Esc を受けない */
export function useBoardSelection(
  nodes: BoardFlowNode[],
  setNodes: Dispatch<SetStateAction<BoardFlowNode[]>>,
  lines: Line[],
  active: boolean
): BoardSelection {
  const [selectedLineIds, setSelectedLineIds] = useState<ReadonlySet<string>>(() => new Set())
  // 空いている所からドラッグして、四角で選んでいる途中か
  const boxSelecting = useRef(false)
  const selectedNodes = nodes.filter((node) => node.selected)
  const selectedLines = lines.filter((line) => selectedLineIds.has(line.id))

  const selectOnly = useCallback(
    (nodeIds: Iterable<string> = [], lineIds: Iterable<string> = []) => {
      const ids = new Set(nodeIds)
      setNodes((current) => withSelection(current, ids))
      setSelectedLineIds(new Set(lineIds))
    },
    [setNodes]
  )

  useEffect(() => {
    if (!active) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.isComposing) return
      if (isTyping(event.target)) return
      selectOnly()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, selectOnly])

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

  const onSelectionStart = (): void => {
    boxSelecting.current = true
  }
  // 四角で選び終えたら、両端とも選んだノードにある線を選ぶ
  const onSelectionEnd = (): void => {
    boxSelecting.current = false
    const selected = new Set(selectedNodes.map((node) => node.id))
    setSelectedLineIds(
      new Set(
        lines
          .filter((line) => selected.has(line.fromNode) && selected.has(line.toNode))
          .map((line) => line.id)
      )
    )
  }

  const clearLineSelection = (): void => setSelectedLineIds(new Set())
  const keepLinesSelected = (existing: ReadonlySet<string>): void =>
    setSelectedLineIds((current) => new Set([...current].filter((id) => existing.has(id))))

  return {
    selectedNodes,
    selectedLines,
    selectedLineIds,
    selectOnly,
    clearLineSelection,
    keepLinesSelected,
    onEdgesChange,
    onSelectionStart,
    onSelectionEnd
  }
}
