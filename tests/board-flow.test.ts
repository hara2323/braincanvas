import { describe, expect, it } from 'vitest'
import {
  CHANGED_CLASS,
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
