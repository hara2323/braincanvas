import { describe, expect, it } from 'vitest'
import type { Board, BoardNode, Card, Frame } from '../src/board/board-model'
import {
  buildTree,
  findFrame,
  findLayoutProblems,
  flowOf,
  isTreeFrame,
  stackColumnsOf,
  type TreeNode
} from '../src/board/board-tree'

const card = (id: string, x: number, y: number, width = 260, height = 100): Card => ({
  id,
  type: 'text',
  text: id,
  x,
  y,
  width,
  height
})
const frame = (
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  label?: string
): Frame => ({ id, type: 'group', x, y, width, height, ...(label === undefined ? {} : { label }) })
const board = (...nodes: BoardNode[]): Board => ({ nodes, edges: [] })

/** 入れ子を id と並びの向きだけの形にする（比べやすくするため） */
type Shape = string | { id: string; flow: string; children: Shape[] }
const shape = (items: readonly TreeNode[]): Shape[] =>
  items.map((item) =>
    isTreeFrame(item)
      ? { id: item.node.id, flow: item.flow, children: shape(item.children) }
      : item.node.id
  )

describe('buildTree', () => {
  it('ノードをすっかり含む枠のうち、一番内側の枠に入れる', () => {
    const tree = buildTree(
      board(
        frame('outer', 0, 0, 1000, 1000),
        frame('inner', 40, 40, 400, 400),
        card('c1', 80, 80),
        card('c2', 500, 80),
        card('loose', 2000, 0)
      )
    )
    expect(shape(tree.items)).toEqual([
      {
        id: 'outer',
        flow: 'row',
        children: [{ id: 'inner', flow: 'column', children: ['c1'] }, 'c2']
      },
      'loose'
    ])
    expect(tree.flow).toBe('row')
  })

  it('枠に半分かかっているだけのカードは、その枠に入れない', () => {
    const tree = buildTree(board(frame('f', 0, 0, 300, 300), card('half', 200, 40)))
    expect(shape(tree.items)).toEqual([{ id: 'f', flow: 'empty', children: [] }, 'half'])
  })

  it('同じ大きさで重なる枠は、並びの前の方を外とみなす', () => {
    const tree = buildTree(
      board(frame('first', 0, 0, 500, 500), frame('second', 0, 0, 500, 500), card('c', 40, 40))
    )
    expect(shape(tree.items)).toEqual([
      { id: 'first', flow: 'column', children: [{ id: 'second', flow: 'column', children: ['c'] }] }
    ])
  })

  it('入れ子になっていない 2 つの枠が両方ともカードを含むときは、小さい方に入れる', () => {
    const tree = buildTree(
      board(frame('big', 0, 0, 600, 600), frame('small', 100, 100, 600, 300), card('c', 150, 150))
    )
    const small = tree.items.find((item) => item.node.id === 'small')
    expect(small !== undefined && isTreeFrame(small) && shape(small.children)).toEqual(['c'])
  })

  it('縦 1 列は上から下、横 1 行は左から右に並べる', () => {
    const column = buildTree(
      board(frame('f', 0, 0, 400, 800), card('b', 40, 300), card('a', 40, 40), card('c', 40, 560))
    )
    expect(shape(column.items)).toEqual([{ id: 'f', flow: 'column', children: ['a', 'b', 'c'] }])
    const row = buildTree(
      board(frame('f', 0, 0, 1200, 400), card('b', 340, 60), card('a', 40, 40), card('c', 640, 40))
    )
    expect(shape(row.items)).toEqual([{ id: 'f', flow: 'row', children: ['a', 'b', 'c'] }])
  })

  it('位置のないノードは入れ子に入れず、別に返す。大きさだけがないノードは入れる', () => {
    const unplaced: Card = { ...card('new', 0, 0), missing: { position: true, size: true } }
    const sized: Card = { ...card('sized', 40, 40), missing: { position: false, size: true } }
    const tree = buildTree(board(frame('f', 0, 0, 400, 400), unplaced, sized))
    expect(shape(tree.items)).toEqual([{ id: 'f', flow: 'column', children: ['sized'] }])
    expect(tree.unplaced.map((node) => node.id)).toEqual(['new'])
  })
})

describe('flowOf', () => {
  it('中身がなければ空、1 つなら縦 1 列', () => {
    expect(flowOf([])).toBe('empty')
    expect(flowOf([card('a', 0, 0)])).toBe('column')
  })

  it('上下に重ならずに積まれ、横の範囲が共通なら縦 1 列（辺が触れていてもよい）', () => {
    expect(flowOf([card('a', 0, 0), card('b', 100, 100), card('c', 0, 300)])).toBe('column')
  })

  it('左右に重ならずに並び、縦の範囲が共通なら横 1 行', () => {
    expect(flowOf([card('a', 0, 0), card('b', 260, 50), card('c', 600, 0, 260, 400)])).toBe('row')
  })

  it('どちらでもなければ自由な置き方', () => {
    // 2 行 2 列
    expect(
      flowOf([card('a', 0, 0), card('b', 300, 0), card('c', 0, 200), card('d', 300, 200)])
    ).toBe('free')
    // 縦に積まれているが、横にずれていて共通の範囲がない
    expect(flowOf([card('a', 0, 0), card('b', 400, 200)])).toBe('free')
  })
})

describe('stackColumnsOf', () => {
  const ids = (lists: readonly (readonly Card[])[]): string[][] =>
    lists.map((list) => list.map((node) => node.id))

  it('横の範囲が重なるものを同じ列にし、左の列から、列の中は上から下に並べる', () => {
    const items = [card('d', 300, 0), card('c', 0, 300), card('a', 0, 0), card('b', 20, 150)]
    expect(ids(stackColumnsOf(items, 2))).toEqual([['a', 'b', 'c'], ['d']])
  })

  it('重なりを左から順にたどる（ずれて重なるものも同じ列）', () => {
    const items = [card('a', 0, 0), card('b', 200, 150), card('c', 400, 300), card('d', 700, 0)]
    expect(ids(stackColumnsOf(items, 5))).toEqual([['a', 'b', 'c'], ['d']])
  })

  it('列が columns より多ければ、多い分を列の順に columns 本目の列の下に足す。少なければそのまま', () => {
    const items = [card('a', 0, 0), card('b', 300, 0), card('c', 600, 0), card('d', 600, 150)]
    expect(ids(stackColumnsOf(items, 2))).toEqual([['a'], ['b', 'c', 'd']])
    expect(ids(stackColumnsOf(items, 5))).toEqual([['a'], ['b'], ['c', 'd']])
  })
})

describe('buildTree：列ごとに積む', () => {
  it('列ごとに積む枠の中身は、左の列から、列の中は上から下の順に並べる', () => {
    const tree = buildTree(
      board(
        {
          ...frame('s', 0, 0, 640, 460),
          layout: { flow: 'stacks', columns: 2, gap: 40, padding: 40 }
        },
        card('d', 340, 40),
        card('c', 40, 320),
        card('b', 40, 180),
        card('a', 40, 40)
      )
    )
    expect(shape(tree.items)).toEqual([{ id: 's', flow: 'stacks', children: ['a', 'b', 'c', 'd'] }])
  })
})

describe('findFrame', () => {
  const frames = board(frame('f1', 0, 0, 100, 100, '入力'), frame('f2', 0, 0, 100, 100, '高い'))

  it('名前か id で探す', () => {
    expect(findFrame(frames, '入力')).toMatchObject({ ok: true, frame: { id: 'f1' } })
    expect(findFrame(frames, 'f2')).toMatchObject({ ok: true, frame: { id: 'f2' } })
  })

  it('ないときと、同じ名前が 2 つ以上あるときは、わけを返す', () => {
    expect(findFrame(frames, '中')).toEqual({ ok: false, error: '枠「中」が見つかりません' })
    const twice = board(frame('a', 0, 0, 10, 10, '高い'), frame('b', 0, 0, 10, 10, '高い'))
    expect(findFrame(twice, '高い')).toEqual({
      ok: false,
      error: '「高い」という名前の枠が 2 つあります。id で選んでください：a、b'
    })
  })
})

describe('findLayoutProblems', () => {
  it('カードどうしの重なりを見つける（辺が触れているだけなら重ならない）', () => {
    // c は a の下の辺に触れているだけ
    const problems = findLayoutProblems(
      board(card('a', 0, 0), card('b', 100, -50), card('c', 0, 100))
    )
    expect(problems.map((p) => p.kind === 'overlap' && [p.a.id, p.b.id])).toEqual([['a', 'b']])
  })

  it('枠にかかっているのに入っていないカードを見つける。すっかり入っていれば問題にしない', () => {
    const problems = findLayoutProblems(
      board(frame('f', 0, 0, 400, 400), card('in', 40, 40), card('half', 300, 40))
    )
    expect(problems).toEqual([
      expect.objectContaining({
        kind: 'straddle',
        node: expect.objectContaining({ id: 'half' }),
        frame: expect.objectContaining({ id: 'f' })
      })
    ])
  })

  it('互いにかかっている枠は、小さい方をかかっている側とする', () => {
    const problems = findLayoutProblems(
      board(frame('small', 300, 300, 200, 200), frame('big', 0, 0, 400, 400))
    )
    expect(problems).toEqual([
      expect.objectContaining({
        kind: 'straddle',
        node: expect.objectContaining({ id: 'small' }),
        frame: expect.objectContaining({ id: 'big' })
      })
    ])
  })

  it('位置のないノードは見ない', () => {
    const unplaced: Card = { ...card('new', 0, 0), missing: { position: true, size: true } }
    expect(findLayoutProblems(board(card('a', 0, 0), unplaced))).toEqual([])
  })
})
