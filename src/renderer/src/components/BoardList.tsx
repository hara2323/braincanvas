import type { OpenedFolder } from '../../../board/board-entry'

interface BoardListProps {
  folder: OpenedFolder | null
  selectedPath: string | null
  onOpenFolder: () => void
  onSelect: (path: string) => void
}

// 左の盤面の一覧。開いたフォルダの中の盤面を、更新が新しい順に並べる
function BoardList({
  folder,
  selectedPath,
  onOpenFolder,
  onSelect
}: BoardListProps): React.JSX.Element {
  return (
    <aside className="board-list">
      <div className="board-list-header">
        <h2 className="board-list-title">盤面</h2>
        <button type="button" className="open-folder-button" onClick={onOpenFolder}>
          フォルダを開く
        </button>
      </div>
      {folder === null ? (
        <p className="board-list-note">フォルダを開くと、その中の盤面が並びます</p>
      ) : (
        <>
          <p className="board-list-root" title={folder.root}>
            {folderName(folder.root)}
          </p>
          {folder.boards.length === 0 ? (
            <p className="board-list-note">このフォルダには盤面がありません</p>
          ) : (
            <ul>
              {folder.boards.map((board) => (
                <li
                  key={board.path}
                  className={
                    board.path === selectedPath ? 'board-list-item selected' : 'board-list-item'
                  }
                  onClick={() => onSelect(board.path)}
                >
                  <span className="board-name">{board.name}</span>
                  <span className="board-folder">{board.folder || '（直下）'}</span>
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
