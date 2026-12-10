// 新しい盤面を作る。開いたフォルダの中の、選んだフォルダの .braincanvas/ に空の盤面ファイルを書く
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { boardNameProblem, EMPTY_BOARD_TEXT } from '../board/board-create'
import type { ChosenFolder } from '../board/board-entry'
import { BOARD_EXTENSION, isSearchedFolder, PLACEMENT_DIR } from './board-search'

const OUTSIDE_ROOT = '開いているフォルダの中を選んでください'
const NOT_LISTED =
  'このフォルダに作った盤面は一覧に出ないため、ここには作れません（.git・node_modules・.claude の中など）'

/** 盤面を置くフォルダとして選んだもの（絶対パスか root からの相対パス）を確かめ、root からの相対パスにする。
 * .braincanvas/ そのものを選んだら、その上のフォルダにする */
export function toBoardFolder(root: string, chosen: string): ChosenFolder {
  let folder = resolve(root, chosen)
  if (basename(folder) === PLACEMENT_DIR) folder = dirname(folder)
  const fromRoot = relative(root, folder)
  if (fromRoot === '..' || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) {
    return { ok: false, error: OUTSIDE_ROOT }
  }
  if (!isSearchedFolder(fromRoot)) return { ok: false, error: NOT_LISTED }
  return { ok: true, folder: fromRoot }
}

/** root からの相対パスのフォルダの .braincanvas/ に、空の盤面ファイルを作る。
 * .braincanvas/ がなければ作る。作れたら盤面ファイルのパス、作れなければ理由を返す */
export async function createBoardFile(
  root: string,
  folder: string,
  name: string
): Promise<{ path: string } | { error: string }> {
  const problem = boardNameProblem(name)
  if (problem !== null) return { error: problem }
  const chosen = toBoardFolder(root, folder)
  if (!chosen.ok) return { error: chosen.error }
  const target = join(root, chosen.folder)
  const found = await stat(target).catch(() => null)
  if (found === null || !found.isDirectory()) return { error: 'そのフォルダが見つかりません' }
  const placement = join(target, PLACEMENT_DIR)
  await mkdir(placement, { recursive: true })
  const path = join(placement, `${name.trim()}${BOARD_EXTENSION}`)
  try {
    // 同じ名前のファイルがあれば書かない（wx）
    await writeFile(path, EMPTY_BOARD_TEXT, { encoding: 'utf8', flag: 'wx' })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      return { error: '同じ場所に同じ名前の盤面があります' }
    }
    throw error
  }
  return { path }
}
