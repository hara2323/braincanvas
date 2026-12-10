import { useState } from 'react'
import type { OpenedFolder } from '../../board/board-entry'
import BoardCanvas from './components/BoardCanvas'
import BoardList from './components/BoardList'
import NewBoardDialog from './components/NewBoardDialog'

// メイン画面：左に盤面の一覧、右に盤面のキャンバス
function App(): React.JSX.Element {
  const [folder, setFolder] = useState<OpenedFolder | null>(null)
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  // 新しい盤面を作る画面を出しているか
  const [creating, setCreating] = useState(false)

  const openFolder = async (): Promise<void> => {
    const opened = await window.braincanvas.openFolder()
    if (opened === null) return
    setFolder(opened)
    setSelectedPath(null)
  }

  // 作った盤面は、読み直した一覧に入れて開く
  const openCreated = (opened: OpenedFolder, path: string): void => {
    setFolder(opened)
    setSelectedPath(path)
    setCreating(false)
  }

  // 新しい盤面の置き場所の初めの値は、開いている盤面のフォルダ（盤面を開いていなければ直下）
  const currentFolder = folder?.boards.find((board) => board.path === selectedPath)?.folder ?? ''

  return (
    <div className="flex h-full">
      <BoardList
        folder={folder}
        selectedPath={selectedPath}
        onOpenFolder={openFolder}
        onNewBoard={() => setCreating(true)}
        onSelect={setSelectedPath}
      />
      <main className="min-w-0 flex-1">
        <BoardCanvas boardPath={selectedPath} />
      </main>
      {creating && (
        <NewBoardDialog
          initialFolder={currentFolder}
          onClose={() => setCreating(false)}
          onCreated={openCreated}
        />
      )}
    </div>
  )
}

export default App
