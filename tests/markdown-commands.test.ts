import { describe, expect, it } from 'vitest'
import { EditorSelection, EditorState, type StateCommand } from '@codemirror/state'
import { insertLink, toggleBold, toggleItalic } from '../src/renderer/card-editor/markdown-commands'

// 書き方：<...> は選んだ範囲、| は入力の位置
function parse(marked: string): EditorState {
  const open = marked.indexOf('<')
  if (open >= 0) {
    const close = marked.indexOf('>') - 1
    const doc = marked.replace('<', '').replace('>', '')
    return EditorState.create({ doc, selection: EditorSelection.range(open, close) })
  }
  const cursor = marked.indexOf('|')
  return EditorState.create({ doc: marked.replace('|', ''), selection: { anchor: cursor } })
}

function show(state: EditorState): string {
  const { from, to, empty } = state.selection.main
  const doc = state.doc.toString()
  if (empty) return doc.slice(0, from) + '|' + doc.slice(from)
  return doc.slice(0, from) + '<' + doc.slice(from, to) + '>' + doc.slice(to)
}

function run(command: StateCommand, marked: string): string {
  let state = parse(marked)
  command({ state, dispatch: (tr) => (state = tr.state) })
  return show(state)
}

describe('toggleBold（⌘B）', () => {
  it('選んだ文字を ** で囲み、文字を選んだままにする', () => {
    expect(run(toggleBold, 'a <word> b')).toBe('a **<word>** b')
  })
  it('太字の文字を選んでいれば外す', () => {
    expect(run(toggleBold, 'a **<word>** b')).toBe('a <word> b')
  })
  it('印ごと選んでいても外す', () => {
    expect(run(toggleBold, 'a <**word**> b')).toBe('a <word> b')
  })
  it('何も選んでいなければ **** を入れて間に入力の位置を置き、もう一度で消す', () => {
    expect(run(toggleBold, 'a |')).toBe('a **|**')
    expect(run(toggleBold, 'a **|**')).toBe('a |')
  })
  it('太字で斜体（***）から太字だけ外す', () => {
    expect(run(toggleBold, '***<word>***')).toBe('*<word>*')
  })
})

describe('toggleItalic（⌘I）', () => {
  it('選んだ文字を * で囲み、斜体なら外す', () => {
    expect(run(toggleItalic, 'a <word> b')).toBe('a *<word>* b')
    expect(run(toggleItalic, 'a *<word>* b')).toBe('a <word> b')
  })
  it('太字の文字は斜体を足して *** にし、もう一度で太字に戻す', () => {
    expect(run(toggleItalic, '**<word>**')).toBe('***<word>***')
    expect(run(toggleItalic, '***<word>***')).toBe('**<word>**')
  })
  it('印ごと選んでいても外す', () => {
    expect(run(toggleItalic, '<*word*>')).toBe('<word>')
  })
  it('リストの印の * は斜体と見なさない', () => {
    expect(run(toggleItalic, '* <item>')).toBe('* *<item>*')
  })
})

describe('insertLink（⌘K）', () => {
  it('選んだ文字をリンクの文字にし、URL を書く位置に入力の位置を置く', () => {
    expect(run(insertLink, 'see <docs> now')).toBe('see [docs](|) now')
  })
  it('何も選んでいなければ []() を入れ、リンクの文字を書く位置に入力の位置を置く', () => {
    expect(run(insertLink, 'see |')).toBe('see [|]()')
  })
})
