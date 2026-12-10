// 盤面ファイルと画面を同じに保つ。外から（Claude などが）書き換えたら、画面に中身を送る。
// 読む・書く・外からの変更を確かめる、を 1 本の列に並べ、盤面ごとに「画面が写している中身」のハッシュを覚える。
// 画面に中身を渡すたびに番号（何回目に渡したか）を添え、画面は最後に受け取った番号を保存に添える
import { createHash } from 'node:crypto'
import { watch, type FSWatcher } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import type { BoardEdit, EditResult } from '../board/board-edit'
import { writeBoardEdits } from './board-writer'

/** 画面に送る盤面の中身（ファイルを読めなければ（消された・読み出せない）null）と、その番号 */
export type BoardChangeListener = (text: string | null, shown: number) => void

/** 画面が読んだ盤面の中身と、その番号 */
export interface ShownBoard {
  text: string
  shown: number
}

// 見張りの知らせが続けて届いたら、最後の知らせからこの時間だけ待って 1 回だけ確かめる
const CHECK_DELAY_MS = 50

interface BoardState {
  /** 画面が写している中身のハッシュ。読めない中身を送ったあとは null */
  shownHash: string | null
  /** 画面に中身を渡した回数（読ませた・送った）。最後に渡した中身の番号 */
  shownCount: number
  listener?: BoardChangeListener
  watcher?: FSWatcher
  checkTimer?: NodeJS.Timeout
}

function hashOf(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

export class BoardSync {
  private queue: Promise<unknown> = Promise.resolve()
  private readonly states = new Map<string, BoardState>()

  /** 盤面ファイルの中身とその番号を返す。画面はこれを写す */
  read(path: string): Promise<ShownBoard> {
    const state = this.stateOf(path)
    return this.inOrder(async () => {
      const text = await readFile(path, 'utf8')
      state.shownHash = hashOf(text)
      state.shownCount += 1
      return { text, shown: state.shownCount }
    })
  }

  /** 画面での編集を書き込み、それを元に戻す編集（取り消し用）と、外から変わっていて当てなかった所があったかを返す。
   * shownAt は、画面がこの編集をしたときに出していた中身の番号。
   * 書く前に読んだ中身に外からの変更が混ざっていたとき、またはその中身より後に画面へ別の中身を渡していたとき
   * （行き違って、画面がこの編集を落としている）は、書いた結果を画面に送る。
   * こうして、自分の保存と外の書き込みが前後しても、最後は画面とファイルが同じになる */
  edit(path: string, edits: BoardEdit[], shownAt: number): Promise<EditResult> {
    const state = this.stateOf(path)
    return this.inOrder(async () => {
      const { source, text, undo, skipped } = await writeBoardEdits(path, edits)
      const merged = state.shownHash !== hashOf(source)
      state.shownHash = hashOf(text)
      if ((merged || state.shownCount > shownAt) && state.listener !== undefined) {
        state.shownCount += 1
        state.listener(text, state.shownCount)
      }
      return { undo, skipped }
    })
  }

  /** 盤面ファイルを見張り、外から変わったら listener に中身を渡す。見張るのは盤面のあるフォルダ
   * （Claude もアプリも一時ファイルから名前を差し替えて書くため、ファイルを見張ると差し替えた後に外れる）。
   * 見張りを始める前に変わっていた分も確かめる */
  watch(path: string, listener: BoardChangeListener): void {
    this.unwatch(path)
    const state = this.stateOf(path)
    const name = basename(path)
    state.listener = listener
    state.watcher = watch(dirname(path), (_event, filename) => {
      // 名前が分からない知らせは、その盤面のものかもしれないので確かめる
      if (filename === null || filename === name) this.scheduleCheck(path)
    })
    // フォルダが消えたときなど。見張りをやめ、読めないことを確かめて送る
    state.watcher.on('error', () => {
      state.watcher?.close()
      state.watcher = undefined
      this.scheduleCheck(path)
    })
    this.scheduleCheck(path)
  }

  /** 見張りをやめる */
  unwatch(path: string): void {
    const state = this.states.get(path)
    if (state === undefined) return
    state.watcher?.close()
    clearTimeout(state.checkTimer)
    state.watcher = undefined
    state.checkTimer = undefined
    state.listener = undefined
  }

  /** すべての見張りをやめる（窓を閉じたとき） */
  unwatchAll(): void {
    for (const path of this.states.keys()) this.unwatch(path)
  }

  /** 見張っている盤面ファイルを読み、画面が写している中身と違えば listener に渡す */
  check(path: string): Promise<void> {
    return this.inOrder(async () => {
      const state = this.states.get(path)
      if (state?.listener === undefined) return
      const text = await readFile(path, 'utf8').catch(() => null)
      const hash = text === null ? null : hashOf(text)
      if (hash === state.shownHash) return
      state.shownHash = hash
      state.shownCount += 1
      state.listener(text, state.shownCount)
    })
  }

  private scheduleCheck(path: string): void {
    const state = this.stateOf(path)
    clearTimeout(state.checkTimer)
    state.checkTimer = setTimeout(() => {
      state.checkTimer = undefined
      void this.check(path)
    }, CHECK_DELAY_MS)
  }

  private stateOf(path: string): BoardState {
    let state = this.states.get(path)
    if (state === undefined) {
      state = { shownHash: null, shownCount: 0 }
      this.states.set(path, state)
    }
    return state
  }

  /** 1 本の列に並べて行う。失敗しても、後のものは続けられるようにする */
  private inOrder<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task)
    this.queue = run.catch(() => undefined)
    return run
  }
}
