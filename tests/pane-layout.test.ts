import { describe, expect, it } from 'vitest'
import {
  EMPTY_LAYOUT,
  activeBoard,
  closePane,
  closeTab,
  focusPane,
  keepBoards,
  moveTab,
  openBoard,
  selectTab,
  splitPane,
  type PaneLayout
} from '../src/renderer/board-panes/pane-layout'

// 書き方：画面を | で区切り、タブを空白で並べる。* は表のタブ、先頭の > は使っている画面、空の画面は -
// 例："> a* b | c*" は、左に a（表）と b、右に c（表）、左を使っている
function parse(text: string): PaneLayout {
  const parts = text.split('|').map((part) => part.trim())
  const panes = parts.map((part) => {
    const words = part
      .replace(/^>\s*/, '')
      .split(/\s+/)
      .filter((w) => w !== '' && w !== '-')
    return {
      tabs: words.map((w) => w.replace('*', '')),
      current: words.find((w) => w.endsWith('*'))?.replace('*', '') ?? null
    }
  })
  return {
    panes,
    active: Math.max(
      parts.findIndex((part) => part.startsWith('>')),
      0
    )
  }
}

function show(layout: PaneLayout): string {
  return layout.panes
    .map((pane, i) => {
      const tabs = pane.tabs.map((tab) => (tab === pane.current ? `${tab}*` : tab)).join(' ')
      return `${i === layout.active ? '> ' : ''}${tabs === '' ? '-' : tabs}`
    })
    .join(' | ')
}

describe('openBoard', () => {
  it('空の画面に開くとタブができて表になる', () => {
    expect(show(openBoard(EMPTY_LAYOUT, 'a'))).toBe('> a*')
  })
  it('表のタブのすぐ右に足す', () => {
    expect(show(openBoard(parse('> a* b'), 'c'))).toBe('> a c* b')
  })
  it('同じ画面にあれば、そのタブを表にするだけ', () => {
    expect(show(openBoard(parse('> a* b'), 'b'))).toBe('> a b*')
  })
  it('もう一方の画面にあれば、使っている画面へ移す', () => {
    expect(show(openBoard(parse('> a* | b* c'), 'b'))).toBe('> a b* | c*')
  })
  it('移したことで空になった画面は閉じる', () => {
    expect(show(openBoard(parse('a* | > -'), 'a'))).toBe('> a*')
  })
})

describe('selectTab・focusPane', () => {
  it('タブを押すと表になり、その画面を使う', () => {
    expect(show(selectTab(parse('> a* | b* c'), 1, 'c'))).toBe('a* | > b c*')
  })
  it('画面の中を押すと、その画面を使う', () => {
    expect(show(focusPane(parse('> a* | b*'), 1))).toBe('a* | > b*')
  })
})

describe('closeTab', () => {
  it('表のタブを閉じると右隣、なければ左隣が表になる', () => {
    expect(show(closeTab(parse('> a b* c'), 0, 'b'))).toBe('> a c*')
    expect(show(closeTab(parse('> a b c*'), 0, 'c'))).toBe('> a b*')
  })
  it('裏のタブを閉じても表は変わらない', () => {
    expect(show(closeTab(parse('> a* b'), 0, 'b'))).toBe('> a*')
  })
  it('1 画面の最後のタブを閉じると、空の画面が残る', () => {
    expect(show(closeTab(parse('> a*'), 0, 'a'))).toBe('> -')
  })
  it('2 画面のとき、最後のタブを閉じた画面は閉じ、残った方を使う', () => {
    expect(show(closeTab(parse('a* b | > c*'), 1, 'c'))).toBe('> a* b')
    expect(show(closeTab(parse('a* | > b* c'), 0, 'a'))).toBe('> b* c')
  })
})

describe('splitPane・closePane', () => {
  it('分けると空の右の画面ができて、そちらを使う', () => {
    expect(show(splitPane(parse('> a* b')))).toBe('a* b | > -')
  })
  it('もう 2 画面なら分けない', () => {
    expect(show(splitPane(parse('> a* | b*')))).toBe('> a* | b*')
  })
  it('分けたばかりの空の画面は、ほかの操作では閉じない', () => {
    expect(show(closeTab(parse('a* b | > -'), 0, 'b'))).toBe('a* | > -')
  })
  it('画面を閉じると、そのタブをもう一方の画面の後ろへ移す', () => {
    expect(show(closePane(parse('a* | > b* c'), 1))).toBe('> a* b c')
    expect(show(closePane(parse('> - | b* c'), 1))).toBe('> b* c')
  })
})

describe('moveTab', () => {
  it('2 画面のとき、もう一方の画面へ移して表にし、そちらを使う', () => {
    expect(show(moveTab(parse('> a* b | c*'), 'b', 1))).toBe('a* | > c b*')
  })
  it('分けたばかりの空の画面へも移せる', () => {
    expect(show(moveTab(parse('> a* b | -'), 'b', 1))).toBe('a* | > b*')
  })
  it('最後のタブを移した画面は閉じる', () => {
    expect(show(moveTab(parse('> a* | c*'), 'a', 1))).toBe('> c a*')
  })
  it('1 画面のとき、画面の数を渡すと右に分けて移す', () => {
    expect(show(moveTab(parse('> a b*'), 'b', 1))).toBe('a* | > b*')
  })
  it('1 画面でタブが 1 つなら分けない', () => {
    expect(show(moveTab(parse('> a*'), 'a', 1))).toBe('> a*')
  })
  it('同じ画面や、ない画面へは移さない', () => {
    expect(show(moveTab(parse('> a* b | c*'), 'b', 0))).toBe('> a* b | c*')
    expect(show(moveTab(parse('> a* b | c*'), 'b', 2))).toBe('> a* b | c*')
    expect(show(moveTab(parse('> a* b | c*'), 'x', 1))).toBe('> a* b | c*')
  })
})

describe('keepBoards', () => {
  it('一覧から消えた盤面のタブを閉じ、空になった画面も閉じる', () => {
    expect(show(keepBoards(parse('> a* b | c*'), new Set(['b'])))).toBe('> b*')
  })
  it('全部消えたら空の画面 1 つ', () => {
    expect(show(keepBoards(parse('> a* | c*'), new Set()))).toBe('> -')
  })
})

describe('activeBoard', () => {
  it('使っている画面の表のタブ', () => {
    expect(activeBoard(parse('a* | > b c*'))).toBe('c')
    expect(activeBoard(parse('a* | > -'))).toBeNull()
  })
})
