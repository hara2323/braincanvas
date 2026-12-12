import { describe, expect, it } from 'vitest'
import { pasteEdits, pickCopy, placeCopy, readCopy, toCopyText } from '../src/board/board-copy'
import { applyBoardEdits } from '../src/board/board-edit'
import { parseBoard } from '../src/board/board-file'
import type { Board } from '../src/board/board-model'

const board: Board = {
  nodes: [
    {
      id: 'f',
      type: 'group',
      label: '調べること',
      x: 0,
      y: 0,
      width: 400,
      height: 300,
      color: '4',
      layout: { flow: 'row', gap: 20, padding: 40 }
    },
    { id: 'a', type: 'text', text: 'A', x: 20, y: 40, width: 100, height: 60, color: '1' },
    { id: 'b', type: 'text', text: 'B', x: 200, y: 40, width: 100, height: 60 },
    { id: 'c', type: 'text', text: 'C', x: 600, y: 0, width: 100, height: 60 }
  ],
  edges: [
    {
      id: 'ab',
      fromNode: 'a',
      fromSide: 'right',
      fromEnd: 'arrow',
      toNode: 'b',
      toSide: 'left',
      toEnd: 'arrow',
      label: '次に',
      color: '2'
    },
    { id: 'bc', fromNode: 'b', fromEnd: 'none', toNode: 'c', toEnd: 'arrow' }
  ]
}

describe('pickCopy', () => {
  it('ids のノードを盤面の並びのまま抜き出し、線は両端とも入っているものだけ', () => {
    const copy = pickCopy(board, new Set(['b', 'a', 'f']))
    expect(copy.nodes.map((node) => node.id)).toEqual(['f', 'a', 'b'])
    expect(copy.edges.map((line) => line.id)).toEqual(['ab'])
  })
})

describe('toCopyText と readCopy', () => {
  it('コピーした文字を読むと、同じものに戻る', () => {
    const copy = pickCopy(board, new Set(['f', 'a', 'b']))
    expect(readCopy(toCopyText(copy))).toEqual(copy)
  })

  it('JSON Canvas の形でない文字や、カードも枠もない文字は null', () => {
    expect(readCopy('ふつうの文字')).toBeNull()
    expect(readCopy('123')).toBeNull()
    expect(readCopy('{"nodes": [], "edges": []}')).toBeNull()
    expect(readCopy('{"nodes": [{"id": "x", "type": "file", "file": "a.md"}]}')).toBeNull()
  })

  it('id が重なっているノード（id のないものが 2 つ以上も）がある文字は null', () => {
    const card = '"type": "text", "text": "A", "x": 0, "y": 0, "width": 100, "height": 60'
    expect(readCopy(`{"nodes": [{${card}}, {${card}}]}`)).toBeNull()
    expect(readCopy(`{"nodes": [{"id": "a", ${card}}, {"id": "a", ${card}}]}`)).toBeNull()
  })
})

describe('placeCopy', () => {
  const copy = pickCopy(board, new Set(['f', 'a', 'b']))
  const used = new Set(['f', 'a', 'b', 'c', 'ab', 'bc'])
  const placed = placeCopy(copy, { x: 1000, y: 1000 }, used)

  it('ノードと線に、使っている id と重ならない別々の id を付け、線の両端を新しい id につなぎ直す', () => {
    const ids = [...placed.nodes, ...placed.edges].map((item) => item.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.some((id) => used.has(id))).toBe(false)
    const [frame, a, b] = placed.nodes
    expect(placed.edges[0]).toMatchObject({ fromNode: a.id, toNode: b.id })
    expect(frame.type).toBe('group')
  })

  it('全体の真ん中を center に動かし、大きさ・中身・色・名前はそのまま', () => {
    // コピーしたものの全体は (0,0)〜(400,300)。真ん中 (200,150) を (1000,1000) に動かす
    expect(placed.nodes.map(({ x, y }) => [x, y])).toEqual([
      [800, 850],
      [820, 890],
      [1000, 890]
    ])
    expect(placed.nodes[0]).toMatchObject({
      width: 400,
      height: 300,
      label: '調べること',
      color: '4'
    })
    expect(placed.nodes[1]).toMatchObject({ text: 'A', color: '1' })
  })

  it('線の辺は落とし、端の形・ラベル・色は残す', () => {
    expect(placed.edges[0]).not.toHaveProperty('fromSide')
    expect(placed.edges[0]).not.toHaveProperty('toSide')
    expect(placed.edges[0]).toMatchObject({
      fromEnd: 'arrow',
      toEnd: 'arrow',
      label: '次に',
      color: '2'
    })
  })
})

describe('pasteEdits', () => {
  it('ファイルに書くと、枠は最後の枠のすぐ後、カードは末尾に入り、読み直すと貼ったもの（枠の並べ方も）と同じになる', () => {
    const source = JSON.stringify({
      nodes: [
        { id: 'g', type: 'group', x: 0, y: 0, width: 10, height: 10 },
        { id: 'z', type: 'text', text: 'Z', x: 0, y: 0, width: 10, height: 10 }
      ],
      edges: []
    })
    const placed = placeCopy(pickCopy(board, new Set(['f', 'a', 'b'])), { x: 0, y: 0 }, new Set())
    const result = parseBoard(applyBoardEdits(source, pasteEdits(placed)))
    const [frame, a, b] = placed.nodes
    expect(result.nodes.map((node) => node.id)).toEqual(['g', frame.id, 'z', a.id, b.id])
    expect(result.nodes.slice(3)).toEqual(placed.nodes.slice(1))
    expect(result.nodes[1]).toEqual(frame)
    expect(result.edges).toEqual(placed.edges)
  })
})
