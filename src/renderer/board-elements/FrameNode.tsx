import { useContext, useEffect, useRef } from 'react'
import { isFlowLayout, type FrameLayout, type MissingGeometry } from '../../board/board-model'
import { NodeResizer, type Node, type NodeProps } from '@xyflow/react'
import SideHandles from './SideHandles'
import { toCssColor, toTint } from './canvas-color'
import { FrameEditingContext } from './frame-editing'
import { SaveGeometryContext } from './geometry-save'

/** 枠。color は盤面の色（プリセットか "#RRGGBB"）。missing と frame はカードと同じ
 * （枠の中に枠を入れるのはまだ扱わないので、枠の frame はアプリが消すだけ） */
export type FrameFlowNode = Node<
  {
    label?: string
    color?: string
    missing?: MissingGeometry
    frame?: string
    // 並べ方（今は出さずに持つだけ。コピーで写すため）
    layout?: FrameLayout
  },
  'frame'
>

const DEFAULT_COLOR = '#a1a1aa' // 色のない枠は灰色

// 名前の欄と表示に付ける印。ダブルクリックが名前の上か、枠の中かを見分けるのに使う
export const FRAME_LABEL_CLASS = 'frame-label'
export const FRAME_BODY_CLASS = 'frame-body'

interface NameEditorProps {
  label: string
  /** 書き終えた（外をクリックか、Enter か Esc）。そのときの名前を渡す */
  onFinish: (label: string) => void
}

// 枠の名前を書く欄。名前は 1 行だけ。日本語の変換中の Enter と Esc は変換に使う
function NameEditor({ label, onFinish }: NameEditorProps): React.JSX.Element {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const input = ref.current
    if (input === null) return
    input.focus()
    input.select()
  }, [])
  return (
    <input
      ref={ref}
      defaultValue={label}
      aria-label="枠の名前"
      className="nodrag nopan field-sizing-content min-w-24 rounded bg-background px-1 text-foreground ring-1 ring-ring outline-none"
      onBlur={(event) => onFinish(event.currentTarget.value)}
      onKeyDown={(event) => {
        // キャンバスのキー操作（Esc で選ぶのを外すなど）に渡さない
        event.stopPropagation()
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Enter' || event.key === 'Escape') {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }}
    />
  )
}

// キャンバスの上の枠。名前は枠の左上の外に出す。名前のない枠は、選んでいる間だけ「名前なし」を薄く出す。
// 名前の上をダブルクリックすると名前を書く。選んでいる間は、縁をつまんで大きさを変えられる
// （並べる値のある枠は、大きさが中身で決まるので、つまむ所を出さない）
function FrameNode({ id, data, selected }: NodeProps<FrameFlowNode>): React.JSX.Element {
  const geometry = useContext(SaveGeometryContext)
  const editing = useContext(FrameEditingContext)
  const color = toCssColor(data.color) ?? DEFAULT_COLOR
  const label = data.label ?? ''
  const isEditing = editing.editingId === id
  return (
    <>
      <NodeResizer
        isVisible={selected && !isFlowLayout(data.layout)}
        minWidth={160}
        minHeight={100}
        onResizeStart={geometry.start}
        onResizeEnd={(_event, params) => geometry.save(id, params)}
      />
      <div
        className={`${FRAME_BODY_CLASS} relative h-full w-full rounded-xl border-2`}
        style={{ borderColor: color, backgroundColor: toTint(color, 6) }}
      />
      {(isEditing || label !== '' || selected) && (
        <div
          className={`${FRAME_LABEL_CLASS} absolute bottom-full left-0 mb-1 text-sm font-semibold whitespace-pre ${label === '' && !isEditing ? 'text-muted-foreground/60 italic' : 'text-muted-foreground'}`}
        >
          {isEditing ? (
            <NameEditor
              label={label}
              onFinish={(next) => editing.finish(id, next === label ? null : next)}
            />
          ) : label === '' ? (
            '名前なし'
          ) : (
            label
          )}
        </div>
      )}
      <SideHandles />
    </>
  )
}

export default FrameNode
