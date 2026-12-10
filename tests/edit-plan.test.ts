import { describe, expect, it } from 'vitest'
import { applyBoardEdits } from '../src/board/board-edit'
import { parseBoard } from '../src/board/board-file'
import type { Board, BoardNode, Card, Frame } from '../src/board/board-model'
import { formatOutline } from '../src/board/board-outline'
import { findLayoutProblems } from '../src/board/board-tree'
import { readEditOps } from '../src/board/edit-ops'
import { measureRequests, planEdits, type EditPlan } from '../src/board/edit-plan'

const card = (id: string, x: number, y: number, text = `## ${id}`, height = 80): Card => ({
  id,
  type: 'text',
  text,
  x,
  y,
  width: 260,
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

/** 文の行の数から決める高さ（本物は画面で測る） */
const heightOf = (text: string): number => 60 + 20 * (text.split('\n').length - 1)

/** 操作を当てた結果：書き換えた盤面ファイルの中身と、読んだ盤面と、計画。当てられなければテストを落とす */
function run(
  nodes: BoardNode[],
  opsSource: string,
  edges: Board['edges'] = []
): { text: string; board: Board; plan: EditPlan } {
  const source = JSON.stringify({ nodes, edges }, null, 2)
  const ops = readEditOps(opsSource)
  if (!ops.ok) throw new Error(ops.error)
  let count = 0
  const result = planEdits(parseBoard(source), ops.ops, {
    heightOf,
    newId: () => `new${++count}`
  })
  if (!result.ok) throw new Error(result.error)
  const text = applyBoardEdits(source, result.plan.edits)
  return { text, board: parseBoard(text), plan: result.plan }
}

/** 当てられないときのわけ */
function failure(nodes: BoardNode[], opsSource: string): string {
  const ops = readEditOps(opsSource)
  if (!ops.ok) return ops.error
  const result = planEdits({ nodes, edges: [] }, ops.ops, { heightOf })
  return result.ok ? '当てられた' : result.error
}

function outline(board: Board): string {
  const result = formatOutline(board)
  if (!result.ok) throw new Error(result.error)
  return result.text
}

// 縦 1 列の枠「点を置く」にカード 2 枚。右に別の枠、下にカード
const pointBoard = (): BoardNode[] => [
  frame('put', 0, 0, 420, 260, '点を置く'),
  frame('side', 460, 0, 340, 200, '点を追う'),
  card('click', 80, 40, '## 人のクリック'),
  card('vlm', 80, 160, '## VLM の点指し'),
  card('below', 0, 400, '## 下のカード')
]

describe('planEdits', () => {
  it('枠の中に枠を作り、今あるカードと新しいカードを順に入れる。外の枠と下のものは伸びた分だけずれる', () => {
    const { board, plan } = run(
      pointBoard(),
      [
        '{"op": "frame", "label": "高い", "in": "点を置く", "key": "high"}',
        '{"op": "frame", "label": "中", "in": "点を置く", "key": "mid"}',
        '{"op": "put", "in": "high", "items": ["click", {"text": "## URDF\\n3D", "key": "urdf"}, "vlm"]}',
        '{"op": "put", "in": "mid", "items": [{"text": "## RTMPose"}]}'
      ].join('\n')
    )
    expect(outline(board)).toBe(
      [
        'カード 5・枠 4・線 0。一番上は自由な置き方',
        '枠「点を置く」 put  縦 1 列',
        '  枠「高い」 new1  縦 1 列',
        '    click  ## 人のクリック',
        '    new3  ## URDF  （ほか 1 行）',
        '    vlm  ## VLM の点指し',
        '  枠「中」 new2  縦 1 列',
        '    new4  ## RTMPose',
        '枠「点を追う」 side  空',
        'below  ## 下のカード',
        ''
      ].join('\n')
    )
    expect(findLayoutProblems(board)).toEqual([])
    // 中に枠を作った分（40）広がったので、右にあって縦の範囲が重なる「点を追う」は右へ、下のカードは下へずらす
    const side = board.nodes.find((node) => node.id === 'side')!
    expect([side.x, side.y]).toEqual([500, 0])
    const put = board.nodes.find((node) => node.id === 'put')!
    const below = board.nodes.find((node) => node.id === 'below')!
    expect(below.y - (put.y + put.height)).toBe(400 - 260)
    expect(plan.created.map((item) => [item.id, item.kind, item.key, item.name])).toEqual([
      ['new1', 'frame', 'high', '枠「高い」'],
      ['new2', 'frame', 'mid', '枠「中」'],
      ['new3', 'card', 'urdf', '## URDF'],
      ['new4', 'card', undefined, '## RTMPose']
    ])
    expect(plan.counts).toMatchObject({ moved: 2, reflowed: 3 })
  })

  it('カードを消すと、つながる線も消し、後ろのものを詰める。1 行目が was と違えば止める', () => {
    const nodes = [
      frame('f', 0, 0, 340, 400, '枠'),
      card('a', 40, 40),
      card('b', 40, 160),
      card('c', 40, 280),
      card('d', 600, 0)
    ]
    const { board, plan } = run(nodes, '{"op": "delete", "id": "b", "was": "## b"}', [
      { id: 'l1', fromNode: 'b', toNode: 'd', fromEnd: 'none', toEnd: 'arrow' }
    ])
    expect(board.edges).toEqual([])
    expect(board.nodes.find((node) => node.id === 'c')!.y).toBe(160)
    expect(board.nodes.find((node) => node.id === 'f')!.height).toBe(280)
    expect(plan.counts).toMatchObject({ deletedCards: 1, deletedLines: 1 })
    expect(failure(nodes, '{"op": "delete", "id": "b", "was": "## B（直す前）"}')).toBe(
      '1 番目の操作（delete）：カード b の 1 行目は「## b」で、was の「## B（直す前）」と違います（読んだ後に直された可能性があります。outline で読み直してください）'
    )
    expect(failure(nodes, '{"op": "delete", "id": "b"}')).toBe(
      '1 番目の操作（delete）：カードを消すときは、was に outline で見た 1 行目を書いてください（b）'
    )
  })

  it('枠だけを消すと中身は残り、contents を付けると中身ごと消して詰める', () => {
    const nodes = [
      frame('o', 0, 0, 420, 600, '外'),
      frame('s1', 40, 40, 340, 240, '高い'),
      frame('s2', 40, 320, 340, 240, '中'),
      card('a', 80, 80),
      card('b', 80, 360)
    ]
    const only = run(nodes, '{"op": "delete", "id": "高い"}').board
    expect(only.nodes.map((node) => node.id)).toEqual(['o', 's2', 'a', 'b'])
    expect(only.nodes.find((node) => node.id === 'a')!.y).toBe(80)
    const all = run(nodes, '{"op": "delete", "id": "高い", "contents": true}')
    expect(all.board.nodes.map((node) => node.id)).toEqual(['o', 's2', 'b'])
    expect(all.board.nodes.find((node) => node.id === 's2')!.y).toBe(40)
    expect(all.plan.counts).toMatchObject({ deletedCards: 1, deletedFrames: 1 })
  })

  it('文を変えると、測った高さにして、後ろのものをずらす', () => {
    const { board } = run(
      [frame('f', 0, 0, 340, 280), card('a', 40, 40), card('b', 40, 160)],
      '{"op": "text", "id": "a", "was": "## a", "text": "## a\\n1\\n2"}'
    )
    const a = board.nodes.find((node): node is Card => node.id === 'a')!
    expect([a.text, a.height]).toEqual(['## a\n1\n2', 100])
    expect(board.nodes.find((node) => node.id === 'b')!.y).toBe(180)
    expect(board.nodes.find((node) => node.id === 'f')!.height).toBe(300)
  })

  it('測った高さは 60〜400 に収める。文を変えるカードは、人が広げた今の高さまでは伸ばす', () => {
    const heightAfter = (
      nodes: BoardNode[],
      opsSource: string,
      measured: number,
      id: string
    ): number => {
      const source = JSON.stringify({ nodes, edges: [] })
      const ops = readEditOps(opsSource)
      if (!ops.ok) throw new Error(ops.error)
      const result = planEdits(parseBoard(source), ops.ops, {
        heightOf: () => measured,
        newId: () => 'new1'
      })
      if (!result.ok) throw new Error(result.error)
      const after = parseBoard(applyBoardEdits(source, result.plan.edits))
      return after.nodes.find((node) => node.id === id)!.height
    }
    const put = '{"op": "put", "items": [{"text": "## 新しい"}]}'
    expect(heightAfter([], put, 30.4, 'new1')).toBe(60)
    expect(heightAfter([], put, 120.6, 'new1')).toBe(121)
    expect(heightAfter([], put, 900, 'new1')).toBe(400)
    const text = '{"op": "text", "id": "a", "was": "## a", "text": "## a\\n長い"}'
    expect(heightAfter([card('a', 0, 0, '## a', 600)], text, 900, 'a')).toBe(600)
    expect(heightAfter([card('a', 0, 0, '## a', 300)], text, 900, 'a')).toBe(400)
  })

  it('触った所は、入れた先・取り出した元・入れたもの・文を変えたもの。消したものは入れない', () => {
    const { plan } = run(
      pointBoard(),
      [
        '{"op": "put", "in": "点を追う", "items": ["click"]}',
        '{"op": "text", "id": "below", "was": "## 下のカード", "text": "## 下\\n1"}',
        '{"op": "delete", "id": "vlm", "was": "## VLM の点指し"}'
      ].join('\n')
    )
    expect([...plan.touched].sort()).toEqual(['below', 'click', 'put', 'side'])
  })

  it('線を足し、色と枠の名前を変える', () => {
    const { board, text } = run(
      [frame('f', 0, 0, 340, 200, '古い'), card('a', 40, 40, '## a'), card('b', 400, 40)],
      [
        '{"op": "line", "from": "a", "to": "b", "label": "使う", "arrow": "both", "color": "5"}',
        '{"op": "color", "id": "a", "color": "1"}',
        '{"op": "rename", "id": "古い", "label": "新しい"}'
      ].join('\n')
    )
    expect(board.edges).toEqual([
      {
        id: 'new1',
        fromNode: 'a',
        toNode: 'b',
        fromEnd: 'arrow',
        toEnd: 'arrow',
        label: '使う',
        color: '5'
      }
    ])
    expect(board.nodes.find((node) => node.id === 'a')!.color).toBe('1')
    expect(board.nodes.find((node): node is Frame => node.id === 'f')!.label).toBe('新しい')
    // 既定の端（始まりはなし）は書かない
    expect(text).not.toContain('"fromEnd": "none"')
  })

  it('今ある枠を新しい枠に入れると、入れた先の枠の下に隠れないよう、重なりの順で上へ移す', () => {
    const { board } = run(
      [frame('old', 0, 0, 340, 200, '前からある'), card('a', 40, 40)],
      [
        '{"op": "frame", "label": "まとめ", "key": "box"}',
        '{"op": "put", "in": "box", "items": ["前からある"]}'
      ].join('\n')
    )
    expect(board.nodes.map((node) => node.id)).toEqual(['new1', 'old', 'a'])
    expect(outline(board)).toContain(
      '枠「まとめ」 new1  縦 1 列\n  枠「前からある」 old  縦 1 列\n    a  ## a'
    )
    expect(findLayoutProblems(board)).toEqual([])
  })

  it('扱わない種類のノードと知らない項目は、そのまま残す', () => {
    const source = JSON.stringify(
      {
        nodes: [
          { id: 'f', type: 'group', label: '枠', x: 0, y: 0, width: 340, height: 160, extra: 1 },
          { id: 'a', type: 'text', text: '## a', x: 40, y: 40, width: 260, height: 80 },
          { id: 'file1', type: 'file', file: 'notes.md', x: 900, y: 0, width: 200, height: 100 }
        ],
        edges: []
      },
      null,
      2
    )
    const ops = readEditOps('{"op": "put", "in": "枠", "items": [{"text": "## b"}]}')
    if (!ops.ok) throw new Error(ops.error)
    const result = planEdits(parseBoard(source), ops.ops, { heightOf })
    if (!result.ok) throw new Error(result.error)
    const json = JSON.parse(applyBoardEdits(source, result.plan.edits))
    expect(json.nodes.find((node: { id: string }) => node.id === 'file1')).toEqual({
      id: 'file1',
      type: 'file',
      file: 'notes.md',
      x: 900,
      y: 0,
      width: 200,
      height: 100
    })
    expect(json.nodes[0].extra).toBe(1)
  })

  it('指すものが見つからない・あいまい・入れられない場所なら、何も当てずにわけを返す', () => {
    const nodes = [
      frame('f1', 0, 0, 340, 200, '高い'),
      frame('f2', 400, 0, 340, 200, '高い'),
      frame('g', 0, 300, 420, 400, '外'),
      frame('h', 40, 340, 340, 200, '中'),
      card('a', 40, 40)
    ]
    expect(failure(nodes, '{"op": "put", "in": "ない枠", "items": ["a"]}')).toBe(
      '1 番目の操作（put）：「ない枠」が見つかりません'
    )
    expect(failure(nodes, '{"op": "put", "in": "高い", "items": ["a"]}')).toBe(
      '1 番目の操作（put）：「高い」という名前の枠が 2 つあります。id で選んでください：f1、f2'
    )
    expect(failure(nodes, '{"op": "put", "in": "中", "items": ["外"]}')).toBe(
      '1 番目の操作（put）：枠「外」（g）を、その枠自身かその中には入れられません'
    )
    expect(failure(nodes, '{"op": "put", "in": "a", "items": ["h"]}')).toBe(
      '1 番目の操作（put）：カード a（## a）は枠ではありません'
    )
    expect(failure(nodes, '{"op": "put", "in": "外", "items": ["a"], "after": "f1"}')).toBe(
      '1 番目の操作（put）：枠「高い」（f1）は枠「外」（g）にじかに入っていません'
    )
    expect(
      failure(nodes, '{"op": "frame", "label": "x", "key": "k"}\n{"op": "frame", "key": "k"}')
    ).toBe('2 番目の操作（frame）：key「k」はもう使っています')
    const unplaced: Card = { ...card('new', 0, 0), missing: { position: true, size: true } }
    expect(failure([...nodes, unplaced], '{"op": "put", "in": "外", "items": ["new"]}')).toBe(
      '1 番目の操作（put）：「new」はまだ置かれていません（アプリで開くと置かれます）'
    )
  })
})

describe('measureRequests', () => {
  it('新しいカードは新しいカードの幅で、文を変えるカードはそのカードの幅で測る。同じものは 1 つ', () => {
    const ops = readEditOps(
      [
        '{"op": "put", "items": [{"text": "## A", "key": "k"}, {"text": "## A"}]}',
        '{"op": "text", "id": "wide", "was": "## w", "text": "## W"}',
        '{"op": "text", "id": "k", "was": "## A", "text": "## A2"}'
      ].join('\n')
    )
    if (!ops.ok) throw new Error(ops.error)
    const wide: Card = { ...card('wide', 0, 0, '## w'), width: 400 }
    expect(measureRequests({ nodes: [wide], edges: [] }, ops.ops)).toEqual([
      { text: '## A', width: 260 },
      { text: '## W', width: 400 },
      { text: '## A2', width: 260 }
    ])
  })
})
