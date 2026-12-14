import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { countUnreadNodes, findUnreadLayouts, parseBoard } from '../src/board/board-file'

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

describe('parseBoard の枠の並べ方（layout）', () => {
  const layoutsOf = (nodes: unknown[]): unknown[] =>
    parseBoard(JSON.stringify({ nodes })).nodes.map((node) =>
      node.type === 'group' ? node.layout : 'カード'
    )

  it('flow・gap・padding を読み、gap・padding を省いたら 40、数は整数に丸める', () => {
    expect(
      layoutsOf([
        { id: 'a', type: 'group', layout: { flow: 'column', gap: 20, padding: 40 } },
        { id: 'b', type: 'group', layout: { flow: 'row' } },
        { id: 'c', type: 'group', layout: { flow: 'column', gap: 12.6, padding: 0, extra: 1 } },
        { id: 'd', type: 'group' }
      ])
    ).toEqual([
      { flow: 'column', gap: 20, padding: 40 },
      { flow: 'row', gap: 40, padding: 40 },
      { flow: 'column', gap: 13, padding: 0 },
      undefined
    ])
  })

  it('読めない値（flow がない・知らない向き・負の数・数でない）は持たない。カードの layout は読まない', () => {
    expect(
      layoutsOf([
        { id: 'a', type: 'group', layout: { gap: 20 } },
        { id: 'b', type: 'group', layout: { flow: 'grid' } },
        { id: 'c', type: 'group', layout: { flow: 'row', gap: -1 } },
        { id: 'd', type: 'group', layout: { flow: 'row', padding: '40' } },
        { id: 'e', type: 'group', layout: 'column' },
        { id: 'f', type: 'text', text: 'F', layout: { flow: 'row' } }
      ])
    ).toEqual([undefined, undefined, undefined, undefined, undefined, 'カード'])
    const card = parseBoard(
      JSON.stringify({ nodes: [{ id: 'f', type: 'text', text: 'F', layout: { flow: 'row' } }] })
    ).nodes[0]
    expect(card).not.toHaveProperty('layout')
  })

  it('読めない値の枠にだけ unreadableLayout の印を付ける（値のない枠・読める値の枠には付けない）', () => {
    const nodes = [
      { id: 'a', type: 'group', layout: { flow: 'wrap' } },
      { id: 'b', type: 'group', layout: { flow: 'row' } },
      { id: 'c', type: 'group' }
    ]
    expect(
      parseBoard(JSON.stringify({ nodes })).nodes.map((node) =>
        node.type === 'group' ? node.unreadableLayout : 'カード'
      )
    ).toEqual([true, undefined, undefined])
  })

  it('stretch は true のときだけ持ち（false は省いたのと同じ）、true・false でなければ読めない', () => {
    expect(
      layoutsOf([
        { id: 'a', type: 'group', layout: { flow: 'row', stretch: true } },
        { id: 'b', type: 'group', layout: { flow: 'column', stretch: false } },
        { id: 'c', type: 'group', layout: { flow: 'row', stretch: 'yes' } }
      ])
    ).toEqual([
      { flow: 'row', gap: 40, padding: 40, stretch: true },
      { flow: 'column', gap: 40, padding: 40 },
      undefined
    ])
  })

  it('flow が grid なら columns（1 以上の整数）を読み、なければ読めない。ほかの向きでは columns を見ない', () => {
    expect(
      layoutsOf([
        { id: 'a', type: 'group', layout: { flow: 'grid', columns: 3, gap: 20 } },
        { id: 'b', type: 'group', layout: { flow: 'grid', columns: 0 } },
        { id: 'c', type: 'group', layout: { flow: 'grid', columns: 1.5 } },
        { id: 'd', type: 'group', layout: { flow: 'grid', columns: '2' } },
        { id: 'e', type: 'group', layout: { flow: 'column', columns: 2 } }
      ])
    ).toEqual([
      { flow: 'grid', columns: 3, gap: 20, padding: 40 },
      undefined,
      undefined,
      undefined,
      { flow: 'column', gap: 40, padding: 40 }
    ])
  })

  it('flow が stacks なら columns（1 以上の整数）を読み、なければ読めない', () => {
    expect(
      layoutsOf([
        { id: 'a', type: 'group', layout: { flow: 'stacks', columns: 2, stretch: true } },
        { id: 'b', type: 'group', layout: { flow: 'stacks' } },
        { id: 'c', type: 'group', layout: { flow: 'stacks', columns: 0 } }
      ])
    ).toEqual([
      { flow: 'stacks', columns: 2, gap: 40, padding: 40, stretch: true },
      undefined,
      undefined
    ])
  })

  it('flow が free なら自由な置き方の値として読み、ほかの項目は見ない', () => {
    expect(
      layoutsOf([
        { id: 'a', type: 'group', layout: { flow: 'free' } },
        { id: 'b', type: 'group', layout: { flow: 'free', gap: -1, stretch: 'x' } }
      ])
    ).toEqual([{ flow: 'free' }, { flow: 'free' }])
  })
})

describe('findUnreadLayouts', () => {
  it('layout が読めない枠の id を、ファイルの並びの順に返す（layout のない枠とカードは入れない）', () => {
    const source = JSON.stringify({
      nodes: [
        { id: 'a', type: 'group', layout: { flow: 'grid' } },
        { id: 'b', type: 'group', layout: { flow: 'row' } },
        { id: 'c', type: 'group' },
        { id: 'd', type: 'text', text: 'D', layout: 'x' },
        { id: 'e', type: 'group', layout: null }
      ]
    })
    expect(findUnreadLayouts(source)).toEqual(['a', 'e'])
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
