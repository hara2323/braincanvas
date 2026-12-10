import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { BoardEdit } from '../src/board/board-edit'
import { editBoardFile } from '../src/main/board-writer'

const SOURCE =
  JSON.stringify(
    {
      nodes: [{ id: 'a', type: 'text', text: 'A', x: 0, y: 0, width: 100, height: 50 }],
      edges: []
    },
    null,
    '\t'
  ) + '\n'

const MOVE: BoardEdit = { type: 'set-geometry', id: 'a', x: 40, y: 20, width: 100, height: 50 }

let folder: string
let path: string

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'braincanvas-writer-'))
  path = join(folder, 'board.canvas')
  await writeFile(path, SOURCE, 'utf8')
})

afterEach(async () => {
  await rm(folder, { recursive: true, force: true })
})

describe('editBoardFile', () => {
  it('編集を当てて書き、一時ファイルを残さない。返した編集を当てると元の文字に戻る', async () => {
    const undo = await editBoardFile(path, [MOVE])
    const written = JSON.parse(await readFile(path, 'utf8'))
    expect(written.nodes[0]).toMatchObject({ x: 40, y: 20 })
    expect(await readdir(folder)).toEqual(['board.canvas'])

    await editBoardFile(path, undo)
    expect(await readFile(path, 'utf8')).toBe(SOURCE)
  })

  it('何も変わらない編集では書かず、戻す編集もない', async () => {
    const before = await stat(path)
    const same: BoardEdit = { type: 'set-geometry', id: 'a', x: 0, y: 0, width: 100, height: 50 }
    expect(await editBoardFile(path, [same])).toEqual([])
    expect((await stat(path)).mtimeMs).toBe(before.mtimeMs)
    expect(await readFile(path, 'utf8')).toBe(SOURCE)
  })

  it('読めないファイルで失敗しても、直したファイルへの次の保存は通る', async () => {
    await writeFile(path, '{ 壊れた', 'utf8')
    await expect(editBoardFile(path, [MOVE])).rejects.toThrow()
    expect(await readFile(path, 'utf8')).toBe('{ 壊れた')

    await writeFile(path, SOURCE, 'utf8')
    await editBoardFile(path, [MOVE])
    expect(JSON.parse(await readFile(path, 'utf8')).nodes[0]).toMatchObject({ x: 40, y: 20 })
    expect(await readdir(folder)).toEqual(['board.canvas'])
  })
})
