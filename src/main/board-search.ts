import type { Dirent } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { basename, join, relative } from 'node:path'
import type { BoardEntry } from '../board/board-entry'

export const PLACEMENT_DIR = '.braincanvas'
export const BOARD_EXTENSION = '.canvas'
// 中身が多く、盤面を置かないフォルダは中をたどらない。
// .claude は Claude Code の worktree（リポジトリの写し）が入り、同じ盤面が重なって並ぶため
const SKIPPED_DIRS = new Set(['.git', 'node_modules', '.claude'])

/** root からの相対パスのフォルダ（直下なら空）が、盤面を探すときにたどる場所か。
 * たどらないフォルダや置き場所の中に作った盤面は、一覧に出ない */
export function isSearchedFolder(folder: string): boolean {
  return folder
    .split(/[\\/]/)
    .filter(Boolean)
    .every((name) => !SKIPPED_DIRS.has(name) && name !== PLACEMENT_DIR)
}

/** root の中の .braincanvas/ をすべて探し、盤面を更新が新しい順に返す */
export async function findBoards(root: string): Promise<BoardEntry[]> {
  const boards = await walk(root, root)
  return boards.sort((a, b) => b.modifiedAt - a.modifiedAt)
}

async function walk(root: string, dir: string): Promise<BoardEntry[]> {
  const entries = await readdirOrEmpty(dir)
  const found = await Promise.all(
    entries
      // isDirectory() はシンボリックリンクには false を返すので、リンクはたどらない
      .filter((entry) => entry.isDirectory() && !SKIPPED_DIRS.has(entry.name))
      .map((entry) => {
        const path = join(dir, entry.name)
        return entry.name === PLACEMENT_DIR ? readPlacement(root, path) : walk(root, path)
      })
  )
  return found.flat()
}

/** 置き場所の直下にある盤面ファイルを読む */
async function readPlacement(root: string, placementDir: string): Promise<BoardEntry[]> {
  const entries = await readdirOrEmpty(placementDir)
  const folder = relative(root, join(placementDir, '..'))
  return Promise.all(
    entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(BOARD_EXTENSION))
      .map(async (entry) => {
        const path = join(placementDir, entry.name)
        const { mtimeMs } = await stat(path)
        return { name: basename(entry.name, BOARD_EXTENSION), folder, path, modifiedAt: mtimeMs }
      })
  )
}

/** 読めないフォルダ（権限がないなど）は空として飛ばす */
async function readdirOrEmpty(dir: string): Promise<Dirent[]> {
  try {
    return await readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
}
