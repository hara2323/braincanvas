import { describe, expect, it } from 'vitest'
import { applyBoardEdits } from '../src/board/board-edit'
import { parseBoard } from '../src/board/board-file'
import type { Board, BoardNode, Card, Frame, FrameLayout } from '../src/board/board-model'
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
  it('枠の中に枠を作り、今あるカードと新しいカードを順に入れる。外の枠は値どおりに並べ直し、下のものは間が足りない分だけずれる', () => {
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
        'カード 5・枠 4・線 0',
        '枠「点を置く」 put  縦 1 列・間隔 40・余白 40',
        '  枠「高い」 new1  縦 1 列・間隔 40・余白 40',
        '    click  ## 人のクリック',
        '    new3  ## URDF  （ほか 1 行）',
        '    vlm  ## VLM の点指し',
        '  枠「中」 new2  縦 1 列・間隔 40・余白 40',
        '    new4  ## RTMPose',
        '枠「点を追う」 side  空',
        'below  ## 下のカード',
        ''
      ].join('\n')
    )
    expect(findLayoutProblems(board)).toEqual([])
    // 「点を置く」は値（縦 1 列・間隔 40・余白 40。左の余白 80 は 40 にそろう）が付き、幅は中身にぴったりの 420 のまま。
    // 右へは広がらないので「点を追う」は動かさず、下へ伸びて間が 40 より狭くなる分だけ下のカードをずらす
    const side = board.nodes.find((node) => node.id === 'side')!
    expect([side.x, side.y]).toEqual([460, 0])
    const put = board.nodes.find((node) => node.id === 'put')!
    const below = board.nodes.find((node) => node.id === 'below')!
    expect(below.y - (put.y + put.height)).toBe(40)
    expect(plan.created.map((item) => [item.id, item.kind, item.key, item.name])).toEqual([
      ['new1', 'frame', 'high', '枠「高い」'],
      ['new2', 'frame', 'mid', '枠「中」'],
      ['new3', 'card', 'urdf', '## URDF'],
      ['new4', 'card', undefined, '## RTMPose']
    ])
    // ずらしたものは、大きさの変わった「点を置く」と下のカード
    expect(plan.counts).toMatchObject({ moved: 2, reflowed: 2 })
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

  it('枠だけを消すと中身は外の枠に残り、外の枠は値どおりに並べ直す。contents を付けると中身ごと消して詰める', () => {
    const nodes = [
      frame('o', 0, 0, 420, 600, '外'),
      frame('s1', 40, 40, 340, 240, '高い'),
      frame('s2', 40, 320, 340, 240, '中'),
      card('a', 80, 80),
      card('b', 80, 360)
    ]
    const only = run(nodes, '{"op": "delete", "id": "高い"}').board
    expect(only.nodes.map((node) => node.id)).toEqual(['o', 's2', 'a', 'b'])
    // 外の枠に値が付き、残ったカードは上の余白（40）の所へ寄る
    expect(only.nodes.find((node) => node.id === 'a')!.y).toBe(40)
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
      // 作った枠には値があり、移しただけの枠（中身は変えていない）には値を付けない
      '枠「まとめ」 new1  縦 1 列・間隔 40・余白 40\n  枠「前からある」 old  縦 1 列\n    a  ## a'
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

describe('planEdits：相手を決めて置く', () => {
  const box = (board: Board, id: string): number[] => {
    const node = board.nodes.find((each) => each.id === id)!
    return [node.x, node.y, node.width, node.height]
  }
  // 一番上（自由な置き方）に、枠「比較」と枠「Y」が横に並び、「比較」の下にカード z
  const topBoard = (): BoardNode[] => [
    frame('cmp', 0, 0, 340, 200, '比較'),
    frame('y', 400, 0, 340, 300, 'Y'),
    card('z', 0, 300, '## z')
  ]

  it('at: start で一番上の全部の上に枠を作り、中身を入れたら上へ伸ばす（今あるものは動かさない）', () => {
    const { board, plan } = run(
      topBoard(),
      [
        '{"op": "frame", "label": "RQ", "key": "rq", "at": "start"}',
        '{"op": "put", "in": "rq", "items": [{"text": "## RQ\\n問い"}, {"text": "## 立ち位置\\n- a\\n- b"}]}'
      ].join('\n')
    )
    expect(box(board, 'new1')).toEqual([0, -340, 340, 300])
    expect(box(board, 'new2')).toEqual([40, -300, 260, 80])
    expect(box(board, 'new3')).toEqual([40, -180, 260, 100])
    expect(box(board, 'cmp')).toEqual([0, 0, 340, 200])
    expect(box(board, 'z')).toEqual([0, 300, 260, 80])
    expect(plan.counts.reflowed).toBe(0)
    expect(outline(board).split('\n')[1]).toBe('枠「RQ」 new1  縦 1 列・間隔 40・余白 40')
    expect(findLayoutProblems(board)).toEqual([])
  })

  it('in を省くと相手の入っている所に入れる。今あるものを相手の隣へ移し、場所がなければ相手の側をずらす', () => {
    // 自由な置き方の枠 F に a・b・c。外にカード d
    const nodes = [
      frame('F', 0, 0, 800, 400, 'F'),
      card('a', 40, 40),
      card('b', 400, 40),
      card('c', 40, 200),
      card('d', 0, 600)
    ]
    const moved = run(nodes, '{"op": "put", "items": ["d"], "rightOf": "c"}').board
    expect(box(moved, 'd')).toEqual([340, 200, 260, 80])
    expect(outline(moved)).toContain(
      '枠「F」 F  自由な置き方\n  a  ## a\n  b  ## b\n  c  ## c\n  d  ## d'
    )

    const added = run(nodes, '{"op": "put", "items": [{"text": "## n"}], "below": "a"}').board
    expect(box(added, 'new1')).toEqual([40, 160, 260, 60])
    expect(box(added, 'c')[1]).toBe(260)
    expect(box(added, 'b')[1]).toBe(40)
    expect(findLayoutProblems(added)).toEqual([])
  })

  it('何個も入れると、上下なら上から下へ、左右なら左から右へ、書いた順に並べる', () => {
    const items = '"items": [{"text": "## 1"}, {"text": "## 2"}]'
    const above = run(topBoard(), `{"op": "put", ${items}, "above": "z"}`).board
    // 比較の下（200）と z（300）の間には入らないので、比較の 40 下から並べ、z をその分ずらす
    expect([box(above, 'new1')[1], box(above, 'new2')[1]]).toEqual([240, 340])
    expect(box(above, 'z')[1]).toBe(440)
    expect(box(above, 'cmp')[1]).toBe(0)
    const left = run(topBoard(), `{"op": "put", ${items}, "leftOf": "比較"}`).board
    expect([box(left, 'new1')[0], box(left, 'new2')[0]]).toEqual([-600, -300])
    expect(box(left, 'cmp')[0]).toBe(0)
  })

  it('縦 1 列の枠では、上下は並びの前後になる。左右なら、中身が相手だけなら横 1 行に、ほかにもあれば自由な置き方にする', () => {
    const column = [frame('C', 0, 0, 340, 280, '列'), card('a', 40, 40), card('b', 40, 160)]
    const between = run(column, '{"op": "put", "items": [{"text": "## n"}], "above": "b"}').board
    expect(box(between, 'new1')).toEqual([40, 160, 260, 60])
    expect(box(between, 'b')[1]).toBe(260)
    expect(outline(between)).toContain('枠「列」 C  縦 1 列')

    const beside = run(column, '{"op": "put", "items": [{"text": "## n"}], "rightOf": "a"}').board
    expect(box(beside, 'new1')).toEqual([340, 40, 260, 60])
    expect(box(beside, 'b')[1]).toBe(160)
    expect(outline(beside)).toContain('枠「列」 C  自由な置き方')
    expect(findLayoutProblems(beside)).toEqual([])

    const single = [frame('S', 0, 0, 340, 160, '1 枚'), card('a', 40, 40)]
    const row = run(single, '{"op": "put", "items": [{"text": "## n"}], "rightOf": "a"}').board
    expect(box(row, 'new1')).toEqual([340, 40, 260, 60])
    expect(box(row, 'S')).toEqual([0, 0, 640, 160])
    expect(outline(row)).toContain('枠「1 枚」 S  横 1 行')

    // 一番上に枠が 1 つだけでも、右に枠を作れる
    const top = run(
      [frame('X', 0, 0, 340, 200, 'X')],
      '{"op": "frame", "label": "右", "rightOf": "X"}'
    ).board
    expect(box(top, 'new1')).toEqual([380, 0, 340, 120])
    expect(box(top, 'X')).toEqual([0, 0, 340, 200])
  })

  it('盤面の一番上は、位置が並びに見えても自由な置き方として扱い、今あるものを動かさない', () => {
    // 枠 2 つが横に並ぶ（位置だけ見ると横 1 行）。全部の上に枠を作っても、全部の下にカードを足しても、2 つは動かない
    const row = [frame('d', 0, 0, 340, 200, 'Design'), frame('o', 400, 0, 340, 200, 'Other')]
    const first = run(row, '{"op": "frame", "label": "Summary", "at": "start"}').board
    expect(box(first, 'new1')).toEqual([0, -160, 340, 120])
    expect(box(first, 'd')).toEqual([0, 0, 340, 200])
    expect(box(first, 'o')).toEqual([400, 0, 340, 200])
    const last = run(row, '{"op": "put", "items": [{"text": "## n"}]}').board
    expect(box(last, 'new1')).toEqual([0, 240, 260, 60])
    expect(box(last, 'o')).toEqual([400, 0, 340, 200])

    // 枠 2 つが縦に並ぶ（位置だけ見ると縦 1 列）。全部の上に枠を作っても、2 つは動かない。after・before は止める
    const column = [frame('d', 0, 0, 340, 200, 'Design'), frame('o', 0, 300, 340, 200, 'Other')]
    const top = run(column, '{"op": "frame", "label": "Summary", "at": "start"}').board
    expect(box(top, 'new1')).toEqual([0, -160, 340, 120])
    expect(box(top, 'd')).toEqual([0, 0, 340, 200])
    expect(box(top, 'o')).toEqual([0, 300, 340, 200])
    expect(failure(column, '{"op": "put", "items": [{"text": "## n"}], "after": "Design"}')).toBe(
      '1 番目の操作（put）：盤面の一番上は自由な置き方なので、after・before は使えません。above・below・leftOf・rightOf か at を使ってください'
    )
  })

  it('自由な置き方の所での after・before と、入れるもの自身を相手にするのは止める', () => {
    expect(failure(topBoard(), '{"op": "put", "items": [{"text": "## n"}], "after": "z"}')).toBe(
      '1 番目の操作（put）：盤面の一番上は自由な置き方なので、after・before は使えません。above・below・leftOf・rightOf か at を使ってください'
    )
    expect(failure(topBoard(), '{"op": "put", "items": ["z"], "above": "z"}')).toBe(
      '1 番目の操作（put）：カード z（## z）は入れるものなので、位置の相手にはできません'
    )
    // 縦 1 列の枠の中なら、in を省いても after で入れられる
    const { board } = run(
      pointBoard(),
      '{"op": "put", "items": [{"text": "## n"}], "after": "click"}'
    )
    expect(outline(board)).toContain('  click  ## 人のクリック\n  new1  ## n\n  vlm')
  })
})

describe('planEdits：並べ方の値', () => {
  const laid = (node: Frame, layout: FrameLayout): Frame => ({ ...node, layout })
  const column: FrameLayout = { flow: 'column', gap: 40, padding: 40 }
  const box = (board: Board, id: string): number[] => {
    const node = board.nodes.find((each) => each.id === id)!
    return [node.x, node.y, node.width, node.height]
  }
  const layoutOf = (board: Board, id: string): FrameLayout | undefined => {
    const node = board.nodes.find((each) => each.id === id)
    return node?.type === 'group' ? node.layout : undefined
  }

  it('作る枠には縦 1 列・間隔 40・余白 40 を付けて書き、中身を入れると枠を中身に合わせる', () => {
    const { board, text } = run(
      [],
      [
        '{"op": "frame", "label": "案", "key": "f"}',
        '{"op": "put", "in": "f", "items": [{"text": "## 一つ目"}, {"text": "## 二つ目"}]}'
      ].join('\n')
    )
    expect(JSON.parse(text).nodes[0].layout).toEqual({ flow: 'column', gap: 40, padding: 40 })
    expect(box(board, 'new1')).toEqual([0, 0, 340, 240])
    expect(box(board, 'new3')).toEqual([40, 140, 260, 60])
  })

  it('値のない縦 1 列の枠に入れると、今の並びに合う値を付けて並べ直す（間隔・余白・枠の大きさがそろう）', () => {
    // 上が空き、間隔は 20 と 50（真ん中 35 → 40）、枠は中身より広い
    const nodes = [
      frame('f', 0, 0, 500, 700, '枠'),
      card('a', 40, 100),
      card('b', 40, 200),
      card('c', 40, 330),
      card('far', 800, 0)
    ]
    const { board, plan } = run(nodes, '{"op": "put", "in": "枠", "items": [{"text": "## n"}]}')
    expect(layoutOf(board, 'f')).toEqual(column)
    expect(['a', 'b', 'c', 'new1'].map((id) => box(board, id)[1])).toEqual([40, 160, 280, 400])
    expect(box(board, 'f')).toEqual([0, 0, 340, 500])
    expect(box(board, 'far')).toEqual([800, 0, 260, 80])
    expect(plan.edits).toContainEqual({ type: 'set-frame-layout', id: 'f', layout: column })
  })

  it('値を付けるのは中身を変えた枠だけ。外側の枠・自由な置き方の枠・色や名前を変えただけの枠には付けない', () => {
    const nodes = [
      frame('o', 0, 0, 420, 400, '外'),
      frame('f', 40, 40, 340, 160, '中'),
      card('a', 80, 80),
      card('z', 40, 240),
      frame('s', 600, 0, 700, 400, '自由'),
      card('s1', 640, 40),
      // 縦にも横にも範囲が重なるので、自由な置き方
      card('s2', 760, 80),
      frame('g', 600, 500, 340, 160, '色')
    ]
    const { board } = run(
      nodes,
      [
        '{"op": "put", "in": "中", "items": [{"text": "## n"}]}',
        '{"op": "put", "in": "自由", "items": [{"text": "## m"}]}',
        '{"op": "color", "id": "色", "color": "2"}',
        '{"op": "rename", "id": "色", "label": "色を変えた"}'
      ].join('\n')
    )
    expect(['o', 'f', 's', 'g'].map((id) => layoutOf(board, id))).toEqual([
      undefined,
      column,
      undefined,
      undefined
    ])
    // 外の枠は今の決まりのまま（後ろのものを伸びた分だけずらし、枠を伸ばす）
    expect(box(board, 'z')[1]).toBe(240 + 100)
    expect(box(board, 'o')[3]).toBe(400 + 100)
  })

  it('移す元の枠と、文を変えたカードの入っている枠にも値を付ける', () => {
    const nodes = [
      frame('A', 0, 0, 340, 280, 'A'),
      card('a1', 40, 40),
      card('a2', 40, 160),
      frame('B', 400, 0, 340, 160, 'B'),
      card('b1', 440, 40),
      frame('C', 800, 0, 340, 160, 'C'),
      card('c1', 840, 40)
    ]
    const { board } = run(
      nodes,
      [
        '{"op": "put", "in": "B", "items": ["a1"]}',
        '{"op": "text", "id": "c1", "was": "## c1", "text": "## c1\\n直した"}'
      ].join('\n')
    )
    expect(['A', 'B', 'C'].map((id) => layoutOf(board, id))).toEqual([column, column, column])
    expect(box(board, 'a2')[1]).toBe(40)
  })

  it('読めない値の枠には値を付けず、ファイルの値を残す（置き方は値のない枠の決まりのまま）', () => {
    // 知らない向き（新しい版で足した向きなど）の値を、人か Claude が書いた枠
    const unread = { flow: 'wrap', gap: 40, padding: 40 }
    const nodes = [
      { ...frame('f', 0, 0, 340, 280, 'F'), layout: unread } as unknown as Frame,
      card('a', 40, 40),
      card('b', 40, 160)
    ]
    const { text, board, plan } = run(
      nodes,
      '{"op": "put", "in": "F", "items": [{"text": "## n"}]}'
    )
    expect(JSON.parse(text).nodes[0].layout).toEqual(unread)
    expect(plan.edits.some((edit) => edit.type === 'set-frame-layout')).toBe(false)
    expect(box(board, 'new1')).toEqual([40, 280, 260, 60])
    expect(box(board, 'f')).toEqual([0, 0, 340, 380])
  })

  it('値のある枠に向きの合わない上下左右で置くと止める。中身が相手だけなら値の向きを変える', () => {
    const nodes = [
      laid(frame('f', 0, 0, 340, 280, 'F'), column),
      card('a', 40, 40),
      card('b', 40, 160),
      laid(frame('g', 600, 0, 340, 160, 'G'), column),
      card('c', 640, 40)
    ]
    expect(failure(nodes, '{"op": "put", "rightOf": "a", "items": [{"text": "## n"}]}')).toBe(
      '1 番目の操作（put）：枠「F」（f）は縦 1 列の並べ方（layout）があるので、rightOf では置けません。並びの中なら above・below・after・before を使ってください'
    )
    const { board } = run(nodes, '{"op": "put", "rightOf": "c", "items": [{"text": "## n"}]}')
    expect(layoutOf(board, 'g')).toEqual({ ...column, flow: 'row' })
    expect(box(board, 'new1')).toEqual([940, 40, 260, 60])
    expect(box(board, 'g')).toEqual([600, 0, 640, 160])
  })

  it('自由な置き方の値の枠には、中身が縦 1 列に見えても値を付けず、今あるものを動かさない', () => {
    const nodes = [
      laid(frame('f', 0, 0, 400, 400, 'F'), { flow: 'free' }),
      card('a', 60, 40),
      card('b', 40, 180)
    ]
    const { board, plan } = run(nodes, '{"op": "put", "in": "F", "items": [{"text": "## n"}]}')
    expect(layoutOf(board, 'f')).toEqual({ flow: 'free' })
    expect(plan.edits.some((edit) => edit.type === 'set-frame-layout')).toBe(false)
    expect([box(board, 'a'), box(board, 'b')]).toEqual([
      [60, 40, 260, 80],
      [40, 180, 260, 80]
    ])
    expect(box(board, 'new1')).toEqual([40, 300, 260, 60])
  })

  it('そろえる値のある横 1 行の枠では、中の枠に入れて伸びると、ほかの中の枠もそろって伸びる', () => {
    const lanes: FrameLayout = { flow: 'row', gap: 40, padding: 40, stretch: true }
    const nodes = [
      laid(frame('r', 0, 0, 840, 300, 'レーン'), lanes),
      laid(frame('a', 40, 40, 340, 220, 'A'), column),
      card('a1', 80, 80),
      laid(frame('b', 420, 40, 340, 220, 'B'), column),
      card('b1', 460, 80)
    ]
    const { board } = run(nodes, '{"op": "put", "in": "A", "items": [{"text": "## n"}]}')
    // A は 40 + 80 + 40 + 60 + 40 = 260 になり、B も 260 にそろう
    expect(box(board, 'a')).toEqual([40, 40, 340, 260])
    expect(box(board, 'b')).toEqual([420, 40, 340, 260])
    expect(box(board, 'r')).toEqual([0, 0, 800, 340])
  })
})

describe('planEdits：layout（並べ方の値を変える）', () => {
  const laid = (node: Frame, layout: FrameLayout): Frame => ({ ...node, layout })
  const box = (board: Board, id: string): number[] => {
    const node = board.nodes.find((each) => each.id === id)!
    return [node.x, node.y, node.width, node.height]
  }
  const layoutOf = (board: Board, id: string): FrameLayout | undefined => {
    const node = board.nodes.find((each) => each.id === id)
    return node?.type === 'group' ? node.layout : undefined
  }

  it('値のない横 1 行の枠に stretch だけ書くと、今の並びに合う値を付け、中の枠の高さをそろえて並べ直す', () => {
    // レーン A は上がずれ、高さがばらばら
    const nodes = [
      frame('r', 0, 0, 1100, 400, '中身'),
      frame('A', 40, 60, 300, 300, 'A'),
      frame('B', 380, 40, 300, 200, 'B'),
      frame('C', 720, 40, 300, 250, 'C')
    ]
    const { board, plan } = run(nodes, '{"op": "layout", "id": "中身", "stretch": true}')
    expect(layoutOf(board, 'r')).toEqual({ flow: 'row', gap: 40, padding: 40, stretch: true })
    expect(['A', 'B', 'C'].map((id) => box(board, id))).toEqual([
      [40, 40, 300, 300],
      [380, 40, 300, 300],
      [720, 40, 300, 300]
    ])
    expect(box(board, 'r')).toEqual([0, 0, 1060, 380])
    expect(plan.touched).toEqual(new Set(['r']))
  })

  it('値のある枠では、書かなかった項目は今の値のまま。値を変えずに書けば、崩れた中を値どおりに並べ直す', () => {
    const column: FrameLayout = { flow: 'column', gap: 20, padding: 20 }
    // b は人が右下へずらした
    const nodes = [
      laid(frame('f', 0, 0, 400, 400, 'F'), column),
      card('a', 20, 20),
      card('b', 60, 200)
    ]
    const same = run(nodes, '{"op": "layout", "id": "F"}')
    expect(layoutOf(same.board, 'f')).toEqual(column)
    expect(box(same.board, 'b')).toEqual([20, 120, 260, 80])
    expect(box(same.board, 'f')).toEqual([0, 0, 300, 220])
    const turned = run(nodes, '{"op": "layout", "id": "F", "flow": "row"}')
    expect(layoutOf(turned.board, 'f')).toEqual({ ...column, flow: 'row' })
    expect(box(turned.board, 'b')).toEqual([300, 20, 260, 80])
  })

  it('自由な置き方の枠は flow を書けば読む順に並べる。書かなければ止める。カードには書けない', () => {
    // 縦にも横にも範囲が重なるので、自由な置き方
    const nodes = [frame('s', 0, 0, 700, 400, '自由'), card('a', 300, 40), card('b', 60, 100)]
    expect(failure(nodes, '{"op": "layout", "id": "自由"}')).toBe(
      '1 番目の操作（layout）：枠「自由」（s）は自由な置き方なので、flow（"column"・"row"・"grid"・"stacks"）を書いてください'
    )
    expect(failure(nodes, '{"op": "layout", "id": "a", "flow": "row"}')).toBe(
      '1 番目の操作（layout）：カード a（## a）は枠ではありません'
    )
    const { board } = run(nodes, '{"op": "layout", "id": "自由", "flow": "column"}')
    expect(layoutOf(board, 's')).toEqual({ flow: 'column', gap: 40, padding: 40 })
    expect([box(board, 'a'), box(board, 'b')]).toEqual([
      [40, 40, 260, 80],
      [40, 160, 260, 80]
    ])
  })

  it('flow を free にすると今あるものを動かさず、後から入れても値を付けない', () => {
    const nodes = [
      laid(frame('f', 0, 0, 340, 280, 'F'), { flow: 'column', gap: 40, padding: 40 }),
      card('a', 40, 40),
      card('b', 40, 160)
    ]
    const { board } = run(
      nodes,
      [
        '{"op": "layout", "id": "F", "flow": "free"}',
        '{"op": "put", "in": "F", "items": [{"text": "## n"}], "rightOf": "a"}'
      ].join('\n')
    )
    expect(layoutOf(board, 'f')).toEqual({ flow: 'free' })
    expect([box(board, 'a'), box(board, 'b')]).toEqual([
      [40, 40, 260, 80],
      [40, 160, 260, 80]
    ])
    expect(box(board, 'new1')).toEqual([340, 40, 260, 60])
  })

  it('stretch を外すと、値のある中の枠を中身にぴったりの高さに戻す', () => {
    const column: FrameLayout = { flow: 'column', gap: 40, padding: 40 }
    const nodes = [
      laid(frame('r', 0, 0, 800, 360, 'R'), { flow: 'row', gap: 40, padding: 40, stretch: true }),
      laid(frame('A', 40, 40, 340, 280, 'A'), column),
      card('a1', 80, 80),
      laid(frame('B', 420, 40, 340, 280, 'B'), column),
      card('b1', 460, 80),
      card('b2', 460, 200)
    ]
    const { board } = run(nodes, '{"op": "layout", "id": "R", "stretch": false}')
    expect(layoutOf(board, 'r')).toEqual({ flow: 'row', gap: 40, padding: 40 })
    expect(box(board, 'A')).toEqual([40, 40, 340, 160])
    expect(box(board, 'B')).toEqual([420, 40, 340, 280])
    expect(box(board, 'r')).toEqual([0, 0, 800, 360])
  })

  it('中の枠の値を変えると、入っている値のない枠にも今の並びに合う値を付ける', () => {
    const nodes = [
      frame('o', 0, 0, 420, 600, '外'),
      frame('f', 40, 40, 340, 300, '中'),
      card('a', 80, 80),
      card('b', 80, 200),
      card('z', 40, 380)
    ]
    const { board } = run(nodes, '{"op": "layout", "id": "中", "gap": 20}')
    expect(layoutOf(board, 'f')).toEqual({ flow: 'column', gap: 20, padding: 40 })
    expect(layoutOf(board, 'o')).toEqual({ flow: 'column', gap: 40, padding: 40 })
    expect(box(board, 'f')).toEqual([40, 40, 340, 260])
    expect(box(board, 'z')).toEqual([40, 340, 260, 80])
  })
})

describe('planEdits：align（揃える）', () => {
  const box = (board: Board, id: string): number[] => {
    const node = board.nodes.find((each) => each.id === id)!
    return [node.x, node.y, node.width, node.height]
  }

  it('盤面の一番上の枠の上端を揃え、中身も一緒に動かす。ほかのものは動かさない', () => {
    const nodes = [
      frame('A', 0, 40, 340, 200, 'A'),
      card('a1', 40, 80),
      frame('B', 400, 0, 340, 200, 'B'),
      frame('C', 800, 80, 340, 200, 'C'),
      card('far', 0, 600)
    ]
    const { board, plan } = run(nodes, '{"op": "align", "items": ["A", "B", "C"], "to": "top"}')
    expect(['A', 'B', 'C'].map((id) => box(board, id)[1])).toEqual([0, 0, 0])
    expect(box(board, 'a1')).toEqual([40, 40, 260, 80])
    expect(box(board, 'far')).toEqual([0, 600, 260, 80])
    expect(plan.counts.aligned).toBe(2)
    expect(plan.counts.reflowed).toBe(0)
  })

  it('等間隔は、最初と最後を動かさずに間の隙間を同じにする', () => {
    const nodes = [card('a', 0, 0), card('b', 300, 0), card('c', 1000, 0)]
    const { board } = run(nodes, '{"op": "align", "items": ["a", "b", "c"], "to": "distribute-x"}')
    expect(['a', 'b', 'c'].map((id) => box(board, id)[0])).toEqual([0, 500, 1000])
  })

  it('違う所に入っているもの・並びの中・揃えると新しく重なるものは止める', () => {
    const nodes = [
      frame('f', 0, 0, 340, 300, '列'),
      card('a', 40, 40),
      card('b', 40, 160),
      card('x', 600, 0),
      card('y', 600, 200)
    ]
    expect(failure(nodes, '{"op": "align", "items": ["a", "x"], "to": "left"}')).toBe(
      '1 番目の操作（align）：items は同じ所にじかに入っているものにしてください（カード a（## a）は枠「列」（f）、カード x（## x）は盤面の一番上に入っています）'
    )
    expect(failure(nodes, '{"op": "align", "items": ["a", "b"], "to": "left"}')).toBe(
      '1 番目の操作（align）：枠「列」（f）は縦 1 列なので、align は使えません。align は自由な置き方の所で使います（並びをそろえるときは layout）'
    )
    expect(failure(nodes, '{"op": "align", "items": ["x", "y"], "to": "top"}')).toBe(
      '1 番目の操作（align）：揃えるとカード y（## y）とカード x（## x）が重なるので、揃えません'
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

  it('新しいカードは、置く所で決まる幅（上・下の相手のカードの幅など）で測る', () => {
    const ops = readEditOps('{"op": "put", "items": [{"text": "## N"}], "below": "a"}')
    if (!ops.ok) throw new Error(ops.error)
    const wide: Card = { ...card('a', 0, 0), width: 340 }
    expect(measureRequests({ nodes: [wide], edges: [] }, ops.ops)).toEqual([
      { text: '## N', width: 340 }
    ])
  })

  it('幅を変えるカードは、それまでの操作で変えた文を、新しい幅で測る', () => {
    const ops = readEditOps(
      [
        '{"op": "text", "id": "a", "was": "## a", "text": "## A"}',
        '{"op": "resize", "id": "a", "width": 400}',
        '{"op": "put", "items": [{"text": "## N", "key": "n"}]}',
        '{"op": "resize", "id": "n", "width": 300}',
        '{"op": "resize", "id": "f", "width": 600}'
      ].join('\n')
    )
    if (!ops.ok) throw new Error(ops.error)
    const nodes = [card('a', 0, 0), frame('f', 0, 200, 340, 120)]
    expect(measureRequests({ nodes, edges: [] }, ops.ops)).toEqual([
      { text: '## A', width: 260 },
      { text: '## A', width: 400 },
      { text: '## N', width: 260 },
      { text: '## N', width: 300 }
    ])
  })
})

describe('planEdits：新しいカードの幅', () => {
  const sized = (node: Card, width: number): Card => ({ ...node, width })
  const laid = (node: Frame, layout: FrameLayout): Frame => ({ ...node, layout })
  const widthOf = (board: Board, id: string): number =>
    board.nodes.find((each) => each.id === id)!.width
  const put = (where: string, items = '[{"text": "## n"}]'): string =>
    `{"op": "put", "items": ${items}, ${where}}`

  it('自由な置き方の所で上・下に置くときは、相手のカードの幅にする。左・右と末尾は 260', () => {
    // 表の形の枠：幅 340 と 240 のカードが 2 行
    const table = (): BoardNode[] => [
      frame('t', 0, 0, 740, 280, '表'),
      sized(card('l1', 40, 40), 340),
      sized(card('m1', 420, 40), 240),
      sized(card('l2', 40, 160), 340),
      sized(card('m2', 420, 160), 240)
    ]
    expect(widthOf(run(table(), put('"below": "l2"')).board, 'new1')).toBe(340)
    expect(widthOf(run(table(), put('"above": "m1"')).board, 'new1')).toBe(240)
    expect(widthOf(run(table(), put('"rightOf": "m2"')).board, 'new1')).toBe(260)
    expect(widthOf(run(table(), put('"in": "表"')).board, 'new1')).toBe(260)
  })

  it('縦 1 列では、相手の上・下ならその幅、ほかは列のカードの幅がみな同じならその幅（違えば 260）', () => {
    const column = (second: number): BoardNode[] => [
      frame('c', 0, 0, 420, 280, '列'),
      sized(card('a', 40, 40), 340),
      sized(card('b', 40, 160), second)
    ]
    expect(widthOf(run(column(340), put('"in": "列"')).board, 'new1')).toBe(340)
    expect(widthOf(run(column(300), put('"in": "列"')).board, 'new1')).toBe(260)
    // 何個も入れるときは、みな同じ幅
    const after = run(column(300), put('"after": "b"', '[{"text": "## n"}, {"text": "## m"}]'))
    expect([widthOf(after.board, 'new1'), widthOf(after.board, 'new2')]).toEqual([300, 300])
  })

  it('列ごとに積むでは、入る列のカードの幅がみな同じならその幅。新しく作る列は 260', () => {
    // 左の列に幅 340 の a・b、右の列に幅 300 の c
    const stacked = (): BoardNode[] => [
      laid(frame('s', 0, 0, 760, 400, '積む'), {
        flow: 'stacks',
        columns: 2,
        gap: 40,
        padding: 40
      }),
      sized(card('a', 40, 40), 340),
      sized(card('b', 40, 160), 340),
      sized(card('c', 420, 40), 300)
    ]
    expect(widthOf(run(stacked(), put('"rightOf": "a"')).board, 'new1')).toBe(300)
    expect(widthOf(run(stacked(), put('"leftOf": "c"')).board, 'new1')).toBe(340)
    expect(widthOf(run(stacked(), put('"rightOf": "c"')).board, 'new1')).toBe(260)
    expect(widthOf(run(stacked(), put('"in": "積む", "at": "end"')).board, 'new1')).toBe(300)
    expect(widthOf(run(stacked(), put('"in": "積む", "at": "start"')).board, 'new1')).toBe(340)
  })
})

describe('planEdits：resize（大きさを変える）', () => {
  const box = (board: Board, id: string): number[] => {
    const node = board.nodes.find((each) => each.id === id)!
    return [node.x, node.y, node.width, node.height]
  }

  it('カードの幅を変えると高さを測り直し、入っている枠に値を付けて並べ直す', () => {
    const nodes = [frame('f', 0, 0, 340, 300, '枠'), card('a', 40, 40), card('b', 40, 160)]
    const { board, plan } = run(nodes, '{"op": "resize", "id": "a", "width": 400}')
    // 高さは中身を測り直した 60
    expect(box(board, 'a')).toEqual([40, 40, 400, 60])
    expect(box(board, 'b')).toEqual([40, 140, 260, 80])
    expect(box(board, 'f')).toEqual([0, 0, 480, 260])
    const f = board.nodes.find((node) => node.id === 'f')
    expect(f?.type === 'group' && f.layout).toEqual({ flow: 'column', gap: 40, padding: 40 })
    expect(plan.counts.resized).toBe(1)
  })

  it('値のない枠の大きさを変える。盤面の一番上では、右にあって縦の範囲が重なるものを広げた分だけずらす', () => {
    const nodes = [frame('f', 0, 0, 340, 200, '枠'), card('a', 40, 40), card('right', 380, 40)]
    const { board } = run(nodes, '{"op": "resize", "id": "枠", "width": 600, "height": 300}')
    expect(box(board, 'f')).toEqual([0, 0, 600, 300])
    expect(box(board, 'a')).toEqual([40, 40, 260, 80])
    expect(box(board, 'right')).toEqual([640, 40, 260, 80])
  })

  it('カードの高さ・小さすぎる大きさ・中身がはみ出す大きさ・並べる値のある枠は止める', () => {
    const nodes: BoardNode[] = [
      frame('f', 0, 0, 400, 300, '枠'),
      card('a', 40, 40),
      { ...frame('v', 600, 0, 340, 160, '値'), layout: { flow: 'column', gap: 40, padding: 40 } },
      card('b', 640, 40)
    ]
    expect(failure(nodes, '{"op": "resize", "id": "a", "height": 200}')).toBe(
      '1 番目の操作（resize）：カード a（## a）の高さは中身で決まるので、width だけを書いてください'
    )
    expect(failure(nodes, '{"op": "resize", "id": "a", "width": 100}')).toBe(
      '1 番目の操作（resize）：カードの幅は 120 以上にしてください'
    )
    expect(failure(nodes, '{"op": "resize", "id": "枠", "width": 200}')).toBe(
      '1 番目の操作（resize）：枠「枠」（f）の中身がはみ出すので、width は 320 以上にしてください'
    )
    expect(failure(nodes, '{"op": "resize", "id": "枠", "height": 50}')).toBe(
      '1 番目の操作（resize）：枠「枠」（f）の中身がはみ出すので、height は 140 以上にしてください'
    )
    expect(failure(nodes, '{"op": "resize", "id": "値", "width": 600}')).toBe(
      '1 番目の操作（resize）：枠「値」（v）は並べ方の値（縦 1 列・間隔 40・余白 40）があり、大きさは中身で決まるので変えられません。間隔・余白・向きは layout で変えてください'
    )
  })
})

describe('planEdits：格子', () => {
  const laid = (node: Frame, layout: FrameLayout): Frame => ({ ...node, layout })
  const box = (board: Board, id: string): number[] => {
    const node = board.nodes.find((each) => each.id === id)!
    return [node.x, node.y, node.width, node.height]
  }
  const layoutOf = (board: Board, id: string): FrameLayout | undefined => {
    const node = board.nodes.find((each) => each.id === id)
    return node?.type === 'group' ? node.layout : undefined
  }
  const column: FrameLayout = { flow: 'column', gap: 40, padding: 40 }
  const grid: FrameLayout = { flow: 'grid', columns: 2, gap: 40, padding: 40 }
  // 値のある枠 F にカード a・b・c（高さ 80）
  const nodes = (layout: FrameLayout): BoardNode[] => [
    laid(frame('f', 0, 0, 640, 400, 'F'), layout),
    card('a', 40, 40),
    card('b', 340, 40),
    card('c', 40, 160)
  ]

  it('layout で格子にすると、列の数ずつ左から右へ並べて折り返す', () => {
    const { board } = run(
      nodes(column),
      '{"op": "layout", "id": "F", "flow": "grid", "columns": 2}'
    )
    expect(layoutOf(board, 'f')).toEqual(grid)
    expect([box(board, 'a'), box(board, 'b'), box(board, 'c')]).toEqual([
      [40, 40, 260, 80],
      [340, 40, 260, 80],
      [40, 160, 260, 80]
    ])
    expect(box(board, 'f')).toEqual([0, 0, 640, 280])
  })

  it('格子の列の数は columns だけでも変えられる。格子でない枠に columns だけ・列の数なしの格子は止める', () => {
    const { board } = run(nodes(grid), '{"op": "layout", "id": "F", "columns": 3}')
    expect(layoutOf(board, 'f')).toEqual({ ...grid, columns: 3 })
    expect(box(board, 'c')).toEqual([640, 40, 260, 80])
    expect(failure(nodes(column), '{"op": "layout", "id": "F", "columns": 2}')).toBe(
      '1 番目の操作（layout）：枠「F」（f）は格子でも列ごとに積むでもないので、columns は書けません（格子にするときは "flow": "grid"、列ごとに積むときは "flow": "stacks" も書いてください）'
    )
    expect(failure(nodes(column), '{"op": "layout", "id": "F", "flow": "grid"}')).toBe(
      '1 番目の操作（layout）：枠「F」（f）を格子にするときは、列の数（columns）を書いてください'
    )
  })

  it('格子の中では after・before・leftOf・rightOf で並びの前後に入れ、後ろを送って折り返す', () => {
    const after = run(
      nodes(grid),
      '{"op": "put", "in": "F", "items": [{"text": "## n"}], "after": "a"}'
    )
    expect(box(after.board, 'new1')).toEqual([340, 40, 260, 60])
    expect([box(after.board, 'b'), box(after.board, 'c')]).toEqual([
      [40, 160, 260, 80],
      [340, 160, 260, 80]
    ])
    const left = run(nodes(grid), '{"op": "put", "items": [{"text": "## n"}], "leftOf": "c"}')
    expect(box(left.board, 'new1')).toEqual([40, 160, 260, 60])
    expect(box(left.board, 'c')).toEqual([340, 160, 260, 80])
  })

  it('格子の中で上・下に置くのと、揃えるのは止める', () => {
    expect(failure(nodes(grid), '{"op": "put", "items": [{"text": "## n"}], "below": "a"}')).toBe(
      '1 番目の操作（put）：枠「F」（f）は格子なので、below では置けません。after・before・leftOf・rightOf か at を使ってください（格子では入れた所から後ろが 1 つずつ送られ、相手の上や下には来ないため）'
    )
    expect(failure(nodes(grid), '{"op": "align", "items": ["a", "c"], "to": "right"}')).toBe(
      '1 番目の操作（align）：枠「F」（f）は格子なので、align は使えません。align は自由な置き方の所で使います（並びをそろえるときは layout）'
    )
  })
})

describe('planEdits：列ごとに積む', () => {
  const laid = (node: Frame, layout: FrameLayout): Frame => ({ ...node, layout })
  const box = (board: Board, id: string): number[] => {
    const node = board.nodes.find((each) => each.id === id)!
    return [node.x, node.y, node.width, node.height]
  }
  const layoutOf = (board: Board, id: string): FrameLayout | undefined => {
    const node = board.nodes.find((each) => each.id === id)
    return node?.type === 'group' ? node.layout : undefined
  }
  const stacks = (columns: number): FrameLayout => ({
    flow: 'stacks',
    columns,
    gap: 40,
    padding: 40
  })
  // 列ごとに積む枠 F：左の列に a・b、右の列に c（カードの高さ 80）
  const nodes = (): BoardNode[] => [
    laid(frame('f', 0, 0, 640, 400, 'F'), stacks(2)),
    card('a', 40, 40),
    card('b', 40, 160),
    card('c', 340, 40)
  ]
  const put = (where: string, items = '[{"text": "## n"}]'): string =>
    `{"op": "put", "items": ${items}, ${where}}`

  it('layout で縦 1 列から列ごとに積むにすると、何も動かさず右に空の列を足し、outline に列を出す', () => {
    const { board } = run(
      [
        laid(frame('f', 0, 0, 340, 400, 'F'), { flow: 'column', gap: 40, padding: 40 }),
        card('a', 40, 40),
        card('b', 40, 160),
        card('c', 40, 280)
      ],
      '{"op": "layout", "id": "F", "flow": "stacks", "columns": 2}'
    )
    expect(layoutOf(board, 'f')).toEqual(stacks(2))
    expect(box(board, 'c')).toEqual([40, 280, 260, 80])
    expect(box(board, 'f')).toEqual([0, 0, 640, 400])
    expect(outline(board)).toContain('  1 列目（3）')
    expect(outline(board)).toContain('  2 列目（空）')
  })

  it('above・below・before・after は、相手と同じ列の上・下に入れる', () => {
    const below = run(nodes(), put('"below": "a"'))
    expect(box(below.board, 'new1')).toEqual([40, 160, 260, 60])
    expect(box(below.board, 'b')).toEqual([40, 260, 260, 80])
    expect(box(below.board, 'c')).toEqual([340, 40, 260, 80])
    const before = run(nodes(), put('"before": "c"'))
    expect(box(before.board, 'new1')).toEqual([340, 40, 260, 60])
    expect(box(before.board, 'c')).toEqual([340, 140, 260, 80])
  })

  it('leftOf・rightOf は隣の列の、相手と同じくらいの高さに入れる。2 つ目からは前のものの下', () => {
    const right = run(nodes(), put('"rightOf": "b"'))
    expect(box(right.board, 'new1')).toEqual([340, 160, 260, 60])
    const two = run(nodes(), put('"rightOf": "a"', '[{"text": "## n"}, {"text": "## m"}]'))
    expect(box(two.board, 'new1')).toEqual([340, 40, 260, 60])
    expect(box(two.board, 'new2')).toEqual([340, 140, 260, 60])
    expect(box(two.board, 'c')).toEqual([340, 240, 260, 80])
  })

  it('隣に列がなければ新しい列を作り、列の数を 1 つ増やす', () => {
    const right = run(nodes(), put('"rightOf": "c"'))
    expect(layoutOf(right.board, 'f')).toEqual(stacks(3))
    expect(box(right.board, 'new1')).toEqual([640, 40, 260, 60])
    const left = run(nodes(), put('"leftOf": "a"'))
    expect(layoutOf(left.board, 'f')).toEqual(stacks(3))
    expect(box(left.board, 'new1')).toEqual([40, 40, 260, 60])
    expect(box(left.board, 'a')).toEqual([340, 40, 260, 80])
    expect(box(left.board, 'c')).toEqual([640, 40, 260, 80])
  })

  it('位置を書かなければ、空でない一番右の列の下に入れる', () => {
    const { board } = run(nodes(), '{"op": "put", "in": "F", "items": [{"text": "## n"}]}')
    expect(box(board, 'new1')).toEqual([340, 160, 260, 60])
  })

  it('今あるものを別の列へ移せる。列が空になれば右の列が詰まり、空の列は右の端に残る', () => {
    const moved = run(nodes(), put('"below": "c"', '["b"]'))
    expect(box(moved.board, 'b')).toEqual([340, 160, 260, 80])
    const emptied = run(nodes(), put('"below": "b"', '["c"]'))
    expect(box(emptied.board, 'c')).toEqual([40, 280, 260, 80])
    expect(box(emptied.board, 'f')).toEqual([0, 0, 640, 400])
    expect(outline(emptied.board)).toContain('  2 列目（空）')
  })

  it('列ごとに積む枠の中で揃えるのは止める。列の数なしで列ごとに積むにするのも止める', () => {
    expect(failure(nodes(), '{"op": "align", "items": ["a", "b"], "to": "right"}')).toBe(
      '1 番目の操作（align）：枠「F」（f）は列ごとに積む並べ方なので、align は使えません。align は自由な置き方の所で使います（並びをそろえるときは layout）'
    )
    expect(
      failure(
        [laid(frame('f', 0, 0, 340, 200, 'F'), { flow: 'column', gap: 40, padding: 40 })],
        '{"op": "layout", "id": "F", "flow": "stacks"}'
      )
    ).toBe(
      '1 番目の操作（layout）：枠「F」（f）を列ごとに積む並べ方にするときは、列の数（columns）を書いてください'
    )
  })
})
