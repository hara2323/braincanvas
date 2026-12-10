import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { BoardEdit, EditResult } from '../board/board-edit'
import type { ChosenFolder, CreatedBoard, OpenedFolder } from '../board/board-entry'

// 画面から使える API。必要なものだけを window.braincanvas に出す
const api = {
  /** フォルダを選ぶ画面を出し、その中の盤面の一覧を返す。やめたら null */
  openFolder: (): Promise<OpenedFolder | null> => ipcRenderer.invoke('open-folder'),
  /** コマンドから起動したときに渡されたフォルダを開き、その中の盤面の一覧を返す。渡されていなければ null */
  launchFolder: (): Promise<OpenedFolder | null> => ipcRenderer.invoke('launch-folder'),
  /** 開いたフォルダの中を探し直し、盤面の一覧を作り直して返す */
  reloadBoards: (): Promise<OpenedFolder> => ipcRenderer.invoke('reload-boards'),
  /** 一覧にある盤面ファイルの中身を返す */
  readBoard: (path: string): Promise<string> => ipcRenderer.invoke('read-board', path),
  /** 一覧にある盤面ファイルに、画面での編集を書き込み、それを元に戻す編集（取り消し用）と、
   * 取り消し用の編集を外から変わった所に当てなかったかを返す */
  editBoard: (path: string, edits: BoardEdit[]): Promise<EditResult> =>
    ipcRenderer.invoke('edit-board', path, edits),
  /** 一覧にある盤面ファイルを見張る。外から変わったら onChange に中身（読めなければ null）を渡す。
   * 返す関数を呼ぶと見張りをやめる */
  watchBoard: (path: string, onChange: (text: string | null) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, changedPath: string, text: string | null): void => {
      if (changedPath === path) onChange(text)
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
    ipcRenderer.invoke('create-board', folder, name)
}

contextBridge.exposeInMainWorld('braincanvas', api)
