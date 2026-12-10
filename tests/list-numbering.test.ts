import { describe, expect, it } from 'vitest'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState, type TransactionSpec } from '@codemirror/state'
import { renumberOnEdit } from '../src/renderer/card-editor/list-numbering'

function edit(doc: string, spec: TransactionSpec): string {
  const state = EditorState.create({
    doc,
    extensions: [markdown({ base: markdownLanguage }), renumberOnEdit]
  })
  return state.update(spec).state.doc.toString()
}

// doc の中の target を消す（Backspace などで消したのと同じ扱い）
const remove = (doc: string, target: string): TransactionSpec => {
  const from = doc.indexOf(target)
  return { changes: { from, to: from + target.length }, userEvent: 'delete' }
}

describe('renumberOnEdit', () => {
  it('間の項目を消すと、後ろの番号を詰める', () => {
    const doc = '1. a\n2. b\n3. c'
    expect(edit(doc, remove(doc, '2. b\n'))).toBe('1. a\n2. c')
  })

  it('最初の番号から数える（3 から始まるリストは 3 から）', () => {
    const doc = '3. a\n4. b\n5. c'
    expect(edit(doc, remove(doc, '4. b\n'))).toBe('3. a\n4. c')
  })

  it('. と ) の後ろの文字はそのまま', () => {
    const doc = '1) a\n2) b\n3) c'
    expect(edit(doc, remove(doc, '1) a\n'))).toBe('2) b\n3) c')
  })

  it('書いて番号付きの項目になったら、そのリストを振り直す', () => {
    const doc = '1. a\n\n2. c'
    const at = doc.indexOf('\n\n') + 1
    expect(edit(doc, { changes: { from: at, insert: '7. b' }, userEvent: 'input.type' })).toBe(
      '1. a\n2. b\n3. c'
    )
  })

  it('入れ子のリストは、それぞれの最初の番号から数える', () => {
    const doc = '1. a\n   1. x\n   2. y\n   3. z\n2. b'
    expect(edit(doc, remove(doc, '   2. y\n'))).toBe('1. a\n   1. x\n   2. z\n2. b')
  })

  it('触っていないリストは変えない（1. 1. 1. のまま）', () => {
    const doc = '1. a\n1. b\n\ntext\n\n1. c\n3. d'
    const at = doc.indexOf('text') + 4
    expect(edit(doc, { changes: { from: at, insert: '!' }, userEvent: 'input.type' })).toBe(
      '1. a\n1. b\n\ntext!\n\n1. c\n3. d'
    )
  })

  it('取り消し・やり直しでは振り直さない', () => {
    const doc = '1. a\n3. c'
    expect(edit(doc, { changes: { from: doc.length, insert: '!' }, userEvent: 'undo' })).toBe(
      '1. a\n3. c!'
    )
  })
})
