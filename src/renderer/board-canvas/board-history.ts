// 盤面ごとの取り消し・やり直しの記録。アプリを閉じるまで覚え、盤面を切り替えても残す
import type { BoardEdit } from '../../board/board-edit'

/** 1 回分の操作。undo はその操作を元に戻す編集で、保存が終わると決まる */
interface Step {
  undo: Promise<BoardEdit[]>
  /** 続きの操作と 1 回分にまとめるための目印（足したばかりのカードや枠など） */
  key?: string
}

export class BoardHistory {
  private readonly undoSteps: Step[] = []
  private readonly redoSteps: Step[] = []

  /** 自分の操作を覚える。やり直せる分は消える */
  record(undo: Promise<BoardEdit[]>, key?: string): void {
    this.undoSteps.push({ undo, key })
    this.redoSteps.length = 0
  }

  /** 最後の操作の目印が key なら、続きの操作をそれと 1 回分にまとめて true を返す。まとめたら目印を外す */
  mergeIntoLast(key: string, undo: Promise<BoardEdit[]>): boolean {
    const last = this.undoSteps.at(-1)
    if (last?.key !== key) return false
    // 続きの操作から先に戻す
    last.undo = Promise.all([last.undo, undo]).then(([first, next]) => [...next, ...first])
    last.key = undefined
    return true
  }

  /** 最後の操作の目印が key なら、目印を外す（もうまとめない） */
  closeLast(key: string): void {
    const last = this.undoSteps.at(-1)
    if (last?.key === key) last.key = undefined
  }

  /** 最後の操作の目印が key なら、その操作を忘れ、それを元に戻す編集を返す（足したカードを空のまま消したときなど）。
   * 目印が違えば何もせず undefined */
  forgetLast(key: string): Promise<BoardEdit[]> | undefined {
    if (this.undoSteps.at(-1)?.key !== key) return undefined
    return this.undoSteps.pop()?.undo
  }

  /** 取り消す操作を取り出す。なければ undefined */
  takeUndo(): Promise<BoardEdit[]> | undefined {
    return this.undoSteps.pop()?.undo
  }

  /** やり直す操作を取り出す。なければ undefined */
  takeRedo(): Promise<BoardEdit[]> | undefined {
    return this.redoSteps.pop()?.undo
  }

  /** 取り消した操作を、やり直せるように覚える。undo はその取り消しを元に戻す編集 */
  pushRedo(undo: Promise<BoardEdit[]>): void {
    this.redoSteps.push({ undo })
  }

  /** やり直した操作を、また取り消せるように覚える。やり直せる残りは消さない */
  pushUndo(undo: Promise<BoardEdit[]>): void {
    this.undoSteps.push({ undo })
  }
}

const histories = new Map<string, BoardHistory>()

/** 盤面ファイルのパスごとの記録 */
export function historyFor(path: string): BoardHistory {
  let history = histories.get(path)
  if (history === undefined) {
    history = new BoardHistory()
    histories.set(path, history)
  }
  return history
}

/** 外から（Claude などが）盤面ファイルを書き換えた 1 回を、⌘Z で戻せるように覚える。
 * undo はそれを元に戻す編集（main が作る）。戻すものがなければ覚えない */
export function recordExternalChange(path: string, undo: BoardEdit[]): void {
  if (undo.length > 0) historyFor(path).record(Promise.resolve(undo))
}
