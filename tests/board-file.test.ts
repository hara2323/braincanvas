import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseBoard } from '../src/board/board-file'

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
})
