import { useCallback, useState } from 'react'
import type { BoardEdit, EditResult } from '../../board/board-edit'
import { historyFor, type BoardHistory } from './board-history'

interface BoardSaving {
  /** 最後の保存が失敗したか。画面に「保存できませんでした」を出す */
  saveFailed: boolean
  /** 保存の失敗を知らせる（取り消し・やり直しの途中で失敗したときなど） */
  markSaveFailed: () => void
  /** ファイルに保存し、それを元に戻す編集（取り消し用）を返す。保存できなければ戻すものはない。
   * 取り消しの記録には入れない（記録の仕方を自分で決めるとき） */
  save: (edits: BoardEdit[]) => Promise<BoardEdit[]>
  /** save と同じに保存し、外から変わっていて当てなかった所があったかも返す（取り消し・やり直し用） */
  saveEdits: (edits: BoardEdit[]) => Promise<EditResult>
  /** 自分の操作として保存し、⌘Z で取り消せるように覚える。key は続きの操作と 1 回分にまとめるための目印 */
  saveStep: (edits: BoardEdit[], key?: string) => void
  /** この盤面の取り消し・やり直しの記録。盤面を開いていなければ null */
  history: BoardHistory | null
}

/** 盤面ファイル（path）への保存。盤面を開いていなければ（null）何も保存しない */
export function useBoardSaving(path: string | null): BoardSaving {
  const [saveFailed, setSaveFailed] = useState(false)
  const history = path === null ? null : historyFor(path)

  const saveEdits = useCallback(
    (edits: BoardEdit[]): Promise<EditResult> => {
      if (path === null || edits.length === 0) return Promise.resolve({ undo: [], skipped: false })
      return window.braincanvas.editBoard(path, edits).then(
        (result) => {
          setSaveFailed(false)
          return result
        },
        () => {
          setSaveFailed(true)
          return { undo: [], skipped: false }
        }
      )
    },
    [path]
  )
  const save = useCallback(
    (edits: BoardEdit[]): Promise<BoardEdit[]> => saveEdits(edits).then((result) => result.undo),
    [saveEdits]
  )
  const saveStep = useCallback(
    (edits: BoardEdit[], key?: string) => {
      if (history === null || edits.length === 0) return
      history.record(save(edits), key)
    },
    [history, save]
  )
  const markSaveFailed = useCallback(() => setSaveFailed(true), [])

  return { saveFailed, markSaveFailed, save, saveEdits, saveStep, history }
}
