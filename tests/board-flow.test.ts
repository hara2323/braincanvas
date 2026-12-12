import { describe, expect, it } from 'vitest'
import type { Board } from '../src/board/board-model'
import {
  CHANGED_CLASS,
  toBoardNode,
  toFlowNodes,
  withGlow,
  withSelection,
  type BoardFlowNode
} from '../src/renderer/board-canvas/board-flow'

const card = (id: string, selected?: boolean): BoardFlowNode => ({
  id,
  type: 'card',
  position: { x: 0, y: 0 },
  data: { text: id },
  ...(selected === undefined ? {} : { selected })
})

describe('withSelection', () => {
  it('ids のノードだけを選び、ほかは外す', () => {
    const nodes = [card('a', true), card('b'), card('c', false)]
    const result = withSelection(nodes, new Set(['b']))
    expect(result.map((node) => node.selected === true)).toEqual([false, true, false])
  })

  it('選び方の変わらないノードは、同じものをそのまま返す', () => {
    const nodes = [card('a', true), card('b'), card('c', false)]
    const result = withSelection(nodes, new Set(['a']))
    expect(result[0]).toBe(nodes[0])
    expect(result[1]).toBe(nodes[1])
    expect(result[2]).toBe(nodes[2])
  })

  it('ids が空なら全部外す', () => {
    const result = withSelection([card('a', true), card('b', true)], new Set())
    expect(result.some((node) => node.selected === true)).toBe(false)
  })
})

describe('withGlow', () => {
  it('ids のものだけに光らせる印を付け、ほかは同じものをそのまま返す', () => {
    const nodes = [card('a'), card('b')]
    const result = withGlow(nodes, new Set(['b']))
    expect(result[0]).toBe(nodes[0])
    expect(result[1]).toEqual({ ...nodes[1], className: CHANGED_CLASS })
  })

  it('ids が空なら同じ並びを返す', () => {
    const nodes = [card('a')]
    expect(withGlow(nodes, new Set())).toBe(nodes)
  })
})

describe('toFlowNodes と toBoardNode', () => {
  it('枠の並べ方（layout）は画面のノードに持たせ、盤面に戻すと同じになる（コピーで写すため）', () => {
    const board: Board = {
      nodes: [
        {
          id: 'f',
          type: 'group',
          label: '枠',
          x: 0,
          y: 0,
          width: 340,
          height: 180,
          layout: { flow: 'row', gap: 20, padding: 40 }
        },
        { id: 'g', type: 'group', x: 400, y: 0, width: 340, height: 180, color: '2' },
        { id: 'a', type: 'text', text: 'A', x: 40, y: 40, width: 260, height: 100 }
      ],
      edges: []
    }
    expect(toFlowNodes(board).map(toBoardNode)).toEqual(board.nodes)
  })
})
