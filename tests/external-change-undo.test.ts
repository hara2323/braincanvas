import { describe, expect, it } from 'vitest'
import { applyBoardEditsWithUndo, toBoardEdits, type BoardEdit } from '../src/board/board-edit'
import { externalChangeUndo } from '../src/board/external-change-undo'

const card = (id: string, text: string, x = 0, y = 0): Record<string, unknown> => ({
  id,
  type: 'text',
  text,
  x,
  y,
  width: 260,
  height: 60
})
const frame = (id: string, label: string): Record<string, unknown> => ({
  id,
  type: 'group',
  label,
  x: -40,
  y: -40,
  width: 600,
  height: 400
})
const write = (board: unknown): string => JSON.stringify(board, null, '\t') + '\n'

/** before から after に変わったのを戻す編集を作り、after に当てた結果 */
function undoChange(
  before: string,
  after: string
): { text: string; skipped: boolean; edits: BoardEdit[] } {
  const edits = externalChangeUndo(before, after)
  if (edits === null) throw new Error('after が読めない')
  // 画面から main へ送り返しても、同じ編集として受け取れる
  expect(toBoardEdits(JSON.parse(JSON.stringify(edits)))).toEqual(edits)
  const { text, skipped } = applyBoardEditsWithUndo(after, edits)
  return { text, skipped, edits }
}

describe('externalChangeUndo', () => {
  const before = write({
    nodes: [frame('f', '枠'), card('a', 'A'), card('b', 'B', 0, 100), card('c', 'C', 0, 200)],
    edges: [{ id: 'l1', fromNode: 'a', toNode: 'b' }],
    custom: true
  })

  it('文・色・位置と大きさ・名前・並べ方・線のラベルの変更を戻し、ファイルを文字どおり元に戻す', () => {
    const after = write({
      nodes: [
        { ...frame('f', '新しい名前'), color: '4', layout: { flow: 'row', gap: 20, padding: 40 } },
        { ...card('a', 'A を直した'), x: 300 },
        card('b', 'B', 0, 100),
        { ...card('c', 'C', 0, 200), height: 120 }
      ],
      edges: [{ id: 'l1', fromNode: 'a', toNode: 'b', label: 'つながり' }],
      custom: true
    })
    const { text, skipped } = undoChange(before, after)
    expect(text).toBe(before)
    expect(skipped).toBe(false)
  })

  it('足されたカードと線を消す', () => {
    const after = write({
      nodes: [...JSON.parse(before).nodes, card('d', 'D', 0, 300)],
      edges: [...JSON.parse(before).edges, { id: 'l2', fromNode: 'c', toNode: 'd' }],
      custom: true
    })
    expect(undoChange(before, after).text).toBe(before)
  })

  it('消されたノードとその線を、元の並びの位置に戻す', () => {
    const after = write({
      nodes: [frame('f', '枠'), card('c', 'C', 0, 200)],
      edges: [],
      custom: true
    })
    expect(undoChange(before, after).text).toBe(before)
  })

  it('重なりの順の変更を戻す（足したり消したりと一緒でも）', () => {
    const after = write({
      nodes: [frame('f', '枠'), card('c', 'C', 0, 200), card('e', 'E'), card('a', 'A')],
      edges: [],
      custom: true
    })
    expect(undoChange(before, after).text).toBe(before)
  })

  it('線の両端や知らない項目が変わったものは、そっくり前の形に戻す', () => {
    const after = write({
      nodes: [
        { ...frame('f', '枠'), styleAttributes: { border: 'dashed' } },
        card('a', 'A'),
        card('b', 'B', 0, 100),
        card('c', 'C', 0, 200)
      ],
      edges: [{ id: 'l1', fromNode: 'a', toNode: 'c', fromSide: 'right' }],
      custom: true
    })
    const { text, edits } = undoChange(before, after)
    expect(text).toBe(before)
    expect(edits.map((edit) => edit.type)).toEqual(['replace-item', 'replace-item'])
  })

  it('座標を書かずに足されたカードは、アプリが置いて位置と大きさを書いた後でも消せる', () => {
    const added = { id: 'd', type: 'text', text: 'D', frame: 'f' }
    const after = write({ ...JSON.parse(before), nodes: [...JSON.parse(before).nodes, added] })
    const edits = externalChangeUndo(before, after)!
    // アプリが置いて書き戻す（⌘Z の記録には入れない）
    const placed = applyBoardEditsWithUndo(after, [
      { type: 'place-node', id: 'd', x: 0, y: 300, width: 260, height: 60 }
    ]).text
    const { text, skipped } = applyBoardEditsWithUndo(placed, edits)
    expect(text).toBe(before)
    expect(skipped).toBe(false)
  })

  it('変わった後に同じ所が変わっていたら、そこは戻さずに知らせ、ほかは戻す', () => {
    const after = write({
      nodes: [
        frame('f', '枠'),
        { ...card('a', 'A を直した'), x: 300 },
        card('b', 'B', 0, 100),
        card('c', 'C', 0, 200)
      ],
      edges: [{ id: 'l1', fromNode: 'a', toNode: 'b' }],
      custom: true
    })
    const edits = externalChangeUndo(before, after)!
    // その後に人が a を動かした
    const moved = applyBoardEditsWithUndo(after, [
      { type: 'set-geometry', id: 'a', x: 500, y: 0, width: 260, height: 60 }
    ]).text
    const { text, skipped } = applyBoardEditsWithUndo(moved, edits)
    expect(skipped).toBe(true)
    const a = JSON.parse(text).nodes.find((node: { id: string }) => node.id === 'a')
    expect(a).toMatchObject({ text: 'A', x: 500 })
  })

  it('戻した後のやり直しで、外からの変更をもう一度当てられる', () => {
    const after = write({
      nodes: [frame('f', '枠'), card('a', 'A を直した'), card('c', 'C', 0, 200), card('d', 'D')],
      edges: [],
      custom: true
    })
    const edits = externalChangeUndo(before, after)!
    const undone = applyBoardEditsWithUndo(after, edits)
    expect(undone.text).toBe(before)
    expect(applyBoardEditsWithUndo(undone.text, undone.undo).text).toBe(after)
  })

  it('中身が同じなら（書き方や項目の並びだけが違っても）戻すものはない', () => {
    const reordered = JSON.stringify({
      custom: true,
      edges: [{ toNode: 'b', fromNode: 'a', id: 'l1' }],
      nodes: JSON.parse(before).nodes
    })
    expect(externalChangeUndo(before, reordered)).toEqual([])
  })

  it('変わった後が読めなければ null、変わる前が読めなければ戻すものはない', () => {
    expect(externalChangeUndo(before, '{ "nodes": [')).toBeNull()
    expect(externalChangeUndo(before, '[]')).toBeNull()
    expect(externalChangeUndo('{', before)).toEqual([])
  })
})

describe('toBoardEdits の外からの変更を戻す編集', () => {
  it('比べない項目は、ノードの位置・大きさと "frame" だけを受け取る', () => {
    const edit = { type: 'remove-node', id: 'd', expect: { id: 'd' }, ignore: ['x', 'frame'] }
    expect(toBoardEdits([edit])).toEqual([edit])
    expect(() => toBoardEdits([{ ...edit, ignore: ['text'] }])).toThrow()
    expect(() => toBoardEdits([{ ...edit, type: 'remove-line' }])).toThrow()
  })

  it('そっくり戻すのは、前の形と変わった直後の形の id が同じものだけ', () => {
    const edit = {
      type: 'replace-item',
      target: 'line',
      item: { id: 'l' },
      expect: { id: 'l', label: 'x' }
    }
    expect(toBoardEdits([edit])).toEqual([edit])
    expect(() => toBoardEdits([{ ...edit, expect: { id: 'm' } }])).toThrow()
    expect(() => toBoardEdits([{ ...edit, target: 'board' }])).toThrow()
  })
})
