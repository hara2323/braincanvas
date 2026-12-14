import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { BoardEdit, EditResult } from '../board/board-edit'
import type { ChosenFolder, CreatedBoard, OpenedFolder } from '../board/board-entry'
import type { MeasureRequest } from '../board/edit-plan'
import type { ShotJob } from '../board/shot-plan'

// 盤面ごとに、画面が最後に受け取った中身の番号（main が中身を渡すたびに付ける）。保存に添え、
// main はこれより後に別の中身を渡していたら（行き違って、画面が保存した編集を落としている）、保存の結果も送る。
// 画面は受け取った中身をすぐ出すので、これを画面が出している中身の番号とみなす
// （ドラッグ中に届いて出さずに待った中身も、ドラッグを終えたときの保存の後に読み直して出す）
const shownNumbers = new Map<string, number>()

/** 読んだ盤面ファイルの中身と、外で変わった分を元に戻す編集 */
interface ReadBoard {
  text: string
  undo: BoardEdit[]
}

// 画面から使える API。必要なものだけを window.braincanvas に出す
const api = {
  /** フォルダを選ぶ画面を出し、その中の盤面の一覧を返す。やめたら null */
  openFolder: (): Promise<OpenedFolder | null> => ipcRenderer.invoke('open-folder'),
  /** コマンドから起動したときに渡されたフォルダを開き、その中の盤面の一覧を返す。渡されていなければ null */
  launchFolder: (): Promise<OpenedFolder | null> => ipcRenderer.invoke('launch-folder'),
  /** 開いたフォルダの中を探し直し、盤面の一覧を作り直して返す */
  reloadBoards: (): Promise<OpenedFolder> => ipcRenderer.invoke('reload-boards'),
  /** 一覧にある盤面ファイルの中身と、前に画面が写していた中身から外で変わった分を元に戻す編集
   * （タブが裏にあった間に書き換えられたなど。なければ空）を返す */
  readBoard: (path: string): Promise<ReadBoard> =>
    ipcRenderer
      .invoke('read-board', path)
      .then(({ text, shown, undo }: { text: string; shown: number; undo: BoardEdit[] }) => {
        shownNumbers.set(path, shown)
        return { text, undo }
      }),
  /** 一覧にある盤面ファイルに、画面での編集を書き込み、それを元に戻す編集（取り消し用）と、
   * 取り消し用の編集を外から変わった所に当てなかったかを返す */
  editBoard: (path: string, edits: BoardEdit[]): Promise<EditResult> =>
    ipcRenderer.invoke('edit-board', path, edits, shownNumbers.get(path) ?? 0),
  /** 一覧にある盤面ファイルを見張る。外から変わったら onChange に中身（読めなければ null）と、
   * それを元に戻す編集（なければ空）を渡す。返す関数を呼ぶと見張りをやめる */
  watchBoard: (
    path: string,
    onChange: (text: string | null, undo: BoardEdit[]) => void
  ): (() => void) => {
    const listener = (
      _event: IpcRendererEvent,
      changedPath: string,
      text: string | null,
      shown: number,
      undo: BoardEdit[]
    ): void => {
      if (changedPath !== path) return
      shownNumbers.set(path, shown)
      onChange(text, undo)
    }
    ipcRenderer.on('board-changed', listener)
    void ipcRenderer.invoke('watch-board', path)
    return () => {
      ipcRenderer.removeListener('board-changed', listener)
      void ipcRenderer.invoke('unwatch-board', path)
    }
  },
  /** 盤面を置くフォルダを選ぶ画面を出す。current（開いたフォルダからの相対パス）から始める。やめたら null */
  chooseBoardFolder: (current: string): Promise<ChosenFolder | null> =>
    ipcRenderer.invoke('choose-board-folder', current),
  /** 開いたフォルダの中の folder（相対パス）に name の空の盤面を作り、読み直した一覧を返す */
  createBoard: (folder: string, name: string): Promise<CreatedBoard> =>
    ipcRenderer.invoke('create-board', folder, name),
  /** 盤面を撮る起動（braincanvas shot）で、撮るための画面が使う。ふつうの起動では main が受けない */
  shot: {
    /** 盤面ファイルの中身と、撮る範囲（この順に撮る） */
    load: (): Promise<ShotJob> => ipcRenderer.invoke('shot-load'),
    /** index 番目の範囲を画面の左上に描いたので、撮ってもらう */
    capture: (index: number): Promise<void> => ipcRenderer.invoke('shot-capture', index),
    /** 撮り終えた */
    done: (): Promise<void> => ipcRenderer.invoke('shot-done'),
    /** 撮れなかった */
    fail: (message: string): Promise<void> => ipcRenderer.invoke('shot-fail', message)
  },
  /** 盤面に操作を当てる起動（braincanvas edit）で、カードの高さを測る画面が使う。ふつうの起動では main が受けない */
  measure: {
    /** 高さを測るカード（文と幅） */
    load: (): Promise<MeasureRequest[]> => ipcRenderer.invoke('measure-load'),
    /** 測った中身の高さ（load の順） */
    done: (heights: number[]): Promise<void> => ipcRenderer.invoke('measure-done', heights),
    /** 測れなかった */
    fail: (message: string): Promise<void> => ipcRenderer.invoke('measure-fail', message)
  }
}

contextBridge.exposeInMainWorld('braincanvas', api)
