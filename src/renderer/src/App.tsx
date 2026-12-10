import { useState } from 'react'
import type { OpenedFolder } from '../../board/board-entry'
import BoardCanvas from './components/BoardCanvas'
import BoardList from './components/BoardList'

// メイン画面：左に盤面の一覧、右に盤面のキャンバス
function App(): React.JSX.Element {
  const [folder, setFolder] = useState<OpenedFolder | null>(null)
  const [selectedPath, setSelectedPath] = useState<string | null>(null)

  const openFolder = async (): Promise<void> => {
    const opened = await window.braincanvas.openFolder()
    if (opened === null) return
    setFolder(opened)
    setSelectedPath(null)
  }

  return (
    <div className="flex h-full">
      <BoardList
        folder={folder}
        selectedPath={selectedPath}
        onOpenFolder={openFolder}
        onSelect={setSelectedPath}
      />
      <main className="min-w-0 flex-1">
        <BoardCanvas boardPath={selectedPath} />
      </main>
    </div>
  )
}

export default App
