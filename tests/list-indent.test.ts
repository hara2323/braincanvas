import { describe, expect, it } from 'vitest'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorSelection, EditorState, type StateCommand } from '@codemirror/state'
import { indentListItem, outdentListItem } from '../src/renderer/card-editor/list-indent'
import { renumberOnEdit } from '../src/renderer/card-editor/list-numbering'

// | は入力の位置。<...> は選んだ範囲
function run(command: StateCommand, marked: string): string {
  const open = marked.indexOf('<')
  const selection =
    open >= 0
      ? EditorSelection.range(open, marked.indexOf('>') - 1)
      : EditorSelection.cursor(marked.indexOf('|'))
  let state = EditorState.create({
    doc: marked.replace(/[|<>]/g, ''),
    selection,
    extensions: [markdown({ base: markdownLanguage }), renumberOnEdit]
  })
  command({ state, dispatch: (tr) => (state = tr.state) })
  return state.doc.toString()
}

describe('indentListItem（Tab）', () => {
  it('箇条書きは空白 2 つ下げて、上の項目の子にする', () => {
    expect(run(indentListItem, '- a\n- b|')).toBe('- a\n  - b')
  })

  it('チェックリストも空白 2 つ', () => {
    expect(run(indentListItem, '- [ ] a\n- [ ] b|')).toBe('- [ ] a\n  - [ ] b')
  })

  it('番号付きの項目の下は文字の位置まで下げ、1 から始め、後ろの番号を詰める', () => {
    expect(run(indentListItem, '1. a\n2. b|\n3. c')).toBe('1. a\n   1. b\n2. c')
  })

  it('番号付きの項目の下の箇条書きも、文字の位置まで下げる', () => {
    expect(run(indentListItem, '1. a\n- b|')).toBe('1. a\n   - b')
    expect(run(indentListItem, '1. a\n2. b\n3. x|')).toBe('1. a\n2. b\n   1. x')
  })

  it('上にもう番号付きの子があれば、それに続ける', () => {
    expect(run(indentListItem, '1. a\n   1. x\n2. b|')).toBe('1. a\n   1. x\n   2. b')
  })

  it('一番上の項目やリストでない行は、空白 2 つ下げる', () => {
    expect(run(indentListItem, '- a|')).toBe('  - a')
    expect(run(indentListItem, 'text|')).toBe('  text')
  })

  it('選んだ行をまとめて下げる', () => {
    expect(run(indentListItem, '- a\n- <b\n- c>')).toBe('- a\n  - b\n  - c')
  })
})

describe('outdentListItem（⇧Tab）', () => {
  it('入れ子の項目を親と同じ位置まで戻す', () => {
    expect(run(outdentListItem, '- a\n  - b|')).toBe('- a\n- b')
  })

  it('番号付きの入れ子を戻すと、親のリストに続けて番号を振り直す', () => {
    expect(run(outdentListItem, '1. a\n   1. b|\n2. c')).toBe('1. a\n2. b\n3. c')
  })

  it('リストでない行は空白 2 つ戻し、頭に空白がなければ何もしない', () => {
    expect(run(outdentListItem, '    text|')).toBe('  text')
    expect(run(outdentListItem, 'text|')).toBe('text')
  })
})
