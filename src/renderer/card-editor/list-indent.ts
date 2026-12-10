import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import type { ChangeSpec, EditorState, Line, StateCommand } from '@codemirror/state'
import type { KeyBinding } from '@codemirror/view'
import type { SyntaxNode, Tree } from '@lezer/common'

// 1 回の字下げの幅（空白の数）
const STEP = 2
// 構文を読み切るまで待つ長さ（ms）
const PARSE_TIMEOUT_MS = 50

function treeOf(state: EditorState): Tree {
  return ensureSyntaxTree(state, state.doc.length, PARSE_TIMEOUT_MS) ?? syntaxTree(state)
}

/** 行の頭の空白の数 */
function indentOf(line: Line): number {
  return /^[ \t]*/.exec(line.text)?.[0].length ?? 0
}

/** line で始まるリストの項目（印がこの行にあるもの）。続きの行やリストでない行なら null */
function itemOnLine(state: EditorState, tree: Tree, line: Line): SyntaxNode | null {
  for (
    let node: SyntaxNode | null = tree.resolveInner(line.from + indentOf(line), 1);
    node !== null;
    node = node.parent
  ) {
    if (node.name === 'ListItem')
      return state.doc.lineAt(node.from).number === line.number ? node : null
  }
  return null
}

/** 項目の印が、その行の何文字目にあるか */
function markColumn(state: EditorState, item: SyntaxNode): number {
  return item.from - state.doc.lineAt(item.from).from
}

/** 項目の文字が、その行の何文字目から始まるか（印と、その後ろの空白の後） */
function textColumn(state: EditorState, item: SyntaxNode): number {
  const mark = item.getChild('ListMark') ?? item
  const line = state.doc.lineAt(mark.from)
  const spaces = /^[ \t]*/.exec(line.text.slice(mark.to - line.from))?.[0].length ?? 0
  return mark.to - line.from + Math.max(spaces, 1)
}

/** 選んだ範囲が触れている行（重ねない）。範囲の終わりが行の頭なら、その行は入れない */
function touchedLines(state: EditorState): Line[] {
  const lines = new Map<number, Line>()
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number
    let last = state.doc.lineAt(range.to).number
    if (!range.empty && last > first && state.doc.line(last).from === range.to) last--
    for (let n = first; n <= last; n++) lines.set(n, state.doc.line(n))
  }
  return [...lines.values()]
}

/** 行の頭に空白を足す・削る変更 */
function setIndent(line: Line, from: number, to: number): ChangeSpec {
  return to > from
    ? { from: line.from, insert: ' '.repeat(to - from) }
    : { from: line.from, to: line.from + (from - to) }
}

/** 項目のすぐ上の、同じ段の項目。リストの最初の項目なら、すぐ上に並ぶ別のリスト
 * （`1. a` の下の `- b` は別のリストになる）の最後の項目。なければ null */
function itemAbove(item: SyntaxNode): SyntaxNode | null {
  if (item.prevSibling !== null) return item.prevSibling
  const list = item.parent?.prevSibling
  return list?.name === 'BulletList' || list?.name === 'OrderedList' ? list.lastChild : null
}

/** 1 行を下げる変更。リストの項目は、すぐ上の同じ段の項目の文字の位置まで下げて、その子にする
 * （`- ` の下は空白 2 つ、`1. ` の下は 3 つ）。入れ子にした番号付きの項目は、
 * その段に番号付きリストがまだなければ 1 から始める。それ以外の行は空白 2 つ下げる */
function indentLine(state: EditorState, tree: Tree, line: Line): ChangeSpec[] {
  const indent = indentOf(line)
  const item = itemOnLine(state, tree, line)
  const above = item === null ? null : itemAbove(item)
  if (item === null || above === null) return [setIndent(line, indent, indent + STEP)]
  const column = textColumn(state, above)
  const changes = [setIndent(line, indent, column > indent ? column : indent + STEP)]
  const mark = item.getChild('ListMark')
  const ordered = item.parent?.name === 'OrderedList'
  // 上の項目の最後の子が番号付きリストなら、そこに続く（番号は振り直しに任せる）
  const joins = above.lastChild?.name === 'OrderedList'
  if (ordered && !joins && mark !== null)
    changes.push({ from: mark.from, to: mark.to - 1, insert: '1' })
  return changes
}

/** 1 行を戻す変更。入れ子のリストの項目は、親の項目と同じ位置まで戻す。それ以外は空白 2 つ戻す */
function outdentLine(state: EditorState, tree: Tree, line: Line): ChangeSpec[] {
  const indent = indentOf(line)
  if (indent === 0) return []
  const parent = itemOnLine(state, tree, line)?.parent?.parent
  const target =
    parent?.name === 'ListItem' ? markColumn(state, parent) : Math.max(indent - STEP, 0)
  return [setIndent(line, indent, Math.min(target, indent))]
}

function indentCommand(lineChanges: typeof indentLine): StateCommand {
  return ({ state, dispatch }) => {
    const tree = treeOf(state)
    const changes = touchedLines(state).flatMap((line) => lineChanges(state, tree, line))
    // 変えるものがなくても Tab は受け取る（入力欄から出ていかない）
    if (changes.length > 0) dispatch(state.update({ changes, userEvent: 'input.indent' }))
    return true
  }
}

/** 選んだ行を下げる（Tab） */
export const indentListItem = indentCommand(indentLine)

/** 選んだ行を戻す（⇧Tab） */
export const outdentListItem = indentCommand(outdentLine)

/** Tab で下げ、⇧Tab で戻す */
export const listIndentKeymap: readonly KeyBinding[] = [
  { key: 'Tab', run: indentListItem, shift: outdentListItem }
]
