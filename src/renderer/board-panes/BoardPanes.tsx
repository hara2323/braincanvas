import { useEffect, useState } from 'react'
import type { Viewport } from '@xyflow/react'
import { cn } from 'cn'
import type { BoardEntry } from '../../board/board-entry'
import BoardCanvas from '../board-canvas/BoardCanvas'
import PaneTabs from './PaneTabs'
import {
  closePane,
  closeTab,
  focusPane,
  moveTab,
  selectTab,
  splitPane,
  type PaneLayout
} from './pane-layout'

interface BoardPanesProps {
  layout: PaneLayout
  /** 開いたフォルダの中の盤面（タブの名前に使う） */
  boards: readonly BoardEntry[]
  onChange: (update: (layout: PaneLayout) => PaneLayout) => void
  /** 左の一覧を開く。渡したとき（一覧を閉じている間）だけ、左の画面のタブの帯にボタンを出す */
  onShowList?: () => void
}

/** タブを落とす先。タブをつまんでいる間だけ置き、上に来たら薄く色を付ける */
function DropZone({
  label,
  className,
  onDrop
}: {
  label: string
  className: string
  onDrop: () => void
}): React.JSX.Element {
  const [over, setOver] = useState(false)
  return (
    <div
      aria-label={label}
      className={cn(
        'absolute z-20',
        className,
        over && 'bg-primary/10 ring-2 ring-primary/30 ring-inset'
      )}
      onDragEnter={(event) => {
        event.preventDefault()
        setOver(true)
      }}
      onDragOver={(event) => {
        // 落とせることを知らせる
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault()
        onDrop()
      }}
    />
  )
}

// 盤面を出す画面（1 つか左右 2 つ）。それぞれ上にタブの帯、その下に表のタブの盤面を出す。
// 出すのは表のタブだけ（裏のタブは作らない）。戻ったときは、離れたときの位置と拡大を出す。
// 画面の中を押すとその画面を使う。⌘Z・Esc・Delete・コピーと貼り付けは、使っている画面にだけ効く。
// タブを盤面の右半分へ運ぶと右に分けて移し、2 画面のときはもう一方の画面へ運ぶと移す
function BoardPanes({ layout, boards, onChange, onShowList }: BoardPanesProps): React.JSX.Element {
  // つまんで運んでいるタブと、その画面の番号
  const [dragging, setDragging] = useState<{ path: string; from: number } | null>(null)
  const dropTo = (to: number): void => {
    if (dragging === null) return
    const { path } = dragging
    onChange((current) => moveTab(current, path, to))
    setDragging(null)
  }

  // 盤面ごとの、離れたときの画面の位置と拡大。キャンバスが離れるときに書き込む
  const [viewports] = useState(() => new Map<string, Viewport>())
  // 閉じたタブの位置は忘れる（また開いたときは全体が見えるように合わせる）。
  // キャンバスが離れるときに書き込んだ後で消すため、描き終えた後に行う
  useEffect(() => {
    const open = new Set(layout.panes.flatMap((pane) => pane.tabs))
    for (const path of viewports.keys()) if (!open.has(path)) viewports.delete(path)
  }, [layout, viewports])

  const split = layout.panes.length > 1
  return (
    <div className="flex h-full">
      {layout.panes.map((pane, index) => (
        <section
          key={index}
          className={cn('relative flex min-w-0 flex-1 flex-col', index > 0 && 'border-l')}
          // 画面の中（タブの帯も）を押したら、その画面を使う。中の部品が押されたことを止めても効くように、先に受ける
          onMouseDownCapture={() => onChange((current) => focusPane(current, index))}
        >
          <PaneTabs
            pane={pane}
            boards={boards}
            marked={split && index === layout.active}
            side={index === 0 ? 'left' : 'right'}
            onSelect={(path) => onChange((current) => selectTab(current, index, path))}
            onClose={(path) => onChange((current) => closeTab(current, index, path))}
            onDragTab={(path) => setDragging({ path, from: index })}
            onDragTabEnd={() => setDragging(null)}
            onSplit={split ? undefined : () => onChange(splitPane)}
            onClosePane={split ? () => onChange((current) => closePane(current, index)) : undefined}
            onShowList={index === 0 ? onShowList : undefined}
          />
          <div className="relative min-h-0 flex-1">
            <BoardCanvas
              boardPath={pane.current}
              viewports={viewports}
              active={index === layout.active}
            />
            {/* 分けたばかりの空の画面には、開き方を出す（タブがないので使っている印も出ない） */}
            {split && pane.current === null && (
              <p className="pointer-events-none absolute inset-x-0 top-1/3 text-center text-sm text-muted-foreground">
                {index === layout.active
                  ? '一覧で盤面を押すと、ここに開きます'
                  : 'ここを押してから一覧で盤面を押すと、ここに開きます'}
              </p>
            )}
            {/* 1 画面でタブが 2 つ以上あるとき、盤面の右半分に落とすと右に分けて移す */}
            {dragging !== null && !split && pane.tabs.length > 1 && (
              <DropZone
                label="右に分けて移す"
                className="inset-y-0 right-0 w-1/2"
                onDrop={() => dropTo(1)}
              />
            )}
          </div>
          {/* 2 画面のとき、もう一方の画面（タブの帯も）に落とすとそちらへ移す */}
          {dragging !== null && split && dragging.from !== index && (
            <DropZone label="この画面へ移す" className="inset-0" onDrop={() => dropTo(index)} />
          )}
        </section>
      ))}
    </div>
  )
}

export default BoardPanes
