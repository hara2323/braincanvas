import { describe, expect, it } from 'vitest'
import { applyBoardEdits, createId, toBoardEdits } from '../src/board/board-edit'

describe('applyBoardEdits', () => {
  it('位置と大きさだけを整数で書き換え、扱わないノードや項目と書き方は残す', () => {
    const source =
      JSON.stringify(
        {
          nodes: [
            { id: 'a', type: 'text', text: 'A', x: 0, y: 0, width: 100, height: 50, extra: 1 },
            { id: 'f', type: 'file', file: 'notes.md', x: 0, y: 100, width: 100, height: 50 }
          ],
          edges: [],
          custom: true
        },
        null,
        '\t'
      ) + '\n'
    const result = applyBoardEdits(source, [
      { type: 'set-geometry', id: 'a', x: 10.4, y: 20.6, width: 200, height: 80 },
      { type: 'set-geometry', id: 'missing', x: 0, y: 0, width: 1, height: 1 }
    ])
    expect(JSON.parse(result)).toEqual({
      nodes: [
        { id: 'a', type: 'text', text: 'A', x: 10, y: 21, width: 200, height: 80, extra: 1 },
        { id: 'f', type: 'file', file: 'notes.md', x: 0, y: 100, width: 100, height: 50 }
      ],
      edges: [],
      custom: true
    })
    expect(result).toMatch(/^\t"nodes"/m)
    expect(result.endsWith('\n')).toBe(true)
  })

  it('足したカードは並びの末尾（一番上）に入り、中身の変更はカードにだけ当てる', () => {
    const source = JSON.stringify({
      nodes: [
        { id: 'a', type: 'text', text: 'A', x: 0, y: 0, width: 100, height: 50 },
        { id: 'g', type: 'group', label: '枠', x: 0, y: 0, width: 300, height: 200 }
      ]
    })
    const result = applyBoardEdits(source, [
      { type: 'add-card', id: 'b', text: '', x: 10.4, y: 20, width: 260, height: 140 },
      { type: 'set-text', id: 'b', text: '# 新しい' },
      { type: 'set-text', id: 'g', text: '枠には書かない' }
    ])
    expect(JSON.parse(result).nodes).toEqual([
      { id: 'a', type: 'text', text: 'A', x: 0, y: 0, width: 100, height: 50 },
      { id: 'g', type: 'group', label: '枠', x: 0, y: 0, width: 300, height: 200 },
      { id: 'b', type: 'text', text: '# 新しい', x: 10, y: 20, width: 260, height: 140 }
    ])
  })

  it('ノードを消すと、そのノードにつながる線も消え、ほかは残る', () => {
    const source = JSON.stringify({
      nodes: [
        { id: 'a', type: 'text', text: 'A' },
        { id: 'b', type: 'text', text: 'B' },
        { id: 'c', type: 'text', text: 'C' }
      ],
      edges: [
        { id: 'ab', fromNode: 'a', toNode: 'b' },
        { id: 'bc', fromNode: 'b', toNode: 'c' },
        { id: 'ca', fromNode: 'c', toNode: 'a' }
      ]
    })
    const result = JSON.parse(applyBoardEdits(source, [{ type: 'remove-node', id: 'b' }]))
    expect(result.nodes.map((node: { id: string }) => node.id)).toEqual(['a', 'c'])
    expect(result.edges.map((line: { id: string }) => line.id)).toEqual(['ca'])
  })

  it('線を消すと、その線だけが消え、両端のノードとほかの線は残る', () => {
    const source = JSON.stringify({
      nodes: [
        { id: 'a', type: 'text', text: 'A' },
        { id: 'b', type: 'text', text: 'B' }
      ],
      edges: [
        { id: 'ab', fromNode: 'a', toNode: 'b' },
        { id: 'ba', fromNode: 'b', toNode: 'a' }
      ]
    })
    const result = JSON.parse(applyBoardEdits(source, [{ type: 'remove-line', id: 'ab' }]))
    expect(result.nodes.map((node: { id: string }) => node.id)).toEqual(['a', 'b'])
    expect(result.edges.map((line: { id: string }) => line.id)).toEqual(['ba'])
  })

  it('線を足し、端の形とラベルを変える。既定と同じ端の形と空のラベルは項目ごと消す', () => {
    const source = JSON.stringify({
      nodes: [],
      edges: [{ id: 'old', fromNode: 'a', toNode: 'b', toEnd: 'none', label: '前から' }]
    })
    const result = applyBoardEdits(source, [
      { type: 'add-line', id: 'new', fromNode: 'a', toNode: 'c' },
      { type: 'set-line-ends', id: 'new', fromEnd: 'arrow', toEnd: 'arrow' },
      { type: 'set-line-label', id: 'new', label: '比べる' },
      { type: 'set-line-ends', id: 'old', fromEnd: 'none', toEnd: 'arrow' },
      { type: 'set-line-label', id: 'old', label: '  ' }
    ])
    expect(JSON.parse(result).edges).toEqual([
      { id: 'old', fromNode: 'a', toNode: 'b' },
      { id: 'new', fromNode: 'a', toNode: 'c', fromEnd: 'arrow', label: '比べる' }
    ])
  })

  it('足した枠は一番後ろの枠のすぐ後（カードより前）に入り、空白だけの名前は書かない', () => {
    const source = JSON.stringify({
      nodes: [
        { id: 'g', type: 'group', x: 0, y: 0, width: 300, height: 200 },
        { id: 'a', type: 'text', text: 'A', x: 0, y: 0, width: 100, height: 50 }
      ]
    })
    const result = applyBoardEdits(source, [
      { type: 'add-frame', id: 'h', label: '  ', x: 10.4, y: 20, width: 480, height: 320 }
    ])
    expect(JSON.parse(result).nodes.map((node: { id: string }) => node.id)).toEqual(['g', 'h', 'a'])
    expect(JSON.parse(result).nodes[1]).toEqual({
      id: 'h',
      type: 'group',
      x: 10,
      y: 20,
      width: 480,
      height: 320
    })
  })

  it('枠がなければ、足した枠は先頭（すべてのカードより下）に入る', () => {
    const source = JSON.stringify({ nodes: [{ id: 'a', type: 'text', text: 'A' }] })
    const result = applyBoardEdits(source, [
      { type: 'add-frame', id: 'h', label: '案', x: 0, y: 0, width: 480, height: 320 }
    ])
    expect(JSON.parse(result).nodes.map((node: { id: string }) => node.id)).toEqual(['h', 'a'])
    expect(JSON.parse(result).nodes[0].label).toBe('案')
  })

  it('枠の名前は枠にだけ当て、空白だけなら名前の項目を消す', () => {
    const source = JSON.stringify({
      nodes: [
        { id: 'g', type: 'group', label: '前の名前' },
        { id: 'h', type: 'group' },
        { id: 'a', type: 'text', text: 'A' }
      ]
    })
    const result = applyBoardEdits(source, [
      { type: 'set-frame-label', id: 'g', label: ' ' },
      { type: 'set-frame-label', id: 'h', label: '新しい名前' },
      { type: 'set-frame-label', id: 'a', label: 'カードには書かない' }
    ])
    expect(JSON.parse(result).nodes).toEqual([
      { id: 'g', type: 'group' },
      { id: 'h', type: 'group', label: '新しい名前' },
      { id: 'a', type: 'text', text: 'A' }
    ])
  })

  it('ノードと線の色を変え、null なら色の項目を消す', () => {
    const source = JSON.stringify({
      nodes: [
        { id: 'a', type: 'text', text: 'A', color: '1' },
        { id: 'g', type: 'group' }
      ],
      edges: [{ id: 'ag', fromNode: 'a', toNode: 'g' }]
    })
    const result = JSON.parse(
      applyBoardEdits(source, [
        { type: 'set-node-color', id: 'a', color: null },
        { type: 'set-node-color', id: 'g', color: '4' },
        { type: 'set-line-color', id: 'ag', color: '#336699' }
      ])
    )
    expect(result.nodes).toEqual([
      { id: 'a', type: 'text', text: 'A' },
      { id: 'g', type: 'group', color: '4' }
    ])
    expect(result.edges).toEqual([{ id: 'ag', fromNode: 'a', toNode: 'g', color: '#336699' }])
  })

  it('もうある id のカードは足さない', () => {
    const source = JSON.stringify({ nodes: [{ id: 'a', type: 'text', text: 'A' }] })
    const edit = { type: 'add-card', id: 'a', text: '', x: 0, y: 0, width: 1, height: 1 } as const
    expect(() => applyBoardEdits(source, [edit])).toThrow()
  })
})

describe('toBoardEdits', () => {
  it('色はプリセットか #RRGGBB か null だけを受け取る', () => {
    expect(toBoardEdits([{ type: 'set-node-color', id: 'a', color: '6' }])).toEqual([
      { type: 'set-node-color', id: 'a', color: '6' }
    ])
    expect(toBoardEdits([{ type: 'set-line-color', id: 'l', color: null }])).toEqual([
      { type: 'set-line-color', id: 'l', color: null }
    ])
    expect(() => toBoardEdits([{ type: 'set-node-color', id: 'a', color: 'red' }])).toThrow()
    expect(() => toBoardEdits([{ type: 'set-node-color', id: 'a' }])).toThrow()
  })
})

describe('createId', () => {
  it('16 桁の 16 進数で、使っている id と重ならない', () => {
    const id = createId(new Set(['0123456789abcdef']))
    expect(id).toMatch(/^[0-9a-f]{16}$/)
    expect(id).not.toBe('0123456789abcdef')
  })
})
