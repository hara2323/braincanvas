import { describe, expect, it } from 'vitest'
import type { Board, BoardNode, Card, Frame, Line } from '../src/board/board-model'
import { firstLine, formatOutline } from '../src/board/board-outline'

const card = (id: string, x: number, y: number, text = `## ${id}`, color?: string): Card => ({
  id,
  type: 'text',
  text,
  x,
  y,
  width: 260,
  height: 100,
  ...(color === undefined ? {} : { color })
})
const frame = (
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  label?: string,
  color?: string
): Frame => ({
  id,
  type: 'group',
  x,
  y,
  width,
  height,
  ...(label === undefined ? {} : { label }),
  ...(color === undefined ? {} : { color })
})
const line = (id: string, fromNode: string, toNode: string, extra: Partial<Line> = {}): Line => ({
  id,
  fromNode,
  toNode,
  fromEnd: 'none',
  toEnd: 'arrow',
  ...extra
})

// 枠「入力」の中に枠「高い」（縦 1 列）とカード、枠の外にカード 1 枚
const sample: Board = {
  nodes: [
    frame('f-in', 0, 0, 800, 600, '入力', '4'),
    frame('f-high', 40, 40, 340, 400, '高い'),
    card('c-a', 80, 80, '## A\n補足の文\n\n- 項目'),
    card('c-b', 80, 220, '## B', '1'),
    card('c-c', 420, 40),
    card('c-out', 1000, 0, 'メモ')
  ],
  edges: [
    line('l1', 'c-a', 'c-out', { label: '答える' }),
    line('l2', 'c-b', 'f-in', { fromEnd: 'arrow' }),
    line('l3', 'c-c', 'c-out', { toEnd: 'none', color: '5' })
  ]
}

function outline(board: Board, options = {}): string {
  const result = formatOutline(board, options)
  if (!result.ok) throw new Error(result.error)
  return result.text
}

describe('formatOutline', () => {
  it('枠の入れ子と中身、線を、並びの順に出す', () => {
    expect(outline(sample)).toBe(
      [
        'カード 4・枠 2・線 3',
        '枠「入力」 f-in  横 1 行・色 緑',
        '  枠「高い」 f-high  縦 1 列',
        '    c-a  ## A  （ほか 2 行）',
        '    c-b  ## B  （色 赤）',
        '  c-c  ## c-c',
        'c-out  メモ',
        '線',
        '  l1  ## A → メモ  「答える」',
        '  l2  ## B ↔ 枠「入力」',
        '  l3  ## c-c — メモ  （色 水色）',
        ''
      ].join('\n')
    )
  })

  it('--text ではカードの文を全部出す', () => {
    const text = outline(
      { nodes: [frame('f', 0, 0, 400, 400, '枠'), card('c', 40, 40, '## A\n\n文')], edges: [] },
      { text: true }
    )
    expect(text).toBe(
      ['カード 1・枠 1・線 0', '枠「枠」 f  縦 1 列', '  c', '    ## A', '', '    文', ''].join(
        '\n'
      )
    )
  })

  it('枠を選ぶと、その枠とその中、かかわる線と、その枠に入れるつもりの置かれていないノードだけを出す', () => {
    const waiting: Card = {
      ...card('c-new', 0, 0, '## 新しい'),
      missing: { position: true, size: true },
      frame: 'f-high'
    }
    const elsewhere: Card = { ...card('c-free', 0, 0), missing: { position: true, size: true } }
    const text = outline(
      { nodes: [...sample.nodes, waiting, elsewhere], edges: sample.edges },
      { frame: '高い' }
    )
    expect(text).toBe(
      [
        '枠「高い」とその中：カード 2・枠 1',
        '枠「高い」 f-high  縦 1 列',
        '  c-a  ## A  （ほか 2 行）',
        '  c-b  ## B  （色 赤）',
        '線',
        '  l1  ## A → メモ  「答える」',
        '  l2  ## B ↔ 枠「入力」',
        'まだ置かれていないノード（アプリで開くと置かれる）',
        '  c-new  ## 新しい  入れる枠：枠「高い」',
        ''
      ].join('\n')
    )
  })

  it('置かれていないノード・扱わない種類のノード・置き方の崩れを、最後に出す', () => {
    const unplaced: Card = {
      ...card('c-new', 0, 0, '## 新しい'),
      missing: { position: true, size: true }
    }
    const nodes: BoardNode[] = [
      frame('f', 0, 0, 400, 400, '枠'),
      card('a', 40, 40),
      card('b', 100, 100),
      card('half', 300, 300),
      unplaced
    ]
    expect(outline({ nodes, edges: [] }, { ignored: 2 })).toBe(
      [
        'カード 4・枠 1・線 0',
        '枠「枠」 f  自由な置き方',
        '  a  ## a',
        '  b  ## b',
        'half  ## half',
        'まだ置かれていないノード（アプリで開くと置かれる）',
        '  c-new  ## 新しい',
        'アプリが扱わない種類のノード（file・link など）：2',
        '点検：カードの重なり 1・枠からのはみ出し 1',
        '  重なり：a（## a） と b（## b）',
        '  はみ出し：half（## half） が 枠「枠」（f） にかかっている',
        ''
      ].join('\n')
    )
  })

  it('線の端の名前がほかのノードと同じなら、id を添える', () => {
    const text = outline({
      nodes: [card('a', 0, 0, '## None'), card('b', 0, 200, '## None'), card('c', 400, 0, '## CV')],
      edges: [line('l', 'c', 'b')]
    })
    expect(text.split('\n')).toContain('  l  ## CV → ## None（b）')
  })

  it('名前のない枠と空の枠も出す', () => {
    expect(outline({ nodes: [frame('f', 0, 0, 100, 100)], edges: [] })).toBe(
      ['カード 0・枠 1・線 0', '枠（名前なし） f  空', ''].join('\n')
    )
  })

  it('並べ方の値のある枠は、値の向き・間隔・余白を出し（中身がなければ空と添える）、読めない値の枠は最後に出す', () => {
    const nodes: BoardNode[] = [
      { ...frame('r', 0, 0, 940, 180, '横'), layout: { flow: 'row', gap: 20, padding: 40 } },
      card('a', 40, 40),
      card('b', 320, 40),
      { ...frame('e', 0, 300, 340, 120), layout: { flow: 'column', gap: 40, padding: 40 } },
      frame('u', 600, 300, 340, 180, '読めない')
    ]
    expect(outline({ nodes, edges: [] }, { unreadLayouts: ['u'] })).toBe(
      [
        'カード 2・枠 3・線 0',
        '枠「横」 r  横 1 行・間隔 20・余白 40',
        '  a  ## a',
        '  b  ## b',
        '枠（名前なし） e  縦 1 列・間隔 40・余白 40・空',
        '枠「読めない」 u  空',
        '並べ方（layout）が読めない枠（値のない枠として扱う）1：枠「読めない」 u',
        ''
      ].join('\n')
    )
    // 枠を選んだときは、出す枠の中のものだけ
    expect(outline({ nodes, edges: [] }, { frame: '横', unreadLayouts: ['u'] })).not.toContain(
      '読めない枠'
    )
  })

  it('そろえる値は向きに合わせて添え、自由な置き方の値は（値）を添えて値のない枠と見分ける', () => {
    const nodes: BoardNode[] = [
      {
        ...frame('r', 0, 0, 340, 180, '横'),
        layout: { flow: 'row', gap: 40, padding: 40, stretch: true }
      },
      {
        ...frame('c', 0, 300, 340, 120, '縦'),
        layout: { flow: 'column', gap: 20, padding: 20, stretch: true }
      },
      { ...frame('f', 600, 0, 700, 300, '自由'), layout: { flow: 'free' } },
      card('a', 640, 40),
      card('b', 940, 160)
    ]
    expect(outline({ nodes, edges: [] })).toBe(
      [
        'カード 2・枠 3・線 0',
        '枠「横」 r  横 1 行・間隔 40・余白 40・中の枠の高さをそろえる・空',
        '枠「自由」 f  自由な置き方（値）',
        '  a  ## a',
        '  b  ## b',
        '枠「縦」 c  縦 1 列・間隔 20・余白 20・中の枠の幅をそろえる・空',
        ''
      ].join('\n')
    )
  })

  it('格子は列の数を添える', () => {
    const nodes: BoardNode[] = [
      {
        ...frame('g', 0, 0, 640, 180, '表'),
        layout: { flow: 'grid', columns: 2, gap: 40, padding: 40, stretch: true }
      },
      card('a', 40, 40),
      card('b', 340, 40)
    ]
    expect(outline({ nodes, edges: [] })).toBe(
      [
        'カード 2・枠 1・線 0',
        '枠「表」 g  格子 2 列・間隔 40・余白 40・中の枠の幅と高さをそろえる',
        '  a  ## a',
        '  b  ## b',
        ''
      ].join('\n')
    )
  })

  it('列ごとに積むは列の数を添え、中身を列ごとの見出しの下に出す（空の列も出す）', () => {
    const nodes: BoardNode[] = [
      {
        ...frame('s', 0, 0, 940, 460, '積む'),
        layout: { flow: 'stacks', columns: 3, gap: 40, padding: 40, stretch: true }
      },
      card('d', 340, 40),
      card('a', 40, 40),
      card('b', 40, 180),
      card('c', 40, 320)
    ]
    expect(outline({ nodes, edges: [] })).toBe(
      [
        'カード 4・枠 1・線 0',
        '枠「積む」 s  列ごとに積む 3 列・間隔 40・余白 40・中の枠の幅をそろえる',
        '  1 列目（3）',
        '    a  ## a',
        '    b  ## b',
        '    c  ## c',
        '  2 列目（1）',
        '    d  ## d',
        '  3 列目（空）',
        ''
      ].join('\n')
    )
  })

  it('枠が見つからないときは、わけを返す', () => {
    expect(formatOutline(sample, { frame: '中' })).toEqual({
      ok: false,
      error: '枠「中」が見つかりません'
    })
  })
})

describe('firstLine', () => {
  it('空の行を飛ばした 1 行目を、長ければ切って出す', () => {
    expect(firstLine('\n\n  ## 見出し  \n文')).toBe('## 見出し')
    expect(firstLine('')).toBe('（空）')
    expect(firstLine('あいうえお', 3)).toBe('あいう…')
  })
  it('focus：触ったノードを含む、盤面の一番上の枠とカードだけを出し、線はそこにつながるものだけ', () => {
    const board: Board = {
      nodes: [
        frame('a', 0, 0, 340, 200, 'A'),
        card('a1', 40, 40),
        frame('b', 400, 0, 340, 200, 'B'),
        card('b1', 440, 40),
        card('c', 0, 400)
      ],
      edges: [line('l1', 'a1', 'b1'), line('l2', 'b1', 'c')]
    }
    expect(formatOutline(board, { focus: new Set(['a1']), checks: false })).toEqual({
      ok: true,
      text: [
        '触った所（盤面の一番上の枠ごと）：カード 1・枠 1',
        '枠「A」 a  縦 1 列',
        '  a1  ## a1',
        '線',
        '  l1  ## a1 → ## b1',
        ''
      ].join('\n')
    })
  })
})
