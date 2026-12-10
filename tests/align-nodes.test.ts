import { describe, expect, it } from 'vitest'
import { alignNodes, canAlign, type AlignNode } from '../src/board/align-nodes'

const card = (id: string, x: number, y: number, width = 100, height = 50): AlignNode => ({
  id,
  x,
  y,
  width,
  height,
  frame: false
})
const frame = (id: string, x: number, y: number, width: number, height: number): AlignNode => ({
  ...card(id, x, y, width, height),
  frame: true
})

// 3 枚：A(0,0 100x50)、B(200,30 60x80)、C(50,200 140x40)。全体を囲む四角は x 0〜260、y 0〜240
const A = card('A', 0, 0)
const B = card('B', 200, 30, 60, 80)
const C = card('C', 50, 200, 140, 40)

/** 動いたノードの位置を、id の順の文字にする（比べやすくするため） */
const positions = (moved: Map<string, { x: number; y: number }>): string[] =>
  [...moved].sort(([a], [b]) => a.localeCompare(b)).map(([id, p]) => `${id} ${p.x},${p.y}`)

describe('alignNodes', () => {
  it('左・右・上・下は、選んだもの全体を囲む四角の端に合わせ、もう一方の向きは動かさない', () => {
    expect(positions(alignNodes([A, B, C], [], 'left'))).toEqual(['B 0,30', 'C 0,200'])
    expect(positions(alignNodes([A, B, C], [], 'right'))).toEqual(['A 160,0', 'C 120,200'])
    expect(positions(alignNodes([A, B, C], [], 'top'))).toEqual(['B 200,0', 'C 50,0'])
    expect(positions(alignNodes([A, B, C], [], 'bottom'))).toEqual(['A 0,190', 'B 200,160'])
  })

  it('真ん中は、囲む四角の真ん中に合わせて整数に丸める', () => {
    // 横の真ん中は 130、縦の真ん中は 120
    expect(positions(alignNodes([A, B, C], [], 'center-x'))).toEqual([
      'A 80,0',
      'B 100,30',
      'C 60,200'
    ])
    expect(positions(alignNodes([A, B, C], [], 'center-y'))).toEqual([
      'A 0,95',
      'B 200,80',
      'C 50,100'
    ])
    // 真ん中が半端（0〜101 の真ん中は 50.5）なら丸める。Q は 50.5 - 5 = 45.5 → 46
    const P = card('P', 0, 0, 101)
    const Q = card('Q', 0, 100, 10)
    expect(positions(alignNodes([P, Q], [], 'center-x'))).toEqual(['Q 46,100'])
  })

  it('横の等間隔は、真ん中の位置の順に並べ、最初と最後を動かさず、間の隙間を同じにする', () => {
    // 並びは P(0..100)、R(150..170)、Q(300..400)。隙間の合計 400 - 220 = 180 を 2 つに分けて 90 ずつ
    const P = card('P', 0, 0, 100)
    const Q = card('Q', 300, 10, 100)
    const R = card('R', 150, 20, 20)
    expect(positions(alignNodes([Q, P, R], [], 'distribute-x'))).toEqual(['R 190,20'])
  })

  it('縦の等間隔も同じ決まり', () => {
    const P = card('P', 0, 0, 100, 40)
    const Q = card('Q', 0, 300, 100, 40)
    const R = card('R', 0, 50, 100, 100)
    // 隙間の合計 340 - 180 = 160 を 2 つに分けて 80 ずつ。R は 40 + 80 = 120 から
    expect(positions(alignNodes([P, Q, R], [], 'distribute-y'))).toEqual(['R 0,120'])
  })

  it('揃えるのは 2 つ以上、等間隔は 3 つ以上のときだけ', () => {
    expect(canAlign('left', 1)).toBe(false)
    expect(canAlign('left', 2)).toBe(true)
    expect(canAlign('distribute-x', 2)).toBe(false)
    expect(canAlign('distribute-y', 3)).toBe(true)
    expect(alignNodes([A], [], 'left').size).toBe(0)
    expect(alignNodes([A, B], [], 'distribute-x').size).toBe(0)
  })

  it('動いた枠の中にすっかり入っていた、選んでいないノードも枠と同じだけ動く', () => {
    const F = frame('F', 300, 100, 200, 150)
    const inside = card('in', 320, 120)
    const nested = frame('nested', 310, 110, 180, 120)
    const partly = card('partly', 450, 120)
    const outside = card('out', 600, 100)
    const moved = alignNodes([A, F], [inside, nested, partly, outside], 'top')
    // F は y 100 → 0（100 上がる）。中の 2 つは一緒に上がり、はみ出しているものと外のものは動かない
    expect(positions(moved)).toEqual(['F 300,0', 'in 320,20', 'nested 310,10'])
  })

  it('選んだものは枠の中にあっても自分の揃え方で動き、二重に動かない', () => {
    const F = frame('F', 0, 100, 300, 200)
    const inner = card('inner', 150, 150)
    // 左揃え：F は動かず（x 0）、inner は x 0 へ
    expect(positions(alignNodes([F, inner], [], 'left'))).toEqual(['inner 0,150'])
    // 上揃え：F は 100 → 100（動かない）、inner は 150 → 100。F が動かないので、ほかの中身も動かない
    const other = card('other', 20, 220)
    expect(positions(alignNodes([F, inner], [other], 'top'))).toEqual(['inner 150,100'])
  })

  // 外の枠 F（x 0〜400）の中に枠 G（x 200〜350）、G の中にカード N。F と G を一緒に選ぶ
  const outer = frame('F', 0, 0, 400, 300)
  const inner = frame('G', 200, 50, 150, 150)
  const content = card('N', 220, 70, 50, 50)

  it('入れ子の枠を一緒に選んだら、中身は一番内側の選んだ枠と同じだけ動く', () => {
    // 右揃え：囲む四角の右は 700。F は +300、G は +350。N は G と同じだけ動き、G の中に残る
    const X = card('X', 600, 0)
    expect(positions(alignNodes([outer, inner, X], [content], 'right'))).toEqual([
      'F 300,0',
      'G 550,50',
      'N 570,70'
    ])
  })

  it('一番内側の選んだ枠が動かなければ、外の枠が動いても中身は動かない', () => {
    // 左右の真ん中：囲む四角は x 0〜550 で真ん中は 275。G はもう真ん中にあって動かず、F は +75
    const X = card('X', 450, 0)
    expect(positions(alignNodes([outer, inner, X], [content], 'center-x'))).toEqual([
      'F 75,0',
      'X 225,0'
    ])
  })
})
