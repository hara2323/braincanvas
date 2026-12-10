// 盤面ファイルへの書き込み。読み直してから編集を当て、一時ファイルに書いて名前を差し替える
import { readFile, rename, writeFile } from 'node:fs/promises'
import { applyBoardEditsWithUndo, type BoardEdit } from '../board/board-edit'

// 書き込みを 1 本の列に並べる。続けて保存しても、前の書き込みを読み落とさない
let queue: Promise<unknown> = Promise.resolve()

/** 盤面ファイルに編集を当てて書き込み、それを元に戻す編集（取り消し用）を返す */
export function editBoardFile(path: string, edits: BoardEdit[]): Promise<BoardEdit[]> {
  const task = queue.then(async () => {
    const source = await readFile(path, 'utf8')
    const { text, undo } = applyBoardEditsWithUndo(source, edits)
    // 何も変わらなければ、戻すものもない
    if (text === source) return []
    // 途中で止まっても盤面ファイルが半端にならないよう、同じフォルダの一時ファイルから名前を差し替える
    const temporary = `${path}.${process.pid}.tmp`
    await writeFile(temporary, text, 'utf8')
    await rename(temporary, path)
    return undo
  })
  // 失敗しても、後の書き込みは続けられるようにする
  queue = task.catch(() => undefined)
  return task
}
