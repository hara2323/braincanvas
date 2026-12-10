import { describe, expect, it } from 'vitest'
import { changedIds } from '../src/board/board-diff'
import type { Board, Card, Frame, Line } from '../src/board/board-model'

const card = (id: string, fields: Partial<Card> = {}): Card => ({
  id,
  type: 'text',
  text: id,
  x: 0,
  y: 0,
  width: 200,
  height: 100,
  ...fields
})

const frame = (id: string, fields: Partial<Frame> = {}): Frame => ({
  id,
  type: 'group',
  label: id,
  x: 0,
  y: 0,
  width: 400,
  height: 300,
  ...fields
})

const line = (id: string, fields: Partial<Line> = {}): Line => ({
  id,
  fromNode: 'a',
  fromEnd: 'none',
  toNode: 'b',
  toEnd: 'arrow',
  ...fields
})

const before: Board = {
  nodes: [frame('f'), card('a'), card('b')],
  edges: [line('l')]
}

/** before の一部を差し替えた盤面 */
function changed(nodes: Board['nodes'], edges: Line[] = before.edges): Set<string> {
  return changedIds(before, { nodes, edges })
}

describe('changedIds', () => {
  it('何も変わらなければ空', () => {
    expect(changedIds(before, structuredClone(before))).toEqual(new Set())
  })

  it('足したカード・枠・線を返す', () => {
    const result = changedIds(before, {
      nodes: [...before.nodes, card('c'), frame('g')],
      edges: [...before.edges, line('m', { fromNode: 'b', toNode: 'c' })]
    })
    expect(result).toEqual(new Set(['c', 'g', 'm']))
  })

  it('カードの文字、枠の名前、色が変わったものを返す', () => {
    const result = changed([
      frame('f', { label: '新しい名前' }),
      card('a', { text: '新しい文字' }),
      card('b', { color: '1' })
    ])
    expect(result).toEqual(new Set(['f', 'a', 'b']))
  })

  it('枠の名前が消えたものを返す', () => {
    expect(changed([frame('f', { label: undefined }), card('a'), card('b')])).toEqual(
      new Set(['f'])
    )
  })

  it('位置か大きさが変わったものを返す', () => {
    const result = changed([
      frame('f', { width: 500 }),
      card('a', { x: 40 }),
      card('b', { height: 80 })
    ])
    expect(result).toEqual(new Set(['f', 'a', 'b']))
  })

  it('位置と大きさは整数に丸めて比べる', () => {
    const screen: Board = {
      nodes: [card('a', { x: 10.4, y: -3.6, width: 199.6, height: 100.2 })],
      edges: []
    }
    const file: Board = { nodes: [card('a', { x: 10, y: -4, width: 200, height: 100 })], edges: [] }
    expect(changedIds(screen, file)).toEqual(new Set())
  })

  it('線の端の形、つなぎ先、辺、色、ラベルが変わったものを返す', () => {
    const variants: Partial<Line>[] = [
      { fromEnd: 'arrow' },
      { toEnd: 'none' },
      { toNode: 'f' },
      { fromSide: 'top' },
      { color: '#00ff00' },
      { label: 'ラベル' }
    ]
    for (const fields of variants) {
      expect(changed(before.nodes, [line('l', fields)])).toEqual(new Set(['l']))
    }
  })

  it('消えたものと、重なりの順だけが変わったものは返さない', () => {
    const result = changedIds(before, { nodes: [card('b'), frame('f')], edges: [] })
    expect(result).toEqual(new Set())
  })

  it('種類が変わったもの（カードが枠になった）を返す', () => {
    expect(changed([frame('f'), frame('a', { label: 'a' }), card('b')])).toEqual(new Set(['a']))
  })
})
