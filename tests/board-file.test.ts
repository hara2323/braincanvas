import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { countUnreadNodes, parseBoard } from '../src/board/board-file'

const fixture = (path: string): string =>
  readFileSync(new URL(`./fixtures/sample-repo/${path}`, import.meta.url), 'utf8')

describe('parseBoard', () => {
  it('カードを位置と大きさつきで読む', () => {
    const board = parseBoard(fixture('.braincanvas/overview.canvas'))
    expect(board.nodes).toHaveLength(4)
    expect(board.nodes[0]).toEqual({
      id: 'card-intro',
      type: 'text',
      text: '## 見本の盤面\n\nBrainCanvas の表示を確かめるための盤面です。形式は [JSON Canvas](https://jsoncanvas.org/)。',
      x: 0,
      y: 0,
      width: 320,
      height: 160
    })
  })

  it('枠と線を読み、線の端の形は既定（始まり none、終わり arrow）で埋める', () => {
    const board = parseBoard(fixture('.braincanvas/ideas.canvas'))
    expect(board.nodes[0]).toEqual({
      id: 'frame-ideas',
      type: 'group',
      label: '案',
      x: 0,
      y: 0,
      width: 660,
      height: 260
    })
    expect(board.edges).toEqual([
      {
        id: 'edge-cache-index',
        fromNode: 'card-cache',
        fromEnd: 'arrow',
        toNode: 'card-index',
        toEnd: 'arrow',
        label: '比べる'
      }
    ])
  })

  it('位置か大きさが書いていないノードは、仮の値を入れて missing に印を付ける', () => {
    const board = parseBoard(
      JSON.stringify({
        nodes: [
          { id: 'a', type: 'text', text: 'A' },
          { id: 'b', type: 'text', text: 'B', x: 10, y: 20 },
          { id: 'c', type: 'text', text: 'C', width: 300, height: 90 },
          { id: 'd', type: 'text', text: 'D', x: 1, width: 300, height: 90 },
          { id: 'g', type: 'group', label: '枠' },
          { id: 'e', type: 'text', text: 'E', x: 1, y: 2, width: 3, height: 4 }
        ]
      })
    )
    expect(board.nodes.map((node) => [node.id, node.missing])).toEqual([
      ['a', { position: true, size: true }],
      ['b', { position: false, size: true }],
      ['c', { position: true, size: false }],
      ['d', { position: true, size: false }],
      ['g', { position: true, size: true }],
      ['e', undefined]
    ])
    expect(board.nodes[1]).toMatchObject({ x: 10, y: 20, width: 250, height: 120 })
  })

  it('"frame"（入れる枠の id）は、文字なら空でも読む（カードにも枠にも）。文字でなければ読まない', () => {
    const board = parseBoard(
      JSON.stringify({
        nodes: [
          { id: 'a', type: 'text', text: 'A', frame: 'g' },
          { id: 'b', type: 'text', text: 'B', frame: '' },
          { id: 'c', type: 'text', text: 'C', frame: 1 },
          { id: 'g', type: 'group', frame: 'h' }
        ]
      })
    )
    expect(board.nodes.map((node) => [node.id, node.frame])).toEqual([
      ['a', 'g'],
      ['b', ''],
      ['c', undefined],
      ['g', 'h']
    ])
  })
})

describe('countUnreadNodes', () => {
  it('カードと枠のほかの種類のノード（file・link など）と、形の崩れたノードを数える', () => {
    const source = JSON.stringify({
      nodes: [
        { id: 'a', type: 'text', text: '' },
        { id: 'b', type: 'group' },
        { id: 'c', type: 'file', file: 'x.md' },
        { id: 'd', type: 'link', url: 'https://example.com' },
        'not a node'
      ],
      edges: []
    })
    expect(countUnreadNodes(source)).toBe(3)
    expect(countUnreadNodes('{}')).toBe(0)
  })
})
