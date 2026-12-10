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
    expect(result.get('n')).toEqual({ x: 100 + 200 + GAP, y: 50 })
  })

  it('線の向きは問わない（新しいカードから相手への線でも、相手の右）', () => {
    const result = placeNodes({
      placed: [box('a', 0, 0)],
      toPlace: [card('n')],
      lines: [line('n', 'a')]
    })
    expect(result.get('n')).toEqual({ x: 200 + GAP, y: 0 })
  })

  it('右が埋まっていれば下、下も埋まっていれば左、左も埋まっていれば上に置く', () => {
    const a = box('a', 1000, 1000)
    const right = box('r', 1000 + 200 + GAP, 1000)
    const below = box('b', 1000, 1000 + 100 + GAP)
    const left = box('l', 1000 - GAP - 260, 1000)
    const lines = [line('a', 'n')]
    const toPlace = [card('n')]
    expect(placeNodes({ placed: [a, right], toPlace, lines }).get('n')).toEqual({
      x: 1000,
      y: 1000 + 100 + GAP
    })
    expect(placeNodes({ placed: [a, right, below], toPlace, lines }).get('n')).toEqual({
      x: 1000 - GAP - 260,
      y: 1000
    })
    expect(placeNodes({ placed: [a, right, below, left], toPlace, lines }).get('n')).toEqual({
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
    expect(result.get('n')).toEqual({ x: 200 + GAP, y: 1000 })
  })

  it('新しいカードどうしの続き（a → n1 → n2）は、つながりの順に置く（ファイルの並びが逆でも）', () => {
    const result = placeNodes({
      placed: [box('a', 0, 0)],
      toPlace: [card('n2'), card('n1')],
      lines: [line('n1', 'n2'), line('a', 'n1')]
    })
    expect(result.get('n1')).toEqual({ x: 200 + GAP, y: 0 })
    expect(result.get('n2')).toEqual({ x: 200 + GAP + 260 + GAP, y: 0 })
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
    expect(result.get('n')).toEqual({ x: Math.round(10.4 + 200 + GAP), y: 21 })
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
    expect(result.get('n')).toEqual({ x: 2200 + GAP, y: -300 })
  })

  it('見えている範囲が分からなければ（盤面を開くときなど）、盤面全体の右の外に置く', () => {
    const result = placeNodes({
      placed: [box('a', 0, 0), box('b', 500, 200)],
      toPlace: [card('n')],
      lines: []
    })
    expect(result.get('n')).toEqual({ x: 700 + GAP, y: 0 })
  })

  it('何もない盤面で見えている範囲も分からなければ、0,0 から並べる', () => {
    const result = placeNodes({ placed: [], toPlace: [card('n1'), card('n2')], lines: [] })
    expect(result.get('n1')).toEqual({ x: 0, y: 0 })
    expect(result.get('n2')).toEqual({ x: 260 + GAP, y: 0 })
  })

  it('新しいカードだけの続き（n1 → n2）は、始まりを空きに置き、続きをその右に置く', () => {
    const result = placeNodes({
      placed: [],
      toPlace: [card('n1'), card('n2')],
      lines: [line('n1', 'n2')]
    })
    expect(result.get('n1')).toEqual({ x: 0, y: 0 })
    expect(result.get('n2')).toEqual({ x: 260 + GAP, y: 0 })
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
