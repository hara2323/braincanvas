import { describe, expect, it } from 'vitest'
import { applyBoardEdits } from '../src/board/board-edit'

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
})
