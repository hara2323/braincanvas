import { describe, expect, it } from 'vitest'
import type { Board, BoardNode, Card, Frame, FrameLayout } from '../src/board/board-model'
import { FlowLayout, MIN_FRAME_WIDTH, type FreeSpot } from '../src/board/flow-layout'
import type { FlowFrameLayout } from '../src/board/board-model'

const card = (id: string, x: number, y: number, height = 100, width = 260): Card => ({
  id,
  type: 'text',
  text: id,
  x,
  y,
  width,
  height
})
const frame = (
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  label?: string
): Frame => ({ id, type: 'group', x, y, width, height, ...(label === undefined ? {} : { label }) })
const board = (...nodes: BoardNode[]): Board => ({ nodes, edges: [] })

/** id のノードの [x, y, width, height] */
function boxOf(layout: FlowLayout, id: string): number[] {
  const node = layout.node(id)
  if (node === undefined) throw new Error(`${id} がない`)
  return [node.x, node.y, node.width, node.height]
}

// 縦 1 列の枠：カード a・b・c（高さ 100、間 40）、下の余白 20
const column = (): Board =>
  board(frame('F', 0, 0, 340, 440), card('a', 40, 40), card('b', 40, 180), card('c', 40, 320))

describe('FlowLayout：縦 1 列', () => {
  it('末尾に足すと、最後のものの下に、並びの間隔をあけて置き、枠を伸ばす（下の余白はそのまま）', () => {
    const layout = new FlowLayout(column())
    layout.addNode(card('n', 0, 0, 60), 'F', 3)
    expect(boxOf(layout, 'n')).toEqual([40, 460, 260, 60])
    expect(boxOf(layout, 'F')).toEqual([0, 0, 340, 540])
    expect(layout.children('F')).toEqual(['a', 'b', 'c', 'n'])
  })

  it('先頭や途中に足すと、後ろのものだけを、足した分と間隔だけずらす', () => {
    const layout = new FlowLayout(column())
    layout.addNode(card('n', 0, 0, 60), 'F', 1)
    expect(boxOf(layout, 'a')).toEqual([40, 40, 260, 100])
    expect(boxOf(layout, 'n')).toEqual([40, 180, 260, 60])
    expect(boxOf(layout, 'b')[1]).toBe(280)
    expect(boxOf(layout, 'c')[1]).toBe(420)
    expect(boxOf(layout, 'F')[3]).toBe(540)
  })

  it('間が空いていれば、後ろのものを動かさずに入れる。足すときの間隔は 40 を超えない', () => {
    const layout = new FlowLayout(
      board(frame('F', 0, 0, 340, 700), card('a', 40, 40), card('b', 40, 500))
    )
    layout.addNode(card('n', 0, 0, 60), 'F', 1)
    expect(boxOf(layout, 'n')[1]).toBe(180)
    expect(boxOf(layout, 'b')[1]).toBe(500)
    expect(boxOf(layout, 'F')[3]).toBe(700)
  })

  it('詰めた並びには詰めて足す（間隔の下限は 20）', () => {
    const layout = new FlowLayout(
      board(frame('F', 0, 0, 340, 400), card('a', 40, 40), card('b', 40, 150))
    )
    layout.addNode(card('n', 0, 0, 60), 'F', 2)
    expect(boxOf(layout, 'n')[1]).toBe(270)
  })

  it('抜くと、後ろのものを抜いた所に寄せ、枠を縮める', () => {
    const layout = new FlowLayout(column())
    layout.removeWithContents('b')
    expect(boxOf(layout, 'c')[1]).toBe(180)
    expect(boxOf(layout, 'F')[3]).toBe(300)
    expect(layout.node('b')).toBeUndefined()
  })

  it('高さが変わると、後ろのものをその分ずらし、枠も伸び縮みさせる', () => {
    const layout = new FlowLayout(column())
    layout.resize('a', { height: 150 })
    expect(boxOf(layout, 'b')[1]).toBe(230)
    expect(boxOf(layout, 'c')[1]).toBe(370)
    expect(boxOf(layout, 'F')[3]).toBe(490)
    layout.resize('a', { height: 60 })
    expect(boxOf(layout, 'b')[1]).toBe(140)
    expect(boxOf(layout, 'F')[3]).toBe(400)
  })

  it('名前のある枠を足すときは、名前の分の間隔（40）をあける', () => {
    const layout = new FlowLayout(
      board(frame('F', 0, 0, 340, 300), card('a', 40, 40), card('b', 40, 160))
    )
    layout.addNode(frame('G', 0, 0, 340, 120, '中'), 'F', 2)
    expect(boxOf(layout, 'G')[1]).toBe(300)
  })
})

describe('FlowLayout：入れ子と外への伝わり方', () => {
  // 一番上に、縦 1 列の枠 O（中に枠 S1・S2）と、その下のカード below、右のカード beside
  const nested = (): Board =>
    board(
      frame('O', 0, 0, 420, 560, '外'),
      frame('S1', 40, 40, 340, 220, '高い'),
      frame('S2', 40, 300, 340, 220, '中'),
      card('s1a', 80, 80),
      card('s2a', 80, 340),
      card('below', 0, 700),
      card('beside', 600, 700)
    )

  it('中の枠が伸びると、後ろの枠・外の枠・外の枠の下にあって横の範囲が重なるものへ順に伝える', () => {
    const layout = new FlowLayout(nested())
    layout.addNode(card('n', 0, 0, 100), 'S1', 1)
    expect(boxOf(layout, 'n')).toEqual([80, 220, 260, 100])
    expect(boxOf(layout, 'S1')[3]).toBe(360)
    expect(boxOf(layout, 'S2')[1]).toBe(440)
    expect(boxOf(layout, 's2a')[1]).toBe(480)
    expect(boxOf(layout, 'O')[3]).toBe(700)
    // 一番上（自由な置き方）では、O との間（140）の空いている所を先に使い、間が 40 より狭くなる分だけずらす
    expect(boxOf(layout, 'below')[1]).toBe(740)
    // 横の範囲が重ならないものは動かさない
    expect(boxOf(layout, 'beside')[1]).toBe(700)
  })

  it('一番上で縮んでも、下のものは上へ寄せない', () => {
    const layout = new FlowLayout(nested())
    layout.removeWithContents('s2a')
    expect(boxOf(layout, 'S2')[3]).toBe(220)
    expect(boxOf(layout, 'below')[1]).toBe(700)
  })

  it('抜いて縮んでから入れて伸びても、下のものはずらさない（縮んで空いた所を使う）', () => {
    const layout = new FlowLayout(nested())
    layout.detach('s1a')
    layout.insert('s1a', 'S1', 0)
    expect(boxOf(layout, 'O')[3]).toBe(560)
    expect(boxOf(layout, 'below')[1]).toBe(700)
    layout.addNode(card('n', 0, 0, 100), 'S2', 1)
    expect(boxOf(layout, 'below')[1]).toBe(740)
  })

  it('間が十分に空いていれば、伸びても先のものは動かさない。押したものの先も、間が足りない分だけずらす', () => {
    // 一番上に、枠 F と、その下に 300 あけて p、p の下に 100 あけて q。q の右下に離れて r
    const spaced = (): Board =>
      board(
        frame('F', 0, 0, 340, 180, 'F'),
        card('f1', 40, 40),
        card('p', 0, 480),
        card('q', 0, 680),
        card('r', 600, 900)
      )
    const roomy = new FlowLayout(spaced())
    roomy.addNode(card('n', 0, 0, 100), 'F', 1)
    expect(boxOf(roomy, 'F')[3]).toBe(320)
    expect(boxOf(roomy, 'p')[1]).toBe(480)

    // F が p との間（300）を超えて伸びると、p は間 40 まで、q は p との間（100）を使ってから 40 まで
    const tall = new FlowLayout(spaced())
    tall.addNode(card('n', 0, 0, 400), 'F', 1)
    expect(boxOf(tall, 'F')[3]).toBe(620)
    expect(boxOf(tall, 'p')[1]).toBe(660)
    expect(boxOf(tall, 'q')[1]).toBe(800)
    // 横の範囲が重ならないものは動かさない
    expect(boxOf(tall, 'r')[1]).toBe(900)
  })

  it('別の枠へ移すと、元の枠は詰めて縮め、移した先の枠は伸ばす', () => {
    const layout = new FlowLayout(nested())
    layout.detach('s1a')
    layout.insert('s1a', 'S2', 0)
    expect(boxOf(layout, 'S1')[3]).toBe(220)
    expect(boxOf(layout, 's1a')).toEqual([80, 340, 260, 100])
    expect(boxOf(layout, 's2a')[1]).toBe(480)
    expect(layout.parentOf('s1a')).toBe('S2')
  })

  it('枠だけを消すと、中身はその場に残り、外の入れ物の、枠のあった位置に入る', () => {
    const layout = new FlowLayout(nested())
    layout.removeFrameOnly('S1')
    expect(layout.children('O')).toEqual(['s1a', 'S2'])
    expect(boxOf(layout, 's1a')).toEqual([80, 80, 260, 100])
    expect(layout.parentOf('s1a')).toBe('O')
  })
})

describe('FlowLayout：横 1 行と自由な置き方', () => {
  it('横 1 行の末尾に足すと右に置き、枠の幅と高さを中身に合わせる', () => {
    const layout = new FlowLayout(
      board(
        frame('R', 0, 0, 760, 300),
        frame('A', 40, 40, 320, 220, 'A'),
        frame('B', 400, 40, 320, 200, 'B')
      )
    )
    layout.addNode(frame('N', 0, 0, 320, 120, 'N'), 'R', 2)
    expect(boxOf(layout, 'N')).toEqual([760, 40, 320, 120])
    expect(boxOf(layout, 'R')).toEqual([0, 0, 1120, 300])
    // 1 つの枠が高くなると、横の枠は動かさず、外の枠の高さだけを合わせる
    layout.resize('B', { height: 400 })
    expect(boxOf(layout, 'N')[1]).toBe(40)
    expect(boxOf(layout, 'R')[3]).toBe(480)
  })

  it('自由な置き方の枠では、今あるものを動かさず、その下の左端に足し、枠は伸ばすだけ', () => {
    const layout = new FlowLayout(
      board(
        frame('F', 0, 0, 800, 600),
        card('a', 40, 40),
        card('b', 400, 40),
        card('c', 40, 200),
        card('d', 400, 200)
      )
    )
    expect(layout.flowOf('F')).toBe('free')
    layout.addNode(card('n', 0, 0, 100), 'F', 0)
    expect(boxOf(layout, 'n')).toEqual([40, 340, 260, 100])
    expect(boxOf(layout, 'a')[1]).toBe(40)
    // 下の余白に収まれば伸ばさない。縁から 40 以内に来たら伸ばす
    expect(boxOf(layout, 'F')[3]).toBe(600)
    layout.addNode(card('m', 0, 0, 100), 'F', 0)
    expect(boxOf(layout, 'm')[1]).toBe(480)
    expect(boxOf(layout, 'F')[3]).toBe(620)
  })

  it('自由な置き方の所で枠が広がると、右にあって縦の範囲が重なるものを、間が 40 より狭くなる分だけ右へずらす', () => {
    const layout = new FlowLayout(
      board(
        frame('F', 0, 0, 340, 200),
        card('a', 40, 40),
        card('right', 400, 100),
        card('far', 400, 600)
      )
    )
    layout.addNode(card('wide', 0, 0, 60, 400), 'F', 1)
    expect(boxOf(layout, 'F')[2]).toBe(480)
    expect(boxOf(layout, 'right')[0]).toBe(520)
    // 縦の範囲が重ならないものは動かさない
    expect(boxOf(layout, 'far')[0]).toBe(400)
  })

  it('始めに中身がなかった枠は、中身に合わせて伸ばすだけで、縮めない', () => {
    const layout = new FlowLayout(board(frame('E', 0, 0, 500, 400)))
    layout.addNode(card('n', 0, 0, 60), 'E', 0)
    expect(boxOf(layout, 'n')).toEqual([40, 40, 260, 60])
    expect(boxOf(layout, 'E')).toEqual([0, 0, 500, 400])
  })

  it('空の盤面の一番上には、原点から縦に並べる', () => {
    const layout = new FlowLayout(board())
    layout.addNode(card('a', 9, 9, 100), undefined, 0)
    layout.addNode(card('b', 9, 9, 100), undefined, 1)
    expect(boxOf(layout, 'a')).toEqual([0, 0, 260, 100])
    expect(boxOf(layout, 'b')).toEqual([0, 140, 260, 100])
  })
})

describe('FlowLayout：自由な置き方の所で、相手を決めて置く', () => {
  // 一番上に、カード a・b が横に、a の下に離れて c（自由な置き方）
  const loose = (cY = 300): Board => board(card('a', 0, 0), card('b', 400, 0), card('c', 0, cY))

  it('相手の上・下・左・右か、全部の上に、間を 40 あけて置く。場所があれば何も動かさない', () => {
    const placed = (spot: FreeSpot): number[] => {
      const layout = new FlowLayout(loose())
      expect(layout.flowOf(undefined)).toBe('free')
      layout.addNode(card('n', 9, 9, 60), undefined, spot)
      expect([boxOf(layout, 'a'), boxOf(layout, 'b'), boxOf(layout, 'c')]).toEqual([
        [0, 0, 260, 100],
        [400, 0, 260, 100],
        [0, 300, 260, 100]
      ])
      return boxOf(layout, 'n')
    }
    expect(placed({ side: 'above', ref: 'a' })).toEqual([0, -100, 260, 60])
    expect(placed({ side: 'below', ref: 'a' })).toEqual([0, 140, 260, 60])
    expect(placed({ side: 'leftOf', ref: 'c' })).toEqual([-300, 300, 260, 60])
    expect(placed({ side: 'rightOf', ref: 'c' })).toEqual([300, 300, 260, 60])
    expect(placed({ side: 'top' })).toEqual([0, -100, 260, 60])
  })

  it('相手との間に場所がなければ、間にあるもののすぐ後に置き、相手の側を足りない分だけ下・右へずらす', () => {
    const below = new FlowLayout(loose())
    below.addNode(card('n', 0, 0, 200), undefined, { side: 'below', ref: 'a' })
    expect(boxOf(below, 'n')).toEqual([0, 140, 260, 200])
    expect(boxOf(below, 'c')[1]).toBe(380)
    expect(boxOf(below, 'b')[1]).toBe(0)

    const above = new FlowLayout(loose())
    above.addNode(card('n', 0, 0, 200), undefined, { side: 'above', ref: 'c' })
    expect(boxOf(above, 'n')).toEqual([0, 140, 260, 200])
    expect(boxOf(above, 'c')[1]).toBe(380)

    // 左に置くときも、手前（左）にある a は動かさず、a のすぐ右に置いて b をずらす
    const left = new FlowLayout(loose())
    left.addNode(card('n', 0, 0, 60), undefined, { side: 'leftOf', ref: 'b' })
    expect(boxOf(left, 'n')).toEqual([300, 0, 260, 60])
    expect(boxOf(left, 'b')[0]).toBe(600)
    expect(boxOf(left, 'a')[0]).toBe(0)
  })

  it('自由な置き方の枠の中では、縁から余白（40 まで）より外へは置かない', () => {
    // 枠の上の余白は 200。a と c は縦に重なる範囲、b は a の右
    const framed = (): Board =>
      board(frame('F', 0, 0, 800, 600), card('a', 40, 200), card('b', 400, 200), card('c', 40, 400))
    const roomy = new FlowLayout(framed())
    roomy.addNode(card('n', 0, 0, 60), 'F', { side: 'top' })
    expect(boxOf(roomy, 'n')).toEqual([40, 100, 260, 60])
    expect(boxOf(roomy, 'a')[1]).toBe(200)

    const tall = new FlowLayout(framed())
    tall.addNode(card('n', 0, 0, 200), 'F', { side: 'top' })
    expect(boxOf(tall, 'n')).toEqual([40, 40, 260, 200])
    expect(boxOf(tall, 'a')[1]).toBe(280)
    // a の先の c は、a との間（100）を使い、間が 40 より狭くなる分だけずらす
    expect(boxOf(tall, 'c')[1]).toBe(420)
    expect(boxOf(tall, 'b')[1]).toBe(200)
  })

  it('上に置いた枠が中身で伸びたら、上の空いている分だけ上へ伸ばし、足りない分だけ下のものをずらす', () => {
    const roomy = new FlowLayout(loose(600))
    roomy.addNode(frame('G', 0, 0, 340, 120), undefined, { side: 'above', ref: 'c' })
    expect(boxOf(roomy, 'G')).toEqual([0, 440, 340, 120])
    roomy.addNode(card('n', 0, 0, 100), 'G', 0)
    expect(boxOf(roomy, 'G')).toEqual([0, 380, 340, 180])
    expect(boxOf(roomy, 'n')).toEqual([40, 420, 260, 100])
    expect(boxOf(roomy, 'c')[1]).toBe(600)

    // 上に a があって空きがなければ、伸びた分だけ c をずらす
    const tight = new FlowLayout(loose())
    tight.addNode(frame('G', 0, 0, 340, 120), undefined, { side: 'above', ref: 'c' })
    tight.addNode(card('n', 0, 0, 100), 'G', 0)
    expect(boxOf(tight, 'G')).toEqual([0, 140, 340, 180])
    expect(boxOf(tight, 'c')[1]).toBe(360)
  })
})

describe('FlowLayout：新しい枠と中身のない枠の余白', () => {
  // 縦 1 列の枠 P の中に、縁との余白が 左 20・上 40・右 20・下 20 の枠 A（カード 1 枚）
  const withSibling = (...extra: BoardNode[]): Board =>
    board(
      frame('P', 0, 0, 340, 240, 'P'),
      frame('A', 20, 40, 300, 160, 'A'),
      card('a', 40, 80),
      ...extra
    )

  it('新しい枠は、同じ入れ物の中身のある枠と同じ幅・余白にし、中身を入れたらその余白で大きさを合わせる', () => {
    const layout = new FlowLayout(withSibling())
    layout.addNode(frame('B', 0, 0, 300, 120, 'B'), 'P', 1)
    layout.addNode(card('b', 0, 0), 'B', 0)
    expect(boxOf(layout, 'B')).toEqual([20, 240, 300, 160])
    expect(boxOf(layout, 'b')).toEqual([40, 280, 260, 100])
    expect(boxOf(layout, 'P')).toEqual([0, 0, 340, 440])
  })

  it('中身のない枠に入れるときも、同じ入れ物の中身のある枠の余白に合わせる', () => {
    const layout = new FlowLayout(
      board(
        frame('R', 0, 0, 700, 240),
        frame('A', 20, 40, 300, 160, 'A'),
        card('a', 40, 80),
        frame('E', 360, 40, 300, 160, 'E')
      )
    )
    layout.addNode(card('e', 0, 0), 'E', 0)
    expect(boxOf(layout, 'e')).toEqual([380, 80, 260, 100])
    expect(boxOf(layout, 'E')).toEqual([360, 40, 300, 160])
  })
})

describe('FlowLayout：並べ方の値のある枠', () => {
  const laid = (
    id: string,
    x: number,
    y: number,
    width: number,
    height: number,
    layout: FrameLayout,
    label?: string
  ): Frame => ({ ...frame(id, x, y, width, height, label), layout })
  const column = (gap = 40, padding = 40): FrameLayout => ({ flow: 'column', gap, padding })
  const row = (gap = 40, padding = 40): FrameLayout => ({ flow: 'row', gap, padding })

  it('縦 1 列：入れると、縁との間を余白、間を間隔にそろえて並べ直し、枠を中身にぴったり合わせる（もとの崩れも直る）', () => {
    const layout = new FlowLayout(
      board(laid('F', 0, 0, 500, 700, column(20, 20)), card('a', 60, 100), card('b', 30, 260))
    )
    layout.addNode(card('n', 0, 0, 60), 'F', 1)
    expect(layout.children('F')).toEqual(['a', 'n', 'b'])
    expect(boxOf(layout, 'a')).toEqual([20, 20, 260, 100])
    expect(boxOf(layout, 'n')).toEqual([20, 140, 260, 60])
    expect(boxOf(layout, 'b')).toEqual([20, 220, 260, 100])
    expect(boxOf(layout, 'F')).toEqual([0, 0, 300, 340])
  })

  it('抜くと詰め、中身がなくなれば新しい枠と同じ大きさ（340×120）にする', () => {
    const layout = new FlowLayout(
      board(laid('F', 0, 0, 340, 320, column()), card('a', 40, 40), card('b', 40, 180))
    )
    layout.detach('a')
    expect(boxOf(layout, 'b')).toEqual([40, 40, 260, 100])
    expect(boxOf(layout, 'F')).toEqual([0, 0, 340, 180])
    layout.detach('b')
    expect(boxOf(layout, 'F')).toEqual([0, 0, MIN_FRAME_WIDTH, 120])
  })

  it('横 1 行：左から並べて上にそろえ、幅と高さを中身に合わせる', () => {
    const layout = new FlowLayout(
      board(laid('F', 0, 0, 700, 300, row()), card('a', 40, 40), card('b', 340, 60, 60))
    )
    layout.addNode(card('c', 0, 0, 80), 'F', 2)
    expect(boxOf(layout, 'a')).toEqual([40, 40, 260, 100])
    expect(boxOf(layout, 'b')).toEqual([340, 40, 260, 60])
    expect(boxOf(layout, 'c')).toEqual([640, 40, 260, 80])
    expect(boxOf(layout, 'F')).toEqual([0, 0, 940, 180])
  })

  it('名前のある枠の上は、間隔や余白が狭くても 40 あける（名前が枠の上の外に出るため）', () => {
    const inColumn = new FlowLayout(
      board(
        laid('F', 0, 0, 400, 600, column(20, 20)),
        frame('G', 20, 20, 300, 140, 'G'),
        card('a', 20, 180),
        frame('H', 20, 300, 300, 140, 'H')
      )
    )
    inColumn.addNode(card('n', 0, 0, 60), 'F', 3)
    expect(boxOf(inColumn, 'G')[1]).toBe(40)
    expect(boxOf(inColumn, 'a')[1]).toBe(40 + 140 + 20)
    expect(boxOf(inColumn, 'H')[1]).toBe(300 + 40)
    expect(boxOf(inColumn, 'n')[1]).toBe(340 + 140 + 20)

    const inRow = new FlowLayout(
      board(
        laid('R', 0, 0, 800, 300, row(20, 20)),
        card('a', 20, 20),
        frame('G', 300, 20, 300, 140, 'G')
      )
    )
    inRow.addNode(card('n', 0, 0, 60), 'R', 2)
    expect([boxOf(inRow, 'a')[1], boxOf(inRow, 'G')[1], boxOf(inRow, 'n')[1]]).toEqual([40, 40, 40])
    expect(boxOf(inRow, 'R')[3]).toBe(40 + 140 + 20)
  })

  it('中のカードの高さが変わると並べ直し、外の値のない縦 1 列の枠では後ろのものを伸びた分だけずらす', () => {
    const layout = new FlowLayout(
      board(
        frame('O', 0, 0, 420, 400),
        laid('F', 40, 40, 340, 180, column()),
        card('a', 80, 80),
        card('z', 40, 260)
      )
    )
    layout.resize('a', { height: 150 })
    expect(boxOf(layout, 'F')).toEqual([40, 40, 340, 230])
    expect(boxOf(layout, 'z')[1]).toBe(310)
    expect(boxOf(layout, 'O')[3]).toBe(450)
  })

  it('外側の枠に値があれば、外側も値どおりに並べ直す', () => {
    const layout = new FlowLayout(
      board(
        laid('O', 0, 0, 500, 500, column()),
        laid('F', 40, 40, 340, 180, column()),
        card('a', 80, 80),
        card('z', 100, 300)
      )
    )
    layout.resize('a', { height: 150 })
    expect(boxOf(layout, 'z')).toEqual([40, 310, 260, 100])
    expect(boxOf(layout, 'O')).toEqual([0, 0, 420, 450])
  })

  it('枠だけを消すと、中身を値のある入れ物の並びに入れて並べ直す', () => {
    const layout = new FlowLayout(
      board(
        laid('O', 0, 0, 420, 600, column()),
        frame('S', 40, 40, 340, 180, 'S'),
        card('a', 80, 80),
        card('b', 40, 260)
      )
    )
    layout.removeFrameOnly('S')
    expect(layout.children('O')).toEqual(['a', 'b'])
    expect(boxOf(layout, 'a')).toEqual([40, 40, 260, 100])
    expect(boxOf(layout, 'b')).toEqual([40, 180, 260, 100])
    expect(boxOf(layout, 'O')).toEqual([0, 0, 340, 320])
  })

  it('値のある枠の向きを変えられ、自由な置き方にはしない', () => {
    const layout = new FlowLayout(board(laid('F', 0, 0, 340, 180, column()), card('a', 40, 40)))
    layout.setFlow('F', 'row')
    expect(layout.layoutOf('F')).toEqual(row())
    expect(layout.flowOf('F')).toBe('row')
    expect(() => layout.setFlow('F', 'free')).toThrow()
  })

  it('値の向きで中身の順を決める（崩れて自由な置き方に見えても、横 1 行の値なら左から右）', () => {
    const layout = new FlowLayout(
      board(laid('F', 0, 0, 900, 400, row()), card('a', 400, 40), card('b', 40, 200))
    )
    expect(layout.children('F')).toEqual(['b', 'a'])
    expect(layout.flowOf('F')).toBe('row')
  })
})

describe('FlowLayout：並べ方の値を付ける（adopt）', () => {
  it('縦 1 列の枠に、今の間隔の真ん中の値と左の余白を 20 か 40 にそろえた値を付ける。並べ直すのは中身が変わったとき', () => {
    // 間隔は 20・24・60（真ん中は 24 → 20）、左の余白は 40
    const source = board(
      frame('F', 0, 0, 340, 600),
      card('a', 40, 40),
      card('b', 40, 160),
      card('c', 40, 284),
      card('d', 50, 444)
    )
    const layout = new FlowLayout(source)
    expect(layout.adopt('F')).toBe(true)
    expect(layout.layoutOf('F')).toEqual({ flow: 'column', gap: 20, padding: 40 })
    expect(boxOf(layout, 'd')).toEqual([50, 444, 260, 100])
    // 読んだ盤面の値は変えない
    expect(source.nodes[0]).not.toHaveProperty('layout')
    layout.addNode(card('n', 0, 0, 60), 'F', 4)
    expect(boxOf(layout, 'd')).toEqual([40, 400, 260, 100])
    expect(boxOf(layout, 'n')).toEqual([40, 520, 260, 60])
    expect(boxOf(layout, 'F')).toEqual([0, 0, 340, 620])
  })

  it('横 1 行の枠は横の間隔を見る。左の余白が狭ければ 20、中身がなければ縦 1 列・40・40', () => {
    const layout = new FlowLayout(
      board(
        frame('R', 0, 0, 700, 200),
        card('a', 10, 40),
        card('b', 330, 40),
        frame('E', 0, 400, 300, 300)
      )
    )
    expect(layout.adopt('R')).toBe(true)
    expect(layout.layoutOf('R')).toEqual({ flow: 'row', gap: 40, padding: 20 })
    expect(layout.adopt('E')).toBe(true)
    expect(layout.layoutOf('E')).toEqual({ flow: 'column', gap: 40, padding: 40 })
  })

  it('盤面の一番上・自由な置き方の枠・もう値のある枠には付けない', () => {
    const fixed: FrameLayout = { flow: 'row', gap: 20, padding: 20 }
    const layout = new FlowLayout(
      board(
        frame('S', 0, 0, 700, 400),
        card('a', 40, 40),
        card('b', 200, 120),
        { ...frame('V', 0, 500, 340, 180), layout: fixed },
        card('c', 40, 540)
      )
    )
    expect(layout.adopt(undefined)).toBe(false)
    expect(layout.adopt('S')).toBe(false)
    expect(layout.layoutOf('S')).toBeUndefined()
    expect(layout.adopt('V')).toBe(false)
    expect(layout.layoutOf('V')).toEqual(fixed)
  })
})

describe('FlowLayout：そろえる値（stretch）と自由な置き方の値', () => {
  const laid = (
    id: string,
    x: number,
    y: number,
    width: number,
    height: number,
    layout: FrameLayout
  ): Frame => ({
    ...frame(id, x, y, width, height),
    layout
  })
  const stretched = (flow: 'column' | 'row'): FrameLayout => ({
    flow,
    gap: 40,
    padding: 40,
    stretch: true
  })
  const column: FrameLayout = { flow: 'column', gap: 40, padding: 40 }

  it('横 1 行：中の枠の高さを中身で一番高いものにそろえ、カードの高さは変えない', () => {
    const layout = new FlowLayout(
      board(
        laid('R', 0, 0, 1200, 400, stretched('row')),
        frame('A', 40, 40, 340, 300),
        frame('B', 420, 40, 340, 200),
        card('c', 800, 40)
      )
    )
    layout.addNode(card('n', 0, 0, 60), 'R', 3)
    expect(boxOf(layout, 'A')).toEqual([40, 40, 340, 300])
    expect(boxOf(layout, 'B')).toEqual([420, 40, 340, 300])
    expect(boxOf(layout, 'c')).toEqual([800, 40, 260, 100])
    expect(boxOf(layout, 'n')).toEqual([1100, 40, 260, 60])
    expect(boxOf(layout, 'R')).toEqual([0, 0, 1400, 380])
  })

  it('値のある中の枠は中身にぴったりの高さからそろえ直す（一番高い枠が縮めば、みんな縮む）', () => {
    // A の中身は 2 枚（ぴったりで 320）、B は 1 枚（ぴったりで 180）を 320 にそろえてある
    const layout = new FlowLayout(
      board(
        laid('R', 0, 0, 800, 400, stretched('row')),
        laid('A', 40, 40, 340, 320, column),
        card('a1', 80, 80),
        card('a2', 80, 220),
        laid('B', 420, 40, 340, 320, column),
        card('b1', 460, 80)
      )
    )
    layout.removeWithContents('a2')
    expect(boxOf(layout, 'A')).toEqual([40, 40, 340, 180])
    expect(boxOf(layout, 'B')).toEqual([420, 40, 340, 180])
    expect(boxOf(layout, 'R')).toEqual([0, 0, 800, 260])
    layout.addNode(card('b2', 0, 0, 200), 'B', 1)
    expect(boxOf(layout, 'B')).toEqual([420, 40, 340, 420])
    expect(boxOf(layout, 'A')).toEqual([40, 40, 340, 420])
    expect(boxOf(layout, 'R')).toEqual([0, 0, 800, 500])
  })

  it('縦 1 列：中の枠の幅をそろえる（カードの幅は変えない）', () => {
    const layout = new FlowLayout(
      board(
        laid('C', 0, 0, 600, 600, stretched('column')),
        frame('A', 40, 40, 300, 120),
        frame('B', 40, 200, 500, 120),
        card('c', 40, 360)
      )
    )
    layout.addNode(card('n', 0, 0, 60), 'C', 3)
    expect(boxOf(layout, 'A')).toEqual([40, 40, 500, 120])
    expect(boxOf(layout, 'B')).toEqual([40, 200, 500, 120])
    expect(boxOf(layout, 'c')).toEqual([40, 360, 260, 100])
    expect(boxOf(layout, 'C')).toEqual([0, 0, 580, 600])
  })

  it('自由な置き方の値の枠には値を付けず、入れても今あるものを動かさない（向きも変えない）', () => {
    // 中身は縦 1 列に見えるが、自由な置き方の値がある
    const layout = new FlowLayout(
      board(laid('F', 0, 0, 400, 400, { flow: 'free' }), card('a', 60, 40), card('b', 40, 180))
    )
    expect(layout.flowOf('F')).toBe('free')
    expect(layout.adopt('F')).toBe(false)
    expect(layout.layoutOf('F')).toEqual({ flow: 'free' })
    expect(layout.flowLayoutOf('F')).toBeUndefined()
    layout.addNode(card('n', 0, 0, 60), 'F', 2)
    expect(boxOf(layout, 'a')).toEqual([60, 40, 260, 100])
    expect(boxOf(layout, 'b')).toEqual([40, 180, 260, 100])
    expect(boxOf(layout, 'n')).toEqual([40, 320, 260, 60])
    expect(boxOf(layout, 'F')).toEqual([0, 0, 400, 420])
    expect(() => layout.setFlow('F', 'column')).toThrow()
  })
})

describe('FlowLayout：格子', () => {
  // 中身がすっかり入る大きさで始める（並べ直すと中身にぴったりになる）
  const laid = (id: string, x: number, y: number, layout: FrameLayout, size = 1000): Frame => ({
    ...frame(id, x, y, size, size),
    layout
  })
  const grid = (columns: number, more: Partial<FrameLayout> = {}): FrameLayout =>
    ({ flow: 'grid', columns, gap: 40, padding: 40, ...more }) as FrameLayout
  // 縦 1 列に並んだカード a・b・c（260×100）の枠
  const three = (layout: FrameLayout): Board =>
    board(laid('G', 0, 0, layout, 440), card('a', 40, 40), card('b', 40, 180), card('c', 40, 320))

  it('左から右へ列の数ずつ並べ、上から下へ折り返し、枠を中身にぴったり合わせる', () => {
    const layout = new FlowLayout(three({ flow: 'column', gap: 40, padding: 40 }))
    layout.applyLayout('G', grid(2))
    expect(boxOf(layout, 'a')).toEqual([40, 40, 260, 100])
    expect(boxOf(layout, 'b')).toEqual([340, 40, 260, 100])
    expect(boxOf(layout, 'c')).toEqual([40, 180, 260, 100])
    expect(boxOf(layout, 'G')).toEqual([0, 0, 640, 320])
  })

  it('列の幅はその列で一番広いもの、行の高さはその行で一番高いもので、ます目の左上にそろえる', () => {
    const layout = new FlowLayout(
      board(
        laid('G', 0, 0, grid(2)),
        card('a', 40, 40),
        card('b', 340, 40, 60, 320),
        card('c', 40, 180, 150),
        card('d', 340, 180, 100, 200)
      )
    )
    layout.applyLayout('G', grid(2))
    expect(boxOf(layout, 'b')).toEqual([340, 40, 320, 60])
    expect(boxOf(layout, 'c')).toEqual([40, 180, 260, 150])
    expect(boxOf(layout, 'd')).toEqual([340, 180, 200, 100])
    expect(boxOf(layout, 'G')).toEqual([0, 0, 700, 370])
  })

  it('入れると、その番号から後ろが 1 つずつ送られて折り返す', () => {
    const layout = new FlowLayout(three(grid(2)))
    layout.applyLayout('G', grid(2))
    layout.addNode(card('n', 0, 0, 60), 'G', 1)
    expect(boxOf(layout, 'n')).toEqual([340, 40, 260, 60])
    expect(boxOf(layout, 'b')).toEqual([40, 180, 260, 100])
    expect(boxOf(layout, 'c')).toEqual([340, 180, 260, 100])
    expect(boxOf(layout, 'G')).toEqual([0, 0, 640, 320])
  })

  it('列の数が中身より多ければ、中身の数の幅にする', () => {
    const layout = new FlowLayout(three(grid(2)))
    layout.applyLayout('G', grid(5))
    expect(boxOf(layout, 'c')).toEqual([640, 40, 260, 100])
    expect(boxOf(layout, 'G')).toEqual([0, 0, 940, 180])
  })

  it('名前のある枠のある行の前と、先頭の行が名前のある枠なら上は、名前の分（40）より狭くしない', () => {
    const named = (id: string, x: number, y: number, label: string): Frame => ({
      ...frame(id, x, y, 200, 100, label)
    })
    const layout = new FlowLayout(
      board(
        laid('G', 0, 0, grid(2, { gap: 20, padding: 20 })),
        named('L1', 20, 20, 'x'),
        card('a', 240, 20),
        card('b', 20, 140),
        named('L2', 300, 140, 'y')
      )
    )
    layout.applyLayout('G', grid(2, { gap: 20, padding: 20 }))
    expect(boxOf(layout, 'L1')).toEqual([20, 40, 200, 100])
    expect(boxOf(layout, 'a')).toEqual([300, 40, 260, 100])
    expect(boxOf(layout, 'b')).toEqual([20, 180, 260, 100])
    expect(boxOf(layout, 'L2')).toEqual([300, 180, 200, 100])
    expect(boxOf(layout, 'G')).toEqual([0, 0, 580, 300])
  })

  it('そろえる値があれば、中の枠をます目の幅と高さにそろえる（カードは変えない）', () => {
    const layout = new FlowLayout(
      board(
        laid('G', 0, 0, grid(2, { stretch: true })),
        frame('A', 40, 40, 200, 100),
        card('a', 340, 40, 150),
        card('b', 40, 230, 60),
        frame('B', 340, 230, 300, 80)
      )
    )
    layout.applyLayout('G', grid(2, { stretch: true }))
    expect(boxOf(layout, 'A')).toEqual([40, 40, 260, 150])
    expect(boxOf(layout, 'a')).toEqual([340, 40, 260, 150])
    expect(boxOf(layout, 'b')).toEqual([40, 230, 260, 60])
    expect(boxOf(layout, 'B')).toEqual([340, 230, 300, 80])
    expect(boxOf(layout, 'G')).toEqual([0, 0, 680, 350])
  })

  it('幅から列の数を決める：列の数ごとのぴったりの幅のうち一番近いもの（中身の数まで）', () => {
    const layout = new FlowLayout(three({ flow: 'column', gap: 40, padding: 40 }))
    expect(layout.columnsForWidth('G', 340)).toBe(1)
    expect(layout.columnsForWidth('G', 480)).toBe(1)
    expect(layout.columnsForWidth('G', 500)).toBe(2)
    expect(layout.columnsForWidth('G', 940)).toBe(3)
    expect(layout.columnsForWidth('G', 2000)).toBe(3)
  })

  it('格子の枠の向きは、上下左右に置くときに変えない', () => {
    const layout = new FlowLayout(three(grid(2)))
    expect(() => layout.setFlow('G', 'row')).toThrow()
    expect(layout.flowOf('G')).toBe('grid')
  })
})

describe('FlowLayout：列ごとに積む', () => {
  // 中身がすっかり入る大きさで始める（並べ直すと中身にぴったりになる）
  const laid = (id: string, layout: FrameLayout, size = 1000): Frame => ({
    ...frame(id, 0, 0, size, size),
    layout
  })
  const stacks = (columns: number, more: Partial<FlowFrameLayout> = {}): FlowFrameLayout => ({
    flow: 'stacks',
    columns,
    gap: 40,
    padding: 40,
    ...more
  })
  const columnLayout: FlowFrameLayout = { flow: 'column', gap: 40, padding: 40 }
  // 左の列に a・b・c、右の列に d（カードは 260×100）
  const threeAndOne = (layout: FrameLayout): Board =>
    board(
      laid('S', layout),
      card('d', 340, 40),
      card('a', 40, 40),
      card('b', 40, 180),
      card('c', 40, 320)
    )

  it('位置で列に分け、列ごとに上から積み、枠を中身にぴったり合わせる（列ごとに数が違ってよい）', () => {
    const layout = new FlowLayout(threeAndOne(stacks(2)))
    layout.applyLayout('S', stacks(2))
    expect(layout.stackColumns('S')).toEqual([['a', 'b', 'c'], ['d']])
    expect(layout.children('S')).toEqual(['a', 'b', 'c', 'd'])
    expect(boxOf(layout, 'c')).toEqual([40, 320, 260, 100])
    expect(boxOf(layout, 'd')).toEqual([340, 40, 260, 100])
    expect(boxOf(layout, 'S')).toEqual([0, 0, 640, 460])
  })

  it('縦 1 列から列ごとに積むにすると、何も動かさず、右に空の列（カードの幅）を足す', () => {
    const layout = new FlowLayout(
      board(laid('S', columnLayout, 440), card('a', 40, 40), card('b', 40, 180), card('c', 40, 320))
    )
    layout.applyLayout('S', stacks(2))
    expect(layout.stackColumns('S')).toEqual([['a', 'b', 'c'], []])
    expect(boxOf(layout, 'c')).toEqual([40, 320, 260, 100])
    expect(boxOf(layout, 'S')).toEqual([0, 0, 640, 460])
  })

  it('自由な置き方から列ごとに積むにすると、今の位置で列に分ける（列が多ければ一番右の列の下に入れる）', () => {
    const placed = (): Board =>
      board(
        laid('S', { flow: 'free' }),
        card('a', 40, 40),
        card('b', 360, 50),
        card('c', 40, 200),
        card('e', 700, 60)
      )
    const three = new FlowLayout(placed())
    three.applyLayout('S', stacks(3))
    expect(three.stackColumns('S')).toEqual([['a', 'c'], ['b'], ['e']])
    const two = new FlowLayout(placed())
    two.applyLayout('S', stacks(2))
    expect(two.stackColumns('S')).toEqual([
      ['a', 'c'],
      ['b', 'e']
    ])
    expect(boxOf(two, 'e')).toEqual([340, 180, 260, 100])
  })

  it('列ごとに積むのまま列を減らすと、減った列の中身を一番右の列の下に、列の順に入れる', () => {
    const layout = new FlowLayout(
      board(
        laid('S', stacks(3)),
        card('a', 40, 40),
        card('b', 340, 40),
        card('c', 640, 40),
        card('d', 640, 180)
      )
    )
    layout.applyLayout('S', stacks(2))
    expect(layout.stackColumns('S')).toEqual([['a'], ['b', 'c', 'd']])
    expect(boxOf(layout, 'c')).toEqual([340, 180, 260, 100])
    expect(boxOf(layout, 'd')).toEqual([340, 320, 260, 100])
    expect(boxOf(layout, 'S')).toEqual([0, 0, 640, 460])
  })

  it('列と番号で入れる。fresh なら新しい列を作り、右の端より先なら空の列に入れる。列の数より多くは作らない', () => {
    const layout = new FlowLayout(
      board(laid('S', stacks(3)), card('a', 40, 40), card('b', 40, 180), card('d', 340, 40))
    )
    layout.addNode(card('n', 0, 0, 60), 'S', { column: 1, index: 0 })
    expect(layout.stackColumns('S')).toEqual([['a', 'b'], ['n', 'd'], []])
    expect(boxOf(layout, 'n')).toEqual([340, 40, 260, 60])
    expect(boxOf(layout, 'd')).toEqual([340, 140, 260, 100])
    layout.addNode(card('m', 0, 0, 60), 'S', { column: 1, index: 0, fresh: true })
    expect(layout.stackColumns('S')).toEqual([['a', 'b'], ['m'], ['n', 'd']])
    expect(boxOf(layout, 'n')).toEqual([640, 40, 260, 60])
    layout.addNode(card('k', 0, 0, 60), 'S', { column: 5, index: 0 })
    expect(layout.stackColumns('S')).toEqual([['a', 'b'], ['m'], ['k', 'n', 'd']])
    expect(boxOf(layout, 'S')).toEqual([0, 0, 940, 380])
  })

  it('番号で入れると、並びの順（左の列から）の何番目かとして入れ、一番後ろなら空でない一番右の列の下に入れる', () => {
    const layout = new FlowLayout(
      board(laid('S', stacks(3)), card('a', 40, 40), card('b', 40, 180), card('d', 340, 40))
    )
    layout.addNode(card('n', 0, 0, 60), 'S', 3)
    expect(layout.stackColumns('S')).toEqual([['a', 'b'], ['d', 'n'], []])
    layout.addNode(card('m', 0, 0, 60), 'S', 2)
    expect(layout.stackColumns('S')).toEqual([['a', 'b'], ['m', 'd', 'n'], []])
    layout.addNode(card('k', 0, 0, 60), 'S', 0)
    expect(layout.stackColumns('S')).toEqual([['k', 'a', 'b'], ['m', 'd', 'n'], []])
  })

  it('列が空になったら、右の列が左へ詰まる（空の列は右の端に残る）', () => {
    const layout = new FlowLayout(
      board(laid('S', stacks(3)), card('a', 40, 40), card('b', 340, 40), card('c', 640, 40))
    )
    layout.detach('b')
    expect(layout.stackColumns('S')).toEqual([['a'], ['c'], []])
    expect(boxOf(layout, 'c')).toEqual([340, 40, 260, 100])
    expect(boxOf(layout, 'S')).toEqual([0, 0, 940, 180])
  })

  it('枠だけを消すと、中身を枠のあった列の、枠のあった所に入れる', () => {
    const layout = new FlowLayout(
      board(
        laid('S', stacks(2)),
        card('a', 40, 40),
        frame('F', 340, 40, 340, 320),
        card('x', 380, 80),
        card('y', 380, 220),
        card('e', 340, 400)
      )
    )
    layout.removeFrameOnly('F')
    expect(layout.stackColumns('S')).toEqual([['a'], ['x', 'y', 'e']])
    expect(boxOf(layout, 'x')).toEqual([340, 40, 260, 100])
    expect(boxOf(layout, 'e')).toEqual([340, 320, 260, 100])
  })

  it('幅から列の数を決める：今の列のまま、減らすなら多い分を一番右の列に入れ、増やすなら空の列を足した幅で比べる', () => {
    const fromColumn = new FlowLayout(
      board(laid('S', columnLayout, 440), card('a', 40, 40), card('b', 40, 180), card('c', 40, 320))
    )
    expect(fromColumn.columnsForWidth('S', 480, stacks(1))).toBe(1)
    expect(fromColumn.columnsForWidth('S', 500, stacks(1))).toBe(2)
    expect(fromColumn.columnsForWidth('S', 2000, stacks(1))).toBe(3)
    const wide = new FlowLayout(
      board(
        laid('S', stacks(3), 1200),
        card('a', 40, 40, 100, 400),
        card('b', 480, 40),
        card('c', 780, 40)
      )
    )
    // 1 列：480、2 列：40+400+40+260+40=780、3 列：1080
    expect(wide.columnsForWidth('S', 600)).toBe(1)
    expect(wide.columnsForWidth('S', 800)).toBe(2)
    expect(wide.columnsForWidth('S', 1100)).toBe(3)
  })

  it('そろえる値があれば、中の枠の幅を同じ列で一番広いものにそろえる（カードは変えない）', () => {
    const layout = new FlowLayout(
      board(
        laid('S', stacks(2, { stretch: true })),
        frame('A', 40, 40, 200, 100),
        card('a', 40, 180, 100, 300),
        frame('B', 400, 40, 150, 100)
      )
    )
    layout.applyLayout('S', stacks(2, { stretch: true }))
    expect(boxOf(layout, 'A')).toEqual([40, 40, 300, 100])
    expect(boxOf(layout, 'a')).toEqual([40, 180, 300, 100])
    expect(boxOf(layout, 'B')).toEqual([380, 40, 150, 100])
    expect(boxOf(layout, 'S')).toEqual([0, 0, 570, 320])
  })

  it('どれかの列の先頭が名前のある枠なら上を、列の中の名前のある枠の前を、名前の分（40）より狭くしない', () => {
    const named = (id: string, x: number, y: number, label: string): Frame =>
      frame(id, x, y, 200, 100, label)
    const spacing = { gap: 20, padding: 20 }
    const layout = new FlowLayout(
      board(
        laid('S', stacks(2, spacing)),
        named('L1', 20, 20, 'x'),
        card('a', 20, 140),
        card('b', 300, 20),
        named('L2', 300, 140, 'y')
      )
    )
    layout.applyLayout('S', stacks(2, spacing))
    expect(boxOf(layout, 'L1')).toEqual([20, 40, 200, 100])
    expect(boxOf(layout, 'a')).toEqual([20, 160, 260, 100])
    expect(boxOf(layout, 'b')).toEqual([300, 40, 260, 100])
    expect(boxOf(layout, 'L2')).toEqual([300, 180, 200, 100])
    expect(boxOf(layout, 'S')).toEqual([0, 0, 580, 300])
  })

  it('列ごとに積むの枠の向きは、上下左右に置くときに変えない', () => {
    const layout = new FlowLayout(threeAndOne(stacks(2)))
    expect(() => layout.setFlow('S', 'column')).toThrow()
    expect(layout.flowOf('S')).toBe('stacks')
  })
})
