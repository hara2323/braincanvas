import { Panel } from '@xyflow/react'
import { StickyNote } from 'lucide-react'
import { Button } from './ui/Button'

interface BottomBarProps {
  /** 画面の座標（client）を渡すと、そこを真ん中にカードを足す */
  onAddCard: (clientX: number, clientY: number) => void
}

// キャンバスの下の中央に浮かぶバー。今は「足す」ボタンだけを並べる
function BottomBar({ onAddCard }: BottomBarProps): React.JSX.Element {
  return (
    <Panel position="bottom-center">
      <div className="flex items-center gap-1 rounded-xl border bg-background p-1 shadow-md">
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
      </div>
    </Panel>
  )
}

export default BottomBar
