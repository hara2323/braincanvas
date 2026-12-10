import { useEffect, useState } from 'react'
import type { Viewport } from '@xyflow/react'
import type { BoardEntry } from '../../board/board-entry'
import BoardCanvas from '../board-canvas/BoardCanvas'
import PaneTabs from './PaneTabs'
import { closeTab, selectTab, type PaneLayout } from './pane-layout'

interface BoardPanesProps {
  layout: PaneLayout
  /** 開いたフォルダの中の盤面（タブの名前に使う） */
  boards: readonly BoardEntry[]
  onChange: (update: (layout: PaneLayout) => PaneLayout) => void
}

// 盤面を出す画面。上にタブの帯、その下に表のタブの盤面を出す。
// 出すのは表のタブだけ（裏のタブは作らない）。戻ったときは、離れたときの位置と拡大を出す
function BoardPanes({ layout, boards, onChange }: BoardPanesProps): React.JSX.Element {
  // 盤面ごとの、離れたときの画面の位置と拡大。キャンバスが離れるときに書き込む
  const [viewports] = useState(() => new Map<string, Viewport>())
  // 閉じたタブの位置は忘れる（また開いたときは全体が見えるように合わせる）。
  // キャンバスが離れるときに書き込んだ後で消すため、描き終えた後に行う
  useEffect(() => {
    const open = new Set(layout.panes.flatMap((pane) => pane.tabs))
    for (const path of viewports.keys()) if (!open.has(path)) viewports.delete(path)
  }, [layout, viewports])

  return (
    <div className="flex h-full">
      {layout.panes.map((pane, index) => (
        <section key={index} className="flex min-w-0 flex-1 flex-col">
          <PaneTabs
            pane={pane}
            boards={boards}
            onSelect={(path) => onChange((current) => selectTab(current, index, path))}
            onClose={(path) => onChange((current) => closeTab(current, index, path))}
          />
          <div className="min-h-0 flex-1">
            <BoardCanvas boardPath={pane.current} viewports={viewports} />
          </div>
        </section>
      ))}
    </div>
  )
}

export default BoardPanes
