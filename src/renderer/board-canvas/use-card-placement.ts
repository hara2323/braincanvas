import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  type Dispatch,
  type SetStateAction
} from 'react'
import { useReactFlow } from '@xyflow/react'
import { boxContains, type BoardEdit, type Geometry } from '../../board/board-edit'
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
/** アプリが置くか、項目を消して書き戻すノードか（位置か大きさがないか、`"frame"` が書いてある） */
const needsPlacing = (node: BoardFlowNode): boolean =>
  isMissing(node) || node.data.frame !== undefined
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

/** 位置か大きさの書いていないカード・枠と、`"frame"` の書いてあるカードを置き、ファイルに書き戻す。
 * 大きさのないカードは中身の高さを測ってから（MIN_HEIGHT〜MAX_HEIGHT）、位置のないものは placeNodes の決まりで置く。
 * `"frame"` が今ある枠を指すカードは、その枠の中に置く（位置のあるカードも、枠にすっかり入っていなければ移す）。
 * 大きさのない枠は、中に入れるカードがあればそれに合わせた大きさにする。`"frame"` は書き戻すときに消す
 * （ない id や枠でないものを指していても、枠に書いてあっても消す）。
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
  const pending = useMemo(() => nodes.filter(needsPlacing), [nodes])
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
    // 今の四角（大きさだけを決めるものは、決めた大きさで）
    const boxOf = (node: BoardFlowNode): Box => {
      const { x, y, width, height } = toBoardNode(node)
      return isMissing(node) ? { x, y, ...sizeOf(node) } : { x, y, width, height }
    }
    // 入れる枠：カードの "frame" が今ある枠を指していれば、その枠の id
    const frames = new Map(
      nodes.filter((node) => node.type === 'frame').map((node) => [node.id, node])
    )
    const frameOf = (node: BoardFlowNode): string | undefined =>
      node.type === 'card' && node.data.frame !== undefined && frames.has(node.data.frame)
        ? node.data.frame
        : undefined
    // 位置を決めるもの：位置のないものと、入れる枠にすっかり入っていないカード（枠の中へ移す）
    const moves = (node: BoardFlowNode): boolean => {
      if (unplaced.has(node.id)) return true
      const frameId = frameOf(node)
      if (frameId === undefined) return false
      return unplaced.has(frameId) || !boxContains(boxOf(frames.get(frameId)!), boxOf(node))
    }
    const moving = pending.filter(moves)
    const movingIds = new Set(moving.map((node) => node.id))
    const placed = nodes
      .filter((node) => !movingIds.has(node.id))
      .map((node) => ({ id: node.id, ...boxOf(node) }))
    const toPlace = moving.map((node) => {
      const frame = frameOf(node)
      return { id: node.id, ...sizeOf(node), ...(frame === undefined ? {} : { frame }) }
    })
    const fitFrames = new Set(
      pending
        .filter((node) => node.type === 'frame' && node.data.missing?.size === true)
        .map((node) => node.id)
    )
    const first = opening.current
    opening.current = false
    const decided = placeNodes({
      placed,
      toPlace,
      fitFrames,
      lines,
      view: first ? undefined : visibleArea()
    })
    // 書き戻すもの：置くものすべて（位置を変えないものも、大きさと "frame" の項目のため）と、
    // 大きさを中身に合わせたり広げたりした枠
    const boxes = new Map<string, Box>(pending.map((node) => [node.id, boxOf(node)]))
    for (const [id, box] of decided) boxes.set(id, box)
    // 光らせるもの：位置か大きさを決めたか変えたもの（"frame" を消すだけのものは光らせない）
    const byId = new Map(nodes.map((node) => [node.id, node]))
    const changed = [...boxes]
      .filter(([id, box]) => {
        const node = byId.get(id)
        return node === undefined || isMissing(node) || !sameBox(boxOf(node), box)
      })
      .map(([id]) => id)
    setNodes((current) =>
      current.map((node) => {
        const box = boxes.get(node.id)
        return box === undefined ? node : toPlacedNode(node, box)
      })
    )
    void save([...boxes].map(([id, box]): BoardEdit => ({ type: 'place-node', id, ...box })))
    if (first) fitAfterPlacing.current = true
    else glow(new Set(changed))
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

/** 2 つの四角の位置と大きさが同じか（整数に丸めて比べる。ファイルには丸めて書くため） */
function sameBox(a: Box, b: Box): boolean {
  return (
    Math.round(a.x) === Math.round(b.x) &&
    Math.round(a.y) === Math.round(b.y) &&
    Math.round(a.width) === Math.round(b.width) &&
    Math.round(a.height) === Math.round(b.height)
  )
}
