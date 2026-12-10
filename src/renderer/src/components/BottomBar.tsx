import { Panel } from '@xyflow/react'
import { Minus, MoveHorizontal, MoveRight, StickyNote } from 'lucide-react'
import type { Line, LineEnd } from '../../../board/board-model'
import { Button } from './ui/Button'

interface BottomBarProps {
  /** 画面の座標（client）を渡すと、そこを真ん中にカードを足す */
  onAddCard: (clientX: number, clientY: number) => void
  /** 線を 1 本だけ選んでいるときは、その線。バーが線の編集に替わる */
  selectedLine: Line | null
  onSetLineEnds: (id: string, fromEnd: LineEnd, toEnd: LineEnd) => void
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

// キャンバスの下の中央に浮かぶバー。何も選んでいないときは「足す」ボタン、線を選んでいるときは線の編集を並べる
function BottomBar({ onAddCard, selectedLine, onSetLineEnds }: BottomBarProps): React.JSX.Element {
  return (
    <Panel position="bottom-center">
      <div className="flex items-center gap-1 rounded-xl border bg-background p-1 shadow-md">
        {selectedLine === null ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={(event) => {
              // 今見えているキャンバスの真ん中に足す
              const view = event.currentTarget.closest('.react-flow')?.getBoundingClientRect()
              if (view !== undefined) onAddCard(view.x + view.width / 2, view.y + view.height / 2)
            }}
          >
            <StickyNote />
            カード
          </Button>
        ) : (
          <>
            <span className="px-2 text-xs text-muted-foreground">矢印</span>
            {ARROW_CHOICES.map(({ value, label, Icon }) => {
              const active = arrowChoiceOf(selectedLine) === value
              return (
                <Button
                  key={value}
                  variant={active ? 'secondary' : 'ghost'}
                  size="sm"
                  aria-pressed={active}
                  onClick={() => {
                    // 片側のまま押したときは、向きを変えない
                    if (!active) onSetLineEnds(selectedLine.id, ...ARROW_ENDS[value])
                  }}
                >
                  <Icon />
                  {label}
                </Button>
              )
            })}
          </>
        )}
      </div>
    </Panel>
  )
}

export default BottomBar
