import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import type { BoardEdit } from '../../board/board-edit'
import { parseBoard } from '../../board/board-file'
import type { Board } from '../../board/board-model'
import { recordExternalChange } from './board-history'

interface ExternalChanges {
  /** 外からの変更を読めなかったか（JSON の誤り、ファイルが消えた）。次に読めたら false に戻る */
  unreadable: boolean
  /** ドラッグや大きさの変更を始めたとき。終えるまで、外からの変更を画面に出すのを待つ */
  startInteraction: () => void
  /** ドラッグや大きさの変更を終えたとき（その保存を頼んだ後に呼ぶ） */
  endInteraction: () => void
}

/** 盤面の中身。JSON として読めなければ null */
function readBoardText(text: string | null): Board | null {
  if (text === null) return null
  try {
    return parseBoard(text)
  } catch {
    return null
  }
}

/** 外から（Claude などが）盤面ファイルを書き換えたら、すぐ画面に出す（showBoard）。
 * ドラッグや大きさの変更の途中なら、終えてから出す。終えたときの保存の後に、ファイルを読み直して出す。
 * 書き換えた 1 回は、届いたときに ⌘Z の 1 回分として覚える（出すのを待つ間も） */
export function useExternalChanges(
  path: string | null,
  showBoard: (board: Board) => void
): ExternalChanges {
  const [unreadable, setUnreadable] = useState(false)
  const interacting = useRef(false)
  // ドラッグなどの途中に届いて、まだ出していない変更があるか
  const held = useRef(false)
  // 待っていた変更を出すために、読み直しを頼んだ回数
  const [reloadRequests, setReloadRequests] = useState(0)

  const onChange = useEffectEvent((text: string | null, undo: BoardEdit[]) => {
    if (path !== null) recordExternalChange(path, undo)
    const board = readBoardText(text)
    if (board === null) {
      setUnreadable(true)
      return
    }
    setUnreadable(false)
    if (interacting.current) {
      held.current = true
      return
    }
    showBoard(board)
  })
  useEffect(() => {
    if (path === null) return
    return window.braincanvas.watchBoard(path, (text, undo) => onChange(text, undo))
  }, [path])

  // 待っていた変更は、届いたときと同じ扱いで出す（読み直す間にまたドラッグを始めたら、また待つ）
  useEffect(() => {
    if (reloadRequests === 0 || path === null) return
    window.braincanvas.readBoard(path).then(
      ({ text, undo }) => onChange(text, undo),
      () => setUnreadable(true)
    )
  }, [reloadRequests, path])

  const startInteraction = useCallback(() => {
    interacting.current = true
  }, [])
  const endInteraction = useCallback(() => {
    interacting.current = false
    if (!held.current) return
    held.current = false
    setReloadRequests((count) => count + 1)
  }, [])

  return { unreadable, startInteraction, endInteraction }
}
