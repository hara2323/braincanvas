import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  type Dispatch,
  type SetStateAction
} from 'react'
import { useReactFlow } from '@xyflow/react'
import type { BoardEdit, Geometry } from '../../board/board-edit'
import type { Line } from '../../board/board-model'
import { placeNodes } from '../../board/card-placement'
import { DIAGRAM_PENDING_CLASS } from '../board-elements/MermaidDiagram'
import { toBoardNode, toPlacedNode, type BoardFlowNode, type Box } from './board-flow'

// 中身から決めるカードの高さの下限と上限（上限を超える分は切れて見える。縁をつまんで広げられる）
const MIN_HEIGHT = 60
const MAX_HEIGHT = 400
// 測った高さが変わらなくなってから置くまで待つ時間。中に描いている途中の Mermaid の図があれば、描き終えるまで待つ。
// 高さが変わり続けても、図を描き終えなくても、最初に待ち始めてから MAX_WAIT_MS で置く
const SETTLE_MS = 300
const MAX_WAIT_MS = 5000

interface CardPlacementOptions {
  nodes: BoardFlowNode[]
  setNodes: Dispatch<SetStateAction<BoardFlowNode[]>>
  lines: Line[]
  /** 置いた位置と大きさをファイルに書く（自分の操作ではないので、⌘Z の記録には入れない） */
  save: (edits: BoardEdit[]) => Promise<BoardEdit[]>
  /** 置いたものを光らせる（盤面を開いたときに置いたものは光らせない） */
  glow: (ids: ReadonlySet<string>) => void
  /** 今見えている範囲（盤面の座標） */
  visibleArea: () => Geometry | undefined
}

/** 位置か大きさの書いていないノードか（Claude が座標を書かずに足したもの） */
const isMissing = (node: BoardFlowNode): boolean => node.data.missing !== undefined
/** ids のノードの中に、描いている途中の図があるか */
function hasPendingDiagram(ids: readonly string[]): boolean {
  return ids.some(
    (id) =>
      document.querySelector(
        `.react-flow__node[data-id="${CSS.escape(id)}"] .${DIAGRAM_PENDING_CLASS}`
      ) !== null
  )
}

/** 中身の高さを測って大きさを決めるカードか */
const needsHeight = (node: BoardFlowNode): boolean =>
  node.type === 'card' && node.data.missing?.size === true

/** 位置か大きさの書いていないカード・枠を置き、ファイルに書き戻す。
 * 大きさのないカードは中身の高さを測ってから（MIN_HEIGHT〜MAX_HEIGHT）、位置のないものは placeNodes の決まりで置く。
 * 盤面を開いたときに置くものがあれば、見えている範囲を使わずに置き、置いた後に全体が見えるように合わせ直す。
 * 返すのは、まだ位置が決まっていない（見えない）ノードの id。そのノードにつながる線は出さない */
export function useCardPlacement({
  nodes,
  setNodes,
  lines,
  save,
  glow,
  visibleArea
}: CardPlacementOptions): ReadonlySet<string> {
  const { fitView } = useReactFlow()
  const pending = useMemo(() => nodes.filter(isMissing), [nodes])
  const unplaced = useMemo(
    () => new Set(pending.filter((node) => node.data.missing?.position).map((node) => node.id)),
    [pending]
  )
  // 盤面を開いたときに置くものがあったか（最初に置くときだけ使う）
  const opening = useRef(pending.length > 0)
  // 置くのを待ち始めた時刻
  const waitingSince = useRef<number | undefined>(undefined)
  // 盤面を開いたときに置いたら、置いたノードを画面に出した後に、全体が見えるように合わせ直す
  const fitAfterPlacing = useRef(false)
  useEffect(() => {
    if (!fitAfterPlacing.current) return
    fitAfterPlacing.current = false
    void fitView()
  }, [nodes, fitView])

  const place = useEffectEvent(() => {
    if (pending.length === 0) return
    waitingSince.current = undefined
    const sizeOf = (node: BoardFlowNode): { width: number; height: number } =>
      needsHeight(node)
        ? {
            width: node.width ?? 0,
            height: clamp(Math.round(node.measured?.height ?? 0), MIN_HEIGHT, MAX_HEIGHT)
          }
        : { width: node.width ?? 0, height: node.height ?? 0 }
    // 置いてあるもの（大きさだけを決めるものは、決めた大きさで）
    const placed = nodes
      .filter((node) => !unplaced.has(node.id))
      .map((node) => {
        const { x, y, width, height } = toBoardNode(node)
        return isMissing(node)
          ? { id: node.id, x, y, ...sizeOf(node) }
          : { id: node.id, x, y, width, height }
      })
    const toPlace = pending
      .filter((node) => unplaced.has(node.id))
      .map((node) => ({ id: node.id, ...sizeOf(node) }))
    const first = opening.current
    opening.current = false
    const positions = placeNodes({
      placed,
      toPlace,
      lines,
      view: first ? undefined : visibleArea()
    })
    const boxes = new Map<string, Box>(
      pending.map((node) => [
        node.id,
        { ...(positions.get(node.id) ?? node.position), ...sizeOf(node) }
      ])
    )
    setNodes((current) =>
      current.map((node) => {
        const box = boxes.get(node.id)
        return box === undefined ? node : toPlacedNode(node, box)
      })
    )
    void save([...boxes].map(([id, box]): BoardEdit => ({ type: 'set-geometry', id, ...box })))
    if (first) fitAfterPlacing.current = true
    else glow(new Set(boxes.keys()))
  })

  // 置くものの中に、描いている途中の図があるか
  const drawing = useEffectEvent(() => hasPendingDiagram(pending.map((node) => node.id)))

  // 高さを測るカードがすべて測れたら、高さが変わらなくなるのを待って置く（変わるたびに待ち直す）
  const ready = pending.every((node) => !needsHeight(node) || node.measured?.height !== undefined)
  const heights = pending.map((node) => `${node.id}:${node.measured?.height ?? '-'}`).join('|')
  useEffect(() => {
    // 置くものがなくなったら（外で消されたなど）待つのをやめる
    if (heights === '') {
      waitingSince.current = undefined
      return
    }
    if (!ready) return
    const since = (waitingSince.current ??= Date.now())
    let timer: number | undefined
    // 図を描いている途中なら、描き終えるまで（長くても MAX_WAIT_MS まで）待ち直す
    const tryPlace = (): void => {
      const left = since + MAX_WAIT_MS - Date.now()
      if (left > 0 && drawing()) {
        timer = window.setTimeout(tryPlace, Math.min(SETTLE_MS, left))
        return
      }
      place()
    }
    timer = window.setTimeout(
      tryPlace,
      Math.max(0, Math.min(SETTLE_MS, since + MAX_WAIT_MS - Date.now()))
    )
    return () => window.clearTimeout(timer)
  }, [heights, ready])

  return unplaced
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}
