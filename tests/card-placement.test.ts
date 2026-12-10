import { describe, expect, it } from 'vitest'
import { boxesOverlap, type Geometry } from '../src/board/board-edit'
import {
  PLACEMENT_GAP as GAP,
  placeNodes,
  type NodeToPlace,
  type PlacementInput
} from '../src/board/card-placement'

type PlacedBox = PlacementInput['placed'][number]
type PlacementLine = PlacementInput['lines'][number]

const box = (id: string, x: number, y: number, width = 200, height = 100): PlacedBox => ({
  id,
  x,
  y,
  width,
  height
})
const card = (id: string, width = 260, height = 120): NodeToPlace => ({ id, width, height })
const line = (fromNode: string, toNode: string): PlacementLine => ({ fromNode, toNode })

/** 置いた結果の四角（置くものの大きさつき） */
function placedBoxes(input: PlacementInput): Map<string, Geometry> {
  const points = placeNodes(input)
  return new Map(
    input.toPlace.map((node) => {
      const point = points.get(node.id)!
      return [node.id, { ...point, width: node.width, height: node.height }]
    })
  )
}

/** 2 つの四角が GAP より近いか（重なっているか、間が足りない） */
function tooClose(a: Geometry, b: Geometry): boolean {
  const around = {
    x: a.x - GAP,
    y: a.y - GAP,
    width: a.width + 2 * GAP,
    height: a.height + 2 * GAP
  }
  return boxesOverlap(around, b)
}

/** 置いたものが、置いてあるものとも、置いたものどうしとも GAP 以上離れているか */
function allApart(input: PlacementInput, result: Map<string, Geometry>): boolean {
  const added = [...result.values()]
  return added.every(
    (a, i) =>
      input.placed.every((b) => !tooClose(a, b)) &&
      added.every((b, j) => i === j || !tooClose(a, b))
  )
}

describe('placeNodes：つながる相手がいるとき', () => {
  it('相手の右に GAP あけて、上をそろえて置く', () => {
    const result = placeNodes({
      placed: [box('a', 100, 50)],
      toPlace: [card('n')],
      lines: [line('a', 'n')]
    })
    expect(result.get('n')).toMatchObject({ x: 100 + 200 + GAP, y: 50 })
  })

  it('線の向きは問わない（新しいカードから相手への線でも、相手の右）', () => {
    const result = placeNodes({
      placed: [box('a', 0, 0)],
      toPlace: [card('n')],
      lines: [line('n', 'a')]
    })
    expect(result.get('n')).toMatchObject({ x: 200 + GAP, y: 0 })
  })

  it('右が埋まっていれば下、下も埋まっていれば左、左も埋まっていれば上に置く', () => {
    const a = box('a', 1000, 1000)
    const right = box('r', 1000 + 200 + GAP, 1000)
    const below = box('b', 1000, 1000 + 100 + GAP)
    const left = box('l', 1000 - GAP - 260, 1000)
    const lines = [line('a', 'n')]
    const toPlace = [card('n')]
    expect(placeNodes({ placed: [a, right], toPlace, lines }).get('n')).toMatchObject({
      x: 1000,
      y: 1000 + 100 + GAP
    })
    expect(placeNodes({ placed: [a, right, below], toPlace, lines }).get('n')).toMatchObject({
      x: 1000 - GAP - 260,
      y: 1000
    })
    expect(placeNodes({ placed: [a, right, below, left], toPlace, lines }).get('n')).toMatchObject({
      x: 1000,
      y: 1000 - GAP - 120
    })
  })

  it('4 方向とも埋まっていれば外へ広げて探し、どれとも重ならない所に置く', () => {
    const placed = [
      box('a', 0, 0),
      box('r', 200 + GAP, 0, 300, 300),
      box('b', -100, 100 + GAP, 300, 300),
      box('l', -GAP - 300, -100, 300, 300),
      box('t', -100, -GAP - 300, 400, 300)
    ]
    const input = { placed, toPlace: [card('n')], lines: [line('a', 'n')] }
    const result = placedBoxes(input)
    expect(allApart(input, result)).toBe(true)
    // 相手の近く（盤面全体の右の外まで行かない）
    const n = result.get('n')!
    expect(Math.hypot(n.x - (200 + GAP), n.y)).toBeLessThan(800)
  })

  it('相手が複数なら、ファイルで最初の線の相手の近くに置く', () => {
    const result = placeNodes({
      placed: [box('a', 0, 0), box('b', 0, 1000)],
      toPlace: [card('n')],
      lines: [line('n', 'b'), line('a', 'n')]
    })
    expect(result.get('n')).toMatchObject({ x: 200 + GAP, y: 1000 })
  })

  it('新しいカードどうしの続き（a → n1 → n2）は、つながりの順に置く（ファイルの並びが逆でも）', () => {
    const result = placeNodes({
      placed: [box('a', 0, 0)],
      toPlace: [card('n2'), card('n1')],
      lines: [line('n1', 'n2'), line('a', 'n1')]
    })
    expect(result.get('n1')).toMatchObject({ x: 200 + GAP, y: 0 })
    expect(result.get('n2')).toMatchObject({ x: 200 + GAP + 260 + GAP, y: 0 })
  })

  it('相手が枠の中にあっても、枠とは重ねない', () => {
    const frame = box('f', 0, 0, 600, 400)
    const input = {
      placed: [frame, box('a', 40, 40)],
      toPlace: [card('n')],
      lines: [line('a', 'n')]
    }
    expect(allApart(input, placedBoxes(input))).toBe(true)
  })

  it('相手の四角が端数を持っていても、位置は整数にする', () => {
    const result = placeNodes({
      placed: [box('a', 10.4, 20.6)],
      toPlace: [card('n')],
      lines: [line('a', 'n')]
    })
    expect(result.get('n')).toMatchObject({ x: Math.round(10.4 + 200 + GAP), y: 21 })
  })
})

describe('placeNodes：つながる相手がいないとき', () => {
  const view = { x: 0, y: 0, width: 1600, height: 1000 }

  it('見えている範囲の真ん中に近い空きに置く', () => {
    const n = placedBoxes({ placed: [], toPlace: [card('n')], lines: [], view }).get('n')!
    const center = { x: n.x + n.width / 2, y: n.y + n.height / 2 }
    expect(Math.abs(center.x - 800)).toBeLessThanOrEqual(GAP)
    expect(Math.abs(center.y - 500)).toBeLessThanOrEqual(GAP)
  })

  it('真ん中が埋まっていれば、ほかの空きに置く（重ねない）', () => {
    const input = { placed: [box('c', 600, 350, 400, 300)], toPlace: [card('n')], lines: [], view }
    const result = placedBoxes(input)
    expect(allApart(input, result)).toBe(true)
    const n = result.get('n')!
    expect(n.x >= view.x && n.x + n.width <= view.x + view.width).toBe(true)
  })

  it('複数は左から右へ並べ、見えている範囲の幅で折り返す', () => {
    const toPlace = ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7'].map((id) => card(id))
    const result = placedBoxes({ placed: [], toPlace, lines: [], view })
    const [n1, n2, n3, n4, n5, n6, n7] = toPlace.map((node) => result.get(node.id)!)
    // 1 行に 5 枚（260 × 5 + GAP × 4 = 1460 ≦ 1600 − GAP × 2）
    expect([n2.x - n1.x, n3.x - n2.x, n4.x - n3.x, n5.x - n4.x]).toEqual([300, 300, 300, 300])
    expect([n1.y, n2.y, n3.y, n4.y, n5.y]).toEqual(Array(5).fill(n1.y))
    expect([n6.x, n6.y]).toEqual([n1.x, n1.y + 120 + GAP])
    expect([n7.x, n7.y]).toEqual([n2.x, n6.y])
  })

  it('見えている範囲に空きがなければ、盤面全体の右の外に置く', () => {
    const placed = [box('big', 0, 0, 1600, 1000), box('far', 2000, -300)]
    const result = placeNodes({ placed, toPlace: [card('n')], lines: [], view })
    expect(result.get('n')).toMatchObject({ x: 2200 + GAP, y: -300 })
  })

  it('見えている範囲が分からなければ（盤面を開くときなど）、盤面全体の右の外に置く', () => {
    const result = placeNodes({
      placed: [box('a', 0, 0), box('b', 500, 200)],
      toPlace: [card('n')],
      lines: []
    })
    expect(result.get('n')).toMatchObject({ x: 700 + GAP, y: 0 })
  })

  it('何もない盤面で見えている範囲も分からなければ、0,0 から並べる', () => {
    const result = placeNodes({ placed: [], toPlace: [card('n1'), card('n2')], lines: [] })
    expect(result.get('n1')).toMatchObject({ x: 0, y: 0 })
    expect(result.get('n2')).toMatchObject({ x: 260 + GAP, y: 0 })
  })

  it('新しいカードだけの続き（n1 → n2）は、始まりを空きに置き、続きをその右に置く', () => {
    const result = placeNodes({
      placed: [],
      toPlace: [card('n1'), card('n2')],
      lines: [line('n1', 'n2')]
    })
    expect(result.get('n1')).toMatchObject({ x: 0, y: 0 })
    expect(result.get('n2')).toMatchObject({ x: 260 + GAP, y: 0 })
  })

  it('つながりのあるものとないものが混ざっても、どれとも重ならない', () => {
    const input = {
      placed: [box('a', 0, 0), box('b', 400, 0), box('f', 0, 300, 700, 400)],
      toPlace: [card('n1'), card('n2', 300, 200), card('n3'), card('n4', 200, 60)],
      lines: [line('a', 'n1'), line('a', 'n2'), line('n3', 'n4')],
      view: { x: -200, y: -200, width: 1400, height: 1200 }
    }
    const result = placedBoxes(input)
    expect(result.size).toBe(4)
    expect(allApart(input, result)).toBe(true)
  })
})

describe('placeNodes：入れる枠があるとき', () => {
  const into = (id: string, frame: string, width = 260, height = 120): NodeToPlace => ({
    id,
    width,
    height,
    frame
  })

  it('枠の縁から GAP 内側を左上から読む順に探し、最初の空きに置く', () => {
    const result = placeNodes({
      placed: [box('f', 0, 0, 600, 400), box('c', 40, 40)],
      toPlace: [into('n', 'f')],
      lines: []
    })
    // 左上は c があるので、同じ行の c の右に GAP あけて置く
    expect(result.get('n')).toMatchObject({ x: 40 + 200 + GAP, y: 40 })
  })

  it('線でつながっていても、相手の近くより枠の中を優先する', () => {
    const result = placeNodes({
      placed: [box('a', 1000, 0), box('f', 0, 0, 600, 400)],
      toPlace: [into('n', 'f')],
      lines: [line('a', 'n')]
    })
    expect(result.get('n')).toMatchObject({ x: 40, y: 40 })
  })

  it('空きがなければ枠を下へ広げ、枠に重なるものの一番下から GAP 下の左端に置く', () => {
    const result = placeNodes({
      placed: [box('f', 0, 0, 400, 300), box('c', 40, 40, 320, 200)],
      toPlace: [into('n', 'f')],
      lines: []
    })
    expect(result.get('n')).toEqual({ x: 40, y: 240 + GAP, width: 260, height: 120 })
    expect(result.get('f')).toEqual({ x: 0, y: 0, width: 400, height: 280 + 120 + GAP })
  })

  it('カードが枠より広ければ、右へも広げる', () => {
    const result = placeNodes({
      placed: [box('f', 0, 0, 200, 150)],
      toPlace: [into('n', 'f')],
      lines: []
    })
    expect(result.get('n')).toMatchObject({ x: 40, y: 40 })
    expect(result.get('f')).toEqual({ x: 0, y: 0, width: 260 + 2 * GAP, height: 40 + 120 + GAP })
  })

  it('入れる枠を囲む外側の枠はよけない', () => {
    const result = placeNodes({
      placed: [box('outer', 0, 0, 1000, 800), box('f', 100, 100, 400, 300)],
      toPlace: [into('n', 'f')],
      lines: []
    })
    expect(result.get('n')).toMatchObject({ x: 140, y: 140 })
  })

  it('大きさを中身に合わせる枠は、入れるものを 3 つずつ並べ、枠の大きさをそれに合わせる（枠は先に置く）', () => {
    const result = placeNodes({
      placed: [],
      toPlace: [
        card('f', 480, 320),
        into('m1', 'f', 260, 100),
        into('m2', 'f', 260, 100),
        into('m3', 'f', 260, 150),
        into('m4', 'f', 260, 100)
      ],
      fitFrames: new Set(['f']),
      lines: []
    })
    // 1 行目の高さは一番高い m3 に合わせる
    const secondRow = 40 + 150 + GAP
    expect(result.get('f')).toEqual({
      x: 0,
      y: 0,
      width: 3 * 260 + 2 * GAP + 2 * GAP,
      height: secondRow + 100 + GAP
    })
    expect(['m1', 'm2', 'm3', 'm4'].map((id) => result.get(id))).toMatchObject([
      { x: 40, y: 40 },
      { x: 40 + 260 + GAP, y: 40 },
      { x: 40 + 2 * (260 + GAP), y: 40 },
      { x: 40, y: secondRow }
    ])
  })

  it('置いてある枠の大きさを中身に合わせるときは、位置はそのまま', () => {
    const result = placeNodes({
      placed: [box('f', 100, 100, 480, 320)],
      toPlace: [into('m', 'f', 260, 100)],
      fitFrames: new Set(['f']),
      lines: []
    })
    expect(result.get('f')).toEqual({ x: 100, y: 100, width: 260 + 2 * GAP, height: 100 + 2 * GAP })
    expect(result.get('m')).toMatchObject({ x: 140, y: 140 })
  })

  it('大きさを中身に合わせる枠でも、入れるものがなければ渡した大きさのまま', () => {
    const result = placeNodes({
      placed: [],
      toPlace: [card('f', 480, 320)],
      fitFrames: new Set(['f']),
      lines: []
    })
    expect(result.get('f')).toEqual({ x: 0, y: 0, width: 480, height: 320 })
  })

  it('入れる枠がない id か自分自身か、枠に入れるものなら、枠のないノードとして置く', () => {
    for (const [frame, others] of [
      ['nothing', []],
      ['n', []],
      ['m', [into('m', 'f')]]
    ] as const) {
      const result = placeNodes({
        placed: [box('a', 0, 0), box('f', 0, 1000, 600, 400)],
        toPlace: [into('n', frame), ...others],
        lines: [line('a', 'n')]
      })
      expect(result.get('n')).toMatchObject({ x: 200 + GAP, y: 0 })
    }
  })

  it('枠の中に置いたものは、ほかの新しいノードの線の相手になる（そのノードは枠とは重ねない）', () => {
    const frame = box('f', 0, 0, 600, 400)
    const input = {
      placed: [frame],
      // ファイルで先にあっても、相手（m）を枠に置くのを待ってから置く
      toPlace: [card('o'), into('m', 'f')],
      lines: [line('m', 'o')]
    }
    const result = placeNodes(input)
    const m = result.get('m')!
    expect(m).toMatchObject({ x: 40, y: 40 })
    const o = result.get('o')!
    expect(allApart(input, new Map([['o', o]]))).toBe(true)
    expect(Math.hypot(o.x - m.x, o.y - m.y)).toBeLessThan(800)
  })
})
