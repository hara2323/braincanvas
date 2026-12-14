import { describe, expect, it } from 'vitest'
import type { BoardEdit } from '../src/board/board-edit'
import { BoardHistory, historyFor } from '../src/renderer/board-canvas/board-history'

// 中身で見分けられる、戻す編集
const step = (id: string): Promise<BoardEdit[]> => Promise.resolve([{ type: 'remove-node', id }])
const ids = async (undo: Promise<BoardEdit[]> | undefined): Promise<string[] | undefined> =>
  undo === undefined ? undefined : (await undo).map((edit) => ('id' in edit ? edit.id : ''))

describe('BoardHistory', () => {
  it('取り消しは新しい操作から取り出し、取り消したものはやり直せる。新しく操作するとやり直せる分は消える', async () => {
    const history = new BoardHistory()
    history.record(step('a'))
    history.record(step('b'))
    expect(await ids(history.takeUndo())).toEqual(['b'])
    history.pushRedo(step('b2'))
    expect(await ids(history.takeRedo())).toEqual(['b2'])
    history.pushUndo(step('b3'))
    history.pushRedo(step('x'))
    history.record(step('c'))
    expect(history.takeRedo()).toBeUndefined()
    expect(await ids(history.takeUndo())).toEqual(['c'])
    expect(await ids(history.takeUndo())).toEqual(['b3'])
    expect(await ids(history.takeUndo())).toEqual(['a'])
    expect(history.takeUndo()).toBeUndefined()
  })

  it('目印のある最後の操作に、続きの操作を 1 回分にまとめる。戻すのは続きの操作から', async () => {
    const history = new BoardHistory()
    history.record(step('add'), 'add:n')
    expect(history.mergeIntoLast('add:n', step('text'))).toBe(true)
    // まとめたら目印は外れ、もうまとめない
    expect(history.mergeIntoLast('add:n', step('again'))).toBe(false)
    expect(await ids(history.takeUndo())).toEqual(['text', 'add'])
  })

  it('目印が最後の操作でなければまとめない・忘れない。閉じたあとはまとめない', async () => {
    const history = new BoardHistory()
    history.record(step('add'), 'add:n')
    history.record(step('other'))
    expect(history.mergeIntoLast('add:n', step('text'))).toBe(false)
    history.forgetLast('add:n')
    expect(await ids(history.takeUndo())).toEqual(['other'])
    history.closeLast('add:n')
    expect(history.mergeIntoLast('add:n', step('text'))).toBe(false)
    history.record(step('add2'), 'add:m')
    // 忘れた操作を元に戻す編集を返す
    expect(await ids(history.forgetLast('add:m'))).toEqual(['add2'])
    expect(history.forgetLast('add:m')).toBeUndefined()
    expect(await ids(history.takeUndo())).toEqual(['add'])
  })

  it('記録は盤面ファイルのパスごとに分け、同じパスなら同じ記録を返す', () => {
    expect(historyFor('/a.canvas')).toBe(historyFor('/a.canvas'))
    expect(historyFor('/a.canvas')).not.toBe(historyFor('/b.canvas'))
  })
})
