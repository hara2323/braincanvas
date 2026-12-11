import { Columns2, PanelLeft, PanelLeftClose, PanelRightClose, X } from 'lucide-react'
import { cn } from 'cn'
import type { BoardEntry } from '../../board/board-entry'
import type { Pane } from './pane-layout'

interface PaneTabsProps {
  pane: Pane
  /** 開いたフォルダの中の盤面（タブの名前に使う） */
  boards: readonly BoardEntry[]
  /** 2 画面のうち使っている方か。表のタブの上に線を引いて示す */
  marked: boolean
  /** 画面の置き場所。閉じるボタンの絵に使う */
  side: 'left' | 'right'
  onSelect: (path: string) => void
  onClose: (path: string) => void
  /** タブをつまんで動かし始めたとき・終えたとき（落とす先は BoardPanes が受ける） */
  onDragTab: (path: string) => void
  onDragTabEnd: () => void
  /** 左右に分ける。渡したとき（1 画面のとき）だけ帯の右端にボタンを出す */
  onSplit?: () => void
  /** この画面を閉じる。渡したとき（2 画面のとき）だけ帯の右端にボタンを出す */
  onClosePane?: () => void
  /** 左の一覧を開く。渡したとき（一覧を閉じている間の左の画面）だけ帯の左端にボタンを出す */
  onShowList?: () => void
}

// ドラッグで運ぶタブの種類。カードの入力欄などが文字として受け取らないよう、text/plain にはしない
const TAB_DRAG_TYPE = 'application/x-braincanvas-tab'

/** タブに出す名前。同じ画面に同じ名前の盤面が並ぶときは、置き場所のフォルダを添える */
function tabLabel(path: string, pane: Pane, boards: readonly BoardEntry[]): string {
  const entryOf = (tab: string): BoardEntry | undefined => boards.find((b) => b.path === tab)
  const entry = entryOf(path)
  // 一覧にない盤面（ふつうはない）は、ファイル名から .canvas を除いて出す
  if (entry === undefined) return (path.split('/').at(-1) ?? path).replace(/\.canvas$/, '')
  const sameName = pane.tabs.some((tab) => tab !== path && entryOf(tab)?.name === entry.name)
  return sameName ? `${entry.name} — ${entry.folder || '（直下）'}` : entry.name
}

/** 帯の右端の小さなボタン */
function BarButton({
  label,
  onClick,
  children
}: {
  label: string
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
      onClick={onClick}
    >
      {children}
    </button>
  )
}

// 画面の上のタブの帯。押すとその盤面を表に出し、× で閉じる。つまんで動かすと、分けたりもう一方の画面へ移したりできる。
// 右端に、左右に分ける・画面を閉じるボタン。一覧を閉じている間は、左の画面の帯の左端に一覧を開くボタン
function PaneTabs({
  pane,
  boards,
  marked,
  side,
  onSelect,
  onClose,
  onDragTab,
  onDragTabEnd,
  onSplit,
  onClosePane,
  onShowList
}: PaneTabsProps): React.JSX.Element {
  return (
    <div className="flex h-9 shrink-0 items-end border-b bg-muted/40 pl-1">
      {onShowList !== undefined && (
        <div className="flex h-full shrink-0 items-center pr-1">
          <BarButton label="一覧を開く" onClick={onShowList}>
            <PanelLeft className="size-4" />
          </BarButton>
        </div>
      )}
      <div className="flex min-w-0 flex-1 items-end gap-0.5 overflow-x-auto">
        {pane.tabs.map((path) => {
          const current = path === pane.current
          const folder = boards.find((b) => b.path === path)?.folder
          return (
            <div
              key={path}
              role="tab"
              aria-selected={current}
              title={folder === undefined ? path : folder || '（直下）'}
              className={cn(
                'group flex h-8 max-w-56 shrink-0 cursor-default items-center gap-1 rounded-t-md pr-1 pl-3 text-sm select-none',
                current
                  ? 'border border-b-0 bg-background text-foreground'
                  : 'text-muted-foreground hover:bg-muted',
                // 使っている画面の表のタブは、上に線を引く（枠の線の内側に描き、高さを変えない）
                current && marked && 'shadow-[inset_0_2px_0_0_var(--primary)]'
              )}
              onClick={() => onSelect(path)}
              draggable
              onDragStart={(event) => {
                event.dataTransfer.setData(TAB_DRAG_TYPE, path)
                event.dataTransfer.effectAllowed = 'move'
                onDragTab(path)
              }}
              onDragEnd={onDragTabEnd}
            >
              <span className="truncate">{tabLabel(path, pane, boards)}</span>
              <button
                type="button"
                aria-label="タブを閉じる"
                className={cn(
                  'rounded p-0.5 hover:bg-muted-foreground/15',
                  current ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                )}
                onClick={(event) => {
                  // タブを押したことにしない（閉じるタブを表に出さない）
                  event.stopPropagation()
                  onClose(path)
                }}
              >
                <X className="size-3.5" />
              </button>
            </div>
          )
        })}
      </div>
      <div className="flex h-full shrink-0 items-center px-1">
        {onSplit !== undefined && (
          <BarButton label="左右に分ける" onClick={onSplit}>
            <Columns2 className="size-4" />
          </BarButton>
        )}
        {onClosePane !== undefined && (
          <BarButton label="この画面を閉じる" onClick={onClosePane}>
            {side === 'left' ? (
              <PanelLeftClose className="size-4" />
            ) : (
              <PanelRightClose className="size-4" />
            )}
          </BarButton>
        )}
      </div>
    </div>
  )
}

export default PaneTabs
