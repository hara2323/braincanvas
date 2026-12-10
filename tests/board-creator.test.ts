import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EMPTY_BOARD_TEXT } from '../src/board/board-create'
import { createBoardFile, toBoardFolder } from '../src/main/board-creator'

let root: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'braincanvas-create-'))
  await mkdir(join(root, 'docs', 'design', '.braincanvas'), { recursive: true })
  await mkdir(join(root, 'node_modules', 'pkg'), { recursive: true })
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('toBoardFolder', () => {
  it('開いたフォルダからの相対パスにする。.braincanvas/ そのものはその上のフォルダにする', () => {
    expect(toBoardFolder(root, root)).toEqual({ ok: true, folder: '' })
    expect(toBoardFolder(root, join(root, 'docs', 'design'))).toEqual({
      ok: true,
      folder: join('docs', 'design')
    })
    expect(toBoardFolder(root, join(root, 'docs', 'design', '.braincanvas'))).toEqual({
      ok: true,
      folder: join('docs', 'design')
    })
    expect(toBoardFolder(root, 'docs')).toEqual({ ok: true, folder: 'docs' })
  })

  it('開いたフォルダの外と、盤面を探すときにたどらないフォルダは断る', () => {
    expect(toBoardFolder(root, join(root, '..'))).toEqual({
      ok: false,
      error: '開いているフォルダの中を選んでください'
    })
    expect(toBoardFolder(root, join(root, 'node_modules', 'pkg')).ok).toBe(false)
    expect(toBoardFolder(root, join(root, '.braincanvas', 'inner')).ok).toBe(false)
  })
})

describe('createBoardFile', () => {
  it('選んだフォルダの .braincanvas/ に空の盤面を作る。.braincanvas/ がなければ作る', async () => {
    const created = await createBoardFile(root, 'docs', '  新しい盤面 ')
    expect(created).toEqual({ path: join(root, 'docs', '.braincanvas', '新しい盤面.canvas') })
    expect(await readFile(join(root, 'docs', '.braincanvas', '新しい盤面.canvas'), 'utf8')).toBe(
      EMPTY_BOARD_TEXT
    )
    const inPlacement = await createBoardFile(root, join('docs', 'design'), 'api')
    expect(inPlacement).toEqual({
      path: join(root, 'docs', 'design', '.braincanvas', 'api.canvas')
    })
  })

  it('同じ場所に同じ名前があれば、書き換えずに断る', async () => {
    const path = join(root, 'docs', 'design', '.braincanvas', 'api.canvas')
    await writeFile(path, '{"nodes":[{"id":"a"}]}')
    expect(await createBoardFile(root, join('docs', 'design'), 'api')).toEqual({
      error: '同じ場所に同じ名前の盤面があります'
    })
    expect(await readFile(path, 'utf8')).toBe('{"nodes":[{"id":"a"}]}')
  })

  it('名前の問題、開いたフォルダの外、ないフォルダは断る', async () => {
    expect(await createBoardFile(root, '', 'a/b')).toHaveProperty('error')
    expect(await createBoardFile(root, '..', 'a')).toEqual({
      error: '開いているフォルダの中を選んでください'
    })
    expect(await createBoardFile(root, 'missing', 'a')).toEqual({
      error: 'そのフォルダが見つかりません'
    })
  })
})
