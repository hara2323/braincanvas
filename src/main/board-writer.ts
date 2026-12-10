// 盤面ファイルへの書き込み。読み直してから編集を当て、一時ファイルに書いて名前を差し替える
import { readFile, rename, writeFile } from 'node:fs/promises'
import { applyBoardEditsWithUndo, type BoardEdit, type EditResult } from '../board/board-edit'

/** 編集を当てた結果。undo は当てた編集を元に戻す編集（取り消し用）、
 * skipped は取り消し用の編集を外から変わった所に当てなかったか */
export interface WrittenBoard extends EditResult {
  /** 編集を当てる前に読んだ中身 */
  source: string
  /** 編集を当てた後の中身（何も変わらなければ source と同じで、書かない） */
  text: string
}

/** 盤面ファイルを読み直して編集を当て、変わっていれば書き込む。
 * 続けて呼ぶときは前の書き込みを待つこと（BoardSync が 1 本の列に並べる） */
export async function writeBoardEdits(path: string, edits: BoardEdit[]): Promise<WrittenBoard> {
  const source = await readFile(path, 'utf8')
  const { text, undo, skipped } = applyBoardEditsWithUndo(source, edits)
  // 何も変わらなければ、書かず、戻すものもない
  if (text === source) return { source, text, undo: [], skipped }
  // 途中で止まっても盤面ファイルが半端にならないよう、同じフォルダの一時ファイルから名前を差し替える
  const temporary = `${path}.${process.pid}.tmp`
  await writeFile(temporary, text, 'utf8')
  await rename(temporary, path)
  return { source, text, undo, skipped }
}
