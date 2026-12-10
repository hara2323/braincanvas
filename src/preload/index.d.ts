import type { OpenedFolder } from '../board/board-entry'

declare global {
  interface Window {
    /** preload が出す API（src/preload/index.ts） */
    braincanvas: {
      openFolder(): Promise<OpenedFolder | null>
      readBoard(path: string): Promise<string>
    }
  }
}
