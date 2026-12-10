import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { EditorState, type ChangeSpec } from '@codemirror/state'

// 構文を読み切るまで待つ長さ（ms）。カードの中身は短いので、ふつうはすぐ終わる
const PARSE_TIMEOUT_MS = 50

/** ranges に重なる番号付きリストの番号を、最初の項目の番号から 1 つずつ増やして振り直す変更。
 * 番号の後ろの . や ) はそのまま。重ならないリストは変えない */
export function renumberChanges(
  state: EditorState,
  ranges: readonly { from: number; to: number }[]
): ChangeSpec[] {
  const tree = ensureSyntaxTree(state, state.doc.length, PARSE_TIMEOUT_MS) ?? syntaxTree(state)
  const done = new Set<number>()
  const changes: ChangeSpec[] = []
  for (const { from, to } of ranges) {
    tree.iterate({
      from,
      to,
      enter: (list) => {
        if (list.name !== 'OrderedList' || done.has(list.from)) return
        done.add(list.from)
        let number: number | null = null
        for (let item = list.node.firstChild; item !== null; item = item.nextSibling) {
          const mark = item.name === 'ListItem' ? item.getChild('ListMark') : null
          if (mark === null) continue
          // 印は「数字＋ . か )」。数字の所だけを見る
          const digitsTo = mark.to - 1
          const digits = state.sliceDoc(mark.from, digitsTo)
          number = number === null ? Number(digits) : number + 1
          if (digits !== String(number)) {
            changes.push({ from: mark.from, to: digitsTo, insert: String(number) })
          }
        }
      }
    })
  }
  return changes
}

/** 番号付きリストの中で書く・消す・貼る・字下げをしたら、そのリストの番号を振り直す。
 * 取り消し・やり直しでは振り直さない（戻した中身をそのまま出す） */
export const renumberOnEdit = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !(tr.isUserEvent('input') || tr.isUserEvent('delete'))) return tr
  const ranges: { from: number; to: number }[] = []
  tr.changes.iterChangedRanges((_fromA, _toA, from, to) => ranges.push({ from, to }))
  const changes = renumberChanges(tr.state, ranges)
  return changes.length === 0 ? tr : [tr, { changes, sequential: true }]
})
