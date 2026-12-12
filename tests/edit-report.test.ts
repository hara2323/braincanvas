import { describe, expect, it } from 'vitest'
import { applyBoardEdits } from '../src/board/board-edit'
import { parseBoard } from '../src/board/board-file'
import type { Board, BoardNode, Card, Frame } from '../src/board/board-model'
import { readEditOps } from '../src/board/edit-ops'
import { planEdits, type EditPlan } from '../src/board/edit-plan'
import { formatEditReport } from '../src/board/edit-report'

const card = (id: string, x: number, y: number, text = `## ${id}`): Card => ({
  id,
  type: 'text',
  text,
  x,
  y,
  width: 260,
  height: 80
})
const frame = (id: string, x: number, y: number, width: number, height: number): Frame => ({
  id,
  type: 'group',
  x,
  y,
  width,
  height,
  label: '枠'
})

/** 操作を当てる前と後の盤面と、計画 */
function run(
  nodes: BoardNode[],
  opsSource: string
): { before: Board; after: Board; plan: EditPlan } {
  const source = JSON.stringify({ nodes, edges: [] }, null, 2)
  const ops = readEditOps(opsSource)
  if (!ops.ok) throw new Error(ops.error)
  let count = 0
  const result = planEdits(parseBoard(source), ops.ops, {
    heightOf: () => 80,
    newId: () => `new${++count}`
  })
  if (!result.ok) throw new Error(result.error)
  return {
    before: parseBoard(source),
    after: parseBoard(applyBoardEdits(source, result.plan.edits)),
    plan: result.plan
  }
}

describe('formatEditReport', () => {
  it('書いたか、変えたものの数、作ったもの（id と key）、値を付けた枠、触った所、点検を出す', () => {
    const { before, after, plan } = run(
      [frame('f', 0, 0, 340, 160), card('a', 40, 40), card('out', 0, 400)],
      [
        '{"op": "put", "in": "枠", "items": [{"text": "## 新しい", "key": "n"}]}',
        '{"op": "line", "from": "n", "to": "a"}'
      ].join('\n')
    )
    expect(formatEditReport(before, after, plan, 'written')).toBe(
      [
        '書きました',
        // 伸びた枠と、その下のカード
        '変えたもの：足したカード 1・足した線 1・ずらしたか大きさを合わせたもの 2',
        '作ったもの',
        '  new1  カード「## 新しい」  key: n',
        '  new2  線 カード new1（## 新しい） → カード a（## a）',
        '並べ方の値を付けた枠（値どおりに並べ直した）',
        '  枠「枠」 f  縦 1 列・間隔 40・余白 40',
        '触った所（盤面の一番上の枠ごと）：カード 2・枠 1',
        '枠「枠」 f  縦 1 列・間隔 40・余白 40',
        '  a  ## a',
        '  new1  ## 新しい',
        '線',
        '  new2  ## 新しい → ## a',
        '点検：新しい崩れはありません',
        ''
      ].join('\n')
    )
  })

  it('並べ方の値の向きを変えた枠を出す', () => {
    const { before, after, plan } = run(
      [
        { ...frame('f', 0, 0, 340, 160), layout: { flow: 'column', gap: 40, padding: 40 } },
        card('a', 40, 40)
      ],
      '{"op": "put", "rightOf": "a", "items": [{"text": "## 右"}]}'
    )
    const report = formatEditReport(before, after, plan, 'written').split('\n')
    expect(report).toContain('並べ方を変えた枠')
    expect(report).toContain('  枠「枠」 f  横 1 行・間隔 40・余白 40')
    expect(report).not.toContain('並べ方の値を付けた枠（値どおりに並べ直した）')
  })

  it('書かなかったわけを出し、前からの崩れは数だけ、新しい崩れは中身も出す', () => {
    const { before, after, plan } = run(
      [card('a', 0, 0), card('b', 100, 20)],
      '{"op": "color", "id": "a", "color": "2"}'
    )
    const dryRun = formatEditReport(before, after, plan, 'dry-run').split('\n')
    expect(dryRun[0]).toBe('書いていません（--dry-run）。書くと次のようになります')
    expect(dryRun.at(-2)).toBe(
      '点検：新しい崩れはありません（前からの崩れ 1 は outline の点検で見られます）'
    )

    const overlapped: Board = { nodes: [...after.nodes, card('c', 120, 40)], edges: [] }
    const report = formatEditReport(before, overlapped, plan, 'unchanged').split('\n')
    expect(report[0]).toBe('変わるものがないため、書いていません')
    expect(report.slice(-4)).toEqual([
      '点検：新しい崩れ 2（カードの重なり 2・枠からのはみ出し 0）（前からの崩れ 1 は outline の点検で見られます）',
      '  重なり：a（## a） と c（## c）',
      '  重なり：b（## b） と c（## c）',
      ''
    ])
  })
})
