import { X } from 'lucide-react'
import { cn } from 'cn'
import type { BoardEntry } from '../../board/board-entry'
import type { Pane } from './pane-layout'

interface PaneTabsProps {
  pane: Pane
  /** 開いたフォルダの中の盤面（タブの名前に使う） */
  boards: readonly BoardEntry[]
  onSelect: (path: string) => void
  onClose: (path: string) => void
}

/** タブに出す名前。同じ画面に同じ名前の盤面が並ぶときは、置き場所のフォルダを添える */
function tabLabel(path: string, pane: Pane, boards: readonly BoardEntry[]): string {
  const entryOf = (tab: string): BoardEntry | undefined => boards.find((b) => b.path === tab)
  const entry = entryOf(path)
  // 一覧にない盤面（ふつうはない）は、ファイル名から .canvas を除いて出す
  if (entry === undefined) return (path.split('/').at(-1) ?? path).replace(/\.canvas$/, '')
  const sameName = pane.tabs.some((tab) => tab !== path && entryOf(tab)?.name === entry.name)
  return sameName ? `${entry.name} — ${entry.folder || '（直下）'}` : entry.name
}

// 画面の上のタブの帯。押すとその盤面を表に出し、× で閉じる
function PaneTabs({ pane, boards, onSelect, onClose }: PaneTabsProps): React.JSX.Element {
  return (
    <div className="flex h-9 shrink-0 items-end gap-0.5 overflow-x-auto border-b bg-muted/40 px-1">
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
                : 'text-muted-foreground hover:bg-muted'
            )}
            onClick={() => onSelect(path)}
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
  )
}

export default PaneTabs
