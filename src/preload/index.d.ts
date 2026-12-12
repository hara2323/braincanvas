import type { BoardEdit, EditResult } from '../board/board-edit'
import type { ChosenFolder, CreatedBoard, OpenedFolder } from '../board/board-entry'
import type { MeasureRequest } from '../board/edit-plan'
import type { ShotJob } from '../board/shot-plan'

declare global {
  interface Window {
    /** preload が出す API（src/preload/index.ts） */
    braincanvas: {
      openFolder(): Promise<OpenedFolder | null>
      launchFolder(): Promise<OpenedFolder | null>
      reloadBoards(): Promise<OpenedFolder>
      readBoard(path: string): Promise<{ text: string; undo: BoardEdit[] }>
      editBoard(path: string, edits: BoardEdit[]): Promise<EditResult>
      watchBoard(
        path: string,
        onChange: (text: string | null, undo: BoardEdit[]) => void
      ): () => void
      chooseBoardFolder(current: string): Promise<ChosenFolder | null>
      createBoard(folder: string, name: string): Promise<CreatedBoard>
      shot: {
        load(): Promise<ShotJob>
        capture(index: number): Promise<void>
        done(): Promise<void>
        fail(message: string): Promise<void>
      }
      measure: {
        load(): Promise<MeasureRequest[]>
        done(heights: number[]): Promise<void>
        fail(message: string): Promise<void>
      }
    }
  }
}
