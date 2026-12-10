import { contextBridge, ipcRenderer } from 'electron'
import type { OpenedFolder } from '../board/board-entry'

// 画面から使える API。必要なものだけを window.braincanvas に出す
const api = {
  /** フォルダを選ぶ画面を出し、その中の盤面の一覧を返す。やめたら null */
  openFolder: (): Promise<OpenedFolder | null> => ipcRenderer.invoke('open-folder')
}

contextBridge.exposeInMainWorld('braincanvas', api)
