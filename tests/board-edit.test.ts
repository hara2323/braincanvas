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

describe('toBoardEdits', () => {
  it('取り消しの編集を受け取る。戻せる項目でないもの（id や type）は受け取らない', () => {
    const edits = [
      { type: 'restore-node', node: { id: 'a', type: 'text', extra: 1 }, index: 2 },
      { type: 'restore-line', line: { id: 'l', fromNode: 'a', toNode: 'b' }, index: 0 },
      { type: 'restore-order', ids: ['b', 'a'] },
      {
        type: 'restore-fields',
        target: 'node',
        id: 'a',
        set: { text: 'A' },
        unset: ['color'],
        order: ['id', 'text']
      }
    ]
    expect(toBoardEdits(edits)).toEqual(edits)
    const restore = { type: 'restore-fields', target: 'node', id: 'a', unset: [], order: [] }
    expect(() => toBoardEdits([{ ...restore, set: { id: 'b' } }])).toThrow()
    expect(() => toBoardEdits([{ ...restore, set: {}, unset: ['type'] }])).toThrow()
    expect(() => toBoardEdits([{ type: 'restore-node', node: { id: 'a' }, index: -1 }])).toThrow()
  })

  it('重なりの順の移し先は、front・forward・backward・back だけを受け取る', () => {
    for (const to of ['front', 'forward', 'backward', 'back']) {
      expect(toBoardEdits([{ type: 'move-nodes', ids: ['a'], to }])).toEqual([
        { type: 'move-nodes', ids: ['a'], to }
      ])
    }
    expect(() => toBoardEdits([{ type: 'move-nodes', ids: ['a'], to: 'top' }])).toThrow()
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
