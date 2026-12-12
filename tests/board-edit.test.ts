import { describe, expect, it } from 'vitest'
import {
  applyBoardEdits,
  applyBoardEditsWithUndo,
  createId,
  insertInStack,
  moveInStack,
  toBoardEdits,
  type BoardEdit,
  type StackMove
} from '../src/board/board-edit'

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

  it('アプリが置いたノードは、位置と大きさを書き、"frame" を消す（ほかの項目は残す）', () => {
    const source = JSON.stringify({
      nodes: [
        { id: 'a', type: 'text', text: 'A', frame: 'g', extra: 1 },
        { id: 'b', type: 'text', text: 'B', x: 0, y: 0, width: 100, height: 50, frame: 'none' },
        { id: 'g', type: 'group', x: 0, y: 0, width: 400, height: 300 }
      ],
      edges: []
    })
    const { text, undo } = applyBoardEditsWithUndo(source, [
      { type: 'place-node', id: 'a', x: 40.4, y: 40, width: 260, height: 80 },
      // 位置も大きさも変わらないときも、"frame" は消す
      { type: 'place-node', id: 'b', x: 0, y: 0, width: 100, height: 50 }
    ])
    expect(JSON.parse(text).nodes).toEqual([
      { id: 'a', type: 'text', text: 'A', extra: 1, x: 40, y: 40, width: 260, height: 80 },
      { id: 'b', type: 'text', text: 'B', x: 0, y: 0, width: 100, height: 50 },
      { id: 'g', type: 'group', x: 0, y: 0, width: 400, height: 300 }
    ])
    // 戻す編集は位置と大きさの分だけ（"frame" は戻せる項目ではない）
    expect(undo).toEqual([
      expect.objectContaining({
        type: 'restore-fields',
        id: 'a',
        set: {},
        unset: ['x', 'y', 'width', 'height']
      })
    ])
  })

  it('字下げは元のファイルのまま（空白 4 文字、1 行に詰めた形も）。何も変えなければ元の文字のまま', () => {
    const card = { id: 'a', type: 'text', text: 'A', x: 0, y: 0, width: 100, height: 50 }
    const same: BoardEdit = { type: 'set-geometry', id: 'a', x: 0, y: 0, width: 100, height: 50 }
    const moved: BoardEdit = { type: 'set-geometry', id: 'a', x: 10, y: 0, width: 100, height: 50 }
    for (const indent of [4, '']) {
      const source = JSON.stringify({ nodes: [card], edges: [] }, null, indent) + '\n'
      expect(applyBoardEdits(source, [same])).toBe(source)
      expect(applyBoardEdits(source, [moved])).toBe(
        JSON.stringify({ nodes: [{ ...card, x: 10 }], edges: [] }, null, indent) + '\n'
      )
    }
  })

  it('1 行で書かれた空の盤面に足すと、アプリが作る盤面と同じ 2 文字の空白で書く。最後の改行は元のまま', () => {
    const add: BoardEdit = {
      type: 'add-card',
      id: 'a',
      text: 'A',
      x: 0,
      y: 0,
      width: 100,
      height: 50
    }
    const card = { id: 'a', type: 'text', text: 'A', x: 0, y: 0, width: 100, height: 50 }
    for (const [source, before] of [
      ['{}', {}],
      ['{"nodes":[],"edges":[]}\n', { nodes: [], edges: [] }],
      ['{"edges": [], "custom": 1}', { edges: [], custom: 1 }]
    ] as const) {
      const ending = source.endsWith('\n') ? '\n' : ''
      expect(applyBoardEdits(source, [add])).toBe(
        JSON.stringify({ ...before, nodes: [card] }, null, 2) + ending
      )
    }
  })

  it('空の盤面に何も足さないときと、中身のある 1 行の盤面に足すときは、1 行のまま書く', () => {
    const source = '{"nodes":[],"edges":[]}'
    expect(applyBoardEdits(source, [{ type: 'remove-node', id: 'none' }])).toBe(source)
    const filled = JSON.stringify({ nodes: [{ id: 'b', type: 'file', file: 'x.md' }], edges: [] })
    const added = applyBoardEdits(filled, [
      { type: 'add-card', id: 'a', text: 'A', x: 0, y: 0, width: 100, height: 50 }
    ])
    expect(added).not.toContain('\n')
    expect(JSON.parse(added).nodes.map((node: { id: string }) => node.id)).toEqual(['b', 'a'])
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

  it('並べ方のある枠を足すと、layout を位置と大きさの後に flow・gap・padding の順で書く', () => {
    const result = applyBoardEdits(JSON.stringify({ nodes: [] }), [
      {
        type: 'add-frame',
        id: 'h',
        label: '',
        x: 0,
        y: 0,
        width: 340,
        height: 120,
        layout: { padding: 20, gap: 40, flow: 'row' } as never
      }
    ])
    const frame = JSON.parse(result).nodes[0]
    expect(Object.keys(frame)).toEqual(['id', 'type', 'x', 'y', 'width', 'height', 'layout'])
    expect(JSON.stringify(frame.layout)).toBe('{"flow":"row","gap":40,"padding":20}')
  })

  it('stretch は flow・gap・padding の後に true のときだけ書き、自由な置き方の値は flow だけを書く', () => {
    const source = JSON.stringify({
      nodes: [
        { id: 'g', type: 'group' },
        { id: 'h', type: 'group', layout: { flow: 'row', gap: 20, padding: 20, stretch: true } }
      ]
    })
    const result = applyBoardEdits(source, [
      {
        type: 'set-frame-layout',
        id: 'g',
        layout: { stretch: true, flow: 'row', gap: 20, padding: 40 } as never
      },
      { type: 'set-frame-layout', id: 'h', layout: { flow: 'free' } }
    ])
    const [g, h] = JSON.parse(result).nodes
    expect(JSON.stringify(g.layout)).toBe('{"flow":"row","gap":20,"padding":40,"stretch":true}')
    expect(h.layout).toEqual({ flow: 'free' })
  })

  it('格子は flow の次に columns を書く', () => {
    const source = JSON.stringify({ nodes: [{ id: 'g', type: 'group' }] })
    const result = applyBoardEdits(source, [
      {
        type: 'set-frame-layout',
        id: 'g',
        layout: { gap: 20, padding: 40, flow: 'grid', columns: 2 } as never
      }
    ])
    expect(JSON.stringify(JSON.parse(result).nodes[0].layout)).toBe(
      '{"flow":"grid","columns":2,"gap":20,"padding":40}'
    )
  })

  it('列ごとに積むも flow の次に columns を書く', () => {
    const source = JSON.stringify({ nodes: [{ id: 'g', type: 'group' }] })
    const result = applyBoardEdits(source, [
      {
        type: 'set-frame-layout',
        id: 'g',
        layout: { gap: 40, padding: 40, flow: 'stacks', columns: 3 } as never
      }
    ])
    expect(JSON.stringify(JSON.parse(result).nodes[0].layout)).toBe(
      '{"flow":"stacks","columns":3,"gap":40,"padding":40}'
    )
  })

  it('枠の並べ方を書き換え、null なら項目を消す。枠でないノードには書かない', () => {
    const source = JSON.stringify({
      nodes: [
        { id: 'g', type: 'group', layout: { flow: 'column', gap: 40, padding: 40 }, custom: 1 },
        { id: 'h', type: 'group' },
        { id: 'a', type: 'text', text: 'A' }
      ]
    })
    const result = applyBoardEdits(source, [
      { type: 'set-frame-layout', id: 'g', layout: null },
      { type: 'set-frame-layout', id: 'h', layout: { flow: 'row', gap: 20, padding: 20 } },
      { type: 'set-frame-layout', id: 'a', layout: { flow: 'row', gap: 20, padding: 20 } }
    ])
    expect(JSON.parse(result).nodes).toEqual([
      { id: 'g', type: 'group', custom: 1 },
      { id: 'h', type: 'group', layout: { flow: 'row', gap: 20, padding: 20 } },
      { id: 'a', type: 'text', text: 'A' }
    ])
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

describe('moveInStack', () => {
  // 名前が F で始まるものを枠とする
  const items = ['F1', 'F2', 'C1', 'C2', 'C3']
  // overlapping は重なっている 2 つの組
  const move = (
    ids: string[],
    to: StackMove,
    from = items,
    overlapping: string[][] = []
  ): string[] =>
    moveInStack(
      from,
      (item) => ids.includes(item),
      to,
      (item) => item.startsWith('F'),
      (a, b) => overlapping.some((pair) => pair.includes(a) && pair.includes(b))
    )

  it('カードの一番上は並びの末尾、一番下は最初のカードのすぐ前', () => {
    expect(move(['C1'], 'front')).toEqual(['F1', 'F2', 'C2', 'C3', 'C1'])
    expect(move(['C3'], 'back')).toEqual(['F1', 'F2', 'C3', 'C1', 'C2'])
  })

  it('枠の一番上は最後の枠のすぐ後、一番下は並びの先頭', () => {
    expect(move(['F1'], 'front')).toEqual(['F2', 'F1', 'C1', 'C2', 'C3'])
    expect(move(['F2'], 'back')).toEqual(['F2', 'F1', 'C1', 'C2', 'C3'])
  })

  it('まとめて移しても、移すものどうしの順は変えない。枠とカードはそれぞれの中で移す', () => {
    expect(move(['C1', 'C3'], 'front')).toEqual(['F1', 'F2', 'C2', 'C1', 'C3'])
    expect(move(['C3', 'F2', 'C2'], 'back')).toEqual(['F2', 'F1', 'C2', 'C3', 'C1'])
  })

  it('枠とカードが混ざった並びでも、枠は最後の枠のすぐ後、カードは最初のカードのすぐ前に入る', () => {
    expect(move(['F9'], 'front', ['C1', 'F1', 'F9', 'C2'])).toEqual(['C1', 'F1', 'F9', 'C2'])
    expect(move(['C2'], 'back', ['F1', 'C1', 'F2', 'C2'])).toEqual(['F1', 'C2', 'C1', 'F2'])
  })

  it('1 つ上げ下げは、重なっているもののうち一番近いもののすぐ上かすぐ下に移す。重ならないものは越える', () => {
    const overlapping = [['C1', 'C3']]
    expect(move(['C1'], 'forward', items, overlapping)).toEqual(['F1', 'F2', 'C2', 'C3', 'C1'])
    expect(move(['C3'], 'backward', items, overlapping)).toEqual(['F1', 'F2', 'C3', 'C1', 'C2'])
    const twoAbove = [
      ['C1', 'C2'],
      ['C1', 'C3']
    ]
    expect(move(['C1'], 'forward', items, twoAbove)).toEqual(['F1', 'F2', 'C2', 'C1', 'C3'])
  })

  it('重なっているものがその向きになければ動かさない', () => {
    expect(move(['C2'], 'forward', items, [['C1', 'C3']])).toEqual(items)
    expect(move(['C1'], 'backward', items, [['C1', 'C3']])).toEqual(items)
  })

  it('1 つ上げ下げで数えるのは同じ種類だけ。枠とカードが重なっていても越えない', () => {
    const overlapping = [
      ['F1', 'F2'],
      ['F1', 'C1'],
      ['C1', 'F2']
    ]
    expect(move(['F1'], 'forward', items, overlapping)).toEqual(['F2', 'F1', 'C1', 'C2', 'C3'])
    expect(move(['C1'], 'backward', items, overlapping)).toEqual(items)
  })

  it('まとめて 1 つ上げ下げしても、重なっている選んだものどうしの順は変えない', () => {
    // C1 と C2 を選び、どちらも C3 と重なる
    const allOverlap = [
      ['C1', 'C2'],
      ['C1', 'C3'],
      ['C2', 'C3']
    ]
    expect(move(['C1', 'C2'], 'forward', items, allOverlap)).toEqual(['F1', 'F2', 'C3', 'C1', 'C2'])
    // C1 は C2 と C3 に重なり、C2 は C3 に重ならない。C2 は動かず、C1 は C2 を越えられない
    const blocked = [
      ['C1', 'C2'],
      ['C1', 'C3']
    ]
    expect(move(['C1', 'C2'], 'forward', items, blocked)).toEqual(items)
    // C1 は C3 にだけ重なる。重ならない C2 は越えて、C3 のすぐ上に出る
    expect(move(['C1', 'C2'], 'forward', items, [['C1', 'C3']])).toEqual([
      'F1',
      'F2',
      'C2',
      'C3',
      'C1'
    ])
    expect(move(['C2', 'C3'], 'backward', items, allOverlap)).toEqual([
      'F1',
      'F2',
      'C2',
      'C3',
      'C1'
    ])
  })
})

describe('insertInStack', () => {
  // 名前が F で始まるものを枠とする
  const isFrame = (item: string): boolean => item.startsWith('F')

  it('枠は最後の枠のすぐ後、カードは末尾に、足す順のまま入る', () => {
    expect(insertInStack(['F1', 'C1', 'F2', 'C2'], ['C8', 'F8', 'C9', 'F9'], isFrame)).toEqual([
      'F1',
      'C1',
      'F2',
      'F8',
      'F9',
      'C2',
      'C8',
      'C9'
    ])
  })

  it('枠がなければ、足した枠は先頭に入る', () => {
    expect(insertInStack(['C1', 'C2'], ['F8'], isFrame)).toEqual(['F8', 'C1', 'C2'])
    expect(insertInStack([], ['C8', 'F8'], isFrame)).toEqual(['F8', 'C8'])
  })

  it('元の並びは変えない', () => {
    const items = ['F1', 'C1']
    insertInStack(items, ['F8', 'C8'], isFrame)
    expect(items).toEqual(['F1', 'C1'])
  })
})

describe('applyBoardEdits の move-nodes', () => {
  it('ファイルの nodes の並びを移し、枠でない種類（file など）はカードと同じに扱う', () => {
    const source = JSON.stringify({
      nodes: [
        { id: 'g', type: 'group' },
        { id: 'a', type: 'text', text: 'A' },
        { id: 'f', type: 'file', file: 'notes.md' },
        { id: 'h', type: 'group' }
      ]
    })
    const result = applyBoardEdits(source, [
      { type: 'move-nodes', ids: ['f'], to: 'back' },
      { type: 'move-nodes', ids: ['g'], to: 'front' }
    ])
    // f は最初のカード a のすぐ前、g は最後の枠 h のすぐ後に入る
    expect(JSON.parse(result).nodes.map((node: { id: string }) => node.id)).toEqual([
      'f',
      'a',
      'h',
      'g'
    ])
  })

  it('1 つ上げ下げは、ファイルの位置と大きさで重なりを見る。辺が触れているだけなら重ならない', () => {
    const card = (id: string, x: number): object => ({
      id,
      type: 'text',
      text: id,
      x,
      y: 0,
      width: 100,
      height: 100
    })
    const source = JSON.stringify({
      // a と c は重なり、b は a の右の辺に触れているだけ。d は位置がない
      nodes: [card('a', 0), card('b', 100), card('c', 50), { id: 'd', type: 'text', text: 'd' }]
    })
    const ids = (edits: Parameters<typeof applyBoardEdits>[1]): string[] =>
      JSON.parse(applyBoardEdits(source, edits)).nodes.map((node: { id: string }) => node.id)
    expect(ids([{ type: 'move-nodes', ids: ['a'], to: 'forward' }])).toEqual(['b', 'c', 'a', 'd'])
    expect(ids([{ type: 'move-nodes', ids: ['b'], to: 'backward' }])).toEqual(['a', 'b', 'c', 'd'])
    expect(ids([{ type: 'move-nodes', ids: ['d'], to: 'backward' }])).toEqual(['a', 'b', 'c', 'd'])
  })
})

describe('applyBoardEditsWithUndo', () => {
  // アプリが扱わない項目（custom）や種類（file）も入れた盤面
  const source =
    JSON.stringify(
      {
        nodes: [
          { id: 'g', type: 'group', label: '枠', x: 0, y: 0, width: 500, height: 300, custom: 1 },
          { id: 'a', type: 'text', text: 'A', x: 20, y: 20, width: 100, height: 60, color: '1' },
          { id: 'b', type: 'text', text: 'B', x: 60, y: 40, width: 100, height: 60 },
          { id: 'f', type: 'file', file: 'notes.md', x: 600, y: 0, width: 100, height: 60 }
        ],
        edges: [
          {
            id: 'ab',
            fromNode: 'a',
            fromSide: 'right',
            toNode: 'b',
            fromEnd: 'arrow',
            label: 'L',
            x: 1
          },
          { id: 'bf', fromNode: 'b', toNode: 'f' }
        ],
        custom: true
      },
      null,
      2
    ) + '\n'
  const batches: [string, BoardEdit[]][] = [
    ['位置と大きさ', [{ type: 'set-geometry', id: 'a', x: 5, y: 6, width: 70, height: 80 }]],
    [
      'カードを足して色を付ける',
      [
        { type: 'add-card', id: 'n', text: 'N', x: 0, y: 0, width: 10, height: 10 },
        { type: 'set-node-color', id: 'n', color: '2' }
      ]
    ],
    [
      '枠を足す',
      [{ type: 'add-frame', id: 'm', label: '名前', x: 0, y: 0, width: 10, height: 10 }]
    ],
    [
      '並べ方のある枠を足す',
      [
        {
          type: 'add-frame',
          id: 'm',
          label: '',
          x: 0,
          y: 0,
          width: 10,
          height: 10,
          layout: { flow: 'column', gap: 40, padding: 40 }
        }
      ]
    ],
    [
      '枠に並べ方を書く',
      [{ type: 'set-frame-layout', id: 'g', layout: { flow: 'row', gap: 20, padding: 40 } }]
    ],
    ['枠の名前を変える', [{ type: 'set-frame-label', id: 'g', label: '新しい名前' }]],
    ['枠の名前を消す', [{ type: 'set-frame-label', id: 'g', label: ' ' }]],
    [
      '色を消す・線に色を付ける',
      [
        { type: 'set-node-color', id: 'a', color: null },
        { type: 'set-line-color', id: 'ab', color: '3' }
      ]
    ],
    ['最前面へ', [{ type: 'move-nodes', ids: ['a'], to: 'front' }]],
    ['1 つ背面へ', [{ type: 'move-nodes', ids: ['b'], to: 'backward' }]],
    ['書く', [{ type: 'set-text', id: 'a', text: '書き直した' }]],
    ['カードを消す（つながる線も消える）', [{ type: 'remove-node', id: 'b' }]],
    [
      'まとめて消す',
      [
        { type: 'remove-node', id: 'a' },
        { type: 'remove-node', id: 'g' },
        { type: 'remove-line', id: 'bf' }
      ]
    ],
    [
      '線を足して矢印とラベル',
      [
        { type: 'add-line', id: 'l', fromNode: 'a', toNode: 'g' },
        { type: 'set-line-ends', id: 'l', fromEnd: 'arrow', toEnd: 'none' },
        { type: 'set-line-label', id: 'l', label: 'ラベル' }
      ]
    ],
    [
      '線の矢印とラベルを戻す',
      [
        { type: 'set-line-ends', id: 'ab', fromEnd: 'none', toEnd: 'arrow' },
        { type: 'set-line-label', id: 'ab', label: '' }
      ]
    ]
  ]

  it.each(batches)(
    '%s：戻すと元のファイルと同じになり、もう一度戻す（やり直す）と編集後と同じになる',
    (_name, edits) => {
      const after = applyBoardEditsWithUndo(source, edits)
      expect(after.text).not.toBe(source)
      const back = applyBoardEditsWithUndo(after.text, after.undo)
      expect(back.text).toBe(source)
      const redo = applyBoardEditsWithUndo(back.text, back.undo)
      expect(redo.text).toBe(after.text)
      // 外から何も変えていなければ、飛ばす所はない
      expect([after.skipped, back.skipped, redo.skipped]).toEqual([false, false, false])
    }
  )

  it('戻すのは自分が変えた所だけ。あとから外で変えた所は残す', () => {
    const after = applyBoardEditsWithUndo(source, [{ type: 'set-text', id: 'a', text: '自分' }])
    const outside = JSON.parse(after.text)
    outside.nodes[2].text = '外で書いた'
    outside.nodes.push({ id: 'z', type: 'text', text: 'Z', x: 0, y: 0, width: 1, height: 1 })
    const back = JSON.parse(applyBoardEdits(JSON.stringify(outside), after.undo))
    expect(back.nodes.map((node: { text?: string }) => node.text)).toEqual([
      undefined,
      'A',
      '外で書いた',
      undefined,
      'Z'
    ])
  })

  it('並びを戻しても、あとから外で足したノードの位置は変えない', () => {
    const after = applyBoardEditsWithUndo(source, [{ type: 'move-nodes', ids: ['a'], to: 'front' }])
    const outside = JSON.parse(after.text)
    outside.nodes.splice(1, 0, {
      id: 'z',
      type: 'text',
      text: 'Z',
      x: 0,
      y: 0,
      width: 1,
      height: 1
    })
    const back = JSON.parse(applyBoardEdits(JSON.stringify(outside), after.undo))
    expect(back.nodes.map((node: { id: string }) => node.id)).toEqual(['g', 'z', 'a', 'b', 'f'])
  })

  it('戻す相手が外で消えていたら、その分は何もしない。線は両端のノードがなければ戻さない', () => {
    const removed = applyBoardEditsWithUndo(source, [{ type: 'remove-node', id: 'b' }])
    const edited = applyBoardEditsWithUndo(source, [{ type: 'set-text', id: 'a', text: 'x' }])
    const withoutA = applyBoardEdits(source, [{ type: 'remove-node', id: 'a' }])
    // b を戻しても、線 ab は a がないので戻らない。a の中身を戻す編集は捨てる
    const back = JSON.parse(applyBoardEdits(withoutA, [...removed.undo, ...edited.undo]))
    expect(back.nodes.map((node: { id: string }) => node.id)).toEqual(['g', 'b', 'f'])
    expect(back.edges.map((line: { id: string }) => line.id)).toEqual(['bf'])
  })
})

describe('取り消しと、自分の操作の後の外からの変更', () => {
  interface Board {
    nodes: Record<string, unknown>[]
    edges: Record<string, unknown>[]
  }
  const card = (id: string, fields: Record<string, unknown> = {}): Record<string, unknown> => ({
    id,
    type: 'text',
    text: id.toUpperCase(),
    x: 0,
    y: 0,
    width: 100,
    height: 60,
    ...fields
  })
  const start: Board = {
    nodes: [card('a'), card('b', { x: 200 })],
    edges: [{ id: 'ab', fromNode: 'a', toNode: 'b' }]
  }
  const text = (board: Board): string => JSON.stringify(board, null, 2) + '\n'
  const read = (source: string): Board => JSON.parse(source)

  /** 自分の操作（edits）を当て、外の変更（outside）を足してから、取り消す。やり直しの結果も返す */
  function undoAfterOutside(
    edits: BoardEdit[],
    outside: (board: Board) => void,
    board: Board = start
  ): { undone: Board; skipped: boolean; redo: BoardEdit[] } {
    const after = applyBoardEditsWithUndo(text(board), edits)
    const changed = read(after.text)
    outside(changed)
    const back = applyBoardEditsWithUndo(text(changed), after.undo)
    return { undone: read(back.text), skipped: back.skipped, redo: back.undo }
  }
  const node = (board: Board, id: string): Record<string, unknown> | undefined =>
    board.nodes.find((item) => item.id === id)

  it('自分が書いた文字を外が書き直していたら、文字は戻さず、飛ばしたと知らせる', () => {
    const result = undoAfterOutside([{ type: 'set-text', id: 'a', text: '自分' }], (board) => {
      node(board, 'a')!.text = '外から'
    })
    expect(node(result.undone, 'a')!.text).toBe('外から')
    expect(result.skipped).toBe(true)
    // 戻さなかったので、やり直すものもない
    expect(result.redo).toEqual([])
  })

  it('まとめて動かした後に外が b だけ動かしたら、a だけ戻す。やり直すと a だけ動く', () => {
    const edits: BoardEdit[] = [
      { type: 'set-geometry', id: 'a', x: 10, y: 10, width: 100, height: 60 },
      { type: 'set-geometry', id: 'b', x: 210, y: 10, width: 100, height: 60 }
    ]
    const result = undoAfterOutside(edits, (board) => {
      node(board, 'b')!.x = 500
    })
    expect([node(result.undone, 'a')!.x, node(result.undone, 'a')!.y]).toEqual([0, 0])
    // b は外が置いた位置のまま（外が変えたのは x だけでも、y も戻さない）
    expect([node(result.undone, 'b')!.x, node(result.undone, 'b')!.y]).toEqual([500, 10])
    expect(result.skipped).toBe(true)
    const redone = read(applyBoardEdits(text(result.undone), result.redo))
    expect([node(redone, 'a')!.x, node(redone, 'b')!.x]).toEqual([10, 500])
  })

  it('位置は x と y をまとめて扱う：自分が横に動かした後に外が縦に動かしたら、位置は戻さない', () => {
    const result = undoAfterOutside(
      [{ type: 'set-geometry', id: 'a', x: 30, y: 0, width: 100, height: 60 }],
      (board) => {
        node(board, 'a')!.y = 90
      }
    )
    expect(node(result.undone, 'a')).toMatchObject({ x: 30, y: 90 })
    expect(result.skipped).toBe(true)
  })

  it('線の両端の形はまとめて扱う：外が片側だけ変えていたら、もう片側も戻さない', () => {
    const result = undoAfterOutside(
      [{ type: 'set-line-ends', id: 'ab', fromEnd: 'arrow', toEnd: 'arrow' }],
      (board) => {
        board.edges[0].toEnd = 'none'
      }
    )
    expect(result.undone.edges[0]).toMatchObject({ fromEnd: 'arrow', toEnd: 'none' })
    expect(result.skipped).toBe(true)
  })

  it('動かした後に外が大きさを変えたら、位置だけ戻す。大きさは自分が変えていないので知らせない', () => {
    const result = undoAfterOutside(
      [{ type: 'set-geometry', id: 'a', x: 30, y: 40, width: 100, height: 60 }],
      (board) => {
        node(board, 'a')!.width = 300
      }
    )
    expect(node(result.undone, 'a')).toMatchObject({ x: 0, y: 0, width: 300 })
    expect(result.skipped).toBe(false)
  })

  it('外が別のカードだけを変えていたら、ふつうに戻す', () => {
    const result = undoAfterOutside([{ type: 'set-text', id: 'a', text: '自分' }], (board) => {
      node(board, 'b')!.text = '外から'
    })
    expect([node(result.undone, 'a')!.text, node(result.undone, 'b')!.text]).toEqual([
      'A',
      '外から'
    ])
    expect(result.skipped).toBe(false)
  })

  it('足したカードを外が書き直していたら、消さない', () => {
    const add: BoardEdit = {
      type: 'add-card',
      id: 'n',
      text: '',
      x: 0,
      y: 0,
      width: 10,
      height: 10
    }
    const result = undoAfterOutside([add], (board) => {
      node(board, 'n')!.text = '外から'
    })
    expect(node(result.undone, 'n')?.text).toBe('外から')
    expect(result.skipped).toBe(true)
  })

  it('足したカードに外から線がつながっていたら、消さない', () => {
    const add: BoardEdit = {
      type: 'add-card',
      id: 'n',
      text: 'N',
      x: 0,
      y: 0,
      width: 10,
      height: 10
    }
    const result = undoAfterOutside([add], (board) => {
      board.edges.push({ id: 'bn', fromNode: 'b', toNode: 'n' })
    })
    expect(node(result.undone, 'n')).toBeDefined()
    expect(result.undone.edges.map((line) => line.id)).toEqual(['ab', 'bn'])
    expect(result.skipped).toBe(true)
  })

  it('足して書いたカード（1 回分にまとめた操作）は、外が触っていなければ消える', () => {
    const added = applyBoardEditsWithUndo(text(start), [
      { type: 'add-card', id: 'n', text: '', x: 0, y: 0, width: 10, height: 10 }
    ])
    const written = applyBoardEditsWithUndo(added.text, [
      { type: 'set-text', id: 'n', text: '自分' }
    ])
    // 取り消しの記録と同じく、続きの操作から先に戻す
    const back = applyBoardEditsWithUndo(written.text, [...written.undo, ...added.undo])
    expect(back.text).toBe(text(start))
    expect(back.skipped).toBe(false)
  })

  it('足したカードを外が項目の並びだけ変えて書いても、中身が同じなら消す', () => {
    const add: BoardEdit = {
      type: 'add-card',
      id: 'n',
      text: 'N',
      x: 0,
      y: 0,
      width: 10,
      height: 10
    }
    const result = undoAfterOutside([add], (board) => {
      const index = board.nodes.findIndex((item) => item.id === 'n')
      const { id, ...rest } = board.nodes[index]
      board.nodes[index] = { ...rest, id }
    })
    expect(node(result.undone, 'n')).toBeUndefined()
    expect(result.skipped).toBe(false)
  })

  it('足したカードが外で消されていたら、何もせず知らせもしない', () => {
    const add: BoardEdit = {
      type: 'add-card',
      id: 'n',
      text: 'N',
      x: 0,
      y: 0,
      width: 10,
      height: 10
    }
    const result = undoAfterOutside([add], (board) => {
      board.nodes = board.nodes.filter((item) => item.id !== 'n')
    })
    expect(result.undone.nodes.map((item) => item.id)).toEqual(['a', 'b'])
    expect(result.skipped).toBe(false)
  })

  it('足した線に外がラベルを付けていたら、消さない', () => {
    const result = undoAfterOutside(
      [{ type: 'add-line', id: 'ba', fromNode: 'b', toNode: 'a' }],
      (board) => {
        board.edges[1].label = '外から'
      }
    )
    expect(result.undone.edges.map((line) => line.id)).toEqual(['ab', 'ba'])
    expect(result.skipped).toBe(true)
  })

  it('消したカードと同じ id のカードを外が足していたら、戻さない', () => {
    const result = undoAfterOutside([{ type: 'remove-node', id: 'b' }], (board) => {
      board.nodes.push(card('b', { text: '外から' }))
    })
    expect(result.undone.nodes.filter((item) => item.id === 'b')).toEqual([
      card('b', { text: '外から' })
    ])
    expect(result.skipped).toBe(true)
  })

  it('動かしたカードが外で消されていたら、戻せないことを知らせる', () => {
    const result = undoAfterOutside(
      [{ type: 'set-geometry', id: 'a', x: 30, y: 40, width: 100, height: 60 }],
      (board) => {
        board.nodes = board.nodes.filter((item) => item.id !== 'a')
      }
    )
    expect(result.undone.nodes.map((item) => item.id)).toEqual(['b'])
    expect(result.skipped).toBe(true)
  })

  it('重なりの順を変えた後に外が並べ替えていたら、順は戻さない', () => {
    const board: Board = { nodes: [card('a'), card('b'), card('c')], edges: [] }
    const result = undoAfterOutside(
      [{ type: 'move-nodes', ids: ['a'], to: 'front' }],
      (changed) => {
        changed.nodes.reverse()
      },
      board
    )
    expect(result.undone.nodes.map((item) => item.id)).toEqual(['a', 'c', 'b'])
    expect(result.skipped).toBe(true)
  })

  it('やり直すときも、取り消した後に外から変わった所は当てない', () => {
    const after = applyBoardEditsWithUndo(text(start), [
      { type: 'set-text', id: 'a', text: '自分' }
    ])
    const back = applyBoardEditsWithUndo(after.text, after.undo)
    const changed = read(back.text)
    node(changed, 'a')!.text = '外から'
    const redo = applyBoardEditsWithUndo(text(changed), back.undo)
    expect(node(read(redo.text), 'a')!.text).toBe('外から')
    expect(redo.skipped).toBe(true)
  })
})

describe('toBoardEdits', () => {
  it('取り消しの編集を受け取る。戻せる項目でないもの（id や type）は受け取らない', () => {
    const edits = [
      { type: 'restore-node', node: { id: 'a', type: 'text', extra: 1 }, index: 2 },
      { type: 'restore-line', line: { id: 'l', fromNode: 'a', toNode: 'b' }, index: 0 },
      { type: 'restore-order', ids: ['b', 'a'], expect: ['a', 'b'] },
      {
        type: 'restore-fields',
        target: 'node',
        id: 'a',
        set: { text: 'A' },
        unset: ['color'],
        order: ['id', 'text'],
        expect: { set: { text: 'B', color: '1' }, unset: [] }
      },
      { type: 'remove-node', id: 'a', expect: { id: 'a', type: 'text', text: 'A' } },
      { type: 'remove-line', id: 'l', expect: { id: 'l', fromNode: 'a', toNode: 'b' } }
    ]
    expect(toBoardEdits(edits)).toEqual(edits)
    const restore = {
      type: 'restore-fields',
      target: 'node',
      id: 'a',
      unset: [],
      order: [],
      expect: { set: {}, unset: [] }
    }
    expect(() => toBoardEdits([{ ...restore, set: { id: 'b' } }])).toThrow()
    expect(() => toBoardEdits([{ ...restore, set: {}, unset: ['type'] }])).toThrow()
    expect(() =>
      toBoardEdits([{ ...restore, set: {}, expect: { set: { id: 'b' }, unset: [] } }])
    ).toThrow()
    // 比べる値（expect）のない取り消しの編集は受け取らない
    expect(() => toBoardEdits([{ ...restore, set: {}, expect: undefined }])).toThrow()
    expect(() => toBoardEdits([{ type: 'restore-order', ids: ['a'] }])).toThrow()
    // 足した直後の形は、消すものと同じ id のものだけ
    expect(() => toBoardEdits([{ type: 'remove-node', id: 'a', expect: { id: 'b' } }])).toThrow()
    expect(() => toBoardEdits([{ type: 'restore-node', node: { id: 'a' }, index: -1 }])).toThrow()
  })

  it('アプリが置いたノードの編集（place-node）は、位置と大きさがそろっているものだけを受け取る', () => {
    const place = { type: 'place-node', id: 'a', x: 1, y: 2, width: 3, height: 4 }
    expect(toBoardEdits([{ ...place, extra: true }])).toEqual([place])
    expect(() => toBoardEdits([{ ...place, height: undefined }])).toThrow()
  })

  it('重なりの順の移し先は、front・forward・backward・back だけを受け取る', () => {
    for (const to of ['front', 'forward', 'backward', 'back']) {
      expect(toBoardEdits([{ type: 'move-nodes', ids: ['a'], to }])).toEqual([
        { type: 'move-nodes', ids: ['a'], to }
      ])
    }
    expect(() => toBoardEdits([{ type: 'move-nodes', ids: ['a'], to: 'top' }])).toThrow()
  })

  it('枠の並べ方は、読める値か null だけを受け取る（省いた gap・padding は 40 にする）', () => {
    const add = { type: 'add-frame', id: 'g', label: '', x: 0, y: 0, width: 10, height: 10 }
    expect(toBoardEdits([add, { ...add, layout: { flow: 'row' } }])).toEqual([
      add,
      { ...add, layout: { flow: 'row', gap: 40, padding: 40 } }
    ])
    expect(() => toBoardEdits([{ ...add, layout: { flow: 'grid' } }])).toThrow()
    const set = { type: 'set-frame-layout', id: 'g' }
    expect(
      toBoardEdits([
        { ...set, layout: null },
        { ...set, layout: { flow: 'column', gap: 0, padding: 20 } }
      ])
    ).toEqual([
      { ...set, layout: null },
      { ...set, layout: { flow: 'column', gap: 0, padding: 20 } }
    ])
    expect(() => toBoardEdits([set])).toThrow()
    expect(() => toBoardEdits([{ ...set, layout: { flow: 'row', gap: -5 } }])).toThrow()
    // 取り消しで layout を前の値に戻せる
    const restore = {
      type: 'restore-fields',
      target: 'node',
      id: 'g',
      set: { layout: { flow: 'row', gap: 20, padding: 20 } },
      unset: [],
      order: ['id', 'type', 'layout'],
      expect: { set: {}, unset: ['layout'] }
    }
    expect(toBoardEdits([restore])).toEqual([restore])
  })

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
