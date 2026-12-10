// 盤面ファイルへの書き込み。読み直してから編集を当て、一時ファイルに書いて名前を差し替える
import { readFile, rename, writeFile } from 'node:fs/promises'
import { applyBoardEdits, type BoardEdit } from '../board/board-edit'

// 書き込みを 1 本の列に並べる。続けて保存しても、前の書き込みを読み落とさない
let queue: Promise<void> = Promise.resolve()

/** 盤面ファイルに編集を当てて書き込む */
export function editBoardFile(path: string, edits: BoardEdit[]): Promise<void> {
  const task = queue.then(async () => {
    const source = await readFile(path, 'utf8')
    const next = applyBoardEdits(source, edits)
    if (next === source) return
    // 途中で止まっても盤面ファイルが半端にならないよう、同じフォルダの一時ファイルから名前を差し替える
    const temporary = `${path}.${process.pid}.tmp`
    await writeFile(temporary, next, 'utf8')
    await rename(temporary, path)
  })
  // 失敗しても、後の書き込みは続けられるようにする
  queue = task.catch(() => undefined)
  return task
}
