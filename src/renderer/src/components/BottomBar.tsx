import { Panel } from '@xyflow/react'
import { Ban, Minus, MoveHorizontal, MoveRight, SquareDashed, StickyNote } from 'lucide-react'
import type { CanvasColor, Line, LineEnd } from '../../../board/board-model'
import { PRESET_COLORS } from './canvas-color'
import { Button } from './ui/Button'

/** 下のバーで直す、選んでいるもの。カードか枠を 1 つ、または線を 1 本 */
export type BarTarget =
  { kind: 'node'; id: string; color: CanvasColor | undefined } | { kind: 'line'; line: Line }

interface BottomBarProps {
  /** 画面の座標（client）を渡すと、そこを真ん中にカードを足す */
  onAddCard: (clientX: number, clientY: number) => void
  /** 画面の座標（client）を渡すと、そこを真ん中に枠を足す */
  onAddFrame: (clientX: number, clientY: number) => void
  /** 選んでいるもの。あればバーがその編集に替わる */
  target: BarTarget | null
  onSetLineEnds: (id: string, fromEnd: LineEnd, toEnd: LineEnd) => void
  /** 色を変える。null なら色を消す */
  onSetColor: (target: BarTarget, color: CanvasColor | null) => void
}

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
  color: CanvasColor | undefined
  onChoose: (color: CanvasColor | null) => void
}

// 色の丸。なしと、JSON Canvas のプリセット 6 色。今の色の丸に輪を付ける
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
// カードか枠を 1 つ選んでいるときは色、線を 1 本選んでいるときは矢印と色を並べる
function BottomBar({
  onAddCard,
  onAddFrame,
  target,
  onSetLineEnds,
  onSetColor
}: BottomBarProps): React.JSX.Element {
  return (
    <Panel position="bottom-center">
      <div className="flex items-center gap-1 rounded-xl border bg-background p-1 shadow-md">
        {target === null ? (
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
            {target.kind === 'line' && (
              <>
                <span className="px-2 text-xs text-muted-foreground">矢印</span>
                {ARROW_CHOICES.map(({ value, label, Icon }) => {
                  const active = arrowChoiceOf(target.line) === value
                  return (
                    <Button
                      key={value}
                      variant={active ? 'secondary' : 'ghost'}
                      size="sm"
                      aria-pressed={active}
                      onClick={() => {
                        // 片側のまま押したときは、向きを変えない
                        if (!active) onSetLineEnds(target.line.id, ...ARROW_ENDS[value])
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
            <span className="px-2 text-xs text-muted-foreground">色</span>
            <ColorChoices
              color={target.kind === 'line' ? target.line.color : target.color}
              onChoose={(color) => onSetColor(target, color)}
            />
          </>
        )}
      </div>
    </Panel>
  )
}

export default BottomBar
