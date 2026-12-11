import { useEffect, useState } from 'react'
import type { OpenedFolder } from '../board/board-entry'
import BoardList from './board-list/BoardList'
import NewBoardDialog from './board-list/NewBoardDialog'
import { isListToggleKey } from './board-list/list-toggle-key'
import BoardPanes from './board-panes/BoardPanes'
import { EMPTY_LAYOUT, activeBoard, keepBoards, openBoard } from './board-panes/pane-layout'

// メイン画面：左に盤面の一覧（閉じられる）、右に盤面の画面（タブで切り替える）
function App(): React.JSX.Element {
  const [folder, setFolder] = useState<OpenedFolder | null>(null)
  // 画面とタブ。一覧で押した盤面は、使っている画面のタブに開く
  const [layout, setLayout] = useState(EMPTY_LAYOUT)
  const selectedPath = activeBoard(layout)
  // 新しい盤面を作る画面を出しているか
  const [creating, setCreating] = useState(false)
  // 左の一覧を出しているか。アプリを開き直すと、いつも出した状態で始まる（覚えない）
  const [listOpen, setListOpen] = useState(true)

  // コマンドから起動したときは、渡されたフォルダを開く
  useEffect(() => {
    void window.braincanvas.launchFolder().then((opened) => {
      if (opened !== null) setFolder(opened)
    })
  }, [])

  // ⌘\（Windows・Linux では Ctrl+\）で一覧を開け閉めする。書いている途中でも効かせる（文字は入らない）
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isListToggleKey(event)) return
      event.preventDefault()
      setListOpen((open) => !open)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const openFolder = async (): Promise<void> => {
    const opened = await window.braincanvas.openFolder()
    if (opened === null) return
    setFolder(opened)
    setLayout(EMPTY_LAYOUT)
  }

  // 開いたフォルダの中を探し直し、一覧を作り直す（外で増えた・消えた盤面を出す）。
  // 消えていた盤面のタブは閉じる
  const reloadBoards = async (): Promise<void> => {
    let reloaded: OpenedFolder
    try {
      reloaded = await window.braincanvas.reloadBoards()
    } catch {
      // 探している間に別のフォルダを開いたときは、そちらの一覧のままにする
      return
    }
    setFolder(reloaded)
    setLayout((current) => keepBoards(current, new Set(reloaded.boards.map((board) => board.path))))
  }

  // 作った盤面は、読み直した一覧に入れて開く
  const openCreated = (opened: OpenedFolder, path: string): void => {
    setFolder(opened)
    setLayout((current) => openBoard(current, path))
    setCreating(false)
  }

  // 新しい盤面の置き場所の初めの値は、開いている盤面のフォルダ（盤面を開いていなければ直下）
  const currentFolder = folder?.boards.find((board) => board.path === selectedPath)?.folder ?? ''

  return (
    <div className="flex h-full">
      {listOpen && (
        <BoardList
          folder={folder}
          selectedPath={selectedPath}
          onOpenFolder={openFolder}
          onReload={() => void reloadBoards()}
          onNewBoard={() => setCreating(true)}
          onSelect={(path) => setLayout((current) => openBoard(current, path))}
          onHide={() => setListOpen(false)}
        />
      )}
      <main className="min-w-0 flex-1">
        {/* 一覧を閉じている間は、左の画面のタブの帯の左端に開くボタンを出す */}
        <BoardPanes
          layout={layout}
          boards={folder?.boards ?? []}
          onChange={setLayout}
          onShowList={listOpen ? undefined : () => setListOpen(true)}
        />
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
