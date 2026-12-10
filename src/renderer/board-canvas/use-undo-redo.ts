import { useEffect, useEffectEvent, useRef } from 'react'
import type { BoardEdit } from '../../board/board-edit'
import type { BoardHistory } from './board-history'
import { isTyping } from './typing-target'

interface UndoRedoOptions {
  /** この盤面の取り消し・やり直しの記録。盤面を開いていなければ null（何もしない） */
  history: BoardHistory | null
  /** ファイルに保存し、それを元に戻す編集を返す（取り消しの記録には入れない） */
  save: (edits: BoardEdit[]) => Promise<BoardEdit[]>
  /** 盤面をファイルから読み直して出し直す */
  reload: () => Promise<void>
  /** 取り消し・やり直しの途中で失敗したとき */
  onFail: () => void
}

/** ⌘Z で取り消し、⇧⌘Z でやり直す（Windows・Linux では Ctrl+Z、Ctrl+Shift+Z、Ctrl+Y）。
 * 書いている途中の欄では、文字の取り消し・やり直しに任せる。
 * 戻したら、盤面をファイルから読み直して出し直す */
export function useUndoRedo({ history, save, reload, onFail }: UndoRedoOptions): void {
  // 取り消し・やり直しは 1 つずつ順に行う（続けて押しても順番が入れ替わらないように）
  const travelQueue = useRef<Promise<void>>(Promise.resolve())
  const travel = (direction: 'undo' | 'redo'): void => {
    if (history === null) return
    travelQueue.current = travelQueue.current
      .then(async () => {
        // 何も変えなかった操作（保存できなかったものなど）は飛ばす
        for (;;) {
          const step = direction === 'undo' ? history.takeUndo() : history.takeRedo()
          if (step === undefined) return
          const edits = await step
          if (edits.length === 0) continue
          const back = save(edits)
          if (direction === 'undo') history.pushRedo(back)
          else history.pushUndo(back)
          await back
          await reload()
          return
        }
      })
      .catch(onFail)
  }

  const onUndoKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.isComposing || event.altKey || isTyping(event.target)) return
    if (!event.metaKey && !event.ctrlKey) return
    const key = event.key.toLowerCase()
    const direction =
      key === 'z'
        ? event.shiftKey
          ? 'redo'
          : 'undo'
        : key === 'y' && event.ctrlKey
          ? 'redo'
          : null
    if (direction === null) return
    event.preventDefault()
    travel(direction)
  })
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => onUndoKey(event)
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
