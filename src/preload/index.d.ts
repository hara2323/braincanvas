import type { BoardEdit, EditResult } from '../board/board-edit'
import type { ChosenFolder, CreatedBoard, OpenedFolder } from '../board/board-entry'

declare global {
  interface Window {
    /** preload が出す API（src/preload/index.ts） */
    braincanvas: {
      openFolder(): Promise<OpenedFolder | null>
      launchFolder(): Promise<OpenedFolder | null>
      reloadBoards(): Promise<OpenedFolder>
      readBoard(path: string): Promise<string>
      editBoard(path: string, edits: BoardEdit[]): Promise<EditResult>
      watchBoard(path: string, onChange: (text: string | null) => void): () => void
      chooseBoardFolder(current: string): Promise<ChosenFolder | null>
      createBoard(folder: string, name: string): Promise<CreatedBoard>
    }
  }
}
