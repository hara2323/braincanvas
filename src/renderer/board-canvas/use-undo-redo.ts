import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { BoardEdit, EditResult } from '../../board/board-edit'
import type { BoardHistory } from './board-history'
import { isTyping } from './typing-target'

interface UndoRedoOptions {
  /** 使っている画面か。使っていない画面は ⌘Z を受けない（2 画面のとき、もう一方が受ける） */
  active: boolean
  /** この盤面の取り消し・やり直しの記録。盤面を開いていなければ null（何もしない） */
  history: BoardHistory | null
  /** ファイルに保存し、それを元に戻す編集と、外から変わっていて当てなかった所があったかを返す
   * （取り消しの記録には入れない） */
  saveEdits: (edits: BoardEdit[]) => Promise<EditResult>
  /** 盤面をファイルから読み直して出し直す */
  reload: () => Promise<void>
  /** 取り消し・やり直しの途中で失敗したとき */
  onFail: () => void
}

// 「後から変わった所は戻しませんでした」を出しておく長さ（ms）
const KEPT_NOTICE_MS = 4000

interface UndoRedo {
  /** 取り消し・やり直しで、戻す操作の後に変わった所を戻さなかったか。しばらくしたら false に戻る */
  keptLater: boolean
}

/** ⌘Z で取り消し、⇧⌘Z でやり直す（Windows・Linux では Ctrl+Z、Ctrl+Shift+Z、Ctrl+Y）。
 * 戻すのは、自分の操作と外からの書き換え（記録に入っている順）。書いている途中の欄では、文字の取り消し・やり直しに任せる。
 * 戻したら、盤面をファイルから読み直して出し直す。戻す操作の後に変わった所は戻さず、そのことを知らせる。
 * 1 回分が全部戻せなかったときも、その 1 回分を使ったことにする（もっと前の操作を黙って戻さない） */
export function useUndoRedo({
  active,
  history,
  saveEdits,
  reload,
  onFail
}: UndoRedoOptions): UndoRedo {
  const [keptLater, setKeptLater] = useState(false)
  const noticeTimer = useRef<number | undefined>(undefined)
  const showKept = (): void => {
    window.clearTimeout(noticeTimer.current)
    setKeptLater(true)
    noticeTimer.current = window.setTimeout(() => setKeptLater(false), KEPT_NOTICE_MS)
  }
  useEffect(() => () => window.clearTimeout(noticeTimer.current), [])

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
          const saved = saveEdits(edits)
          const back = saved.then((result) => result.undo)
          if (direction === 'undo') history.pushRedo(back)
          else history.pushUndo(back)
          const { skipped } = await saved
          await reload()
          if (skipped) showKept()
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
    if (!active) return
    const onKeyDown = (event: KeyboardEvent): void => onUndoKey(event)
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active])

  return { keptLater }
}
