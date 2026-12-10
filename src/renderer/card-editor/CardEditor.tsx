import { useEffect, useEffectEvent, useRef } from 'react'
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { indentUnit } from '@codemirror/language'
import { EditorState, type Extension } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { editorLook } from './editor-look'
import { listIndentKeymap } from './list-indent'
import { renumberOnEdit } from './list-numbering'
import { markdownFormatKeymap } from './markdown-commands'

interface CardEditorProps {
  text: string
  /** 書き終えた（外をクリックしたか Esc）。そのときの中身を渡す */
  onFinish: (text: string) => void
}

// 閉じる括弧を足す文字。' は英文のアポストロフィ（don't など）で邪魔になるので外す
const CLOSE_BRACKETS = ['(', '[', '{', '"']

// CodeMirror が字下げに使う幅。Tab・⇧Tab で下げる幅は list-indent.ts が決める（同じ空白 2 つ）
const INDENT = '  '

/** カードの入力欄で使う CodeMirror の機能。
 * Markdown の書き方の補助（リストを Enter で続ける・印だけの行の Backspace・
 * 選んだ文字に URL を貼るとリンク）は lang-markdown が受け持つ */
function cardEditorExtensions(): Extension {
  return [
    // 表・打ち消し線・チェックリストも色分けするため、GitHub 式の Markdown として読む。
    // 生の HTML は表示しないので、HTML のタグの補完は入れない
    markdown({ base: markdownLanguage, completeHTMLTags: false }),
    // 表示は番号を 1 つずつ数えて出すので、書いた番号もそれに合わせる
    renumberOnEdit,
    history(),
    closeBrackets(),
    EditorState.languageData.of(() => [{ closeBrackets: { brackets: CLOSE_BRACKETS } }]),
    indentUnit.of(INDENT),
    EditorView.lineWrapping,
    keymap.of([
      ...markdownFormatKeymap,
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...historyKeymap,
      ...listIndentKeymap
    ]),
    editorLook,
    EditorView.contentAttributes.of({ 'aria-label': 'カードの中身（Markdown）' })
  ]
}

// カードの中身を書く欄。Markdown をそのまま書く。
// nodrag・nowheel・nopan で、欄の中の操作がカードの移動や画面の移動にならないようにする
function CardEditor({ text, onFinish }: CardEditorProps): React.JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  const finish = useEffectEvent(onFinish)
  useEffect(() => {
    if (host.current === null) return
    // 書き終えるのは 1 回だけ
    let finished = false
    const end = (view: EditorView): void => {
      if (finished) return
      finished = true
      finish(view.state.doc.toString())
    }
    const view = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: text,
        // 開いたらすぐ書けるように、最後に入力の位置を置く
        selection: { anchor: text.length },
        extensions: [
          cardEditorExtensions(),
          EditorView.domEventHandlers({
            blur: (_event, view) => end(view),
            keydown: (event, view) => {
              // 日本語の変換中の Esc は、変換を取り消すのに使う
              if (event.key !== 'Escape' || event.isComposing) return false
              view.contentDOM.blur()
              return true
            }
          })
        ]
      })
    })
    view.focus()
    return () => {
      // 片付けるときに CodeMirror が自分で欄から外れるので、それを書き終えたことにしない
      // （開発用の StrictMode で作り直すときに、開いたとたん閉じてしまう）
      finished = true
      view.destroy()
    }
    // 開いたときの中身で 1 回だけ作る（書いている間に中身を外から入れ替えない）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return <div ref={host} className="nodrag nowheel nopan h-full w-full" />
}

export default CardEditor
