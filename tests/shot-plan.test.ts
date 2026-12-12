import { describe, expect, it } from 'vitest'
import type { Board, BoardNode, Card, Frame } from '../src/board/board-model'
import {
  SHOT_MAX_EDGE,
  SHOT_MAX_TOKENS,
  describeRegion,
  imageTokens,
  planEditShots,
  planShots,
  type ShotPlan,
  type ShotRegion
} from '../src/board/shot-plan'

const card = (id: string, x: number, y: number, width = 260, height = 120): Card => ({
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
): Frame => ({
  id,
  type: 'group',
  x,
  y,
  width,
  height,
  ...(label === undefined ? {} : { label })
})
const board = (...nodes: BoardNode[]): Board => ({ nodes, edges: [] })

/** 撮れた計画を返す。撮れなければテストを落とす */
function plan(target: Board, options: { frame?: string } = {}): ShotPlan {
  const result = planShots(target, options)
  if (!result.ok) throw new Error(result.error)
  return result.plan
}

/** 比べやすい形（何を撮ったか、範囲、倍率） */
const brief = (region: ShotRegion): string =>
  `${describeRegion(region)} ${region.x},${region.y} ${region.width}x${region.height} @${region.scale}`

/** 1 枚の上限に収まっているか */
const withinLimits = (region: ShotRegion): boolean =>
  Math.max(region.pixelWidth, region.pixelHeight) <= SHOT_MAX_EDGE &&
  region.tokens <= SHOT_MAX_TOKENS

describe('imageTokens', () => {
  it('28px 四方を 1 つと数え、端数は切り上げる', () => {
    expect(imageTokens(28, 28)).toBe(1)
    expect(imageTokens(29, 1)).toBe(2)
    expect(imageTokens(2576, 1456)).toBe(SHOT_MAX_TOKENS)
  })
})

describe('planShots', () => {
  it('1 枚に収まる盤面は、まわりに 20 の余白を足して 0.5 倍で 1 枚にする', () => {
    const result = plan(board(card('A', 0, 0), card('B', 400, 0)))
    expect(result.regions.map(brief)).toEqual(['盤面全体 -20,-20 700x160 @0.5'])
    expect(result.regions[0]).toMatchObject({ pixelWidth: 350, pixelHeight: 80, tokens: 39 })
    expect(result.unplaced).toBe(0)
  })

  it('位置か大きさが書いていないノードは写さず、数だけを返す', () => {
    const unplaced: Card = { ...card('N', 0, 0), missing: { position: true, size: false } }
    const result = plan(board(card('A', 0, 0), card('B', 400, 0), unplaced))
    expect(result.regions.map(brief)).toEqual(['盤面全体 -20,-20 700x160 @0.5'])
    expect(result.unplaced).toBe(1)
  })

  it('写せるものがなければ、わけを返す', () => {
    expect(planShots(board())).toEqual({ ok: false, error: '盤面が空です' })
    const unplaced: Card = { ...card('N', 0, 0), missing: { position: true, size: true } }
    const result = planShots(board(unplaced))
    expect(result.ok).toBe(false)
  })

  it('収まらない盤面は、縮めた全体図、一番外側の枠ごと（読む順）、枠の外のカードに分ける', () => {
    // 幅 6300（0.5 倍で 3150px）は長い辺の上限を超える。F2 は F1 より上にあるので先に来る。
    // 名前のある枠は、上に出る名前の分（24）も写す
    const result = plan(
      board(
        frame('F1', 0, 200, 2000, 1000, '入力'),
        card('A', 100, 300),
        frame('F2', 3000, 0, 2000, 1000, '出力'),
        card('L', 6000, 0)
      )
    )
    expect(result.regions.map(describeRegion)).toEqual([
      '盤面の全体図（縮めたもの）',
      '枠「出力」',
      '枠「入力」',
      '枠の外のカード'
    ])
    expect(result.regions.slice(1).map(brief)).toEqual([
      '枠「出力」 2980,-44 2040x1064 @0.5',
      '枠「入力」 -20,156 2040x1064 @0.5',
      '枠の外のカード 5980,-20 300x160 @0.5'
    ])
    // 全体図は、盤面全体を上限に収まる一番大きい倍率で撮る
    const overview = result.regions[0]
    expect(overview).toMatchObject({ x: -20, y: -44, width: 6300, height: 1264 })
    expect(overview.scale).toBeLessThan(0.5)
    expect(withinLimits(overview)).toBe(true)
    expect(result.regions.every(withinLimits)).toBe(true)
  })

  it('1 枚に収まる枠は、中の枠ごとまとめて撮る', () => {
    const result = plan(
      board(
        frame('F', 0, 0, 2000, 1000, '外'),
        frame('G', 100, 100, 500, 500, '中'),
        card('A', 150, 150),
        card('L', 5000, 0)
      )
    )
    expect(result.regions.map(describeRegion)).toEqual([
      '盤面の全体図（縮めたもの）',
      '枠「外」',
      '枠の外のカード'
    ])
  })

  it('1 枚に収まらない枠は、その中の枠と、中の枠に入っていないカードに分ける', () => {
    const result = plan(
      board(
        frame('BIG', 0, 0, 6000, 1000, 'モデル'),
        frame('S1', 100, 100, 2000, 800, '検出'),
        card('A', 200, 200),
        frame('S2', 3000, 100, 2000, 800, '追跡'),
        card('C', 5500, 100)
      )
    )
    expect(result.regions.map(describeRegion)).toEqual([
      '盤面の全体図（縮めたもの）',
      '枠「検出」',
      '枠「追跡」',
      '枠「モデル」の中の、枠に入っていないカード'
    ])
    expect(result.regions[3]).toMatchObject({ kind: 'frame', frame: { id: 'BIG' }, loose: true })
  })

  it('中に枠がなく 1 枚に収まらない枠は、マス目に分けて、どのマスも上限に収める', () => {
    const result = plan(board(frame('T', 0, 0, 8000, 1000, '並び'), card('A', 100, 100)))
    const parts = result.regions.slice(1)
    expect(parts.length).toBeGreaterThan(1)
    expect(parts.every((region) => region.kind === 'frame' && region.frame?.id === 'T')).toBe(true)
    expect(parts.map((region) => region.part)).toEqual(
      parts.map((_region, index) => ({ index: index + 1, count: parts.length }))
    )
    expect(parts.every(withinLimits)).toBe(true)
    // マスをつなぐと枠の範囲（余白込み）をすき間なく覆う
    expect(Math.min(...parts.map((region) => region.x))).toBe(-20)
    expect(Math.max(...parts.map((region) => region.x + region.width))).toBe(8020)
    const sorted = [...parts].sort((a, b) => a.x - b.x)
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].y === sorted[i - 1].y) {
        expect(sorted[i].x).toBeLessThanOrEqual(sorted[i - 1].x + sorted[i - 1].width)
      }
    }
    expect(describeRegion(parts[0])).toBe(`枠「並び」（1/${parts.length}）`)
  })

  it('同じ大きさで重なる枠は、並びの前の方を外とみなして 1 つにまとめる', () => {
    const result = plan(
      board(
        frame('P', 0, 0, 1000, 500, '前'),
        frame('Q', 0, 0, 1000, 500, '後'),
        card('L', 6000, 0)
      )
    )
    expect(result.regions.map(describeRegion)).toEqual([
      '盤面の全体図（縮めたもの）',
      '枠「前」',
      '枠の外のカード'
    ])
  })
})

describe('planShots で枠を選ぶ', () => {
  const target = board(
    frame('F1', 0, 0, 1000, 500, '入力'),
    frame('F2', 2000, 0, 1000, 500, '出力'),
    frame('F3', 4000, 0, 1000, 500, '出力'),
    frame('W', 0, 1000, 8000, 1000, '広い'),
    frame('W1', 100, 1100, 3000, 800, '左'),
    frame('W2', 4000, 1100, 3000, 800, '右'),
    card('A', 100, 100)
  )

  it('名前でも id でも選べ、収まればその枠だけを 1 枚にする', () => {
    expect(plan(target, { frame: '入力' }).regions.map(brief)).toEqual([
      '枠「入力」 -20,-44 1040x564 @0.5'
    ])
    expect(plan(target, { frame: 'F3' }).regions.map(brief)).toEqual([
      '枠「出力」 3980,-44 1040x564 @0.5'
    ])
  })

  it('見つからない名前と、同じ名前の枠が 2 つ以上あるときは、わけを返す', () => {
    expect(planShots(target, { frame: 'ない' })).toEqual({
      ok: false,
      error: '枠「ない」が見つかりません'
    })
    expect(planShots(target, { frame: '出力' })).toEqual({
      ok: false,
      error: '「出力」という名前の枠が 2 つあります。id で選んでください：F2、F3'
    })
  })

  it('まだ置かれていない枠は撮れない', () => {
    const unplaced: Frame = {
      ...frame('U', 0, 0, 480, 320, '新'),
      missing: { position: true, size: true }
    }
    const result = planShots(board(unplaced, card('A', 0, 0)), { frame: '新' })
    expect(result).toEqual({
      ok: false,
      error: '枠「新」はまだ置かれていません（アプリで開くと置かれます）'
    })
  })

  it('収まらない枠は、その枠の全体図をつけて中の枠で分ける', () => {
    expect(plan(target, { frame: '広い' }).regions.map(describeRegion)).toEqual([
      '枠「広い」の全体図（縮めたもの）',
      '枠「左」',
      '枠「右」'
    ])
  })
})

describe('describeRegion', () => {
  it('名前のない枠は id を添える（名前が出ないので、上に名前の分を足さない）', () => {
    const result = plan(board(frame('X', 0, 0, 1000, 500)), { frame: 'X' })
    expect(result.regions.map(brief)).toEqual(['名前のない枠（X） -20,-20 1040x540 @0.5'])
  })
})

describe('planEditShots', () => {
  const nodes = [
    frame('A', 0, 0, 400, 300, 'A'),
    frame('A1', 40, 40, 320, 200, 'A1'),
    card('a', 60, 80),
    frame('B', 600, 0, 400, 300, 'B'),
    card('b', 640, 40),
    frame('C', 1200, 0, 400, 300, 'C'),
    card('top', 0, 500)
  ]
  const briefs = (touched: string[]): string[] => {
    const result = planEditShots(board(...nodes), new Set(touched))
    if (!result.ok) throw new Error(result.error)
    return result.plan.regions.map(brief)
  }

  it('触ったものを含む一番上の枠ごとに撮る（中の枠で触っても、一番上の枠）', () => {
    expect(briefs(['a', 'b'])).toEqual([
      '枠「A」 -20,-44 440x364 @0.5',
      '枠「B」 580,-44 440x364 @0.5'
    ])
  })

  it('枠に入っていない一番上のカードを触ったら盤面全体、触ったものがなければ撮らない', () => {
    expect(briefs(['top', 'a'])).toEqual([plan(board(...nodes)).regions.map(brief)].flat())
    expect(briefs([])).toEqual([])
  })
})
