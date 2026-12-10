import { useRef, useState } from 'react'
import { boardNameProblem } from '../../../board/board-create'
import type { ChosenFolder, CreatedBoard, OpenedFolder } from '../../../board/board-entry'
import { Button } from './ui/Button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from './ui/Dialog'
import { Input } from './ui/Input'
import { Label } from './ui/Label'

interface NewBoardDialogProps {
  /** 置き場所の初めの値（開いたフォルダからの相対パス。直下なら空） */
  initialFolder: string
  onClose: () => void
  /** 作れたら、読み直した一覧と作った盤面のパスを渡す */
  onCreated: (opened: OpenedFolder, path: string) => void
}

// 新しい盤面を作る小さな画面。名前を書き、置き場所（初めは開いている盤面のフォルダ）を確かめて作る
function NewBoardDialog({
  initialFolder,
  onClose,
  onCreated
}: NewBoardDialogProps): React.JSX.Element {
  const [name, setName] = useState('')
  const [folder, setFolder] = useState(initialFolder)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)

  // フォルダを選ぶ画面を出し、選んだフォルダを置き場所にする
  const chooseFolder = async (): Promise<void> => {
    const chosen = await window.braincanvas
      .chooseBoardFolder(folder)
      .catch((): ChosenFolder => ({ ok: false, error: 'フォルダを選べませんでした' }))
    if (chosen === null) return
    if (!chosen.ok) {
      setError(chosen.error)
      return
    }
    setFolder(chosen.folder)
    setError(null)
    nameRef.current?.focus()
  }

  const create = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    const problem = boardNameProblem(name)
    if (problem !== null) {
      setError(problem)
      return
    }
    setCreating(true)
    const created = await window.braincanvas
      .createBoard(folder, name)
      .catch((): CreatedBoard => ({ ok: false, error: '盤面を作れませんでした' }))
      .finally(() => setCreating(false))
    if (!created.ok) {
      setError(created.error)
      return
    }
    onCreated(created.opened, created.path)
  }

  // 作る場所を、開いたフォルダからのパスで見せる
  const target = [folder, '.braincanvas', `${name.trim() || '名前'}.canvas`]
    .filter(Boolean)
    .join('/')

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent initialFocus={nameRef}>
        <form onSubmit={(event) => void create(event)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>新しい盤面</DialogTitle>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="new-board-name">名前</Label>
            <Input
              id="new-board-name"
              ref={nameRef}
              value={name}
              aria-invalid={error !== null}
              onChange={(event) => {
                setName(event.target.value)
                setError(null)
              }}
            />
          </div>
          <div className="grid gap-2">
            <Label>置き場所</Label>
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate" title={folder || '（直下）'}>
                {folder || '（直下）'}
              </span>
              <Button type="button" variant="outline" size="sm" onClick={() => void chooseFolder()}>
                変更…
              </Button>
            </div>
            <p className="text-xs break-all text-muted-foreground">{target} に作ります</p>
          </div>
          {error !== null && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>やめる</DialogClose>
            <Button type="submit" disabled={creating}>
              作る
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export default NewBoardDialog
