import { useContext, useEffect, useRef } from 'react'
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  Position,
  type Edge,
  type EdgeProps
} from '@xyflow/react'
import { LineEditingContext } from './line-editing'

export type LineFlowEdge = Edge<
  {
    /** 枠と、その中のノードをつなぐ線で、枠の側の端。この線は枠の外を回って、外から枠に刺さる */
    frameEnd?: 'source' | 'target'
  },
  'line'
>

interface Point {
  x: number
  y: number
}

// 辺から外へ向かう向き
const OUTWARD: Record<Position, Point> = {
  [Position.Left]: { x: -1, y: 0 },
  [Position.Right]: { x: 1, y: 0 },
  [Position.Top]: { x: 0, y: -1 },
  [Position.Bottom]: { x: 0, y: 1 }
}
// 枠の外へ回り込む深さと、縁に刺さる所を出た所からずらす幅（どちらも盤面の座標）
const LOOP_DEPTH = 40
const LOOP_SHIFT = 24

/** 中のノードの口（inner）から枠の縁を越えて外へ出て、回り込み、少しずれた所で外から縁（edge の通る線）に刺さる曲線の 4 点 */
function loopThroughFrameEdge(inner: Point, edge: Point, side: Position): Point[] {
  const out = OUTWARD[side]
  const alongY = side === Position.Left || side === Position.Right
  // 縁を越える所と、縁に刺さる所
  const crossing = alongY ? { x: edge.x, y: inner.y } : { x: inner.x, y: edge.y }
  const landing = alongY
    ? { x: edge.x, y: inner.y + LOOP_SHIFT }
    : { x: inner.x + LOOP_SHIFT, y: edge.y }
  const beyond = (point: Point): Point => ({
    x: point.x + out.x * LOOP_DEPTH,
    y: point.y + out.y * LOOP_DEPTH
  })
  return [inner, beyond(crossing), beyond(landing), landing]
}

/** 4 点の 3 次ベジェ曲線の path と、その真ん中（ラベルを置く所） */
function cubicPath([p0, p1, p2, p3]: Point[]): [string, number, number] {
  const path = `M${p0.x},${p0.y} C${p1.x},${p1.y} ${p2.x},${p2.y} ${p3.x},${p3.y}`
  return [path, (p0.x + 3 * p1.x + 3 * p2.x + p3.x) / 8, (p0.y + 3 * p1.y + 3 * p2.y + p3.y) / 8]
}

// 選んでいる線の下に敷く帯の色（大きさを変える枠と同じ青）
const SELECTED_COLOR = '#3367d9'
// 外から変わった線の下に敷く帯の印
const LINE_GLOW_CLASS = 'line-glow'

interface LabelEditorProps {
  label: string
  /** 書き終えた（外をクリックか、Enter か Esc）。そのときのラベルを渡す */
  onFinish: (label: string) => void
}

// 線のラベルを書く欄。Enter で終える（Shift+Enter は改行）。日本語の変換中の Enter と Esc は変換に使う
function LabelEditor({ label, onFinish }: LabelEditorProps): React.JSX.Element {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const area = ref.current
    if (area === null) return
    area.focus()
    area.select()
  }, [])
  return (
    <textarea
      ref={ref}
      rows={1}
      defaultValue={label}
      aria-label="線のラベル"
      className="field-sizing-content min-w-16 resize-none bg-transparent text-center outline-none"
      onBlur={(event) => onFinish(event.currentTarget.value)}
      onKeyDown={(event) => {
        // 欄は React の木の上では線の中にある。線のキー操作（Esc で選ぶのを外すなど）に渡さない
        event.stopPropagation()
        if (event.nativeEvent.isComposing) return
        if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Escape') {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }}
    />
  )
}

// 盤面の線。カードの間を曲線でつなぎ、ラベルを線の真ん中に出す。
// 選んでいる間は線の下に青い帯を敷く。ダブルクリックでラベルを書く
function LineEdge({
  id,
  data,
  label,
  selected,
  style,
  markerStart,
  markerEnd,
  sourceX,
  sourceY,
  sourcePosition,
  targetX,
  targetY,
  targetPosition
}: EdgeProps<LineFlowEdge>): React.JSX.Element {
  const editing = useContext(LineEditingContext)
  const source = { x: sourceX, y: sourceY }
  const target = { x: targetX, y: targetY }
  // 枠とその中のノードの線は、枠の外を回って外から枠に刺さる。ほかの線は、口の辺から外へ出る曲線にする
  const frameEnd = data?.frameEnd
  const [path, labelX, labelY] =
    frameEnd === 'target'
      ? cubicPath(loopThroughFrameEdge(source, target, targetPosition))
      : frameEnd === 'source'
        ? cubicPath(loopThroughFrameEdge(target, source, sourcePosition).reverse())
        : getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition })
  const text = typeof label === 'string' ? label : ''
  const isEditing = editing.editingId === id
  return (
    <>
      {selected && (
        <path
          d={path}
          fill="none"
          stroke={SELECTED_COLOR}
          strokeOpacity={0.25}
          strokeWidth={8}
          strokeLinecap="round"
        />
      )}
      {/* 外から変わったときだけ見える琥珀色の帯。見せ方は main.css（線に is-changed が付いている間） */}
      <path
        d={path}
        className={LINE_GLOW_CLASS}
        fill="none"
        strokeWidth={8}
        strokeLinecap="round"
      />
      <BaseEdge path={path} style={style} markerStart={markerStart} markerEnd={markerEnd} />
      {(isEditing || text !== '') && (
        <EdgeLabelRenderer>
          {/* 書いていない間は押しても下の線に届くようにし、線のクリックやダブルクリックとして扱う */}
          <div
            className={`nodrag nopan absolute rounded bg-background px-1.5 py-0.5 text-xs whitespace-pre text-foreground ${isEditing ? 'pointer-events-auto ring-1 ring-ring' : 'pointer-events-none'}`}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            {isEditing ? (
              <LabelEditor
                label={text}
                onFinish={(next) => editing.finish(id, next === text ? null : next)}
              />
            ) : (
              text
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
}

export default LineEdge
