import { Panel } from '@xyflow/react'
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  Ban,
  Minus,
  MoveHorizontal,
  MoveRight,
  SquareDashed,
  StickyNote,
  Trash2
} from 'lucide-react'
import { canAlign, type AlignMode } from '../../board/align-nodes'
import type { CanvasColor, Line, LineEnd } from '../../board/board-model'
import { PRESET_COLORS } from '../board-elements/canvas-color'
import { Button } from '../ui/Button'

/** 下のバーで直す、選んでいるもの（カード・枠と線）。どちらかに 1 つ以上ある */
export interface BarSelection {
  nodes: { id: string; color: CanvasColor | undefined }[]
  lines: Line[]
}

interface BottomBarProps {
  /** 画面の座標（client）を渡すと、そこを真ん中にカードを足す */
  onAddCard: (clientX: number, clientY: number) => void
  /** 画面の座標（client）を渡すと、そこを真ん中に枠を足す */
  onAddFrame: (clientX: number, clientY: number) => void
  /** 選んでいるもの。あればバーがその編集に替わる */
  selection: BarSelection | null
  onSetLineEnds: (id: string, fromEnd: LineEnd, toEnd: LineEnd) => void
  /** 選んでいるカード・枠を揃える */
  onAlign: (mode: AlignMode) => void
  /** 選んでいるもの全部の色を変える。null なら色を消す */
  onSetColor: (color: CanvasColor | null) => void
  /** 選んでいるもの全部を消す */
  onDelete: () => void
}

// 揃えるボタン。並びは左・左右の真ん中・右、上・上下の真ん中・下、横・縦の等間隔
const ALIGN_CHOICES = [
  { mode: 'left', label: '左揃え', Icon: AlignStartVertical },
  { mode: 'center-x', label: '左右の真ん中に揃える', Icon: AlignCenterVertical },
  { mode: 'right', label: '右揃え', Icon: AlignEndVertical },
  { mode: 'top', label: '上揃え', Icon: AlignStartHorizontal },
  { mode: 'center-y', label: '上下の真ん中に揃える', Icon: AlignCenterHorizontal },
  { mode: 'bottom', label: '下揃え', Icon: AlignEndHorizontal },
  { mode: 'distribute-x', label: '横に等間隔', Icon: AlignHorizontalSpaceAround },
  { mode: 'distribute-y', label: '縦に等間隔', Icon: AlignVerticalSpaceAround }
] as const satisfies readonly { mode: AlignMode; label: string; Icon: unknown }[]

type ArrowChoice = 'none' | 'one' | 'both'

const ARROW_CHOICES = [
  { value: 'none', label: 'なし', Icon: Minus },
  { value: 'one', label: '片側', Icon: MoveRight },
  { value: 'both', label: '両側', Icon: MoveHorizontal }
] as const

// 選んだ矢印の形を、線の両端の形にする。片側は、線を引いた向き（始まりから終わり）に矢印を付ける
const ARROW_ENDS: Record<ArrowChoice, [LineEnd, LineEnd]> = {
  none: ['none', 'none'],
  one: ['none', 'arrow'],
  both: ['arrow', 'arrow']
}

function arrowChoiceOf(line: Line): ArrowChoice {
  if (line.fromEnd === 'arrow' && line.toEnd === 'arrow') return 'both'
  if (line.fromEnd === 'none' && line.toEnd === 'none') return 'none'
  return 'one'
}

/** バーの中の、今見えているキャンバスの真ん中（画面の座標） */
function viewCenter(element: Element): { x: number; y: number } | undefined {
  const view = element.closest('.react-flow')?.getBoundingClientRect()
  return view === undefined
    ? undefined
    : { x: view.x + view.width / 2, y: view.y + view.height / 2 }
}

interface ColorChoicesProps {
  color: CanvasColor | undefined | 'mixed'
  onChoose: (color: CanvasColor | null) => void
}

/** 選んでいるもの全部が同じ色ならその色（色なしは undefined）。違う色が混ざっていれば 'mixed' */
function commonColor({ nodes, lines }: BarSelection): CanvasColor | undefined | 'mixed' {
  const colors = new Set([...nodes.map((node) => node.color), ...lines.map((line) => line.color)])
  return colors.size === 1 ? [...colors][0] : 'mixed'
}

// 色の丸。なしと、JSON Canvas のプリセット 6 色。今の色の丸に輪を付ける（違う色が混ざっていれば付けない）
function ColorChoices({ color, onChoose }: ColorChoicesProps): React.JSX.Element {
  const swatch =
    'flex size-6 items-center justify-center rounded-full ring-offset-2 ring-offset-background transition-shadow hover:ring-2 hover:ring-border aria-pressed:ring-2 aria-pressed:ring-zinc-500'
  return (
    <div className="flex items-center gap-1.5 px-1.5">
      <button
        type="button"
        title="なし"
        aria-label="色なし"
        aria-pressed={color === undefined}
        className={swatch}
        onClick={() => {
          if (color !== undefined) onChoose(null)
        }}
      >
        <Ban className="size-5 text-muted-foreground" />
      </button>
      {PRESET_COLORS.map(({ value, name, css }) => (
        <button
          key={value}
          type="button"
          title={name}
          aria-label={`色：${name}`}
          aria-pressed={color === value}
          className={swatch}
          onClick={() => {
            if (color !== value) onChoose(value)
          }}
        >
          <span className="size-5 rounded-full" style={{ backgroundColor: css }} />
        </button>
      ))}
    </div>
  )
}

// キャンバスの下の中央に浮かぶバー。何も選んでいないときは「足す」ボタン、
// 何か選んでいるときは色と「消す」、線を 1 本だけ選んでいるときはその前に矢印も並べる。
// カード・枠を 2 つ以上選んでいるときは、色の前に揃えるボタン（3 つ以上なら等間隔も）を並べる
function BottomBar({
  onAddCard,
  onAddFrame,
  selection,
  onSetLineEnds,
  onAlign,
  onSetColor,
  onDelete
}: BottomBarProps): React.JSX.Element {
  const singleLine =
    selection !== null && selection.nodes.length === 0 && selection.lines.length === 1
      ? selection.lines[0]
      : null
  const alignChoices =
    selection === null
      ? []
      : ALIGN_CHOICES.filter(({ mode }) => canAlign(mode, selection.nodes.length))
  return (
    <Panel position="bottom-center">
      <div className="flex items-center gap-1 rounded-xl border bg-background p-1 shadow-md">
        {selection === null ? (
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={(event) => {
                const center = viewCenter(event.currentTarget)
                if (center !== undefined) onAddCard(center.x, center.y)
              }}
            >
              <StickyNote />
              カード
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={(event) => {
                const center = viewCenter(event.currentTarget)
                if (center !== undefined) onAddFrame(center.x, center.y)
              }}
            >
              <SquareDashed />枠
            </Button>
          </>
        ) : (
          <>
            {singleLine !== null && (
              <>
                <span className="px-2 text-xs text-muted-foreground">矢印</span>
                {ARROW_CHOICES.map(({ value, label, Icon }) => {
                  const active = arrowChoiceOf(singleLine) === value
                  return (
                    <Button
                      key={value}
                      variant={active ? 'secondary' : 'ghost'}
                      size="sm"
                      aria-pressed={active}
                      onClick={() => {
                        // 片側のまま押したときは、向きを変えない
                        if (!active) onSetLineEnds(singleLine.id, ...ARROW_ENDS[value])
                      }}
                    >
                      <Icon />
                      {label}
                    </Button>
                  )
                })}
                <div className="mx-1 h-5 w-px bg-border" />
              </>
            )}
            {alignChoices.length > 0 && (
              <>
                <span className="px-2 text-xs text-muted-foreground">揃える</span>
                {alignChoices.map(({ mode, label, Icon }) => (
                  <Button
                    key={mode}
                    variant="ghost"
                    size="icon-sm"
                    title={label}
                    aria-label={label}
                    onClick={() => onAlign(mode)}
                  >
                    <Icon />
                  </Button>
                ))}
                <div className="mx-1 h-5 w-px bg-border" />
              </>
            )}
            <span className="px-2 text-xs text-muted-foreground">色</span>
            <ColorChoices color={commonColor(selection)} onChoose={onSetColor} />
            <div className="mx-1 h-5 w-px bg-border" />
            <Button variant="ghost" size="sm" onClick={onDelete}>
              <Trash2 />
              消す
            </Button>
          </>
        )}
      </div>
    </Panel>
  )
}

export default BottomBar
