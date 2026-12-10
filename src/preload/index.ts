import { contextBridge, ipcRenderer } from 'electron'
import type { BoardEdit } from '../board/board-edit'
import type { OpenedFolder } from '../board/board-entry'

// 画面から使える API。必要なものだけを window.braincanvas に出す
const api = {
  /** フォルダを選ぶ画面を出し、その中の盤面の一覧を返す。やめたら null */
  openFolder: (): Promise<OpenedFolder | null> => ipcRenderer.invoke('open-folder'),
  /** 一覧にある盤面ファイルの中身を返す */
  readBoard: (path: string): Promise<string> => ipcRenderer.invoke('read-board', path),
  /** 一覧にある盤面ファイルに、画面での編集を書き込み、それを元に戻す編集（取り消し用）を返す */
  editBoard: (path: string, edits: BoardEdit[]): Promise<BoardEdit[]> =>
    ipcRenderer.invoke('edit-board', path, edits)
}

contextBridge.exposeInMainWorld('braincanvas', api)
