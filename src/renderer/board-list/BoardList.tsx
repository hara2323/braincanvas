import { FolderOpen, PanelLeft, Plus, RotateCw } from 'lucide-react'
import { cn } from 'cn'
import type { OpenedFolder } from '../../board/board-entry'
import { Button } from '../ui/Button'

interface BoardListProps {
  folder: OpenedFolder | null
  selectedPath: string | null
  onOpenFolder: () => void
  /** 開いたフォルダの中を探し直して、一覧を作り直す */
  onReload: () => void
  /** 新しい盤面を作る画面を出す */
  onNewBoard: () => void
  onSelect: (path: string) => void
  /** 一覧を閉じる（盤面を広げる） */
  onHide: () => void
}

// 左の盤面の一覧。開いたフォルダの中の盤面を、更新が新しい順に並べる
function BoardList({
  folder,
  selectedPath,
  onOpenFolder,
  onReload,
  onNewBoard,
  onSelect,
  onHide
}: BoardListProps): React.JSX.Element {
  // 新しい盤面は、フォルダを開いているときだけ作れる
  const newBoardButton = (
    <div className="px-2 pb-1">
      <Button
        variant="ghost"
        size="sm"
        className="w-full justify-start text-muted-foreground"
        disabled={folder === null}
        onClick={onNewBoard}
      >
        <Plus />
        新しい盤面
      </Button>
    </div>
  )
  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground select-none">
      <div className="flex items-center justify-between px-4 pt-4 pb-2">
        <h2 className="text-xs font-semibold text-muted-foreground">盤面</h2>
        <div className="flex items-center gap-1">
          {/* 外で増えた・消えた盤面は、押すと一覧に出る（フォルダを見張りはしない） */}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="一覧を読み直す"
            title="一覧を読み直す"
            disabled={folder === null}
            onClick={onReload}
          >
            <RotateCw />
          </Button>
          <Button variant="outline" size="sm" onClick={onOpenFolder}>
            <FolderOpen />
            フォルダを開く
          </Button>
          {/* 開くボタン（左の画面のタブの帯）と同じ絵にする。「この画面を閉じる」の絵と見分けるため */}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="一覧を閉じる"
            title="一覧を閉じる"
            onClick={onHide}
          >
            <PanelLeft />
          </Button>
        </div>
      </div>
      {folder === null ? (
        <>
          {newBoardButton}
          <p className="px-4 py-2 text-xs text-muted-foreground">
            フォルダを開くと、その中の盤面が並びます
          </p>
        </>
      ) : (
        <>
          <p className="truncate px-4 pb-2 text-xs text-muted-foreground" title={folder.root}>
            {folderName(folder.root)}
          </p>
          {newBoardButton}
          {folder.boards.length === 0 ? (
            <p className="px-4 py-2 text-xs text-muted-foreground">
              このフォルダには盤面がありません
            </p>
          ) : (
            <ul className="flex flex-col gap-0.5 overflow-y-auto px-2 pb-2">
              {folder.boards.map((board) => (
                <li key={board.path}>
                  <button
                    type="button"
                    onClick={() => onSelect(board.path)}
                    className={cn(
                      'flex w-full flex-col items-start rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-sidebar-accent',
                      board.path === selectedPath &&
                        'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
                    )}
                  >
                    <span>{board.name}</span>
                    <span className="text-xs font-normal text-muted-foreground">
                      {board.folder || '（直下）'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </aside>
  )
}

/** パスの最後のフォルダ名（全体はマウスを重ねると出る） */
function folderName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path
}

export default BoardList
