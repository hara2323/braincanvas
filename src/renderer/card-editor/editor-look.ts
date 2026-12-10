import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import type { Extension } from '@codemirror/state'

// 入力欄の見た目。文字の大きさと行の高さは前の入力欄（font-mono・13px・leading-relaxed）に合わせ、
// 背景は塗らない（カードの色が透けるように）
const frame = EditorView.theme({
  '&': { height: '100%', fontSize: '13px', backgroundColor: 'transparent' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.625' },
  '.cm-content': { padding: '0' },
  '.cm-line': { padding: '0' }
})

// 書いている間の色分け。見出し・太字・斜体などの形を付け、記号は薄くする。
// 文字の大きさは変えない（見出しを大きく見せるのはライブプレビューで扱う）
const markdownColors = HighlightStyle.define([
  { tag: [tags.heading, tags.strong], fontWeight: '600' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  // リンクの文字と URL は、表示のリンクと同じ青にする
  { tag: [tags.link, tags.url], color: 'var(--color-blue-600, #2563eb)' },
  { tag: tags.monospace, backgroundColor: 'var(--muted)' },
  { tag: tags.quote, color: 'var(--muted-foreground)' },
  // 見出しの #、リストの印、強調の * などの記号と、チェックリストの [ ]
  {
    tag: [tags.processingInstruction, tags.contentSeparator, tags.atom],
    color: 'var(--muted-foreground)'
  }
])

/** カードの入力欄の見た目（枠と色分け） */
export const editorLook: Extension = [frame, syntaxHighlighting(markdownColors)]
