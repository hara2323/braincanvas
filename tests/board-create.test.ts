import { describe, expect, it } from 'vitest'
import { boardNameProblem, EMPTY_BOARD_TEXT } from '../src/board/board-create'
import { parseBoard } from '../src/board/board-file'

describe('boardNameProblem', () => {
  it('日本語や空白を含む名前は使える。前後の空白は見ない', () => {
    expect(boardNameProblem('api の流れ')).toBeNull()
    expect(boardNameProblem('  ideas  ')).toBeNull()
  })

  it('空、ファイル名に使えない文字、先頭の「.」、長すぎる名前は理由を返す', () => {
    expect(boardNameProblem('   ')).toBe('名前を書いてください')
    for (const name of ['a/b', 'a\\b', 'a:b', 'a*b', 'a?b', 'a"b', 'a<b', 'a>b', 'a|b', 'a\tb']) {
      expect(boardNameProblem(name)).toMatch(/^名前に使えない文字があります/)
    }
    expect(boardNameProblem('.hidden')).toBe('名前の先頭に「.」は使えません')
    expect(boardNameProblem('あ'.repeat(83))).toBe('名前が長すぎます')
    expect(boardNameProblem('あ'.repeat(82))).toBeNull()
  })
})

describe('EMPTY_BOARD_TEXT', () => {
  it('カードも線もない盤面として読める', () => {
    expect(parseBoard(EMPTY_BOARD_TEXT)).toEqual({ nodes: [], edges: [] })
  })
})
