import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoardEdit } from '../src/board/board-edit'
import { BoardSync } from '../src/main/board-sync'

const boardText = (text: string): string =>
  JSON.stringify(
    { nodes: [{ id: 'a', type: 'text', text, x: 0, y: 0, width: 100, height: 50 }], edges: [] },
    null,
    '\t'
  ) + '\n'

const SOURCE = boardText('A')
const MOVE: BoardEdit = { type: 'set-geometry', id: 'a', x: 40, y: 20, width: 100, height: 50 }
// 見張りの知らせが来ないことを確かめるときに待つ時間（確かめるまでの待ちより十分に長く）
const QUIET_MS = 400

let folder: string
let path: string
let sync: BoardSync
let received: (string | null)[]
const listener = (text: string | null): void => {
  received.push(text)
}
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'braincanvas-sync-'))
  path = join(folder, 'board.canvas')
  await writeFile(path, SOURCE, 'utf8')
  sync = new BoardSync()
  received = []
})

afterEach(async () => {
  sync.unwatchAll()
  await rm(folder, { recursive: true, force: true })
})

/** 画面が読んで、見張りを始めたところまで進める（アプリで盤面を開いたときと同じ順） */
async function openBoard(): Promise<void> {
  expect(await sync.read(path)).toBe(SOURCE)
  sync.watch(path, listener)
  await wait(QUIET_MS)
  expect(received).toEqual([])
}

describe('BoardSync', () => {
  it('外からそのまま書くと、中身が届く', async () => {
    await openBoard()
    await writeFile(path, boardText('外から'), 'utf8')
    await vi.waitFor(() => expect(received).toEqual([boardText('外から')]), { timeout: 3000 })
  })

  it('外から一時ファイルに書いて名前を差し替えても（Claude Code の書き方）、中身が届く', async () => {
    await openBoard()
    const temporary = join(folder, '.board.canvas.tmp')
    await writeFile(temporary, boardText('差し替え'), 'utf8')
    await rename(temporary, path)
    await vi.waitFor(() => expect(received).toEqual([boardText('差し替え')]), { timeout: 3000 })
    // 一時ファイルの知らせでは、二度目は届かない
    await wait(QUIET_MS)
    expect(received).toHaveLength(1)
  })

  it('同じ中身を書き直しても届かない', async () => {
    await openBoard()
    await writeFile(path, SOURCE, 'utf8')
    await wait(QUIET_MS)
    expect(received).toEqual([])
  })

  it('アプリ自身の保存では届かない', async () => {
    await openBoard()
    await sync.edit(path, [MOVE])
    await wait(QUIET_MS)
    expect(received).toEqual([])
    expect(JSON.parse(await readFile(path, 'utf8')).nodes[0]).toMatchObject({ x: 40 })
  })

  it('保存する前に外から変わっていたら、両方が入った保存の結果が 1 回だけ届く', async () => {
    await openBoard()
    await writeFile(path, boardText('外から'), 'utf8')
    // 見張りが確かめる前に保存する
    await sync.edit(path, [MOVE])
    const written = await readFile(path, 'utf8')
    expect(JSON.parse(written).nodes[0]).toMatchObject({ text: '外から', x: 40 })
    expect(received).toEqual([written])
    await wait(QUIET_MS)
    expect(received).toEqual([written])
  })

  it('保存を頼んでから書き終えるまでに外の中身を画面に送ったら、保存の結果も届く', async () => {
    await openBoard()
    await writeFile(path, boardText('外から'), 'utf8')
    // 確かめ（外の中身を送る）が先に並び、その後に保存が並ぶ。画面は外の中身を出したときに自分の編集を落としている
    const checked = sync.check(path)
    const edited = sync.edit(path, [MOVE])
    await Promise.all([checked, edited])
    const written = await readFile(path, 'utf8')
    expect(received).toEqual([boardText('外から'), written])
    expect(JSON.parse(written).nodes[0]).toMatchObject({ text: '外から', x: 40 })
  })

  it('ファイルが消えたら null が届き、また書かれたら中身が届く', async () => {
    await openBoard()
    await rm(path)
    await vi.waitFor(() => expect(received).toEqual([null]), { timeout: 3000 })
    await writeFile(path, boardText('戻った'), 'utf8')
    await vi.waitFor(() => expect(received).toEqual([null, boardText('戻った')]), {
      timeout: 3000
    })
  })

  it('読めないファイルで保存が失敗しても、後の読み書きは続けられる', async () => {
    await writeFile(path, '{ 壊れた', 'utf8')
    await expect(sync.edit(path, [MOVE])).rejects.toThrow()
    await writeFile(path, SOURCE, 'utf8')
    await sync.edit(path, [MOVE])
    expect(JSON.parse(await sync.read(path)).nodes[0]).toMatchObject({ x: 40 })
  })

  it('見張りをやめたら届かない', async () => {
    await openBoard()
    sync.unwatch(path)
    await writeFile(path, boardText('外から'), 'utf8')
    await wait(QUIET_MS)
    expect(received).toEqual([])
  })
})
