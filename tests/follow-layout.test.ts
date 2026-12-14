import { describe, expect, it } from 'vitest'
import type { Geometry } from '../src/board/board-edit'
import type { Board, BoardNode, Card, Frame, FrameLayout } from '../src/board/board-model'
import {
  followAdd,
  followAutoLayout,
  followDrop,
  followRemove,
  followFrameResize,
  followResize,
  framesFreedByMove,
  freeLayoutEdits,
  withFollowedGeometry,
  type GeometryChanges
} from '../src/board/follow-layout'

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
  layout?: FrameLayout
): Frame => ({
  id,
  type: 'group',
  x,
  y,
  width,
  height,
  ...(layout === undefined ? {} : { layout })
})
const board = (...nodes: BoardNode[]): Board => ({ nodes, edges: [] })
const COLUMN: FrameLayout = { flow: 'column', gap: 40, padding: 40 }
const ROW: FrameLayout = { flow: 'row', gap: 40, padding: 40 }

/** 変わったノードの [x, y, width, height] */
function boxes(changes: GeometryChanges | null): Record<string, number[]> {
  if (changes === null) throw new Error('並べ直していない')
  return Object.fromEntries(
    [...changes].map(([id, box]: [string, Geometry]) => [id, [box.x, box.y, box.width, box.height]])
  )
}

// 値のある縦 1 列の枠 V：カード a・b・c（高さ 100、間 40、余白 40）。枠の外にカード n（高さ 60）
const column = (...more: BoardNode[]): Board =>
  board(
    frame('V', 0, 0, 340, 460, COLUMN),
    card('a', 40, 40),
    card('b', 40, 180),
    card('c', 40, 320),
    card('n', 500, 100, 60),
    ...more
  )

// 値のある横 1 行の枠 R：カード a・b。外に値のない枠 F（中にカード x）
const row = (): Board =>
  board(
    frame('R', 0, 0, 640, 180, ROW),
    card('a', 40, 40),
    card('b', 340, 40),
    frame('F', 1000, 0, 340, 180),
    card('x', 1040, 40)
  )

describe('followDrop：ドラッグを離したとき', () => {
  it('値のある枠に落とすと、ポインタの位置の順で並びに入れ、後ろをずらして枠を伸ばす', () => {
    const changes = followDrop(column(), new Map([['n', { x: 30, y: 140 }]]), { x: 150, y: 170 })
    expect(boxes(changes)).toEqual({
      n: [40, 180, 260, 60],
      b: [40, 280, 260, 100],
      c: [40, 420, 260, 100],
      V: [0, 0, 340, 560]
    })
  })

  it('ポインタが中のカードの上でも、その枠に入れる', () => {
    const changes = followDrop(column(), new Map([['n', { x: 30, y: 170 }]]), { x: 150, y: 200 })
    expect(boxes(changes).n).toEqual([40, 180, 260, 60])
  })

  it('同じ枠の中で動かすと並べ替える（枠の大きさは変わらない）', () => {
    const changes = followDrop(column(), new Map([['c', { x: 40, y: -20 }]]), { x: 150, y: 20 })
    expect(boxes(changes)).toEqual({
      c: [40, 40, 260, 100],
      a: [40, 180, 260, 100],
      b: [40, 320, 260, 100]
    })
  })

  it('順番は動かす前の位置で決める（少し下へ動かしただけなら、後ろのものと入れ替わらない）', () => {
    // b の真ん中（230）より少し下。抜いて詰めた後の c の真ん中（230）より下でも、元の c の真ん中（370）より上
    const changes = followDrop(column(), new Map([['b', { x: 40, y: 200 }]]), { x: 150, y: 250 })
    expect(boxes(changes)).toEqual({})
  })

  it('同じ順の所に落とすと元の位置に戻る（変わるものはない）', () => {
    const changes = followDrop(column(), new Map([['b', { x: 60, y: 150 }]]), { x: 150, y: 200 })
    expect(boxes(changes)).toEqual({})
  })

  it('値のある枠の外へ出すと、落とした位置に置き、抜けた枠を詰めて縮める', () => {
    const changes = followDrop(column(), new Map([['a', { x: 600, y: 0 }]]), { x: 700, y: 50 })
    expect(boxes(changes)).toEqual({
      a: [600, 0, 260, 100],
      b: [40, 40, 260, 100],
      c: [40, 180, 260, 100],
      V: [0, 0, 340, 320]
    })
  })

  it('値のある枠から値のない枠へ出すと、落とした位置のまま（値のない枠の大きさは変えない）', () => {
    const changes = followDrop(
      column(frame('G', 600, 0, 400, 400)),
      new Map([['a', { x: 640, y: 40 }]]),
      { x: 700, y: 90 }
    )
    const moved = boxes(changes)
    expect(moved.a).toEqual([640, 40, 260, 100])
    expect(moved.G).toBeUndefined()
    expect(moved.V).toEqual([0, 0, 340, 320])
  })

  it('同じ値のある枠の中の値のない枠へ入れると、抜いて詰めて枠が動いた分だけずらして置く', () => {
    // 値のある縦 1 列の枠 A：カード c1 と、値のない枠 B（中にカード b1）。c1 を B の下の空いた所へ落とす
    const nested = board(
      frame('A', 0, 0, 420, 520, COLUMN),
      card('c1', 40, 40),
      frame('B', 40, 180, 340, 300),
      card('b1', 80, 220)
    )
    const changes = followDrop(nested, new Map([['c1', { x: 80, y: 340 }]]), { x: 200, y: 390 })
    // c1 を抜いて詰めると B は 140 上がるので、c1 も 140 上げて B の中に置く
    expect(boxes(changes)).toEqual({
      c1: [80, 200, 260, 100],
      B: [40, 40, 340, 300],
      b1: [80, 80, 260, 100],
      A: [0, 0, 420, 380]
    })
  })

  it('外側の値のある枠を並べ直して、別の枠の中の値のない枠が動いたときも、その分だけずらして置く', () => {
    // 値のある縦 1 列の枠 W：値のある枠 V（カード a・b）と、値のある枠 U（中に値のない枠 G、その中にカード g1）
    const nested = board(
      frame('W', 0, 0, 500, 820, COLUMN),
      frame('V', 40, 40, 340, 320, COLUMN),
      card('a', 80, 80),
      card('b', 80, 220),
      frame('U', 40, 400, 420, 380, COLUMN),
      frame('G', 80, 440, 340, 300),
      card('g1', 120, 480)
    )
    const changes = followDrop(nested, new Map([['a', { x: 120, y: 620 }]]), { x: 200, y: 650 })
    // a を抜いて V が 140 縮むと、W の中の U と、その中の G も 140 上がる
    const moved = boxes(changes)
    expect(moved.G).toEqual([80, 300, 340, 300])
    expect(moved.a).toEqual([120, 480, 260, 100])
  })

  it('値のある枠に関わらない動きには何もしない', () => {
    expect(followDrop(column(), new Map([['n', { x: 800, y: 0 }]]), { x: 900, y: 30 })).toBeNull()
  })

  it('枠を入れると、中身も一緒に動く', () => {
    const changes = followDrop(
      row(),
      new Map([
        ['F', { x: 300, y: 0 }],
        ['x', { x: 340, y: 40 }]
      ]),
      { x: 330, y: 90 }
    )
    expect(boxes(changes)).toEqual({
      F: [340, 40, 340, 180],
      x: [380, 80, 260, 100],
      b: [720, 40, 260, 100],
      R: [0, 0, 1020, 260]
    })
  })

  it('いくつも落とすと、落とした位置の順に並べて入れる', () => {
    const changes = followDrop(
      column(card('m', 500, 300, 60)),
      new Map([
        ['m', { x: 40, y: 100 }],
        ['n', { x: 40, y: 300 }]
      ]),
      { x: 150, y: 170 }
    )
    const moved = boxes(changes)
    expect(moved.m[1]).toBe(180)
    expect(moved.n[1]).toBe(280)
    expect(moved.b[1]).toBe(380)
  })

  it('入れ子の値のある枠では一番内側の枠に入れ、外側の枠も並べ直す', () => {
    const nested = board(
      frame('W', 0, 0, 420, 400, COLUMN),
      frame('V', 40, 40, 340, 180, COLUMN),
      card('a', 80, 80),
      card('w', 40, 260),
      card('n', 1000, 0, 60)
    )
    const changes = followDrop(nested, new Map([['n', { x: 100, y: 50 }]]), { x: 200, y: 60 })
    expect(boxes(changes)).toEqual({
      n: [80, 80, 260, 60],
      a: [80, 180, 260, 100],
      V: [40, 40, 340, 280],
      w: [40, 360, 260, 100],
      W: [0, 0, 420, 500]
    })
  })

  it('そろえる値（stretch）の枠の中のレーンに入れると、ほかのレーンの高さもそろう', () => {
    const lanes = board(
      frame('K', 0, 0, 800, 260, { ...ROW, stretch: true }),
      frame('L1', 40, 40, 340, 180, COLUMN),
      card('p', 80, 80),
      frame('L2', 420, 40, 340, 180, COLUMN),
      card('q', 460, 80),
      card('n', 1000, 0, 60)
    )
    const moved = boxes(followDrop(lanes, new Map([['n', { x: 80, y: 200 }]]), { x: 200, y: 200 }))
    expect(moved.n).toEqual([80, 220, 260, 60])
    expect(moved.L1[3]).toBe(280)
    expect(moved.L2[3]).toBe(280)
    expect(moved.K[3]).toBe(360)
  })
})

describe('followResize：大きさを変え終えたとき', () => {
  it('値のある枠の中のカードを高くすると、後ろをずらし、枠を伸ばす', () => {
    const changes = followResize(column(), 'b', { width: 260, height: 200 })
    expect(boxes(changes)).toEqual({
      b: [40, 180, 260, 200],
      c: [40, 420, 260, 100],
      V: [0, 0, 340, 560]
    })
  })

  it('広げると、枠の幅も合わせる', () => {
    expect(boxes(followResize(column(), 'a', { width: 400, height: 100 })).V).toEqual([
      0, 0, 480, 460
    ])
  })

  it('値のある枠に入っていないものには何もしない', () => {
    expect(followResize(column(), 'n', { width: 400, height: 60 })).toBeNull()
  })
})

describe('followFrameResize：値のある枠そのものの大きさを変え終えたとき', () => {
  // 値のある横 1 行・そろえる値の枠 K に、値のある縦 1 列のレーン L1・L2・L3
  const lanes = (): Board =>
    board(
      frame('K', 0, 0, 1180, 260, { ...ROW, stretch: true }),
      frame('L1', 40, 40, 340, 180, COLUMN),
      card('p', 80, 80),
      frame('L2', 420, 40, 340, 180, COLUMN),
      card('q', 460, 80),
      frame('L3', 800, 40, 340, 180, COLUMN),
      card('r', 840, 80)
    )

  it('縦 1 列の枠を広げると、幅に一番近い列の数の列ごとに積むにし、中身は動かさず右に空の列を足す', () => {
    const resized = followFrameResize(column(), 'V', { width: 560, height: 460 })
    expect(resized?.layout).toEqual({ flow: 'stacks', columns: 2, gap: 40, padding: 40 })
    expect(boxes(resized!.changes)).toEqual({
      V: [0, 0, 640, 460],
      // 枠の右にあって縦の範囲が重なるものは、間（160）を使ってから、40 より狭くなる分だけ右へずれる（edit と同じ）
      n: [680, 100, 260, 60]
    })
  })

  it('列ごとに積むの幅を変えると列の数を変え、1 列になれば縦 1 列に戻す（中身は左の列から順に）', () => {
    // 左の列に a・c、右の列に b
    const stacked = (): Board =>
      board(
        frame('V', 0, 0, 640, 320, { ...COLUMN, flow: 'stacks', columns: 2 }),
        card('a', 40, 40),
        card('c', 40, 180),
        card('b', 340, 40)
      )
    const wider = followFrameResize(stacked(), 'V', { width: 900, height: 320 })
    expect(wider?.layout).toEqual({ ...COLUMN, flow: 'stacks', columns: 3 })
    expect(boxes(wider!.changes)).toEqual({ V: [0, 0, 940, 320] })
    const narrow = followFrameResize(stacked(), 'V', { width: 400, height: 320 })
    expect(narrow?.layout).toEqual(COLUMN)
    expect(boxes(narrow!.changes)).toEqual({
      b: [40, 320, 260, 100],
      V: [0, 0, 340, 460]
    })
  })

  it('格子を狭めて 1 列になれば縦 1 列に戻す', () => {
    const grid = board(
      frame('V', 0, 0, 640, 320, { ...COLUMN, flow: 'grid', columns: 2 }),
      card('a', 40, 40),
      card('b', 340, 40),
      card('c', 40, 180)
    )
    const resized = followFrameResize(grid, 'V', { width: 400, height: 320 })
    expect(resized?.layout).toEqual(COLUMN)
    expect(boxes(resized!.changes)).toEqual({
      b: [40, 180, 260, 100],
      c: [40, 320, 260, 100],
      V: [0, 0, 340, 460]
    })
  })

  it('高さだけを変えたとき・幅が同じ列の数に近いときは、値を変えずに中身にぴったりの大きさに戻す', () => {
    const tall = followFrameResize(column(), 'V', { width: 340, height: 700 })
    expect(tall?.layout).toBeUndefined()
    expect(tall?.changes.size).toBe(0)
    const near = followFrameResize(column(), 'V', { width: 420, height: 460 })
    expect(near?.layout).toBeUndefined()
    expect(near?.changes.size).toBe(0)
  })

  it('横 1 行を狭めると格子になって折り返し、外の枠も並べ直す（そろえる値はます目にそろえる）', () => {
    const resized = followFrameResize(lanes(), 'K', { width: 800, height: 260 })
    expect(resized?.layout).toEqual({ ...ROW, flow: 'grid', columns: 2, stretch: true })
    const moved = boxes(resized!.changes)
    expect(moved.L3).toEqual([40, 260, 340, 180])
    expect(moved.r).toEqual([80, 300, 260, 100])
    expect(moved.K).toEqual([0, 0, 800, 480])
  })

  it('横 1 行を広げても、全部が 1 行に入るなら横 1 行のまま', () => {
    expect(followFrameResize(lanes(), 'K', { width: 1600, height: 260 })?.layout).toBeUndefined()
  })

  it('値のない枠・カードには null を返す（今までどおり followResize で扱う）', () => {
    expect(followFrameResize(column(), 'a', { width: 400, height: 100 })).toBeNull()
    const plain = board(frame('U', 0, 0, 340, 200), card('a', 40, 40))
    expect(followFrameResize(plain, 'U', { width: 700, height: 200 })).toBeNull()
  })
})

describe('列ごとに積む枠の中へ落とす・足す', () => {
  // 列ごとに積む 2 列の枠 S：左の列に a・b・c、右の列に d（260×100）。枠の外にカード n（高さ 60）
  const stacked = (): Board =>
    board(
      frame('S', 0, 0, 640, 460, { ...COLUMN, flow: 'stacks', columns: 2 }),
      card('a', 40, 40),
      card('b', 40, 180),
      card('c', 40, 320),
      card('d', 340, 40),
      card('n', 800, 100, 60)
    )

  it('ポインタの下の列の、真ん中がポインタより上にあるものの後ろに入れる', () => {
    const changes = followDrop(stacked(), new Map([['n', { x: 380, y: 170 }]]), { x: 420, y: 200 })
    expect(boxes(changes)).toEqual({ n: [340, 180, 260, 60] })
  })

  it('別の列へ動かすと、抜けた列を詰め、入れた列の後ろを送る', () => {
    const changes = followDrop(stacked(), new Map([['c', { x: 360, y: 10 }]]), { x: 420, y: 30 })
    expect(boxes(changes)).toEqual({
      c: [340, 40, 260, 100],
      d: [340, 180, 260, 100],
      S: [0, 0, 640, 320]
    })
  })

  it('右の端の空の列へ落とすと、その列に入れる（縦 1 列を広げて左に 3 つ・右に 1 つにする）', () => {
    const widened = board(
      frame('S', 0, 0, 640, 600, { ...COLUMN, flow: 'stacks', columns: 2 }),
      card('a', 40, 40),
      card('b', 40, 180),
      card('c', 40, 320),
      card('d', 40, 460)
    )
    const changes = followDrop(widened, new Map([['d', { x: 360, y: 60 }]]), { x: 480, y: 100 })
    expect(boxes(changes)).toEqual({ d: [340, 40, 260, 100], S: [0, 0, 640, 460] })
  })

  it('1 つだけの列の中で少し動かしても、その列のまま（列は詰まらない）', () => {
    const changes = followDrop(stacked(), new Map([['d', { x: 360, y: 200 }]]), { x: 450, y: 250 })
    expect(boxes(changes)).toEqual({})
  })

  it('足したものも、ポインタの下の列のポインタの高さに入れる', () => {
    const changes = followAdd(stacked(), [card('N', 380, 0, 60)], { x: 450, y: 30 })
    expect(boxes(changes)).toEqual({
      N: [340, 40, 260, 60],
      d: [340, 140, 260, 100]
    })
  })
})

describe('格子の中へ落とす・足す', () => {
  // 格子 2 列の枠 G：a・b / c・d（260×100）。枠の外にカード n（高さ 60）
  const grid = (): Board =>
    board(
      frame('G', 0, 0, 640, 320, { ...COLUMN, flow: 'grid', columns: 2 }),
      card('a', 40, 40),
      card('b', 340, 40),
      card('c', 40, 180),
      card('d', 340, 180),
      card('n', 800, 100, 60)
    )

  it('ポインタの高さの行で、真ん中がポインタより左にあるものの後ろに入れ、後ろを送って折り返す', () => {
    const changes = followDrop(grid(), new Map([['n', { x: 200, y: 200 }]]), { x: 330, y: 230 })
    expect(boxes(changes)).toEqual({
      n: [340, 180, 260, 60],
      d: [40, 320, 260, 100],
      G: [0, 0, 640, 460]
    })
  })

  it('行と行の間なら近い方の行、一番下の行より下なら一番下の行に入れる', () => {
    const between = followDrop(grid(), new Map([['n', { x: 0, y: 0 }]]), { x: 100, y: 170 })
    expect(boxes(between).n).toEqual([40, 180, 260, 60])
    const below = followDrop(grid(), new Map([['n', { x: 0, y: 0 }]]), { x: 620, y: 310 })
    expect(boxes(below).n).toEqual([40, 320, 260, 60])
  })

  it('同じ格子の中で動かすと並べ替える', () => {
    // d を a と b の間へ
    const changes = followDrop(grid(), new Map([['d', { x: 200, y: 40 }]]), { x: 330, y: 90 })
    expect(boxes(changes)).toEqual({
      d: [340, 40, 260, 100],
      b: [40, 180, 260, 100],
      c: [340, 180, 260, 100]
    })
  })

  it('格子の中に足すと、その位置の順で入れる', () => {
    const changes = followAdd(grid(), [card('N', 0, 0, 60)], { x: 100, y: 230 })
    expect(boxes(changes).N).toEqual([40, 180, 260, 60])
    expect(boxes(changes).c).toEqual([340, 180, 260, 100])
    expect(boxes(changes).d).toEqual([40, 320, 260, 100])
  })
})

describe('人が値で表せない置き方をしたとき：自由な置き方に切り替える', () => {
  // 値のある横 1 行・そろえる値の枠 K に、値のある縦 1 列のレーン L1・L2
  const lanes = (): Board =>
    board(
      frame('K', 0, 0, 800, 260, { ...ROW, stretch: true }),
      frame('L1', 40, 40, 340, 180, COLUMN),
      card('p', 80, 80),
      frame('L2', 420, 40, 340, 180, COLUMN),
      card('q', 460, 80)
    )

  it('揃えて動かしたら、動いたものがじかに入っている値のある枠を切り替える', () => {
    expect(framesFreedByMove(column(), new Set(['b']))).toEqual(['V'])
    expect(framesFreedByMove(lanes(), new Set(['p', 'q']))).toEqual(['L1', 'L2'])
  })

  it('枠と一緒に動いた中身・値のない所のものでは切り替えない', () => {
    expect(framesFreedByMove(column(), new Set(['V', 'a', 'b', 'c']))).toEqual([])
    expect(framesFreedByMove(column(), new Set(['n']))).toEqual([])
    const plain = board(frame('U', 0, 0, 340, 200), card('a', 40, 40))
    expect(framesFreedByMove(plain, new Set(['a']))).toEqual([])
  })

  it('レーンを動かしたら、レーンの入っている枠を切り替える', () => {
    expect(framesFreedByMove(lanes(), new Set(['L2', 'q']))).toEqual(['K'])
  })

  it('切り替える編集は、自由な置き方の値を書く', () => {
    expect(freeLayoutEdits(['V'])).toEqual([
      { type: 'set-frame-layout', id: 'V', layout: { flow: 'free' } }
    ])
  })
})

describe('followAdd：足したとき', () => {
  it('値のある枠の中に足すと、その位置の順で並びに入れる', () => {
    const changes = followAdd(column(), [card('N', 20, 100, 140)], { x: 150, y: 170 })
    expect(boxes(changes)).toEqual({
      N: [40, 180, 260, 140],
      b: [40, 360, 260, 100],
      c: [40, 500, 260, 100],
      V: [0, 0, 340, 640]
    })
  })

  it('値のある枠の外に足したときは何もしない', () => {
    expect(followAdd(column(), [card('N', 800, 800)], { x: 900, y: 900 })).toBeNull()
  })

  it('貼った枠は、中身ごと並びに入れる', () => {
    const changes = followAdd(row(), [frame('P', 160, 0, 340, 180), card('pc', 200, 40)], {
      x: 330,
      y: 90
    })
    const moved = boxes(changes)
    expect(moved.P).toEqual([340, 40, 340, 180])
    expect(moved.pc).toEqual([380, 80, 260, 100])
    expect(moved.b).toEqual([720, 40, 260, 100])
  })

  it('貼った大きな枠が今あるものに重なっても、今あるものを中身にしない', () => {
    const changes = followAdd(column(), [frame('Q', -200, -200, 800, 800)], { x: 150, y: 170 })
    const moved = boxes(changes)
    expect(moved.a).toBeUndefined()
    expect(moved.Q).toEqual([40, 180, 800, 800])
    expect(moved.b[1]).toBe(1020)
    expect(moved.V).toEqual([0, 0, 880, 1300])
  })
})

describe('followRemove：消したとき', () => {
  it('値のある枠の中のものを消すと詰めて、枠を縮める', () => {
    expect(boxes(followRemove(column(), ['b']))).toEqual({
      c: [40, 180, 260, 100],
      V: [0, 0, 340, 320]
    })
  })

  it('値のある枠に入っていないものを消したときは何もしない', () => {
    expect(followRemove(column(), ['n'])).toBeNull()
  })

  // 値のある枠 V2：カード a、値のない枠 G（中にカード g）、カード c
  const withInnerFrame = (): Board =>
    board(
      frame('V2', 0, 0, 420, 540, COLUMN),
      card('a', 40, 40),
      frame('G', 40, 180, 340, 180),
      card('g', 80, 220),
      card('c', 40, 400)
    )

  it('中の枠を消すと、中身を枠のあった所に入れて並べ直す', () => {
    expect(boxes(followRemove(withInnerFrame(), ['G']))).toEqual({
      g: [40, 180, 260, 100],
      c: [40, 320, 260, 100],
      V2: [0, 0, 340, 460]
    })
  })

  it('枠と中身を一緒に消すと、両方を抜いて詰める', () => {
    expect(boxes(followRemove(withInnerFrame(), ['G', 'g']))).toEqual({
      c: [40, 180, 260, 100],
      V2: [0, 0, 340, 320]
    })
  })
})

describe('withFollowedGeometry：足す編集に並べ直した結果を当てる', () => {
  it('足すカード・枠の位置と大きさを替え、ほかの変わったノードは位置と大きさの編集を後ろに足す', () => {
    const changes: GeometryChanges = new Map([
      ['N', { x: 40, y: 180, width: 260, height: 140 }],
      ['b', { x: 40, y: 360, width: 260, height: 100 }]
    ])
    expect(
      withFollowedGeometry(
        [
          { type: 'add-card', id: 'N', text: '', x: 0, y: 0, width: 260, height: 140 },
          { type: 'set-node-color', id: 'N', color: '1' },
          { type: 'add-frame', id: 'P', label: '', x: 5, y: 5, width: 480, height: 320 }
        ],
        changes
      )
    ).toEqual([
      { type: 'add-card', id: 'N', text: '', x: 40, y: 180, width: 260, height: 140 },
      { type: 'set-node-color', id: 'N', color: '1' },
      { type: 'add-frame', id: 'P', label: '', x: 5, y: 5, width: 480, height: 320 },
      { type: 'set-geometry', id: 'b', x: 40, y: 360, width: 260, height: 100 }
    ])
  })
})

describe('followAutoLayout：右クリックの「自動で並べる」', () => {
  const FREE: FrameLayout = { flow: 'free' }

  it('自由な置き方の枠で横に並んだものがあれば、今の位置で列に分けた列ごとに積むにし、列ごとに上から積む', () => {
    // a と b が横に、c が a の下にある（人が置いた）
    const placed = board(
      frame('F', 0, 0, 700, 400, FREE),
      card('a', 40, 40),
      card('b', 360, 50),
      card('c', 40, 200)
    )
    const auto = followAutoLayout(placed, 'F')
    expect(auto?.layout).toEqual({ flow: 'stacks', columns: 2, gap: 40, padding: 40 })
    expect(boxes(auto!.changes)).toEqual({
      b: [340, 40, 260, 100],
      c: [40, 180, 260, 100],
      F: [0, 0, 640, 320]
    })
  })

  it('人が左に 3 つ・右に 1 つ置いた枠は、3 つと 1 つの列のまま並べる', () => {
    const placed = board(
      frame('F', 0, 0, 700, 500, FREE),
      card('a', 40, 40),
      card('b', 40, 140, 104),
      card('c', 56, 278),
      card('d', 340, 40)
    )
    const auto = followAutoLayout(placed, 'F')
    expect(auto?.layout).toEqual({ flow: 'stacks', columns: 2, gap: 40, padding: 40 })
    expect(boxes(auto!.changes)).toEqual({
      b: [40, 180, 260, 104],
      c: [40, 324, 260, 100],
      F: [0, 0, 640, 464]
    })
  })

  it('中身が縦 1 列・横 1 行に見えればその向き、中身がなければ縦 1 列にする（値のない枠も）', () => {
    const stacked = board(frame('U', 0, 0, 340, 400), card('a', 40, 40), card('b', 40, 200))
    expect(followAutoLayout(stacked, 'U')?.layout).toEqual({ flow: 'column', gap: 40, padding: 40 })
    const side = board(frame('U', 0, 0, 700, 200, FREE), card('a', 40, 40), card('b', 360, 40))
    expect(followAutoLayout(side, 'U')?.layout).toEqual({ flow: 'row', gap: 40, padding: 40 })
    const empty = followAutoLayout(board(frame('E', 0, 0, 500, 300)), 'E')
    expect(empty?.layout).toEqual({ flow: 'column', gap: 40, padding: 40 })
    expect(boxes(empty!.changes).E).toEqual([0, 0, 340, 120])
  })

  it('並べる値のある枠・カードには null', () => {
    expect(followAutoLayout(column(), 'V')).toBeNull()
    expect(followAutoLayout(column(), 'a')).toBeNull()
  })
})
